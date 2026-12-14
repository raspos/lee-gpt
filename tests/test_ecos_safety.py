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
