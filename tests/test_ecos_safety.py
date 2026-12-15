import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_official_stats as stats

def test_no_other_workspace_secrets(monkeypatch):
    monkeypatch.delenv("BOK_API_KEY", raising=False)
    monkeypatch.delenv("ECOS_API_KEY", raising=False)
    monkeypatch.setattr(Path, "read_text", lambda *args, **kwargs: pytest.fail("file secret access"))
    assert stats.load_api_keys()["BOK_API_KEY"] == ""


def test_request_error_redaction(monkeypatch, capsys):
    def fail(url, **kwargs):
        assert kwargs["allow_redirects"] is False
        raise stats.requests.RequestException(url)
    monkeypatch.setattr(stats.requests, "get", fail)
    assert not stats.fetch_ecos_series("redaction-canary", "722Y001", "M", "202501", "202512", "0101000")
    assert "redaction-canary" not in capsys.readouterr().out


def test_quota_does_not_repeat(monkeypatch):
    calls = []
    def limit(*args, **kwargs):
        calls.append(1)
        return SimpleNamespace(status_code=429)
    monkeypatch.setattr(stats.requests, "get", limit)
    with pytest.raises(PermissionError):
        stats.fetch_ecos_series("test", "722Y001", "M", "202501", "202512", "0101000")
    assert calls == [1]


def test_monthly_snapshots_must_be_complete_and_unique():
    raw = json.loads((stats.ROOT/"data/raw/official_statistics.json").read_bytes())
    for item in raw:
        if item["stat_id"] not in stats.MONTHLY:
            continue
        rows = item["official_series"]
        def verified(r):
            return stats.validated_monthly(item, r, item["start"], item["end"])
        assert len(verified(rows)) == 12
        assert not verified(rows[:-1])
        assert not verified(rows[:-1] + [rows[-2]])
        for bad in ({"unit":"unknown"}, {"value":"nan"}, {"period":"202513"}, {"item_name":"other"}):
            assert not verified(rows[:-1] + [dict(rows[-1], **bad)])


@pytest.mark.parametrize("code", [401, 403, 429, "INFO-100", "ERROR-100"])
def test_blocked_request_preserves_records_and_reports_reason(code, tmp_path, monkeypatch, capsys):
    import raw_store
    path = tmp_path / "official_statistics.json"
    original = (stats.ROOT / "data/raw/official_statistics.json").read_bytes()
    path.write_bytes(original)
    log = tmp_path / "_collection_log.json"
    monkeypatch.setattr(stats, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", log)
    monkeypatch.setattr(stats, "load_api_keys", lambda: {"BOK_API_KEY": "redaction-canary"})
    calls = []

    def blocked(url, **kwargs):
        calls.append(1)
        return SimpleNamespace(status_code=code if isinstance(code, int) else 200,
                               json=lambda: {"RESULT": {"CODE": code, "MESSAGE": url}})

    monkeypatch.setattr(stats.requests, "get", blocked)
    stats.collect_official_statistics()
    assert len(calls) == 1 and path.read_bytes() == original
    result = json.loads(log.read_bytes())["공식 통계 (ECOS)"]
    assert result["status"] == "unavailable" and result["fetched"] == 0
    assert str(code) in result["note"]
    assert "redaction-canary" not in capsys.readouterr().out + str(result)


def test_statistics_secrets_do_not_reach_unrelated_collectors(tmp_path, monkeypatch):
    import run_collection
    (tmp_path / "_collection_log.json").write_text("{}", encoding="utf8")
    monkeypatch.setattr(run_collection, "RAW_DIR", tmp_path)
    keys = {"ECOS_API_KEY", "BOK_API_KEY", "KOSIS_API_KEY"}
    for key in keys:
        monkeypatch.setenv(key, "test")

    def collect(cmd, check, env):
        expected = keys if Path(cmd[-1]).name == "collect_official_stats.py" else set()
        assert keys.intersection(env) == expected
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(run_collection.subprocess, "run", collect)
    run_collection.main()
