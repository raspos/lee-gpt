"""Exercise Korean questions and follow-ups against a local preview without external requests.

Usage: python tests/e2e_natural_search.py [http://127.0.0.1:4173/]
"""
import base64
import gzip
import json
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error, sync_playwright

from e2e_answer_reopen import copy_link, isolated_page


def ask(page, question):
    box = page.get_by_role("textbox").first
    box.fill(question)
    box.press("Enter")
    turn = page.get_by_role("region", name=f"질문: {question}", exact=True)
    turn.locator('[data-answer-progress="done"]').wait_for()
    text = turn.inner_text()
    payload = copy_link(page, turn, "답변 공유").split("#answer/1")[1]
    raw = base64.urlsafe_b64decode(payload[2:] + "===")
    result = json.loads(gzip.decompress(raw) if payload.startswith("z/") else raw)
    scope = result["scope"]
    sources = result["sources"]
    print(question, "→", result["topic"], scope["from"], scope["to"],
          len(sources), "sources", flush=True)
    assert result["question"] == question
    assert result["topic"] in text and f'{scope["from"]} ~ {scope["to"]}' in text, text
    assert all(scope["from"] <= row["date"] <= scope["to"] for row in sources), sources
    return result


def check_topic(result, term):
    assert term in result["topic"], (result["question"], result["topic"])
    terms = ("수능", "대학수학능력시험") if term == "수능" else (term,)
    sources = result["sources"]
    assert sources and any(t in row["excerpt"] for row in sources for t in terms), result
    assert any(t in result["body"] for t in terms), result


def check(browser, base):
    page = isolated_page(browser)
    page.goto(base, wait_until="domcontentloaded")
    for question, keyword in (
        ("이재명 대통령은 금리에 대해 뭐라고 말했어?", "금리"),
        ("요즘 금리 얘기했어?", "금리"),
        ("그럼 야당은?", "야당"),
        ("야당은 어떻게 생각해?", "야당"),
        ("이재명 대통령이 주거 정책에 관해 무슨 얘기를 했나요?", "주거"),
    ):
        result = ask(page, question)
        check_topic(result, keyword)
        assert result["topic"] == keyword, (question, result["topic"])
    page.context.close()

    page = isolated_page(browser)
    page.goto(base, wait_until="domcontentloaded")
    prior = ask(page, "작년 11월에 수능에 대해 뭐라고 말했어?")
    check_topic(prior, "수능")
    year = int(prior["scope"]["asOf"][:4]) - 1
    social = ask(page, "그중 SNS는?")
    for answer in (prior, social):
        scope = answer["scope"]
        assert (scope["from"], scope["to"]) == (f"{year}-11-01", f"{year}-11-30"), scope
        assert "수능" in answer["topic"], answer
    # The 2025-11 results are speeches. A source restriction must not backfill
    # with a speech, news story, or a social post from a different month.
    assert "SNS" in (social["topic"] + social["body"] + str(social["scope"])).upper(), social
    assert all("SNS" in row["label"] or "공식 X" in row["label"]
               for row in social["sources"]), social
    switched = ask(page, "그럼 야당은?")
    check_topic(switched, "야당")
    assert switched["scope"]["to"] == switched["scope"]["asOf"]
    assert switched["scope"]["sources"] == "all"
    assert switched["topic"] == "야당"
    recent = ask(page, "2026년 11월에 수능에 대해 뭐라고 말했어?")
    check_topic(recent, "수능")
    assert (recent["scope"]["from"], recent["scope"]["to"]) == ("2026-11-01", "2026-11-30")
    page.context.close()
    print("PASS Korean phrasing, relative dates, source follow-up and topic reset")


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
