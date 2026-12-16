"""Evidence of an observed action is distinct from attribution to a directive."""
from collections import defaultdict
import json
from pathlib import Path

from tracker_followups import _date, _official, directive_hash

LEDGER = Path(__file__).with_name("tracker_action_reviews.json")
STAGES = {"부처 검토", "정책 발표", "입법·예산", "시행", "성과"}


def action_index(docs, as_of, reviews=None):
    """Read only pre-reviewed pairs. Changes to publication, quote or directive invalidate the pair."""
    if reviews is None:
        reviews = json.loads(LEDGER.read_text(encoding="utf-8"))
    articles = {d["url"]: d for d in docs if d.get("url")}
    by_task = defaultdict(list)
    seen = set()
    for r in reviews:
        url = r["url"]
        when = _date(r["published_date"])
        doc = articles.get(url)
        if r["stage"] not in STAGES or not all(r[k].strip() for k in ("scope", "detail", "evidence", "directive_hash")):
            raise ValueError("검토된 조치의 단계나 근거 누락")
        if (not doc or not _official(url) or not when or when > as_of
                or when != doc.get("published_date") or r["evidence"] not in (doc.get("full_text") or "")):
            continue
        key = (r["policy_id"], url, r["stage"], r["evidence"])
        if key not in seen:
            by_task[r["policy_id"]].append(r)
            seen.add(key)
    return by_task


def independent_events(task, index, direct_urls):
    """The date on the timeline is the evidence publication date, never an inferred completion date."""
    events = []
    sources = {directive_hash(d): d for d in task["directives"]}
    for key in [task["policy_id"], *task.get("aliases", [])]:
        for r in index.get(key, ()):
            d = sources.get(r["directive_hash"])
            if not d or r["url"] in direct_urls or r["url"] == d["url"]:
                continue
            if r["published_date"] < (d.get("directive_date") or d["date"]):
                continue
            events.append({
                "date": r["published_date"], "stage": r["stage"], "detail": r["detail"],
                "url": r["url"], "evidence": r["evidence"], "scope": r["scope"],
                "independently_verified": True, "explicit_citation": False, "completed": False,
                "speech_paragraph_id": d["paragraph_id"], "speech_url": d["url"],
            })
    return sorted(events, key=lambda e: (e["date"], e["url"], e["stage"]))
