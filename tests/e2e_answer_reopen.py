"""Check local preview search, source restriction and answer links in a new browser context.

Usage: python tests/e2e_answer_reopen.py [http://127.0.0.1:4173/]
"""
import base64
import gzip
import json
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error, sync_playwright


QUESTION = "2025년 7월에 부동산에 대해 뭐라고 했어?"
FOLLOW_UP = "이전 발언과 달라진 점은?"


def only_local(route):
    url = urlsplit(route.request.url)
    if url.hostname in ("127.0.0.1", "localhost", "::1") or url.scheme in ("data", "blob"):
        route.continue_()
    else:
        route.abort()


def isolated_page(browser):
    ctx = browser.new_context(reduced_motion="reduce")
    ctx.route("**/*", only_local)
    # Don't modify or read the machine clipboard.
    ctx.add_init_script("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async (text) => {window.copiedForTest = text}
    }});""")
    page = ctx.new_page()
    page.set_default_timeout(90000)
    page.on("pageerror", lambda e: print(str(e)[:150], flush=True))
    return page


def copy_link(page, section, kind):
    page.evaluate("window.copiedForTest = null")
    section.get_by_role("button", name=kind, exact=True).click()
    page.wait_for_function("!!window.copiedForTest")
    return page.evaluate("window.copiedForTest")


def check(browser, url):
    page = isolated_page(browser)
    page.goto(url, wait_until="domcontentloaded")
    question = page.get_by_role("textbox", name="대통령의 공개 발언과 정책에 대해 질문하기")
    question.fill(QUESTION)
    question.press("Enter")
    print("Submitted July question", flush=True)
    prior = page.get_by_role("region", name=f"질문: {QUESTION}", exact=True)
    try:
        prior.get_by_role("button", name=FOLLOW_UP, exact=True).wait_for()
    except Error:
        print(page.locator("body").inner_text()[:1000], flush=True)
        raise
    assert "2025-07-01 ~ 2025-07-31" in prior.inner_text(), prior.inner_text()
    assert "2025년 7월 1일" in prior.inner_text(), prior.inner_text()
    print("Found July 1", flush=True)
    prior.get_by_role("button", name=FOLLOW_UP, exact=True).click()
    comparison = page.get_by_role("region", name=f"질문: {FOLLOW_UP}", exact=True)
    query_url = copy_link(page, comparison, "검색어 공유")
    assert "#ask?q=" in query_url
    saved = copy_link(page, comparison, "답변 공유")
    assert "#answer/1" in saved
    payload = saved.split("#answer/1")[1]
    raw = base64.urlsafe_b64decode(payload[2:] + "===")
    snapshot = json.loads(gzip.decompress(raw) if payload.startswith("z/") else raw)
    assert set(snapshot) == {"scope", "topic", "body", "sources", "question"}
    assert QUESTION not in str(snapshot)
    assert FOLLOW_UP == snapshot["question"]
    scope = snapshot["scope"]
    dates = [s["date"] for s in snapshot["sources"]]
    assert min(dates) == scope["first"] <= "2025-07-01"
    assert max(dates) == scope["latest"] <= scope["asOf"]
    assert scope["sources"] == "all"
    assert "최초 기록은" in comparison.inner_text()
    print("Checked first and last", scope, flush=True)
    page.get_by_role("checkbox", name="질문 검색에 공식 자료만 사용").check()
    comparison.get_by_role("button", name="다시 검색", exact=True).click()
    comparison.get_by_text(re.compile("공식 자료만 · 자료 기준일")).wait_for()
    comparison.get_by_role("button", name="출처 확인", exact=True).click()
    links = comparison.get_by_role("link").evaluate_all("links => links.map(a => a.href)")
    assert links and all("yna.co.kr" not in u for u in links), links
    assert "&source=official" in copy_link(page, comparison, "검색어 공유")
    print("Checked source filter", flush=True)
    page.context.close()

    # No localStorage or in-memory thread history is copied across contexts.
    page = isolated_page(browser)
    page.goto(saved, wait_until="domcontentloaded")
    for _ in range(2):
        article = page.get_by_role("article")
        article.get_by_text(re.compile("공유 당시 근거")).wait_for()
        text = article.inner_text()
        assert all(scope[k] in text for k in ("from", "to", "asOf"))
        assert snapshot["topic"] in text and QUESTION not in text
        assert snapshot["body"] in text
        assert article.get_by_role("link").evaluate_all("links => links.map(a => a.href)") == [
            s["url"] for s in snapshot["sources"]
        ]
        if _ == 0:
            page.reload(wait_until="domcontentloaded")
    page.context.close()
    print(f"PASS search, source filter, answer snapshot reopen+reload, {len(dates)} sources, {scope}")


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
