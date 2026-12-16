import sys
from datetime import datetime, timedelta
from pathlib import Path
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_public_x as collector
import raw_store
from x_discovery import newer_id
from x_text import current_x_posts
from check_x_feed import check

OLD, PID = "2119075685369278587", "2119090146855546947"


def test_edit_notice_requires_current_post_identity():
    html = f"""<div class="main-tweet"><div class="timeline-item" data-username="Jaemyung_Lee">
      <div class="tweet-header"><span class="tweet-date"><a href="/Jaemyung_Lee/status/{OLD}#m">date</a></span></div>
      <div class="latest-post-version"><a href="/Jaemyung_Lee/status/{PID}#m">latest</a></div></div></div>"""
    assert newer_id(html, OLD) == PID
    assert newer_id(html, PID) is None
    assert newer_id(html.replace("Jaemyung_Lee", "another"), OLD) is None
    assert newer_id(html.replace(PID, OLD), OLD) is None
    prior = dict(post_id=OLD)
    current = dict(post_id=PID)
    assert list(current_x_posts([prior], {OLD: PID})) == [prior]
    assert list(current_x_posts([prior, current], {OLD: PID})) == [current]


def test_replay_deduplicates_without_erasing_history(tmp_path, monkeypatch):
    monkeypatch.setattr(collector, "RAW_DIR", tmp_path)
    monkeypatch.setattr(collector, "FEED", tmp_path / "feed.json")
    monkeypatch.setattr(raw_store, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", tmp_path / "_collection_log.json")
    archive = tmp_path / "official_x_posts.json"
    archive.write_text("[]")
    calls = []

    def lookup(_, pid, origin, *args):
        calls.append(pid)
        return collector.x_record("확인한 원문을 한 번만 반영합니다.", pid, origin)

    def ingest(ids):
        return collector.process_batch(None, dict.fromkeys(ids, "profile"), {}, [], {}, set(),
                                       False, lambda *_: {OLD: PID}, lookup)

    feed = ingest([OLD, PID])
    assert feed["added"] == 1 and len(feed["posts"]) == 1
    assert feed["posts"][0]["edit_ids"] == [OLD, PID]
    assert feed["posts"][0]["kind"] == "unknown"
    assert feed["posts"][0]["metrics"] is None
    assert ingest([OLD])["added"] == 0 and calls == [PID]
    original = archive.read_bytes()
    failed = ingest([])
    assert failed["status"] == "failed" and failed["posts"] == feed["posts"]
    assert archive.read_bytes() == original


def test_sync_monitor_accepts_partial_but_detects_outages():
    now = datetime.now(collector.KST)
    run = {"started_at": (now - timedelta(hours=1)).isoformat(),
           "collectors": [{"script": "collect_public_x.py", "exit_code": 0}]}
    feed = {"status": "partial", "checked_at": now.isoformat(), "pending": 2, "posts": [1]}
    check(feed, run, now)
    for bad in (dict(feed, posts=[]), dict(feed, status="failed"),
                dict(feed, checked_at=(now - timedelta(hours=49)).isoformat())):
        with pytest.raises(ValueError):
            check(bad, run, now)
    with pytest.raises(ValueError):
        check(feed, dict(run, collectors=[]), now)


def test_tracker_is_discovery_only():
    post = dict(author={"handle": "Jaemyung_Lee"}, kind="quote", id=OLD, latest_id=PID, edit_ids=[OLD, PID])
    assert collector.tracker_index({"posts": [post]}) == ({OLD: PID, PID: PID}, set())
    assert collector.tracker_index({"posts": [dict(post, supplemental=True)]}) == ({}, set())
    assert collector.tracker_index({"posts": [dict(post, kind="repost")]}) == ({}, {OLD, PID})


def test_legacy_verified_picture_is_preserved_separately():
    from x_text import content_kind, excluded_x_reason
    picture = collector.x_record("pic.twitter.com/aB123", PID, "index")
    assert excluded_x_reason(picture) == "no_authored_text"
    assert not collector.feed_posts([dict(picture, collection_method="csv")])
    post, = collector.feed_posts([picture])
    assert post["content_kind"] == "media_only"
    assert post["media_links"] == ["https://pic.twitter.com/aB123"]
    assert content_kind("함께 보세요! clip.mp4") == "text"
    assert content_kind("&lt;video clip.mp4&gt; https://t.co/ad") == "video_only"
    assert content_kind("영상 공유 https://youtu.be/123") == "text"
