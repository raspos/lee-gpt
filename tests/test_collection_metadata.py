import json
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from collection_metadata import collection_metadata
import collect_official_stats as stats
import raw_store
import run_collection
from types import SimpleNamespace


def write(path, value):
    path.write_text(json.dumps(value), encoding="utf-8")


def test_build_time_source_date_and_collection_completion_are_distinct(tmp_path):
    now = datetime.fromisoformat("2026-12-07T01:15:00+00:00")
    write(tmp_path / "_collection_log.json", {
        "X": {"status": "unavailable", "last_run": "2026-12-07T05:07:20+09:00",
              "last_success": "2026-11-30T00:04:17+09:00", "note": "CSV missing"},
        "future": {"status": "ok", "last_run": "2026-12-07T22:30:00+09:00"},
    })
    write(tmp_path / "_collection_run.json", {"completed_at": "2026-12-07T05:26:15+09:00", "status": "partial"})
    data = collection_metadata([{"speech_date": "2026-12-06"}], tmp_path, now)
    assert data["generated_at"] == data["updated_at"] == "2026-12-07T10:15:00+09:00"
    assert data["source_reference_date"] == "2026-12-06"
    assert data["collection_completed_at"] == "2026-12-07T05:26:15+09:00"
    assert data["collection_last_attempt_at"] == "2026-12-07T05:07:20+09:00"
    assert data["collection_status"] == "partial"
    assert "수집 불가" in data["collection_logs"][0]["status"]
    assert data["collection_logs"][1]["last_run"] is None
    assert data["collection_logs"][-1]["status"] == "수집 성공 기록 없음"


def test_missing_or_future_completion_is_never_reported_as_success(tmp_path):
    now = datetime.fromisoformat("2026-12-07T10:15:00+09:00")
    for run in (None, {"completed_at": "2026-12-07T22:30:00+09:00", "status": "ok"}):
        write(tmp_path / "_collection_run.json", run)
        data = collection_metadata([], tmp_path, now)
        assert data["collection_completed_at"] is None
        assert data["collection_status"] == "unknown"
        assert data["collection_last_attempt_at"] is None


def test_missing_ecos_key_preserves_raw_bytes_and_last_success(tmp_path, monkeypatch):
    original = '[{"stat_id": "saved", "official_series": [{"period": "2025", "value": "1"}]}]'
    (tmp_path / "official_statistics.json").write_text(original, encoding="utf-8")
    write(tmp_path / "_collection_log.json", {"공식 통계 (ECOS)": {"last_success": "2026-11-30T00:00:00+09:00"}})
    monkeypatch.setattr(stats, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", tmp_path / "_collection_log.json")
    monkeypatch.setattr(stats, "load_api_keys", lambda: {"BOK_API_KEY": ""})
    stats.collect_official_statistics()
    assert (tmp_path / "official_statistics.json").read_text(encoding="utf-8") == original
    log = json.loads((tmp_path / "_collection_log.json").read_text(encoding="utf-8"))["공식 통계 (ECOS)"]
    assert log["status"] == "unavailable" and log["fetched"] == 0
    assert log["last_success"] == "2026-11-30T00:00:00+09:00"


def test_ecos_api_failure_does_not_replace_existing_values(tmp_path, monkeypatch):
    previous = [{"stat_id": "stat_gdp_growth", "official_series": [{"period": "2025Q1", "value": "saved"}]}]
    write(tmp_path / "official_statistics.json", previous)
    monkeypatch.setattr(stats, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", tmp_path / "_collection_log.json")
    monkeypatch.setattr(stats, "load_api_keys", lambda: {"BOK_API_KEY": "test"})
    monkeypatch.setattr(stats, "fetch_ecos_series", lambda *args: [])
    result = stats.collect_official_statistics()
    assert result[0]["official_series"] == previous[0]["official_series"]
    assert all(not item["official_series"] for item in result[1:])
    assert json.loads((tmp_path / "_collection_log.json").read_text(encoding="utf-8"))["공식 통계 (ECOS)"]["status"] == "partial"


def test_zero_exit_collectors_with_missing_source_are_partial(tmp_path, monkeypatch):
    write(tmp_path / "_collection_log.json", {})
    monkeypatch.setattr(run_collection, "RAW_DIR", tmp_path)
    monkeypatch.setattr(run_collection.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=0))
    run_collection.main()
    run = json.loads((tmp_path / "_collection_run.json").read_text(encoding="utf-8"))
    assert len(run["collectors"]) == 5
    assert run["status"] == "partial"
    assert run["completed_at"] >= run["started_at"]

def test_run_window_requires_observation_and_rejects_stale_counts():
    from collection_metadata import source_evidence
    at = "2026-12-14T12:30:00+09:00"
    run = {"started_at": "2026-12-14T12:29:00+09:00", "completed_at": "2026-12-14T12:31:00+09:00"}
    current = {"status": "ok", "fetched": 3, "new": 0, "last_run": at,
               "last_success": "2026-12-14T03:30:00Z"}
    assert source_evidence(current, run) == ("observed", 3, 0)
    for invalid in ({"fetched": 0}, {"fetched": True}, {"new": 4}, {"last_success": None},
                    {"last_run": "2026-12-14T12:32:00+09:00"}, {"last_run": "2026-12-14T12:30:00"}):
        assert source_evidence({**current, **invalid}, run)[0] == "unverified"
    old = {**current, "status": "empty", "fetched": 0, "new": 16}
    assert source_evidence(old, run) == ("empty", 0, None)


def test_log_does_not_carry_insert_count_to_next_attempt(tmp_path, monkeypatch):
    path = tmp_path / "_collection_log.json"
    monkeypatch.setattr(raw_store, "LOG_PATH", path)
    raw_store.record_run("X", fetched=18, status="ok", new=16)
    previous = json.loads(path.read_text(encoding="utf8"))["X"]
    raw_store.record_run("X", fetched=0, status="empty")
    now = json.loads(path.read_text(encoding="utf8"))["X"]
    assert "new" not in now and now["last_success"] == previous["last_success"]


def test_old_success_cannot_satisfy_missing_source(tmp_path):
    from collection_metadata import EXPECTED_SOURCES
    at = "2026-12-14T12:30:00+09:00"
    now = datetime.fromisoformat(at)
    entry = {"status": "ok", "fetched": 3, "last_run": at, "last_success": at}
    run = {"status": "ok", "started_at": at, "completed_at": at}
    write(tmp_path / "_collection_run.json", run)
    for missing in (True, False):
        logs = {name: entry for name in EXPECTED_SOURCES}
        if missing:
            del logs[EXPECTED_SOURCES[0]]
        write(tmp_path / "_collection_log.json", logs)
        report = collection_metadata([], tmp_path, now)
        assert len(report["collection_logs"]) == len(EXPECTED_SOURCES)
        assert report["collection_status"] == ("partial" if missing else "ok")
        assert report["source_coverage"]["observed"] == len(logs)


def test_duplicate_document_gate():
    import pytest
    from collection_metadata import check_documents
    base = {"doc_id": "unique", "url": "https://example.org/a"}
    assert check_documents([base])["unique_ids"] == 1
    for clone in ({"doc_id": "other"}, {"url": "https://example.org/b"}, {"doc_id": None}):
        with pytest.raises(ValueError):
            check_documents([base, {**base, **clone}])

def test_metadata_only_rebuild_preserves_original_corpus_and_rejects_bad_counts(tmp_path, monkeypatch):
    import pytest
    import refresh_collection_metadata as refresh
    folder = tmp_path / "public" / "data"
    folder.mkdir(parents=True)
    monkeypatch.setattr(refresh, "ROOT", tmp_path)
    base = {"generated_at": "2026-11-25T12:34:56+09:00", "generation_commit": "original",
            "updated_at": "2026-11-25T12:34:56+09:00", "collection_period": {},
            "counts": {"total_documents": 1}}
    doc = {"doc_id": "a", "url": "https://example.org/a", "speech_date": "2026-11-24"}
    path = folder / "data_transparency.json"
    write(path, base)
    write(folder / "docs_meta.json", {"documents": [doc]})
    monkeypatch.setattr(refresh, "collection_metadata", lambda docs: collection_metadata(docs, tmp_path))
    refresh.main()
    out = json.loads(path.read_text(encoding="utf-8"))
    for k in ("generated_at", "generation_commit", "updated_at"):
        assert out[k] == base[k]
    assert out["document_integrity"]["unique_ids"] == 1
    assert out["collection_status"] == "unknown"
    prior = path.read_bytes()
    write(folder / "docs_meta.json", {"documents": [doc, {**doc, "doc_id": "b", "url": "https://example.org/b"}]})
    with pytest.raises(ValueError, match="count"):
        refresh.main()
    assert path.read_bytes() == prior
