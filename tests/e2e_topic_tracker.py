"""Exercise the built home, topic drill-downs, linked articles and tracker."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e_answer_reopen import isolated_page


def check(browser, url):
    page = isolated_page(browser)
    expect.set_options(timeout=45000)
    page.goto(url)
    page.get_by_role("link", name="정책 이행 과정").click()
    expect(page.locator('[data-tracker-view="confirmed"]')).to_be_visible()
    page.goto(url + "#tracker/TRK-2025-001")
    page.get_by_text("공급 목표 발표", exact=True).first.wait_for()
    body = page.locator("body")
    for text in ["예산 반영", "발주 계획", "발주 실적", "착공 실적", "준공·입주 사례", "현장 방문",
                 "72세대", "8월 3일", "세제개편안의 후속 조치", "관련 자료 · 직접 연결 미확인"]:
        expect(body).to_contain_text(text)
    expect(body).not_to_contain_text("확정 연결 · 지시와 후속 조치 대조")
    expect(page.locator('a[href$="148972735"]')).to_have_count(1)
    page.goto(url + "#tracker/TRK-2025-006")
    links = page.get_by_role("link", name="대통령 지시 근거")
    expect(links.first).to_have_attribute("href", re.compile("GEnsQ1U9$"))
    linked = page.get_by_role("link", name="후속 조치 근거").evaluate_all("els => els.map(a => a.href)")
    assert all(any(link.endswith(id) for link in linked) for id in ["148975668", "148976775"]), linked
    expect(body).to_contain_text("포인트의 활용 방안을 검토하도록 대통령이 지시한 데 따른 후속 조치")
    print("PASS policy evidence, other basis and separate stages")

    report = json.loads((Path(__file__).resolve().parents[1] / "public/data/topic_analyses.json").read_text("utf-8"))
    timeline = report["topics"]["real-estate"]["timeline"]
    page.goto(url + "#/topic/real-estate")
    total = page.get_by_role("button", name=re.compile(r"^발언 [0-9,]+건$")).first
    expect(total).to_contain_text(f"{len(timeline):,}건")
    total.click()
    rows = page.locator("[data-timeline-date]")
    expect(rows).to_have_count(len(timeline))
    expect(body).to_contain_text("언급 빈도 변화")
    month = "2026-12"
    page.locator(f'[data-monthly-bar="{month}"]').click()
    december = [t for t in timeline if t["date"].startswith(month)]
    expect(rows).to_have_count(len(december))
    check = page.get_by_role("checkbox", name=re.compile("공식 자료만 보기")).first
    check.check()
    expect(total).to_contain_text(f"{sum(t['official'] for t in timeline):,}건")
    expect(rows).to_have_count(sum(t["official"] for t in december))
    check.uncheck()
    expect(rows).to_have_count(len(december))
    # Official posts and reports can coexist on a day. Test the actual source, not its sort order.
    day = page.locator('[data-timeline-date="2026-12-13"]')
    expect(day.filter(has_text="공식 SNS").first).to_be_visible()
    day.filter(has_text="언론 보도 인용").first.get_by_text("원문 보기").click()
    expect(body).to_contain_text("공식 발언록 미확보")
    expect(body).to_contain_text("연합뉴스 기사 2건은 동일 매체의 관련 보도")
    links = page.get_by_role("link", name=re.compile("언론 보도 인용 · 연합뉴스"))
    expect(links).to_have_count(2)
    articles = links.evaluate_all("els => els.map(a => a.href)")
    assert len(set(articles)) == 2 and all(urlsplit(a).hostname == "www.yna.co.kr" for a in articles)
    print("PASS topic total, December, official December, two articles",
          len(timeline), len(december), sum(t["official"] for t in december), articles)
    page.context.close()


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/"
    assert urlsplit(url).hostname in ("localhost", "127.0.0.1", "::1")
    with sync_playwright() as pw:
        for channel in (None, "msedge", "chrome"):
            try:
                instance = pw.chromium.launch(channel=channel, headless=True)
                break
            except Error:
                if channel == "chrome":
                    raise
        try:
            check(instance, url)
        finally:
            instance.close()
