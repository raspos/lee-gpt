"""Shared public tracker archive, independent of the outgoing X feed."""
import json
from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_public_x as collector
import raw_store
import tracker_archive as archive
from collection_metadata import source_evidence

OLD = "2117953932349890658"
PID = "2117966795588145177"
WHEN = "2026-11-04T22:06:48+09:00"


def source():
    direct = {
        "author": {"handle": "Jaemyung_Lee"}, "id": OLD, "latest_id": PID, "edit_ids": [OLD, PID],
        "kind": "original", "created_at": WHEN, "latest_created_at": WHEN,
        "url": "https://x.com/Jaemyung_Lee/status/" + PID, "text_source": "note_tweet",
        "text": "트래커 연동의 검증 기준을 확인하는 테스트 본문입니다.",
        "text_review_needed": False, "analysis": {"not": "input"},
        "metrics": {"likes": 100}, "approval": "not input",
    }
    return {"mode": "public", "full_text_public": True, "last_success": WHEN,
            "counts": {"total": 2}, "supplemental": {"total": 1},
            "posts": [direct, {"supplemental": True}]}


def test_archive_is_idempotent_and_does_not_reexport(tmp_path, monkeypatch):
    path = tmp_path / "official_x_posts.json"
    path.write_text("[]", encoding="utf-8")
    log = tmp_path / "log.json"
    monkeypatch.setattr(raw_store, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", log)
    archive.sync_archive(source(), path)
    contents = path.read_bytes()
    row, = json.loads(contents)
    assert row["post_id"] == PID and row["edit_ids"] == [OLD, PID]
    assert "metrics" not in row and "analysis" not in row and "approval" not in row
    assert collector.feed_posts([row]) == []
    archive.sync_archive(source(), path)
    assert path.read_bytes() == contents
    info = json.loads(log.read_bytes())[archive.SOURCE]
    assert info["status"] == "unchanged" and not info["fetched"]
    assert source_evidence(info, {"started_at": info["last_run"], "completed_at": info["last_run"]}) == ("unchanged", 0, 0)


@pytest.mark.parametrize("change", [
    {"author": {"handle": "another"}}, {"url": "https://example.org/"},
    {"latest_created_at": "2026-11-04T22:06:00+09:00"}, {"edit_ids": [PID, OLD]},
])
def test_archive_rejects_broken_identity(change):
    data = source()
    data["posts"][0].update(change)
    with pytest.raises(ValueError):
        archive.plan(data, [])


@pytest.mark.parametrize("change", [{"mode": "private"}, {"full_text_public": False}, {"counts": {"total": 3}}])
def test_private_or_incomplete_archive_rejected(change):
    with pytest.raises(ValueError):
        archive.plan({**source(), **change}, [])


def test_existing_edits_and_unverified_posts_are_not_silently_replaced():
    assert not archive.plan(source(), [{"post_id": OLD}])[0]
    for change in ({"text_review_needed": True}, {"text": "https://example.org"},
                   {"content_kind": "media_only"}, {"text_source": "public_x_crosscheck"}):
        data = source()
        data["posts"][0].update(change)
        assert not archive.plan(data, [])[0]
