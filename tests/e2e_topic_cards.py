"""Check all cached reports and a worker-generated report on the local preview."""
import json
import sys
from pathlib import Path
from urllib.parse import quote, urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e_answer_reopen import isolated_page


WIDTHS = (320, 360, 390, 1280)
CARDS = ["01", "02", "03", "04", "05"]
CUSTOM_TOPIC = "골프"


def check_layout(page, case):
    # Wait for responsive styles and local fonts before checking rendered sizes.
    errors = page.evaluate("""async () => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const errors = [];
        if (document.documentElement.scrollWidth > innerWidth + 1)
            errors.push('page width ' + document.documentElement.scrollWidth);
        const reader = document.querySelector('.tr-body');
        if (reader.scrollWidth > reader.clientWidth + 1) errors.push('reader width');
        for (const bar of reader.querySelectorAll('[data-monthly-bar]')) {
            const label = bar.querySelector('.tr-tick');
            const value = bar.querySelector('.tr-well i span');
            if (bar.clientWidth < 36 || label.clientWidth > bar.clientWidth + 1)
                errors.push(['month label', label.innerText, bar.clientWidth]);
            if (value && (value.clientHeight > parseFloat(getComputedStyle(value).lineHeight) + 1
                || value.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1))
                errors.push(['month count wraps or clips', value.innerText]);
        }
        let bottom = -Infinity;
        for (const card of document.querySelectorAll('[data-analysis-card]')) {
            const id = card.dataset.analysisCard;
            const rect = card.getBoundingClientRect();
            if (!rect.height || rect.left < -1 || rect.right > innerWidth + 1)
                errors.push(id + ' card outside viewport');
            if (innerWidth < 640 && rect.top < bottom - 1)
                errors.push(id + ' mobile cards must stack');
            bottom = rect.bottom;
            const headings = card.querySelectorAll('h3');
            const title = headings[0];
            if (headings.length !== 1 || !title.offsetHeight || !title.innerText.trim()
                || parseFloat(getComputedStyle(title).fontSize) < 16)
                errors.push(id + ' missing or unreadable heading');
            for (const el of [card, ...card.querySelectorAll('*')]) {
                if (!el.clientWidth || !el.clientHeight || el.closest('svg, .sr-only')) continue;
                const style = getComputedStyle(el);
                const clipped = ['hidden', 'clip'].includes(style.overflowY)
                    && el.scrollHeight > el.clientHeight + 1;
                if (el.scrollWidth > el.clientWidth + 1 || clipped)
                    errors.push([id, el.tagName, el.innerText?.slice(0, 45),
                        el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]);
            }
        }
        return errors;
    }""")
    assert not errors, (case, errors[:5])


def check_disclosures(page, report, case):
    shift = report["analyses"]["policyShift"]
    sources = {q["url"] for q in shift["earlyQuotes"] + shift["recentQuotes"] if q.get("url")}
    assert sources, case
    for key in CARDS:
        card = page.locator(f'[data-analysis-card="{key}"]')
        toggle = card.locator("button[data-evidence-toggle]")
        if key != "01" and not toggle.count():
            # A topic can lack a directive or a policy implementation record.
            continue
        expect(toggle).to_have_attribute("aria-expanded", "false")
        target = toggle.get_attribute("aria-controls")
        assert target, (case, key)
        panel = page.locator(f'[id="{target}"]')
        expect(panel).to_be_hidden()
        toggle.click()
        expect(toggle).to_have_attribute("aria-expanded", "true")
        expect(panel).to_be_visible()
        assert panel.inner_text().strip(), (case, key)
        if key == "01":
            links = panel.locator("a[href]:visible").evaluate_all(
                "els => els.map(el => el.getAttribute('href'))")
            assert sources.intersection(links), (case, "missing original source", links)
        if key == "04" and report["analyses"]["fadeOut"].get("comparison"):
            for period in ("early", "recent"):
                stats = report["analyses"]["fadeOut"]["comparison"][period]
                if not stats["count"]:
                    continue
                button = panel.locator("button.tr-link").nth(0 if period == "early" else 1)
                expect(button).to_contain_text(f'{stats["count"]:,}건')
                button.click()
                expect(button).to_have_attribute("aria-expanded", "true")
                shown = panel.locator(".tr-source time").evaluate_all("els => els.map(e => e.dateTime)")
                assert shown and all(stats["start"] <= d <= stats["end"] for d in shown), (case, period)
                button.click()
        check_layout(page, (case, key))
        toggle.click()
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(panel).to_be_hidden()


def check(browser, url):
    data = Path(__file__).resolve().parents[1] / "public/data/topic_analyses.json"
    topics = json.loads(data.read_text("utf-8"))["topics"]
    custom = quote(CUSTOM_TOPIC)
    assert custom not in topics
    page = isolated_page(browser)
    expect.set_options(timeout=45000)
    for slug, report in [*topics.items(), (custom, None)]:
        title = report["title"] if report else CUSTOM_TOPIC
        page.set_viewport_size({"width": WIDTHS[0], "height": 844})
        page.goto(url + "#/topic/" + slug, wait_until="domcontentloaded")
        expect(page.locator("h1").filter(has_text=title).first).to_be_visible()
        cards = page.locator("[data-analysis-card]")
        expect(cards).to_have_count(len(CARDS))
        consent = page.get_by_role("button", name="허용하지 않음")
        if consent.is_visible():
            consent.click()
        assert cards.evaluate_all("els => els.map(el => el.dataset.analysisCard)") == CARDS, title
        frequency = page.locator('[data-analysis-card="04"]')
        expect(frequency).to_contain_text("언급 빈도 변화")
        expect(page.locator("body")).not_to_contain_text("사라진 말")
        for width in WIDTHS:
            page.set_viewport_size({"width": width, "height": 844})
            check_layout(page, (title, width))
            if (report and report["analyses"]["fadeOut"].get("comparison")
                    or frequency.locator("[data-frequency-period]").count()):
                for period in ("early", "recent"):
                    cell = frequency.locator(f'[data-frequency-period="{period}"]')
                    expect(cell).to_be_visible()
                    assert cell.inner_text().strip(), (title, period)
            if slug in ("real-estate", "basic-income"):
                check_disclosures(page, report, (title, width))
        print("PASS", title, WIDTHS, flush=True)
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
