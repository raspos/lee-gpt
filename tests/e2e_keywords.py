"""Check keyword results from the home, topic and conversation inputs on a local build."""
import sys

from playwright.sync_api import Error, expect, sync_playwright

from e2e_answer_reopen import isolated_page


TERMS = ("금리", "야당", "수능")


def submit(field, term):
    field.fill(term)
    field.press("Enter")


def check_results(page, term):
    topic = page.locator(".topic-reader")
    expect(topic.locator("h1")).to_have_text(term, timeout=60000)
    quotes = topic.locator("[data-timeline-date] .tr-source p")
    expect(quotes.first).to_be_visible()
    rows = quotes.all_inner_texts()
    total = topic.locator(".tr-totals button").first.inner_text()
    assert total == f"발언 {len(rows):,}건", (term, total, len(rows))
    assert all(term in text for text in rows), (term, rows[:2])
    rect = quotes.first.bounding_box()
    assert rect and 0 <= rect["y"] < page.viewport_size["height"], (term, rect)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    print(term, total, "first visible quote at", round(rect["y"]), flush=True)


def check(browser, base):
    page = isolated_page(browser)
    page.set_viewport_size({"width": 390, "height": 844})
    for i, term in enumerate(TERMS):
        page.goto(base, wait_until="domcontentloaded")
        page.reload(wait_until="domcontentloaded")
        submit(page.get_by_role("textbox").first, term)
        check_results(page, term)
        next_term = TERMS[(i + 1) % len(TERMS)]
        submit(page.locator(".topic-reader textarea"), next_term)
        check_results(page, next_term)
    page.reload(wait_until="domcontentloaded")
    check_results(page, TERMS[0])
    page.context.close()

    # A basic question and its follow-ups use the chat engine, independent of topic reports.
    page = isolated_page(browser)
    page.goto(base, wait_until="domcontentloaded")
    page.get_by_role("checkbox", name="질문 검색에 공식 자료만 사용").check()
    for term in TERMS:
        submit(page.get_by_role("textbox").first, term)
        turn = page.get_by_role("region", name=f"질문: {term}", exact=True)
        turn.get_by_role("button", name="검색어 공유", exact=True).wait_for()
        expect(turn).to_contain_text("공식 자료만")
        evidence = turn.locator('[data-answer-progress="done"] .lee-answer .lee-fade-in p.my-1')
        expect(evidence.first).to_be_visible()
        excerpts = evidence.all_inner_texts()
        assert excerpts and all(term in text for text in excerpts), (term, excerpts)
        print("PASS official sources chat", term, flush=True)
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(headless=True)
        except Error:
            browser = playwright.chromium.launch(headless=True, channel="msedge")
        try:
            check(browser, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/")
        finally:
            browser.close()
