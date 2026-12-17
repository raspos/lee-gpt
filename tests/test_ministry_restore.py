"""Preserve article identity across repeated collection and recover missing bodies only."""
from pathlib import Path
import sys
from bs4 import BeautifulSoup
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_policy_and_stats as c

NOTICE = "“이 자료는 기후에너지환경부의 보도자료를 전재하여 제공함을 알려드립니다.”"
ROW = dict(doc_type="press_release", news_id="10", url="https://www.korea.kr/briefing/pressReleaseView.do?newsId=10",
           title="전력 수급 점검", published_date="2026-12-03", doc_id="koreakr_press_release_10",
           ministry="환경부", full_text=NOTICE)
PREFIX = "https://www.korea.kr/common/download.do?fileId="
RELEASE = dict(ROW, page_text=NOTICE, full_text="전력 수급 점검 공식 발표 본문" * 30, attachment_url=PREFIX + "10&tblKey=GMN")


def page(*names):
    return BeautifulSoup("".join(f'<a href="/common/download.do?fileId={i}&amp;tblKey=GMN">{name}</a>'
                                 for i, name in enumerate(names, 1)), "html.parser")


def test_publisher_from_notice_only():
    assert c.credit_publisher(ROW)["ministry"] == "기후에너지환경부"
    assert c.credit_publisher(RELEASE)["ministry"] == "기후에너지환경부"
    assert c.press_publisher(NOTICE.replace("기후에너지환경부", "개인정보보호위원회")) == "개인정보보호위원회"
    assert not c.press_publisher("새 정책 발표\n" + NOTICE)
    assert c.credit_publisher(dict(ROW, doc_type="policy_news"))["ministry"] == "환경부"


def test_format_preference_never_concatenates_supplements(monkeypatch):
    soup = page("보도자료.hwp", "보도자료.pdf", "보도자료.hwpx", "[별첨1] 보도자료.hwpx", "시상식 사진.jpg")
    seen = []
    def read(url, ref, ext):
        seen.append(ext)
        return "본문" * 55 if ext == ".hwp" else ""
    monkeypatch.setattr(c, "_read_attachment", read)
    assert c._press_attachment(soup, ROW["url"]) == ("본문" * 55, PREFIX+"1&tblKey=GMN")
    assert seen == [".hwpx", ".hwp"]
    assert not c.press_files(page("1.hwpx", "2.hwpx"))
    assert not c.press_files(page("별첨.pdf", "붙임.hwp", "모두발언.hwpx"))
    assert c.press_files(page("발표.pdf")) == [(PREFIX+"1&tblKey=GMN", ".pdf")]


@pytest.mark.parametrize("change", [
    {"title": "다른 내용"}, {"published_date": "2026-12-04"}, {"url": "다른 주소"},
    {"news_id": "9"}, {"attachment_url": ""}, {"page_text": NOTICE.replace("기후에너지환경부", "교육부")},
    {"full_text": NOTICE},
])
def test_reject_fallback_or_changed_identity(change):
    assert c.merge_press_results([ROW], [dict(RELEASE, **change)]) == [c.credit_publisher(ROW)]


def test_idempotent_recovery_makes_progress_and_never_downgrades():
    rows = [dict(ROW, news_id=str(i), doc_id=f"koreakr_press_release_{i}") for i in range(10,15)]
    saved = c.merge_press_results(rows, [RELEASE, RELEASE])
    assert len(saved) == len(rows) and c.merge_press_results(saved, [ROW, RELEASE]) == saved
    assert sum(d["full_text"] != NOTICE for d in saved) == 1
    batches = [c.retry_batch(saved, f"2026-12-0{i}", 2) for i in (1, 2)]
    assert {d["news_id"] for sub in batches for d in sub} == {"11", "12", "13", "14"}
    assert len(c.retry_batch(saved, "2026-12-01", 40)) == 4
    assert c.retry_batch([], "2026-12-01", 2) == []


def test_shared_subject_and_bad_attachment():
    assert c.same_subject("학교 밖 청소년의 일하는 권리, 노동교육으로 지킨다", "학교 밖 청소년을 위한 노동교육입니다.")
    assert not c.same_subject("금융·자살예방 서비스 간 연계강화를 위한 업무 협약",
                              "내년 수능 모의평가에 AI 인식 차단 워터마크 시험지 시범 적용")
    assert not c.same_subject("보도자료", "보도자료 배포 2026년 12월 14일")
    unrelated = dict(RELEASE, full_text="민원서류 수수료 면제 안내" * 30)
    assert c.merge_press_results([ROW], [unrelated]) == [c.credit_publisher(ROW)]


def test_legacy_date_repair_requires_independent_publication_stamp():
    old = dict(ROW, published_date="2026-12-02")
    repaired = dict(RELEASE, original_published_date=old["published_date"],
                    published_date="2026-12-29", verified_publication_date="2026-12-29")
    assert c.merge_press_results([old], [repaired]) == [c.credit_publisher(repaired)]
    for changed in (dict(verified_publication_date=""), dict(original_published_date="2026-12-01"),
                    dict(published_date="2026-12-19", verified_publication_date="2026-12-19")):
        assert c.merge_press_results([old], [{**repaired, **changed}]) == [c.credit_publisher(old)]
    assert not c.legacy_date_match("2026-09-03", "2026-09-31")


def test_organization_credit_requires_article_date_and_organization_author():
    html = """<script type="application/ld+json">
    {"author":{"@type":"Organization","name":"산업통상부"},
    "publisher":{"@type":"Organization","name":"대한민국 정책브리핑"},
    "datePublished":"2026-12-16T15:01:00+09:00"}</script>"""
    assert c.policy_news_author(html, "2026-12-16") == "산업통상부"
    assert not c.policy_news_author(html, "2026-12-15")
    assert not c.policy_news_author(html.replace("Organization", "Person"), "2026-12-16")
    assert not c.policy_news_author(html.replace("산업통상부", ""), "2026-12-16")


def test_only_unambiguous_main_file_in_joint_release():
    soup = page("학교 밖 청소년 노동교육 보도자료.hwpx", "다른 지역 주택공급 대책 보도자료.hwpx")
    assert c.press_files(soup, "학교 밖 청소년 노동교육 지원") == [(PREFIX+"1&tblKey=GMN", ".hwpx")]
    assert not c.press_files(soup, "다른 정책 설명회")
