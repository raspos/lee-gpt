"""Check reviewed directive/action pairs against the stored originals and public tracker."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_analytics_and_tracker import find_matching_followups, reviewed_link  # noqa: E402

HOUSING = "TRK-2025-001"
POINTS = "TRK-2025-006"
NEWS = "https://www.korea.kr/news/policyNewsView.do?newsId="
TAX_URL = NEWS + "148972735"
POINTS_URL = NEWS + "148976775"
BRIEFING_URL = "https://www.president.go.kr/briefings/GEnsQ1U9"
HOUSING_BRIEFING = "https://www.president.go.kr/briefings/SexC8dhP"


def test_followup_after_last_speech_advances_only_the_tracker(monkeypatch):
    import build_analytics_and_tracker as build

    monkeypatch.setattr(build, "REFERENCE_TODAY", "2026-12-20")
    monkeypatch.setattr(build, "today_kst", lambda: "2026-12-22")
    monkeypatch.setattr(build, "load_attribution", lambda root: {})
    monkeypatch.setattr(build, "make_tracker", lambda docs, paras, rows, day, attribution: day)
    rows = [{"url": NEWS + "156794702", "published_date": "2026-12-21"},
            {"url": NEWS + "1", "published_date": "2026-12-25"},
            {"url": NEWS + "2", "published_date": "2026-12-00"},
            {"url": "", "published_date": "2026-12-22"}]
    assert build.build_policy_tracker([], [], rows) == "2026-12-21"
    assert build.build_policy_tracker([], [], rows[1:]) == "2026-12-20"
    assert build.REFERENCE_TODAY == "2026-12-20"


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def tracker():
    return read("public/data/tracker.json")


@pytest.fixture(scope="module")
def policies(tracker):
    return {p["policy_id"]: p for p in tracker["policies"]}


@pytest.fixture(scope="module")
def actions():
    return {d["url"]: d for d in read("data/raw/ministry_followup_docs.json")}


@pytest.fixture(scope="module")
def briefings():
    return {d["url"]: d for d in read("data/raw/president_briefings.json")}


@pytest.fixture(scope="module")
def paragraphs():
    return {p["paragraph_id"]: p for p in read("data/processed/paragraphs.json")}


@pytest.fixture(scope="module")
def directive(paragraphs):
    return next(p for p in paragraphs.values() if p["url"] == BRIEFING_URL and "포인트의 활용" in p["text"])


@pytest.mark.parametrize("side,field,value", [
    ("speech", "url", "https://www.president.go.kr/briefings/DUDbJ2gY"),
    ("speech", "speech_date", "2026-07-01"),
    ("speech", "speaker", "임광현 비서실장"),
    ("speech", "is_directive", False),
    ("speech", "text", "포인트를 언급했다."),
    ("speech", "text", lambda s: "이전 지시가 아닙니다. " + s),
    ("action", "url", TAX_URL),
    ("action", "published_date", "2026-06-29"),
    ("action", "published_date", "2026-12-01"),
    ("action", "full_text", ""),
    # Preserve the identifying keywords while changing the reviewed sentence.
    ("action", "full_text", lambda s: s.replace("이번 사업은 지난 6월 30일", "다른 사업은 지난 6월 30일")),
])
def test_changed_evidence_never_confirms(policies, actions, directive, side, field, value):
    speech = dict(directive)
    action = dict(actions[POINTS_URL])
    assert reviewed_link(POINTS, action, [speech])["speech_paragraph_id"] == speech["paragraph_id"]
    changed = speech if side == "speech" else action
    original = changed[field]
    changed[field] = value(original) if callable(value) else value
    assert original != changed[field]
    assert not reviewed_link(POINTS, action, [speech])
    rows = find_matching_followups([action], policies[POINTS], [speech])
    assert not any(r["explicit_citation"] or "evidence" in r for r in rows)


def test_same_keywords_do_not_confirm_a_different_policy_or_missing_speech(actions, directive, policies):
    action = actions[POINTS_URL]
    assert not reviewed_link(POINTS, action, [])
    unrelated = {**policies[POINTS], "policy_id": HOUSING}
    [row] = find_matching_followups([action], unrelated, [directive])
    assert not row["explicit_citation"]
    assert "직접 연결 미확인" in row["match_status"]
    # A keyword-rich, newer article cannot displace a verified pair at the result limit.
    newer = {**action, "url": TAX_URL, "published_date": "2026-12-01",
             "title": " ".join(policies[POINTS]["keywords"])}
    [best] = find_matching_followups([action, newer], policies[POINTS], [directive], limit=1)
    assert best["url"] == POINTS_URL and best["explicit_citation"]


def test_tax_change_cites_august_tax_plan_and_never_counts_as_housing(actions, policies):
    tax = actions[TAX_URL]
    policy = policies[HOUSING]
    [row] = find_matching_followups([tax], policy, [])
    assert row in policy["related_followup_docs"]
    assert not row["explicit_citation"] and "speech_id" not in row
    assert row["other_basis"] in tax["full_text"]
    assert "8월 3일" in row["other_basis"] and "세제개편안의 후속 조치" in row["other_basis"]
    assert not reviewed_link(HOUSING, {**tax, "full_text": ""}, [])


def test_housing_goals_plans_and_individual_cases_are_separate(actions, briefings, policies):
    policy = policies[HOUSING]
    stages = {s["stage"]: s for s in policy["stages"]}
    assert policy["verification_level"] == "plan_only"
    assert policy["days_to_policy_announcement"] is None
    assert "전국 실적과 목표 달성률은 집계 자료 미확인" in policy["verification_reason"]
    for name in ("예산 반영", "발주 실적", "착공 실적"):
        assert stages[name]["status"] == "pending" and not stages[name]["date"]
    for name, fragments, url in (
        ("공급 목표 발표", ("연평균", "24만 호"), NEWS + "148972316"),
        ("발주 계획", ("건설형", "50만 호", "발주 계획"), HOUSING_BRIEFING),
        ("준공·입주 사례", ("은평구", "72세대", "준공"), HOUSING_BRIEFING),
        ("현장 방문", ("은평구", "방문"), NEWS + "148976503"),
    ):
        stage = stages[name]
        assert stage["status"] == "completed"
        assert all(fragment in stage["detail"] for fragment in fragments)
        assert stage["source_url"] == url
        original = briefings[url] if url == HOUSING_BRIEFING else actions[url]
        assert stage["date"] == original["speech_date" if url == HOUSING_BRIEFING else "published_date"]
        assert all(fragment.replace(" ", "") in original["full_text"].replace(" ", "") for fragment in fragments)


def test_every_public_confirmation_has_both_originals_and_summary_reconciles(
    tracker, policies, actions, paragraphs, briefings,
):
    confirmed, related = [], []
    for policy_id, policy in policies.items():
        rows = policy["related_followup_docs"]
        verified_actions = {e["url"] for e in policy["events"] if e.get("independently_verified")}
        assert rows == [d for d in find_matching_followups(list(actions.values()), policy, paragraphs.values())
                        if d["url"] not in verified_actions]
        expected_ids = set()
        for row in rows:
            if not row["explicit_citation"]:
                assert "확정 연결" not in row["match_status"] and "evidence" not in row
                if not row.get("other_basis"):
                    related.append(row)
                continue
            action = actions[row["url"]]
            speech = paragraphs[row["speech_paragraph_id"]]
            assert row["evidence"] and row["evidence"] in action["full_text"]
            assert row["speech_excerpt"] == speech["text"]
            assert row["speech_url"] == speech["url"]
            assert row["speech_id"] == speech["doc_id"]
            assert speech["speaker"] == "이재명 대통령" and speech["is_directive"]
            assert speech["speech_date"] <= row["published_date"] == action["published_date"]
            source = briefings[row["speech_url"]]
            assert row["speech_excerpt"] in source["paragraphs"]
            assert speech["speech_date"] == source["speech_date"]
            expected_ids.add(speech["doc_id"])
            confirmed.append((policy_id, row["url"], row["speech_url"]))
        assert sorted(expected_ids) == policy["confirmed_speech_ids"]
    assert (POINTS, POINTS_URL, BRIEFING_URL) in confirmed
    summary = tracker["summary"]
    assert summary["verified_official_links_count"] == len(confirmed)
    assert summary["candidate_links_count"] == len(related)
    confirmed_policies = {policy_id for policy_id, _, _ in confirmed}
    assert summary["followup_confirmed_count"] == len(confirmed_policies)
    assert summary["followup_unconfirmed_count"] == sum(
        p["task_status"] == "confirmed" and p["policy_id"] not in confirmed_policies
        and not any(e.get("independently_verified") for e in p["events"]) for p in policies.values())
