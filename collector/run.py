"""GitHub Actions entry point: only read public pages, export JSON for static site."""
from __future__ import annotations

import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import sys

# Running `python -m collector.run` from repository root.
from collector.betflag import collect_stream
from collector.persist import record_scan


def parse_date(text: str | None) -> str | None:
    if not text:
        return None
    try:
        return datetime.strptime(text, "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"Data non valida: {text}; usare AAAA-MM-GG") from exc


def main(argv=None):
    parser = argparse.ArgumentParser(description="Public Betflag RTP collector")
    parser.add_argument("--provider", default="3 OAKS", help="Provider esatto; vuoto per tutti")
    parser.add_argument("--from-date", default="", dest="from_date")
    parser.add_argument("--to-date", default="", dest="to_date")
    parser.add_argument("--data-dir", default="data")
    args = parser.parse_args(argv)
    start, end = parse_date(args.from_date), parse_date(args.to_date)
    if bool(start) != bool(end):
        parser.error("Indicare entrambe le date oppure nessuna; senza usa quelle del sito")
    if start and start > end:
        parser.error("La data iniziale deve precedere quella finale")
    print("Acquisizione pubblica: inizio", flush=True)
    outputs = []
    metadata = {"requested_provider": args.provider or "TUTTI", "requested_from": start,
                "requested_to": end, "discovered_providers": None, "site_dates": None,
                "source_url": None, "fatal_error": None}
    try:
        for event in collect_stream(provider_filter=args.provider or None,
                                    start=start, end=end, between_ms=2800):
            if event["type"] == "discovered":
                metadata.update(discovered_providers=event["total"],
                                site_dates=event.get("site_dates"),
                                source_url=event.get("source_url"))
                print(f"Provider selezionati: {event['total']}; date sito: {event.get('site_dates')}", flush=True)
            elif event["type"] == "provider":
                print(f"{event['provider']}: {event['status']}; {len(event['rows'])} righe", flush=True)
                outputs.append(event)
    except Exception as exc:
        metadata["fatal_error"] = f"{type(exc).__name__}: {exc}"[:1000]
        print(metadata["fatal_error"], file=sys.stderr, flush=True)
        if not outputs:
            outputs = [{"provider": args.provider or "RACCOLTA GENERALE",
                        "status": "ERROR", "rows": [], "date_from": start,
                        "date_to": end, "source_url": metadata.get("source_url"),
                        "message": metadata["fatal_error"], "pages": 0}]
    report = record_scan(Path(args.data_dir), outputs, metadata)
    print(f"Snapshot: {report['run_id']} | provider: {len(outputs)}", flush=True)
    # Failure causes a visible red workflow, but data/status are still published by the workflow.
    if metadata["fatal_error"] or not any(p["status"] in ("CAPTURED_UNVERIFIED", "COUNT_VERIFIED") for p in outputs):
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
