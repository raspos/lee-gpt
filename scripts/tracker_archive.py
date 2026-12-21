"""Read only original records from the public X tracker, excluding the return feed."""
from datetime import datetime
import json
import re

from raw_store import KST, record_run, safe_write_raw
from x_text import NON_TEXT, embed_body, excluded_x_reason

SOURCE = "대통령 공식 X"
TRACKER = "https://leex.databrew.co.kr/data/dashboard.json"
ID = re.compile(r"[1-9][0-9]{16,19}")


def _check(value):
    if not value:
        raise ValueError("invalid public X archive")


def _kst(value):
    t = datetime.fromisoformat(value)
    _check(t.tzinfo is not None)
    return t.astimezone(KST)


def _post_time(pid):
    return datetime.fromtimestamp(((int(pid) >> 22) + 1288834974657) / 1000, KST)


def plan(data, old):
    """Validate the entire direct partition before writing any new source rows."""
    _check(data.get("mode") == "public" and data.get("full_text_public") is True)
    posts = data["posts"]
    _check(isinstance(posts, list) and posts and data["counts"]["total"] == len(posts))
    last = _kst(data["last_success"])
    _check(last <= datetime.now(KST))
    _check(isinstance(old, list) and len({p["post_id"] for p in old}) == len(old))
    known = {i for row in old for i in [row["post_id"], *row.get("edit_ids", [])]}
    seen, added = set(), []
    direct = reposts = matched = held = returned = 0
    for post in posts:
        if post.get("supplemental", False) is not False:
            returned += 1
            continue
        _check(post["author"]["handle"].lower() == "jaemyung_lee")
        pid, ids = post["latest_id"], post["edit_ids"]
        _check(isinstance(ids, list) and ids and all(ID.fullmatch(i) for i in ids))
        _check(ids[0] == post["id"] and ids[-1] == pid and ids == sorted(set(ids), key=int))
        _check(not seen.intersection(ids))
        seen.update(ids)
        _check(post["url"] == f"https://x.com/Jaemyung_Lee/status/{pid}")
        _check(post["kind"] in ("original", "quote", "reply", "repost"))
        if post["kind"] == "repost":
            reposts += 1
            continue
        created, edited = _kst(post["created_at"]), _kst(post["latest_created_at"])
        # Legacy edits sometimes record the most recent timestamp in both fields.
        # Validate that value, and recover the original time from the verified ID.
        initial = _post_time(ids[0])
        _check(abs((created - initial).total_seconds()) < 2 or (len(ids) > 1 and created == edited))
        created = initial.replace(microsecond=0)
        _check(abs((edited - _post_time(pid)).total_seconds()) < 2)
        _check("2025-06-04" <= created.date().isoformat() and created <= edited <= last)
        direct += 1
        if pid in known:
            matched += 1
            continue
        # Previously published revisions must remain intact. Allow the existing
        # independent verifier to resolve conflicting versions and link-only posts.
        if (known.intersection(ids) or post.get("text_review_needed") is not False
                or post.get("text_source") not in ("text", "note_tweet")
                or post.get("content_kind") in NON_TEXT):
            held += 1
            continue
        body = embed_body(post["text"])
        day = created.date().isoformat()
        if len(body) < 15 or excluded_x_reason({"full_text": body}):
            held += 1
            continue
        # No engagement counts, quoted target prose, polls, analysis or secrets.
        # This provenance is intentionally not eligible for feed_posts().
        added.append({
            "source_id": "x_post_" + pid, "post_id": pid, "edit_ids": ids,
            "source_org": "대통령 공식 X (@Jaemyung_Lee)", "source_type": "official_x",
            "kind": post["kind"], "title": body.splitlines()[0][:65],
            "speech_date": day, "published_date": day, "url": post["url"],
            "speaker": "이재명 대통령", "full_text": body,
            "paragraphs": [v.strip() for v in re.split(r"\n\s*\n", body) if v.strip()],
            "collection_method": "public_tracker_archive", "discovery_url": TRACKER,
            "text_verification": "public_tracker_direct", "archive_at": last.isoformat(),
        })
    _check(direct > 0 and returned == data.get("supplemental", {}).get("total", 0))
    note = (f"X 트래커 공개 원장 · 직접 수집 기준 {last:%Y-%m-%d %H:%M} KST · "
            f"직접 게시물 {direct}건 · 기존 ID 일치 {matched}건 · 추가 {len(added)}건 · 별도 검증 {held}건 · "
            f"재게시 {reposts}건, 공유 피드 {returned}건 제외")
    return added, note


def sync_archive(data, path):
    old = json.loads(path.read_text(encoding="utf-8"))
    added, note = plan(data, old)
    total = safe_write_raw(path.name, added, source_label=SOURCE) if added else len(old)
    record_run(SOURCE, fetched=len(added), new=len(added), total=total,
               status="ok" if added else "unchanged", note=note)
    print("[tracker-archive]", note)
