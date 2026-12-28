"""Exercise the real comparison and compare each list with the served evidence."""
from datetime import date, timedelta
import re
import sys
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import Error, expect, sync_playwright


def check(browser, url):
    origin = urlsplit(url)
    ctx = browser.new_context(reduced_motion="reduce", timezone_id="Asia/Seoul")
    calls = []
    errors = []

    def allow(route):
        req = route.request
        u = urlsplit(req.url)
        if "/api/ai" in req.url:
            calls.append(req.url)
        if u.scheme in ("blob", "data") or (u.netloc == origin.netloc and req.method == "GET"
                                            and "analytics" not in u.path):
            route.continue_()
        else:
            route.abort()

    ctx.route("**/*", allow)
    ctx.add_init_script("""Object.defineProperty(navigator, "clipboard", {value:{
        writeText:async text=>window.copiedForTest=text
    }})""")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)[:250]))
    page.set_default_timeout(90000)
    page.goto(url, wait_until="domcontentloaded")
    expect(page.get_by_role("link", name="단어 빈도와 맥락", exact=True)).to_be_visible()
    question = page.get_by_role("textbox", name="대통령의 공개 발언과 정책에 대해 질문하기")
    question.fill("최근 30일간 ‘권한’ 사용 빈도와 맥락")
    with page.expect_response(lambda r: "/data/signal_evidence.json" in r.url) as req:
        question.press("Enter")
    rows = req.value.json()
    expect(page.locator(".wu-summary h2")).to_contain_text("권한")
    today = date.fromisoformat(max(r["date"] for r in rows))
    start = today - timedelta(days=29)
    assert parse_qs(urlsplit(page.url).fragment.split("?")[1])["at"] == [start.isoformat()]

    def check_period(index, start, end, official=False):
        docs = [r for r in rows if r["quotable"] and start.isoformat() <= r["date"] <= end.isoformat()
                and (not official or r["official"])]
        noun = re.compile(r"(?<![집석복])권\s*한(?![다답])")
        hits = {r["id"]: r["quote"] for r in docs if noun.search(r["quote"])}
        uses = sum(len(noun.findall(q)) for q in hits.values())
        card = page.locator(".wu-period").nth(index)
        expect(card.locator("strong")).to_have_text(f"{uses:,}회")
        expect(card.locator(".wu-rate")).to_contain_text(f"{len(hits):,}건 / {len(docs):,}건")
        card.click()
        expect(page.locator(".wu-reading .wu-note b")).to_have_text(f"{len(hits):,}건 · {uses:,}회")
        while page.locator(".wu-more").count():
            page.locator(".wu-more").click()
        records = page.locator("li[data-remark]")
        expect(records).to_have_count(len(hits))
        rendered = records.evaluate_all("els=>els.map(e=>[e.dataset.remark,e.querySelector('blockquote').textContent])")
        assert dict(rendered) == hits
        assert records.locator("blockquote mark").count() == uses
        assert records.locator("a[href]").count() == len(hits)
        print(start, end, "official" if official else "all", len(docs), len(hits), uses, flush=True)

    check_period(0, start - timedelta(days=30), start - timedelta(days=1))
    check_period(1, start, today)
    page.get_by_label("출처", exact=True).select_option("official")
    check_period(1, start, today, True)
    page.locator(".wu-filters input").fill("2026-12-01")
    page.locator(".wu-filters select").first.select_option("7")
    check_period(0, date(2026, 11, 24), date(2026, 11, 30), True)
    check_period(1, date(2026, 12, 1), date(2026, 12, 7), True)
    page.locator(".wu-share").click()
    link = page.evaluate("window.copiedForTest")
    assert "source=official" in link and "at=2026-12-01" in link and "days=7" in link
    second = ctx.new_page()
    second.goto(link, wait_until="domcontentloaded")
    expect(second.locator(".wu-summary")).to_have_text(page.locator(".wu-summary").inner_text(), use_inner_text=True)
    expect(second.locator(".wu-filters select").last).to_have_value("official")
    second.close()
    page.locator(".wu-trend button").last.click()
    expect(page.locator(".wu-reading .wu-note")).to_contain_text(today.strftime("%Y.%m"))
    expand = page.get_by_role("button", name="앞뒤 문단 보기")
    if expand.count():
        expand.first.click()
        expect(page.locator(".wu-side").first).to_be_visible()
    for width in (320, 375, 1280):
        page.set_viewport_size({"width": width, "height": 850})
        assert page.locator(".wu").evaluate("""e=>e.scrollWidth<=e.clientWidth+1 &&
            [...e.querySelectorAll('.wu-period,.wu-filters,.wu-links')].every(x=>x.scrollWidth<=x.clientWidth+1)""")
    field = page.get_by_label("비교할 단어나 구절")
    field.fill("존재하지않는표현ABC123")
    field.press("Enter")
    expect(page.locator(".wu-empty")).to_be_visible()
    page.goto(url + "#/topic/real-estate", wait_until="domcontentloaded")
    expect(page.locator(".wu-preview")).to_contain_text("부동산")
    page.locator(".wu-preview").click()
    expect(page.locator(".wu-summary h2")).to_contain_text("부동산")
    if page.locator(".wu-pairs button").count():
        pair = page.locator(".wu-pairs button").first
        label = pair.locator("b").inner_text()
        pair.click()
        expect(page.locator(".wu-reading h2")).to_contain_text(label)
        for quote in page.locator(".wu-reading blockquote").all_text_contents():
            assert "부동산" in quote.replace(" ", "") and label in quote.replace(" ", "")
    assert not calls and not errors, (calls, errors)
    print("PASS word frequency, context, source scope, share, topic, mobile, no AI calls")
    ctx.close()


if __name__ == "__main__":
    expect.set_options(timeout=60000)
    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch(channel="msedge")
        except Error:
            browser = pw.chromium.launch()
        check(browser, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/")
        browser.close()
