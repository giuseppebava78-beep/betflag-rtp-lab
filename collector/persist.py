"""File-backed append-only snapshots for static GitHub Pages deployments."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import json
import re
import math
import uuid

OK = {"COUNT_VERIFIED", "CAPTURED_UNVERIFIED", "DATE_UNVERIFIED"}
KNOWN = OK | {"EMPTY_VERIFIED", "EMPTY_UNVERIFIED", "REVIEW_PAGINATION", "ERROR"}


def _read(path: Path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def _write(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def _normalize_day(value):
    """Parse a date supplied by Betflag or by the cloud collector."""
    if not value:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(str(value).strip(), fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def window_type(start, end):
    """Never infer 'daily' unless both dates are actually recognized."""
    a, b = _normalize_day(start), _normalize_day(end)
    if a and b:
        return "daily" if a == b else "range"
    return "unverified"


def record_scan(base: Path, results: list[dict], meta: dict, collected_utc: str | None = None):
    """Record all attempts; never lose a last-good provider on a failed scan."""
    base = Path(base)
    collected_utc = collected_utc or datetime.now(timezone.utc).isoformat(timespec="seconds")
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:6]
    latest_path = base / "latest.json"
    index_path = base / "index.json"
    latest = _read(latest_path, {"schema_version": 1, "last_success_utc": None, "providers": {}})
    index = _read(index_path, {"schema_version": 1, "runs": []})
    latest.setdefault("providers", {})
    latest.setdefault("daily_providers", {})
    latest.setdefault("unverified_providers", {})
    summary = []
    seen = set()
    count_ok = 0
    for result in results:
        name = str(result.get("provider") or "").strip()
        if not name or name.casefold() in seen:
            raise ValueError(f"Provider assente o duplicato: {name!r}")
        seen.add(name.casefold())
        status = str(result.get("status") or "ERROR")
        if status not in KNOWN:
            status = "ERROR"
        rows = result.get("rows") or []
        clean = []
        for row in rows:
            game = str(row.get("game") or "").strip()
            obs = row.get("observed_pct")
            theoretical = row.get("theoretical_pct")
            if not game or isinstance(obs, bool) or isinstance(theoretical, bool):
                continue
            if not isinstance(obs, (int, float)) or not isinstance(theoretical, (int, float)):
                continue
            if not (math.isfinite(obs) and math.isfinite(theoretical)):
                continue
            # Lo storico RTP osservato può eccedere 100%; l'RTP teorico no.
            if not (obs >= 0 and 0 <= theoretical <= 100):
                continue
            clean.append({"game": game[:240], "observed_pct": round(float(obs), 6),
                          "theoretical_pct": round(float(theoretical), 6)})
        kind = window_type(result.get("date_from"), result.get("date_to"))
        item = {"provider": name, "status": status, "window_type": kind,
                "date_from": result.get("date_from"),
                "date_to": result.get("date_to"), "source_url": result.get("source_url"),
                "collected_utc": collected_utc, "pages": result.get("pages", 0),
                "expected_rows": result.get("expected_rows"),
                "message": str(result.get("message") or "")[:1000],
                "rows": clean}
        if clean and status in OK:
            key = {"daily": "daily_providers", "range": "providers",
                   "unverified": "unverified_providers"}[kind]
            latest[key][name] = item
            if kind == "daily":
                latest["last_daily_success_utc"] = collected_utc
            count_ok += 1
        summary.append({"provider": name, "status": status, "window_type": kind,
                        "date_from": item["date_from"], "date_to": item["date_to"],
                        "count": len(clean), "message": item["message"][:220]})
        result.clear()
        result.update(item)
    report = {"schema_version": 1, "run_id": run_id, "collected_utc": collected_utc,
              "metadata": meta, "providers": results}
    run_path = base / "snapshots" / (run_id + ".json")
    _write(run_path, report)
    if count_ok:
        latest["last_success_utc"] = collected_utc
    _write(latest_path, latest)
    index["runs"].insert(0, {"run_id": run_id, "collected_utc": collected_utc,
                                "path": "snapshots/" + run_id + ".json",
                                "ok": count_ok, "total": len(results), "providers": summary})
    _write(index_path, index)
    return report
