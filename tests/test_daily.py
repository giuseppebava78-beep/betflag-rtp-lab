"""The same game/provider may have both a single-day value and a rolling-window value."""
import json
from pathlib import Path

from collector.persist import record_scan, window_type


def capture(provider, from_date, to_date, rtp):
    return [{
        "provider": provider,
        "status": "CAPTURED_UNVERIFIED",
        "date_from": from_date,
        "date_to": to_date,
        "source_url": "https://www.betflag.it/RtpTable.aspx",
        "rows": [{
            "game": "Dragon Tao",
            "observed_pct": rtp,
            "theoretical_pct": 94.12,
        }],
    }]


def test_daily_and_rolling_are_separate(tmp_path: Path):
    record_scan(tmp_path, capture("AGS", "02/09/2026", "01/12/2026", 106.41), {},
                collected_utc="2026-12-03T22:35:38+00:00")
    record_scan(tmp_path, capture("AGS", "30/11/2026", "30/11/2026", 131.42), {},
                collected_utc="2026-12-03T23:00:00+00:00")

    latest = json.loads((tmp_path / "latest.json").read_text())
    assert latest["providers"]["AGS"]["rows"][0]["observed_pct"] == 106.41
    assert latest["daily_providers"]["AGS"]["rows"][0]["observed_pct"] == 131.42
    assert latest["providers"]["AGS"]["window_type"] == "range"
    assert latest["daily_providers"]["AGS"]["window_type"] == "daily"
    assert len(list((tmp_path / "snapshots").glob("*.json"))) == 2

    record_scan(tmp_path, capture("AGS", "2026-12-01", "2026-12-01", 102.2), {},
                collected_utc="2026-12-04T10:00:00+00:00")
    latest = json.loads((tmp_path / "latest.json").read_text())
    assert latest["daily_providers"]["AGS"]["rows"][0]["observed_pct"] == 102.2
    assert latest["providers"]["AGS"]["rows"][0]["observed_pct"] == 106.41
    assert len(list((tmp_path / "snapshots").glob("*.json"))) == 3


def test_unrecognized_dates_do_not_overwrite_rolling(tmp_path: Path):
    record_scan(tmp_path, capture("AGS", "02/09/2026", "01/12/2026", 101.5), {})
    record_scan(tmp_path, capture("AGS", "", "", 89.2), {})
    latest = json.loads((tmp_path / "latest.json").read_text())
    assert latest["providers"]["AGS"]["rows"][0]["observed_pct"] == 101.5
    assert latest["unverified_providers"]["AGS"]["rows"][0]["observed_pct"] == 89.2
    assert window_type("2026-11-30", "30/11/2026") == "daily"
    assert window_type(None, None) == "unverified"


def test_failed_daily_does_not_replace_good_daily(tmp_path: Path):
    record_scan(tmp_path, capture("AGS", "30/11/2026", "30/11/2026", 114.2), {})
    record_scan(tmp_path, [{
        "provider": "AGS", "status": "ERROR", "rows": [],
        "date_from": "01/12/2026", "date_to": "01/12/2026"
    }], {})
    latest = json.loads((tmp_path / "latest.json").read_text())
    assert latest["daily_providers"]["AGS"]["rows"][0]["observed_pct"] == 114.2
    assert len(json.loads((tmp_path / "index.json").read_text())["runs"]) == 2
