"""The same subject, the same action and an attributed response are three different claims."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from tracker_actions import action_index, independent_events, directive_hash
from tracker_followups import usable_body


def data(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def test_separate_action_requires_both_sources_and_never_implies_completion():
    d = {"paragraph_id": "a", "date": "2026-11-07", "text": "점검을 당부했다.", "url": "https://www.president.go.kr/a"}
    p = {"policy_id": "x", "directives": [d]}
    doc = {"url": "https://www.korea.kr/news/x", "published_date": "2026-11-10", "full_text": "관계기관이 현장 점검 계획을 발표했다."}
    r = dict(policy_id="x", url=doc["url"], published_date=doc["published_date"], directive_hash=directive_hash(d),
             evidence=doc["full_text"], stage="정책 발표", detail="점검 계획 발표", scope="점검 실시 여부 미확인")
    idx = action_index([doc], "2026-11-12", [r, r])
    event, = independent_events(p, idx, set())
    assert event["independently_verified"] and not event["explicit_citation"] and not event["completed"]
    assert not independent_events(p, idx, {doc["url"]})
    for update in [dict(text="다른 요청"), dict(url="https://www.president.go.kr/b"), dict(action="시행")]:
        assert not independent_events({**p, "directives": [{**d, **update}]}, idx, set())
    for change in [dict(full_text="다른 조치"), dict(published_date="2026-11-11"), dict(url="https://example.com/y")]:
        assert not action_index([{**doc, **change}], "2026-11-12", [r])
    assert not action_index([doc], "2026-11-08", [r])
    assert not action_index([], "2026-11-12", [r])


def test_published_groups_match_evidence_and_coverage():
    t = data("public/data/tracker.json")
    docs = {d["url"]: d for d in data("data/raw/ministry_followup_docs.json")
            if d.get("published_date") and d["published_date"] <= t["updated_at"]}
    usable = [d for d in docs.values() if usable_body(d.get("full_text"))]
    assert len(docs) == t["coverage"]["collected"] == t["coverage"]["usable"] + t["coverage"]["skipped"]
    assert len(usable) == t["coverage"]["usable"]
    assert min(d["published_date"] for d in usable) == t["coverage"]["from"]
    rows = [p for p in t["policies"] if p["task_status"] == "confirmed"]
    s = t["summary"]
    counts = s["followup_status_counts"]
    assert sum(counts.values()) == len(rows)
    assert counts["direct"] == s["followup_confirmed_count"]
    assert counts["none"] + counts["candidate"] == s["followup_unconfirmed_count"]
    idx = action_index(list(docs.values()), t["updated_at"])
    for p in rows:
        independent = [e for e in p["events"] if e.get("independently_verified")]
        assert independent == independent_events(p, idx, {d["url"] for d in p["related_followup_docs"] if d["explicit_citation"]})
        for e in independent:
            assert not e["completed"] and not e["explicit_citation"]
            assert e["evidence"] in docs[e["url"]]["full_text"]
            assert e["date"] == docs[e["url"]]["published_date"]
        expected = "direct" if p["direct_link"] else "action" if independent else "candidate" if any(not d.get("other_basis") for d in p["related_followup_docs"]) else "none"
        assert p["followup_status"] == expected
        assert p["unverified"] == (expected in ("candidate", "none"))
        for d in p["related_followup_docs"]:
            assert usable_body(docs[d["url"]].get("full_text"))
        if "내란 사건 수사" in p["title"]:
            assert not any("마약왕" in d["title"] for d in p["related_followup_docs"])
    assert s["independent_event_count"] == sum(len([e for e in p["events"] if e.get("independently_verified")]) for p in rows)


def test_direct_reviews_require_both_originals_and_group_same_event():
    from tracker_followups import DIRECT_REVIEWS, match_followups
    policies = {p["policy_id"]: p for p in data("public/data/tracker.json")["policies"]}
    docs = {d["url"]: d for d in data("data/raw/ministry_followup_docs.json")}
    paragraphs = {p["paragraph_id"]: p for p in data("data/processed/paragraphs.json")}
    for url, row in DIRECT_REVIEWS.items():
        task = policies[row["policy_id"]]
        source = [paragraphs[d["paragraph_id"]] for d in task["directives"]]
        doc = docs[url]
        def linked(article, speakers=source):
            return match_followups(task, [article], speakers, row["published_date"])["events"]
        assert linked(doc)[0]["evidence"] == row["evidence_context"]
        for key in ("evidence", "evidence_context"):
            assert not linked({**doc, "full_text": doc["full_text"].replace(row[key], "")})
        assert not linked(doc, [{**s, "speaker": "대변인"} for s in source])
        assert not linked({**doc, "published_date": row["speech_date"]})
        assert not linked(doc, [])
    concert = policies["DIR-576FB97C0B7FC5F7"]
    assert len([d for d in concert["related_followup_docs"] if d["explicit_citation"]]) == 2
    assert [(e["date"], e["stage"]) for e in concert["events"] if e["explicit_citation"]] == [("2026-11-04", "시행")]
    review = policies["DIR-92F1C700F49ED659"]
    assert any(e["stage"] == "부처 검토" and not e["completed"] for e in review["events"])
    assert all(e["stage"] != "시행" for e in review["events"])


def test_rejected_documents_are_auditable_and_not_published_as_candidates():
    policies = {p["policy_id"]: p for p in data("public/data/tracker.json")["policies"]}
    rejected = data("scripts/tracker_unrelated.json")
    assert len({(r["policy_id"], r["directive_hash"], r["url"]) for r in rejected}) == len(rejected)
    for r in rejected:
        p = policies[r["policy_id"]]
        assert r["reason"].strip() and r["directive_hash"] in {directive_hash(d) for d in p["directives"]}
        assert not any(d["url"] == r["url"] and not d["explicit_citation"] for d in p["related_followup_docs"])
