"""Verify the ministry coverage table in the tracker against the built dataset."""
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright

from e2e_answer_reopen import isolated_page


def verify_coverage(page, data):
    """Check an already open #tracker view. Do not navigate or load data."""
    coverage = data["coverage"]
    groups = coverage["by_ministry"]
    fields = ("collected", "usable", "skipped")
    assert groups and len(groups) == len({row["ministry"] for row in groups})
    assert all(sum(row[key] for row in groups) == coverage[key] for key in fields)
    assert max(row["last_usable_published"] for row in groups) == coverage["to"]

    def cells(label, row, day):
        assert row["collected"] == row["usable"] + row["skipped"]
        assert bool(day) == (row["usable"] > 0)
        assert not day or coverage["from"] <= day <= coverage["to"] <= data["updated_at"]
        return [label, *(f"{row[key]:,}" for key in fields), day.replace("-", ".") if day else "미확인"]

    root = page.locator(".tracker-report")
    panel = root.locator("details.pt-coverage")
    toggle = panel.locator("summary")
    table = panel.locator("table")
    expect(toggle).to_have_text("부처·기관별 본문 확보 현황", timeout=45000)
    expect(root).to_contain_text(coverage["description"])
    expect(table).to_be_hidden()
    toggle.click()
    expect(table).to_be_visible()
    expect(panel).to_contain_text("문서 주소별로 한 번씩")
    expect(panel).to_contain_text("최근 공개일은 본문을 확보한 문서 중 가장 최근의 공개일")
    expect(panel).to_contain_text("미확보 건수가 많은 순")
    expect(panel).to_contain_text("기관이 명확하지 않은 자료는 미분류")
    expect(table.locator("thead th")).to_have_text(["기관명", "수집", "확보", "미확보", "최근 공개일"])
    rows = table.locator("tbody tr[data-coverage-ministry]")
    expect(rows).to_have_count(len(groups))
    rendered = rows.evaluate_all("""rows => rows.map(row => [
        row.dataset.coverageMinistry, Array.from(row.cells, cell => cell.innerText.trim()),
        row.querySelector('time')?.dateTime || ''
    ])""")
    for row, (name, values, day) in zip(groups, rendered):
        assert name == row["ministry"] and day == row["last_usable_published"], name
        assert values == cells(name, row, day), (name, values, row)
    footer = table.locator("tfoot")
    expect(footer.locator("th,td")).to_have_text(cells("합계", coverage, coverage["to"]))
    footer.scroll_into_view_if_needed()
    expect(footer).to_be_in_viewport()
    overflow = root.evaluate("""el => [el, ...el.querySelectorAll(
        '.pt-coverage, .pt-coverage-scroll, .pt-coverage :is(table, th, td, p, summary)'
    )].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.tagName, n.innerText.slice(0, 60)])""")
    assert not overflow, (page.viewport_size, overflow)
    toggle.click()
    expect(table).to_be_hidden()
    print("PASS ministry coverage", page.viewport_size, len(groups), "rows",
          {key: coverage[key] for key in fields}, flush=True)


def check(browser, url):
    data = json.loads((Path(__file__).resolve().parents[1] / "public/data/tracker.json").read_text(encoding="utf-8"))
    page = isolated_page(browser)
    try:
        page.set_viewport_size({"width": 360, "height": 800})
        page.goto(url.split("#")[0] + "#tracker", wait_until="domcontentloaded")
        verify_coverage(page, data)
        for width, height in ((390, 844), (1280, 900)):
            page.set_viewport_size({"width": width, "height": height})
            verify_coverage(page, data)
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
