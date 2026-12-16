"""Regression tests against collected documents and a dated, quoted new follow-up."""
import json
from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from tracker_followups import (  # noqa: E402
    HOUSING, PLAN, POINTS, POINTS_MOU, POINTS_PLAN, POINTS_SPEECH, SITE, TAX, VISIT,
    REVIEW_MEETINGS, REVIEW_ORDER, REVIEW_RECAP, find_matching_followups, match_followups,
)


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def articles():
    return {d["url"]: d for d in read("data/raw/ministry_followup_docs.json")
            if d["url"] in {POINTS_PLAN, POINTS_MOU, TAX, PLAN, VISIT}}


@pytest.fixture(scope="module")
def speech():
    return next(p for p in read("data/processed/paragraphs.json")
                if p["url"] == POINTS_SPEECH and "포인트의 활용" in p["text"])


def task_for(p, policy_id=POINTS):
    return {"policy_id": policy_id, "task_status": "confirmed", "first_directive_date": p["speech_date"],
            "keywords": ["카드포인트", "지역화폐", "상품권"], "directives": [
                {**p, "date": p["speech_date"], "status": "confirmed"}]}


def test_newly_collected_announcement_then_agreement_not_service_launch(articles, speech):
    plan, mou = articles[POINTS_PLAN], articles[POINTS_MOU]
    task = task_for(speech)
    initial = match_followups(task, [plan], [speech], "2026-11-13")
    assert [e["stage"] for e in initial["events"]] == ["부처 검토", "정책 발표"]
    assert initial == match_followups(task, [plan, mou], [speech], "2026-11-13")
    after = match_followups(task, [mou, plan], [speech], "2026-11-30")
    assert after["checked_at"] == "2026-11-30"
    assert after["events"][:-1] == initial["events"]
    assert after["events"][-1]["stage"] == "업무협약"
    assert [e["completed"] for e in after["events"]] == [True, False, False]
    assert all(e["evidence"] in articles[e["url"]]["full_text"] for e in after["events"])
    assert len(after["documents"]) == 2
    for d in after["documents"]:
        assert d["explicit_citation"] and d["speech_excerpt"] == speech["text"]
        assert "6월 30일" in d["evidence"] and d["evidence"] in articles[d["url"]]["full_text"]


def test_revoke_link_if_context_speaker_or_assignment_changed(articles, speech):
    plan = articles[POINTS_PLAN]
    changed = {**plan, "full_text": plan["full_text"].replace("각종 포인트를", "교통비를")}
    task = task_for(speech)
    for document, original, policy in [
        (changed, speech, task), (plan, {**speech, "speaker": "비서실장"}, task),
        (plan, speech, {**task, "directives": []}), (plan, speech, {**task, "task_status": "candidate"}),
    ]:
        result = match_followups(policy, [document], [original], "2026-12-15")
        assert not result["events"]
        assert not any(d["explicit_citation"] for d in result["documents"])
    for status in ("candidate", "archived"):
        assert find_matching_followups([plan], {**task, "task_status": status}, [speech]) == []
    [other] = find_matching_followups([articles[POINTS_MOU]], {**task, "policy_id": HOUSING}, [speech])
    assert not other["explicit_citation"] and "직접 연결 미확인" in other["match_status"]


def test_two_meetings_require_three_matching_official_records():
    action = next(d for d in read("data/raw/ministry_followup_docs.json") if d["url"] == REVIEW_MEETINGS)
    originals = {p["url"]: p for p in read("data/processed/paragraphs.json")
                 if p["url"] in (REVIEW_ORDER, REVIEW_RECAP) and "전쟁을 선포" in p["text"]}
    order, recap = originals[REVIEW_ORDER], originals[REVIEW_RECAP]
    task = {**task_for(order, "generated-id"), "keywords": ["강력범죄"]}
    result = match_followups(task, [action], [order, recap], "2026-10-23")
    assert [e["date"] for e in result["events"]] == ["2026-10-15", "2026-10-19"]
    assert all(e["stage"] == "부처 검토" and not e["completed"] for e in result["events"])
    [row] = find_matching_followups([action], task, [order, recap])
    assert result["documents"] == [row] and row["explicit_citation"]
    assert row["speech_url"] == REVIEW_ORDER and row["corroboration_url"] == REVIEW_RECAP
    assert row["evidence_context"] in action["full_text"] and row["evidence"] in action["full_text"]
    for doc, speeches, as_of in (
        (action, [order], "2026-10-23"),
        (action, [order, recap], "2026-10-22"),
        (action, [order, {**recap, "speech_date": "2026-10-24"}], "2026-10-25"),
        ({**action, "published_date": "2026-10-22"}, [order, recap], "2026-10-25"),
        ({**action, "full_text": action["full_text"].replace("관계부처에 지시", "다른 기관에 지시")}, [order, recap], "2026-10-25"),
        ({**action, "full_text": action["full_text"].replace("10월 19일", "10월 20일")}, [order, recap], "2026-10-25"),
    ):
        reviewed = match_followups(task, [doc], speeches, as_of)
        assert not reviewed["events"] and not any(r["explicit_citation"] for r in reviewed["documents"])


def test_housing_facts_are_scoped_and_not_direct_links(articles):
    site = next(b for b in read("data/raw/president_briefings.json") if b["url"] == SITE)
    docs = [articles[k] for k in (TAX, PLAN, VISIT)]
    task = {"policy_id": HOUSING, "first_directive_date": "2026-11-25", "keywords": ["공적주택"]}
    result = match_followups(task, docs, [], "2026-12-15", [site])
    tax = next(d for d in result["documents"] if d["url"] == TAX)
    assert "8월 3일" in tax["other_basis"] and "세제개편안" in tax["other_basis"]
    assert not tax["explicit_citation"]
    events = result["events"]
    assert [e["stage"] for e in events] == ["공급 목표 발표", "발주 계획", "준공·입주 사례", "현장 방문"]
    assert all(not e["completed"] and not e["explicit_citation"] for e in events)
    assert all(e["evidence"] in (site if e["url"] == SITE else articles[e["url"]])["full_text"] for e in events)
    assert "24만호" in events[0]["evidence"] and "50만 호" in events[1]["evidence"]
    assert "72세대" in events[2]["evidence"] and "개별" in events[2]["scope"]
    assert not match_followups(task, [articles[TAX]], [], "2026-12-15", [])["events"]


def test_new_direct_link_needs_explicit_date_attributed_quote_and_action(speech):
    quote = "도서지역 통학버스 노선을 추가 개통하라"
    p = {**speech, "text": quote, "speech_date": "2026-06-01"}
    task = {**task_for(p, "new"), "keywords": ["통학버스"]}
    doc = {"title": "통학버스 노선 개통", "published_date": "2026-06-10",
           "url": "https://www.korea.kr/news/policyNewsView.do?newsId=900000000",
           "full_text": f"이번 조치는 6월 1일 대통령이 “{quote}”고 지시한 데 따른 후속 조치다.\n"
                        "정부는 6월 9일 도서지역 통학버스 노선을 추가 개통했다."}
    result = match_followups(task, [doc], [p], "2026-06-10")
    assert result["documents"][0]["explicit_citation"]
    [event] = result["events"]
    assert (event["stage"], event["date"], event["completed"]) == ("시행", "2026-06-09", True)
    followups = [{**doc, "url": doc["url"] + str(i)} for i in range(6)]
    related = [{**doc, "url": doc["url"] + "7" + str(i), "full_text": "통학버스 지역 현황"} for i in range(8)]
    rows = match_followups(task, followups + related, [p], "2026-06-10")["documents"]
    assert sum(d["explicit_citation"] for d in rows) == len(followups)
    assert sum(not d["explicit_citation"] for d in rows) == 4
    for original, replacement in (("6월 1일", "6월 2일"), ("통학버스", "농어촌버스"), ("지시한 데 따른", "강조한")):
        altered = {**doc, "full_text": doc["full_text"].replace(original, replacement)}
        result = match_followups(task, [altered], [p], "2026-06-10")
        assert not result["events"] and not result["documents"][0]["explicit_citation"]


def test_new_event_requires_identifiable_subject_and_action_date(speech):
    quote = "전세사기 대책을 조속히 시행하라"
    p = {**speech, "text": quote, "speech_date": "2026-03-02"}
    task = {**task_for(p, "new"), "keywords": ["전세사기"]}
    link = f"이번 조치는 3월 2일 대통령이 “{quote}”고 지시한 데 따른 후속 조치다."
    doc = {"title": "전세사기 후속 대책", "published_date": "2026-03-07",
           "url": "https://www.korea.kr/news/policyNewsView.do?newsId=900000001"}
    for line in (
        "3월 5일 산불 대책을 시행했다.",
        "3월 5일 전세사기 대책 검토를 시작했다.",
        "전세사기 대책을 시행했다.",
        "이날 전세사기 대책을 시행했다.",
        "지난 5일 전세사기 대책을 시행했다.",
        "3월 32일 전세사기 대책을 시행했다.",
        "3월 8일 전세사기 대책을 시행했다.",
    ):
        result = match_followups(task, [{**doc, "full_text": link + "\n" + line}], [p], doc["published_date"])
        assert result["documents"][0]["explicit_citation"]
        assert not result["events"], line
    action = "정부는 3월 5일 전세사기의 예방 대책을 시행에 옮겼다."
    result = match_followups(task, [{**doc, "full_text": link + "\n" + action}], [p], doc["published_date"])
    [event] = result["events"]
    assert event["stage"] == "시행" and event["completed"] and event["date"] == "2026-03-05"
