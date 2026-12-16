"""Compare the local tracker filters, drill-downs and dated evidence to the built records."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e_answer_reopen import isolated_page


def check(browser, url):
    data = json.loads((Path(__file__).resolve().parents[1] / "public/data/tracker.json").read_text("utf-8"))
    all_rows = data["policies"]
    policies = [p for p in all_rows if p["task_status"] == "confirmed"]
    paragraphs = list({d["paragraph_id"]: d for p in all_rows for d in p["directives"]}.values())
    summary = data["summary"]
    groups = {
        "paragraphs": (paragraphs, "total_directive_paragraphs_in_corpus"),
        "confirmed": (policies, "total_tracked_policies"),
        "direct": ([p for p in policies if p["direct_link"]], "followup_confirmed_count"),
        "reviewed": ([p for p in all_rows if p.get("review")], "reviewed_count"),
        "candidate": ([p for p in all_rows if p["task_status"] == "candidate"], "candidate_count"),
        "unverified": ([p for p in policies if p["unverified"]], "followup_unconfirmed_count"),
    }
    assert summary["raw_directive_paragraphs"] - summary["excluded_directive_paragraphs"] == len(paragraphs)
    if data.get("exclusion_reasons"):
        assert sum(r["count"] for r in data["exclusion_reasons"]) == summary["excluded_directive_paragraphs"]
    page = isolated_page(browser)
    expect.set_options(timeout=45000)
    page.set_viewport_size({"width": 360, "height": 800})
    page.goto(url, wait_until="domcontentloaded")
    expect(page.get_by_text("SNS와 뉴스를 검색하고", exact=False).first).to_be_visible()
    page.get_by_role("link", name="정책 이행 과정", exact=True).first.click()
    root = page.locator(".tracker-report")
    expect(root.locator("h1")).to_have_text("정책 이행 추적")

    def check_list(rows, key="policy_id"):
        expect(root.locator("[data-tracker-count]")).to_have_text(f"{len(rows):,}건")
        attr = "data-" + key.replace("_", "-")
        visible = root.locator(f"[{attr}]").evaluate_all("(els, attr) => els.map(el => el.getAttribute(attr))", attr)
        assert sorted(visible) == sorted(row[key] for row in rows), (key, len(rows), len(visible))

    def check_width():
        assert root.evaluate("""el => el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll('button, h1, h2, dd, blockquote')].every(node =>
                !node.clientWidth || node.scrollWidth <= node.clientWidth + 1)""")

    for key, (rows, field) in groups.items():
        assert len(rows) == summary[field], (field, len(rows), summary[field])
        metric = root.locator(f'[data-tracker-view="{key}"]')
        expect(metric).to_contain_text(f"{len(rows):,}건")
        metric.click()
        check_list(rows, "paragraph_id" if key == "paragraphs" else "policy_id")
    print("PASS tracker evidence counts", {k: len(v[0]) for k, v in groups.items()}, flush=True)

    root.locator('[data-tracker-view="reviewed"]').click()
    for state, n in summary["review_outcomes"].items():
        by_outcome = [p for p in all_rows if p.get("review", {}).get("outcome") == state]
        assert n == len(by_outcome)
        root.locator(f'[data-review="{state}"]').click()
        check_list(by_outcome)
        root.locator("[data-policy-id]").first.click()
        expect(root.locator("h1")).to_have_text(by_outcome[0]["title"])
        expect(root).to_contain_text(by_outcome[0]["directives"][0]["text"][:25])
        check_width()
        root.get_by_role("button", name="목록으로").first.click()
        check_list(by_outcome)
    print("PASS decisions", summary["review_outcomes"], flush=True)
    root.locator('[data-tracker-view="confirmed"]').click()
    age = root.get_by_label("후속 조치 미확인 기간")
    for days in (30, 60, 90):
        age.select_option(str(days))
        check_list([p for p in policies if p["unverified"] and p["elapsed_days_since_first_directive"] >= days])
    age.select_option("")
    for name, test in [
        ("repeat", lambda p: p["repeat_directive_count"] > 1),
        ("overdue", lambda p: p["overdue"]),
        ("announced", lambda p: p["announced_not_implemented"]),
        ("recent", lambda p: p["recent_followup"]),
    ]:
        button = root.locator(f'[data-tracker-filter="{name}"]')
        button.click()
        check_list([p for p in policies if test(p)])
        button.click()
    ministry = next(m for p in policies for m in p["ministries"] if m)
    root.get_by_label("담당 부처", exact=True).select_option(ministry)
    by_ministry = [p for p in policies if ministry in p["ministries"]]
    check_list(by_ministry)
    check_width()
    root.locator("[data-policy-id]").first.click()
    expect(root.locator("h1")).to_have_text(by_ministry[0]["title"])
    root.get_by_role("button", name="목록으로").first.click()
    check_list(by_ministry)
    root.get_by_role("button", name="조건 초기화").click()
    check_list(policies)
    print("PASS reporter filters and return to filtered list", flush=True)

    for p in [*groups["direct"][0], *groups["unverified"][0][:1]]:
        page.goto(url + "#tracker/" + p["policy_id"])
        expect(root.locator("h1")).to_have_text(p["title"])
        records = root.locator("[data-record-date]").evaluate_all("els => els.map(e => e.dataset.recordDate)")
        assert records == sorted(r.get("directive_date") or r["date"] for r in p["directives"] + p["events"]), p["policy_id"]
        if p["unverified"]:
            expect(root).to_contain_text("공개 자료에서 후속 조치 미확인")
            expect(root).to_contain_text(p["last_verified_date"].replace("-", "."))
        if p["direct_link"]:
            expected = [d for d in p["related_followup_docs"] if d["explicit_citation"]]
            cards = root.locator('[data-link-type="direct"]')
            assert expected and cards.count() == len(expected)
            for doc in expected:
                card = cards.filter(has_text=doc["evidence"])
                expect(card.get_by_role("link", name="대통령 지시 근거")).to_have_attribute("href", doc["speech_url"])
                expect(card.get_by_role("link", name="후속 조치 근거")).to_have_attribute("href", doc["url"])
        check_width()
    for p in policies:
        if p["repeat_directive_count"] < 2:
            continue
        page.goto(url + "#tracker/" + p["policy_id"])
        expect(root.locator("h1")).to_have_text(p["title"])
        dates = {d["directive_date"] for d in p["directives"]}
        assert len(dates) == p["repeat_directive_count"]
        for day in dates:
            expect(root.locator(f'[data-record-date="{day}"][data-directive]').first).to_be_visible()
    alias = next(((p, a) for p in all_rows for a in p["aliases"]), None)
    if alias:
        page.goto(url + "#tracker/" + alias[1])
        expect(root.locator("h1")).to_have_text(alias[0]["title"])
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(url + "#tracker")
    check_list(policies)
    check_width()
    print("PASS tracker chronology, official source links, alias routes and widths")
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
