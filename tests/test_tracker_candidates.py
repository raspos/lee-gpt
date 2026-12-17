"""Ordinary related documents require a task-specific subject and a publication date."""
import json
from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from tracker_followups import match_followups  # noqa: E402


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def corpus():
    return read("data/raw/ministry_followup_docs.json")


def task(title, keywords, first="2026-01-01", ministries=()):
    return {"title": title, "keywords": keywords, "policy_id": "review",
            "first_directive_date": first, "ministries": list(ministries)}


def article(title, body, day="2026-01-02"):
    return {"title": title, "published_date": day, "full_text": body,
            "url": "https://www.korea.kr/news/policyNewsView.do?newsId=900000000"}


def related(t, docs, as_of="2026-12-16"):
    result = match_followups(t, docs, [], as_of, docs=[])
    assert not result["events"]
    assert not any(d["explicit_citation"] for d in result["documents"])
    return result["documents"]


def test_generic_investigation_terms_do_not_link_drug_news_to_insurrection(corpus):
    order = task("합동 특별수사본부의 내란 사건 수사·단죄", ["경찰", "범죄", "수사"], "2026-12-04")
    stories = [d for d in corpus if "마약왕" in d["title"] or "마약범죄" in d["title"]]
    assert any("마약왕" in d["title"] for d in stories)
    assert not related(order, stories)


def test_tourism_promotion_is_not_a_followup_to_government_communications(corpus):
    docs = [d for d in corpus if "관광" in d["title"]]
    assert docs
    for title in ["정부 홍보 방식 세 가지 개선책 추진", "SNS를 활용한 K-브랜드 홍보 방안 별도 보고"]:
        assert not related(task(title, ["체육", "문화", "관광"], "2026-10-20"), docs)


def test_subject_recovered_from_task_when_tags_only_describe_ministry(corpus):
    order = task("민생회복 소비쿠폰 지급 과정의 혼선 방지", ["안전", "행정", "회복", "소비"], "2025-07-01")
    rows = related(order, corpus)
    assert rows and all("소비쿠폰" in d["title"].replace(" ", "") for d in rows)
    assert related(order, list(reversed(corpus))) == rows


@pytest.mark.parametrize("day,accepted", [
    ("2026-02-29", False), ("2025-12-31", False), ("2026-01-01", True),
    ("2026-01-02", True), ("2026-01-03", False), ("", False),
])
def test_candidate_dates_are_real_and_between_order_and_review(day, accepted):
    order = task("통학버스 노선 확대", ["통학버스", "노선"])
    doc = article("통학버스 노선 확대", "도서 지역 통학버스 노선을 확대했다.", day)
    assert bool(related(order, [doc], "2026-01-02")) is accepted
    assert not related({**order, "first_directive_date": "2025-13-01"}, [doc])


def test_ministry_names_nested_terms_and_scattered_mentions_are_insufficient():
    agency = task("행정안전부 홍보 개선", ["행정안전부", "행정", "안전"], ministries=["행정안전부"])
    assert not related(agency, [article("행정안전부 장관 취임", "행정안전부 장관은 오늘 취임했다.")])
    housing = task("공공임대·영구임대 정책 용어 재정립 검토", ["공공임대", "임대"])
    assert not related(housing, [article("공공임대 농지 확대", "공공임대 농지가 늘어났다.")])
    order = task("공적주택 공급", ["주택", "공적주택", "공급"])
    assert not related(order, [article("부처별 회의", "공적주택은 검토 중이다.\n휴일에는 생수를 공급했다.")])


def test_no_promotional_or_empty_reprint_articles():
    order = task("통학버스 노선 확대", ["통학버스", "노선"])
    assert not related(order, [
        article("통학버스 노선 아이디어 공모전", "통학버스 노선 아이디어를 모집한다."),
        article("통학버스 노선 확대", "이 자료는 교육부의 보도자료를 전재하여 제공함을 알려드립니다."),
    ])


def test_personal_information_forum_does_not_evidence_enforcement():
    order = task("개인정보 보호 제재 실효성 강화 대책 수립", ["개인정보"])
    assert not related(order, [article("개인정보 미래포럼", "개인정보 보호 제도 운영 방안을 논의했다.")])
