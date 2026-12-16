"""Regression cases for review provenance and editorial dispositions."""
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from tracker_review import apply_reviews, fingerprint, load_reviews


def test_review_ids_and_public_counts():
    ledger = load_reviews()
    data = json.loads((ROOT / "public/data/tracker.json").read_text(encoding="utf-8"))
    rows, summary = data["policies"], data["summary"]
    reviews = [p["review"] for p in rows if "review" in p]
    assert len(reviews) == len({r["source"] for r in reviews}) == summary["reviewed_count"]
    assert Counter(r["outcome"] for r in reviews) == summary["review_outcomes"]
    ids = [key for p in rows for key in [p["policy_id"], *p["aliases"]]]
    assert len(ids) == len(set(ids))
    for p in rows:
        if "review" not in p:
            continue
        r = p["review"]
        assert ledger[r["source"]]["note"] == r["note"]
        if "link" in r:
            assert r["link"] in ids and r["link"] != p["policy_id"]
        if r["outcome"] != "confirmed":
            assert not p["events"] and not p["direct_link"] and not p["overdue"]
            assert p["task_status"] == r["outcome"]
        else:
            assert p["task_status"] in ("confirmed", "additional")
            for d in p["directives"]:
                assert d["action"] in d["text"]
                assert d["target"] in d["text"] or d["target"] in d.get("target_evidence", "")


def test_changed_evidence_reopens_candidate_and_renumbering_preserves_review():
    row = dict(url="https://www.president.go.kr/briefings/sample", date="2026-12-16", speaker="이재명 대통령",
               doc_id="doc", paragraph_id="p", text="후속 점검 결과를 보고하라고 주문했습니다.", action="")
    original = dict(policy_id="new", task_status="candidate", aliases=[], directives=[row])
    key = fingerprint(row)
    ledger = {key: dict(id="old", source=key, note="점검 결과 보고", outcome="confirmed",
                        action="점검 결과를 보고", target="관계 부처", context="관계 부처에 요청했습니다.", kind="보고 지시")}
    docs = [dict(doc_id="doc", full_text="관계 부처에 요청했습니다.")]
    for field, replacement in [("speaker", "다른 화자"), ("text", "지시가 아닙니다."), ("url", ""), ("date", "2026-12-15")]:
        task = deepcopy(original)
        task["directives"][0][field] = replacement
        assert not apply_reviews([task], docs, [], ledger)
        assert task["task_status"] == "candidate"
    assert not apply_reviews([original], [], [], ledger)
    original["directives"][0]["paragraph_id"] = "renumbered"
    assert apply_reviews([original], docs, [], ledger) == {"confirmed": 1}
    assert original["aliases"] == ["old"] and original["task_status"] == "confirmed"
