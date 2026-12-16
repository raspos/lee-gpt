"""Local-only regression for answer motion. Run against docs with a local static server."""
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e_answer_reopen import QUESTION, isolated_page


def check(browser, url):
    for width, reduced in ((390, False), (1280, False), (390, True)):
        page = isolated_page(browser)
        page.set_viewport_size({"width": width, "height": 844})
        page.emulate_media(reduced_motion="reduce" if reduced else "no-preference")
        page.goto(url, wait_until="domcontentloaded")
        field = page.get_by_role("textbox", name="대통령의 공개 발언과 정책에 대해 질문하기")
        field.fill(QUESTION)
        page.evaluate("""() => {
          window.parts = [];
          new MutationObserver(() => {
            const el = document.querySelector('[data-answer-progress="streaming"] .lee-answer');
            const s = el?.textContent || '';
            if (s && window.parts.at(-1) !== s) window.parts.push(s);
          }).observe(document.body, {childList:true, subtree:true, characterData:true});
        }""")
        field.press("Enter")
        section = page.get_by_role("region", name="질문: " + QUESTION, exact=True)
        if not reduced:
            page.wait_for_function("window.parts.length >= 3")
            section.get_by_role("button", name="전체 답변 바로 보기").click()
        section.get_by_role("button", name="답변 복사").wait_for()
        final = section.locator(".lee-answer").text_content()
        assert final and "2025년 7월 1일" in final
        parts = page.evaluate("window.parts")
        if reduced:
            assert not parts
        else:
            assert len(parts) >= 3 and all(final.startswith(s) for s in parts)
            expect(section.locator('[data-answer-progress="done"]')).to_be_visible()
        print("PASS", width, reduced, len(parts), flush=True)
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
