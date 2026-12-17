"""An uncached question must survive a slow tracker download and a failed first load."""
import re
import sys
import time
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright

from e2e_answer_reopen import isolated_page
from e2e_natural_search import ask, check_topic


def check(browser, url):
    question = "금리 얘기를 몇 번이나 했어?"
    for failure in (False, True):
        page = isolated_page(browser)
        page.set_viewport_size({"width": 390, "height": 844})
        requests = []

        def intercept(route):
            if urlsplit(route.request.url).netloc != urlsplit(url).netloc:
                route.abort()
                return
            requests.append(route.request.url)
            if len(requests) == 1:
                if failure:
                    route.abort()
                    return
                # Exceed the 10s query budget before the engine has built its index.
                time.sleep(11)
            route.continue_()

        try:
            page.context.route("**/data/tracker_lookup.json*", intercept)
            page.goto(url, wait_until="domcontentloaded")
            if failure:
                box = page.get_by_role("textbox").first
                box.fill(question)
                box.press("Enter")
                expect(page.get_by_text("발언 자료 초기화에 실패했습니다.", exact=False)).to_be_visible(timeout=45000)
                page.get_by_role("button", name="다시 시도", exact=True).click()
                expect(page.locator('[data-answer-progress="done"]').last).to_be_visible(timeout=60000)
                assert len(requests) == 2
                print("PASS failed initialization and retry", flush=True)
            else:
                answer = ask(page, question)
                assert len(requests) == 1
                check_topic(answer, "금리")
                assert re.search(r"관련 발언은 [\d,]+건", answer["body"])
                for query in ("그 얘기 처음 한 게 언제야?", "제일 최근은?"):
                    follow = ask(page, query)
                    check_topic(follow, "금리")
                    assert follow["sources"]
                assert len(requests) == 1
                print("PASS delayed tracker load, count and follow-ups with one worker", flush=True)
        finally:
            page.context.close()


if __name__ == "__main__":
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/"
    assert urlsplit(base).hostname in ("localhost", "127.0.0.1", "::1")
    with sync_playwright() as pw:
        for channel in (None, "msedge", "chrome"):
            try:
                instance = pw.chromium.launch(channel=channel, headless=True)
                break
            except Error:
                if channel == "chrome":
                    raise
        try:
            check(instance, base)
        finally:
            instance.close()
