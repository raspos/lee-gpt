"""Local, offline AI-mode regression. Only the preview's static files go over the wire."""
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e_answer_reopen import copy_link, isolated_page


QUESTION = "민생회복 소비쿠폰으로 좁히면?"
GOOD = "대통령은 민생회복 소비쿠폰을 언급했습니다."
BAD = "추경 집행에 들어간 정책으로 언급됐습니다."
MOCK = "https://offline-fixture.onrender.com/api/ai"


def check(browser, url):
    page = isolated_page(browser)
    page.set_viewport_size({"width": 360, "height": 800})
    expect.set_options(timeout=45000)
    calls, sources = [], []
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type"}

    def intercept(route):
        request = route.request
        target = urlsplit(request.url)
        local = target.netloc == urlsplit(url).netloc
        if local and target.path.endswith("/ai-config.json"):
            return route.fulfill(json={"endpoint": MOCK})
        if target.path.startswith("/api/ai"):
            if request.method == "OPTIONS":
                return route.fulfill(status=204, headers=cors)
            if target.path == "/api/ai/health":
                return route.fulfill(json={"enabled": True}, headers=cors)
            if request.method != "POST" or target.path != "/api/ai":
                return route.abort()
            body = request.post_data_json
            calls.append(body["task"])
            if body["task"] == "plan_v2":
                prior = body["previous"]["plan"]
                assert body["question"] == QUESTION and "재정" in prior["topic"]
                plan = {**prior, "operation": "search", "focus": "민생회복 소비쿠폰",
                        "goal": "meaning", "analysis": True, "sources": "direct",
                        "aliases": [], "subtopics": [], "evidenceTerms": []}
                return route.fulfill(json={"plan": plan}, headers=cors)
            if body["task"] != "analyze":
                return route.abort()
            # Choose the actual local evidence, never depend on fixed reference numbers.
            sources[:] = [e for e in body["evidence"]
                          if e["attribution"] in ("대통령 직접 발언", "대통령이 직접 쓴 SNS 본문")
                          and re.search(r"소비\s*쿠폰", e["excerpt"])
                          and not re.search(r"추경|추가경정|집행", e["excerpt"])][:3]
            assert len(sources) >= 2, [(e["n"], e["attribution"]) for e in body["evidence"]]
            ids = [e["n"] for e in sources]
            subject = f"[{ids[0]}]와 [{ids[1]}]은 금액을 다르게 제시했습니다."
            sections = [{"heading": "", "text": GOOD, "sources": ids},
                        {"heading": "집행", "text": BAD, "sources": ids[:2]},
                        {"heading": "금액", "text": subject, "sources": ids[:2]}]
            return route.fulfill(json={"sections": sections, "evidenceOrder": ids,
                                       "researchTerms": [], "followUps": []}, headers=cors)
        if local and request.method == "GET" and not target.path.startswith("/api/"):
            return route.continue_()
        route.abort()

    page.context.route("**/*", intercept)
    page.goto(url + "#/topic/fiscal-policy", wait_until="domcontentloaded")
    composer = page.locator("#topic-followup-section")
    ai = composer.locator('[data-search-mode="ai"]')
    ai.click()
    expect(ai).to_have_attribute("aria-pressed", "true")
    question = composer.get_by_role("textbox", name="대통령의 공개 발언과 정책에 대해 질문하기")
    question.fill(QUESTION)
    question.press("Enter")
    turn = composer.get_by_role("region", name=f"질문: {QUESTION}", exact=True)
    expect(turn.get_by_role("button", name="답변 복사")).to_be_visible()
    assert calls == ["plan_v2", "analyze"], calls
    answer = turn.locator(".lee-answer")
    for heading in ("핵심 답변", "실제 발언"):
        expect(answer.get_by_role("heading", name=heading, exact=True)).to_be_visible()
    lead = answer.locator("p").filter(has_text=GOOD)
    expect(lead).to_have_count(1)
    selected = lead.evaluate("""p => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const result = selection.toString();
        selection.removeAllRanges();
        return result;
    }""")
    copied = copy_link(page, turn, "답변 복사")
    for value in (answer.inner_text(), selected, copied):
        assert GOOD in value and BAD not in value, value
        assert not re.search(r"와\s*은\s*금액", value), value
        suffix = value.split(GOOD, 1)[1].lstrip()
        for i in range(len(sources)):
            marker = f'[{i+1}]'
            assert suffix.startswith(marker), (marker, suffix[:70])
            suffix = suffix[len(marker):].lstrip()
    assert answer.evaluate("""el => document.documentElement.scrollWidth <= innerWidth + 1
        && [...el.querySelectorAll('p, button')].every(node => node.scrollWidth <= node.clientWidth + 1)""")
    lead.get_by_role("button", name='출처 1 보기', exact=True).click()
    expect(answer.get_by_role("link", name="원문 출처").first).to_be_visible()
    print("PASS offline fiscal-policy follow-up, citation selection, copy and mobile", calls,
          [source["n"] for source in sources])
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
