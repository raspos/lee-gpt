"""Exercise drilldowns and actual bar layout against a local build.

Usage: python tests/e2e_signal_timeline.py [http://127.0.0.1:4173/]
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright


DATA = Path(__file__).resolve().parents[1] / 'public' / 'data'


def load(name):
    return json.loads((DATA / name).read_text(encoding='utf-8'))


def only_local(route):
    target = urlsplit(route.request.url)
    if target.hostname in ('localhost', '127.0.0.1', '::1') or target.scheme in ('blob', 'data'):
        route.continue_()
    else:
        route.abort()


def verify_list(section, ids, official):
    expect(section.get_by_role('heading')).to_contain_text(f'{len(ids):,}건')
    if ids:
        expect(section).to_contain_text(f'전체 {len(ids):,}건 중')
    more = section.get_by_role('button', name=re.compile('^발언 더 보기'))
    for _ in range((len(ids) - 1) // 30):
        more.click()
    expect(more).to_have_count(0)
    rendered = section.locator('article[data-segment-id]').evaluate_all(
        'items => items.map(el => el.dataset.segmentId)')
    assert rendered == ids, (rendered[:3], ids[:3], len(rendered), len(ids))
    if official:
        assert 'yna.co.kr' not in ' '.join(section.get_by_role('link').evaluate_all(
            'links => links.map(a => a.href)'))


def check_signals(page, url):
    periods = load('signal.json')['periods']
    evidence = load('signal_evidence.json')
    page.goto(url + '#signal', wait_until='domcontentloaded')
    page.locator('[data-field="부동산"]').wait_for()
    actual = {}
    for key, label, official in [('7d', '최근 7일', False), ('30d', '최근 30일', False),
                                 ('all', '취임 이후 전체', False), ('7d', '최근 7일', True)]:
        page.get_by_role('button', name=label, exact=True).click()
        page.get_by_role('checkbox', name='공식 자료만', exact=True).set_checked(official)
        period = periods[key]
        rows = [r for r in evidence if period['start_date'] <= r['date'] <= period['end_date']
                and (not official or r['official'])]
        directives = [r for r in rows if r['dir']]
        counts = Counter(t for r in directives for t in r['types'])
        if not official:
            assert period['total_segments'] == len(rows)
            assert period['total_directives'] == len(directives)
        header = page.locator('main header')
        expect(header).to_contain_text(f'대통령 발언 {len(rows):,}건')
        expect(header).to_contain_text(f'지시 {len(directives):,}건')
        expect(page.locator('[data-field]')).to_have_count(len(period['categories']))
        displayed = page.locator('[data-directive-type]').evaluate_all(
            'buttons => Object.fromEntries(buttons.map(b => [b.dataset.directiveType, parseInt(b.lastElementChild.textContent)]))')
        assert displayed == {t: counts[t] for r in evidence for t in r['types']}, (key, displayed, counts)
        cabinet = page.get_by_role('heading', name='최근 국무회의 주요 의제 및 지시').locator('..')
        assert not re.search(r'비서실장 주재|수석[·ㆍ\s]*보좌관', cabinet.inner_text())
        housing = [r['id'] for r in rows if '부동산' in r['cats']]
        button = page.locator('[data-field="부동산"]')
        expect(button).to_contain_text(f'{len(housing)}건')
        button.click()
        section = page.get_by_role('region', name='정책 신호 근거 목록')
        expect(section).to_contain_text(period['start_date'] + ' ~ ' + period['end_date'])
        verify_list(section, housing, official)
        section.get_by_role('button', name='목록 닫기').click()
        actual[key + ('-official' if official else '')] = (
            len(directives), counts['정책 시행'], counts['입법 검토'], len(housing))
        print('Checked', key, 'official' if official else 'all sources', len(housing), 'housing remarks', flush=True)
    print('PASS signal (directives, policy, legislation, real-estate)', actual)


def check_timeline(page, url, width):
    page.set_viewport_size({'width': width, 'height': 844})
    page.goto(url + '#timeline/real-estate', wait_until='domcontentloaded')
    domain = next(d for d in load('timelines.json')['domains'] if d['slug'] == 'real-estate')
    bars = page.locator('[data-month][data-count]')
    bars.first.wait_for()
    assert not page.locator('#timeline-topics').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    rows = domain['events']
    assert len(rows) == len(set(e['segment_id'] for e in rows)) == domain['total_speeches']
    assert not any('전세계' in e['quote'] and re.search('재외선거|새로운 성장 동력', e['quote']) for e in rows)
    section = page.get_by_role('region', name='타임라인 근거 목록')
    sizes = bars.evaluate_all("""els => els.map(el => ({
        ym: el.dataset.month, count: Number(el.dataset.count), height: el.getBoundingClientRect().height,
        label: el.closest('button').innerText, labelHeight: el.parentElement.nextElementSibling.getBoundingClientRect().height
    }))""")
    expected = Counter(e['speech_date'][:7] for e in rows)
    for bar in sizes:
        assert bar['count'] == expected[bar['ym']], bar
        assert bar['ym'].replace('-', '.') in bar['label'] and bar['labelHeight'] > 0, bar
    low = min((b for b in sizes if b['count']), key=lambda b: b['count'])
    high = max(sizes, key=lambda b: b['count'])
    assert 1 <= low['height'] < high['height'] / 2 and high['height'] >= 100, (low, high)
    for official in (False, True):
        page.get_by_role('checkbox', name='공식 자료만', exact=True).set_checked(official)
        subset = [e for e in rows if not official or e['official']]
        page.get_by_role('button', name=f'관련 발언 {len(subset)}건', exact=True).click()
        verify_list(section, [e['segment_id'] for e in subset], official)
        month = high['ym']
        monthly = [e['segment_id'] for e in subset if e['speech_date'].startswith(month)]
        page.get_by_role('button', name=f'{month} {len(monthly)}건', exact=True).click()
        verify_list(section, monthly, official)
    print(f"PASS timeline {width}px, min/max {low['ym']} {low['count']}={low['height']}px, "
          f"{high['ym']} {high['count']}={high['height']}px, all {len(rows)}, official {len(subset)}")


def run(browser, url):
    for width in (1280, 390):
        context = browser.new_context(viewport={'width': width, 'height': 844}, reduced_motion='reduce')
        context.route('**/*', only_local)
        page = context.new_page()
        page.set_default_timeout(90000)
        page.on('pageerror', lambda error: print(str(error)[:300], flush=True))
        page.on('response', lambda r: print(r.status, r.url, flush=True) if r.status >= 400 else None)
        try:
            if width == 1280:
                check_signals(page, url)
            check_timeline(page, url, width)
        except Exception:
            print(page.url, page.locator('body').inner_text(timeout=3000)[:400], flush=True)
            raise
        finally:
            context.close()


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
    assert urlsplit(base).hostname in ('localhost', '127.0.0.1', '::1')
    with sync_playwright() as pw:
        for channel in (None, 'msedge', 'chrome'):
            try:
                instance = pw.chromium.launch(channel=channel, headless=True, timeout=30000)
                print('Testing', base, 'with', channel or 'chromium', flush=True)
                break
            except Error:
                if channel == 'chrome':
                    raise
        try:
            run(instance, base)
        finally:
            instance.close()
