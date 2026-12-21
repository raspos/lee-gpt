"""Verify archive attribution, excluded records and the two counting stages on a local preview."""
import json
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ('localhost', '127.0.0.1', '::1')


def read(name):
    return json.loads((ROOT / 'public' / 'data' / (name + '.json')).read_text(encoding='utf-8'))


def check_data():
    info = read('data_transparency')
    summary = info['event_based']
    counts = summary['counts']
    assert counts['raw_documents_total'] == sum(row['documents'] for row in summary['raw_by_source'])
    dropped = json.loads((ROOT / 'data/processed/speaker_exclusions.json').read_text(encoding='utf-8'))
    assert Counter(p['reason'] for p in dropped) == counts['prevalidation_exclusions']
    staff = [p for p in dropped if p['url'].endswith('2i27wGQS')]
    assert staff[0]['speaker'] == staff[0]['chair'] == '임광현 비서실장'
    assert staff[0]['author'] == '전예현 부대변인'
    assert all(not p['is_directive'] for p in staff)
    paragraphs = read('search_corpus')['paragraphs']
    assert len(paragraphs) == counts['corpus_paragraphs'] == info['counts']['total_presidential_paragraphs']
    assert not any(p['url'].endswith('2i27wGQS') for p in paragraphs)
    assert sum(counts['exclusion_breakdown'].values()) == counts['excluded_paragraphs']
    assert counts['validated_paragraphs'] + counts['excluded_paragraphs'] == len(paragraphs)
    assert counts['segments_total'] == counts['segments_official'] + counts['segments_news_only']
    assert counts['segments_total'] == len(read('signal_evidence'))
    archive = read('events')
    assert archive['summary']['counts'] == counts
    assert sum(e['segmentCount'] for e in archive['events']) == counts['segments_total']
    assert not any(s['url'].endswith('2i27wGQS') for e in archive['events'] for s in e['sources'])
    assert not any(re.search(r'수석[·ㆍ\s]*보좌관|비서실장 주재', m['title']) for m in read('signal')['cabinet_meetings'])
    print('PASS counts', len(dropped), 'excluded before', len(paragraphs), 'candidates,',
          counts['excluded_paragraphs'], 'excluded after,', counts['validated_paragraphs'],
          'validated,', counts['segments_total'], 'unique')
    return info


def archive_page(page, url):
    page.goto(url + '#archive', wait_until='commit')
    search = page.get_by_role('textbox', name='발언 아카이브 검색')
    page.get_by_role('tab', name='수석·보좌관 회의', exact=True).click()
    search.fill('제56차')
    staff = page.get_by_role('listitem').filter(has_text='제56차 수석보좌관 회의')
    expect(staff).to_contain_text('2026년 12월 10일')
    expect(staff).to_contain_text('주재 · 이재명 대통령')
    staff.get_by_role('button', name='공식 브리핑 보기').click()
    dialog = page.get_by_role('dialog', name='발언 상세 페이지')
    expect(dialog).to_contain_text('브리핑 작성 · 김성완 대변인')
    expect(dialog).to_contain_text('공식 브리핑 직접 인용')
    expect(dialog).to_contain_text('공식 브리핑 간접 인용')
    expect(dialog).to_contain_text('대통령 지시')
    dialog.get_by_role('button', name='닫기', exact=True).click()
    page.get_by_role('tab', name='국무회의', exact=True).click()
    expect(staff).to_have_count(0)
    page.get_by_role('tab', name='전체', exact=True).click()
    page.get_by_role('tab', name='공식 SNS', exact=True).click()
    for term, pid in [
        ('교육계도 예외가 아닙니다', '2126093833733828866'),
        ('주요수출품목 20개중 18개', '2117080169869676851'),
        ('불공정한 비정상이 또하나', '2114688615611810294'),
    ]:
        search.fill(term)
        row = page.get_by_role('listitem').filter(has_text=term)
        expect(row.locator(f'a[href="https://x.com/Jaemyung_Lee/status/{pid}"]')).to_have_count(1)
    search.fill('엄빠의 마음으로')
    post = page.get_by_role('listitem').filter(has_text='모두아이').first
    expect(post).to_contain_text('2026년 12월 15일')
    post.get_by_role('button', name=re.compile('공식 SNS 보기')).click()
    expect(dialog).to_contain_text('대통령 직접 작성물')
    expect(dialog.locator('a[href="https://x.com/Jaemyung_Lee/status/2132708666348634565"]').first).to_be_visible()
    dialog.get_by_role('button', name='닫기', exact=True).click()
    page.get_by_role('tab', name='전체', exact=True).click()
    search.fill('상생배달앱')
    expect(page.get_by_role('listitem').filter(has_text='2026년 12월 14일')).to_have_count(0)
    page.get_by_role('tab', name='언론 보도', exact=True).click()
    search.fill('모든 불법투기')
    article = page.get_by_role('listitem').filter(has_text='2026년 12월 13일').filter(has_text='모든 불법투기')
    expect(article).to_contain_text('연합뉴스 동일 매체 보도 2건')
    article.get_by_role('button', name=re.compile('언론 보도 인용')).click()
    expect(dialog).to_contain_text('공식 발언록 미확보')
    expect(dialog).to_contain_text('동일 매체')
    expect(dialog).not_to_contain_text('공식 원문 링크')
    links = dialog.get_by_role('link', name=re.compile('언론 보도 인용'))
    expect(links).to_have_count(2)
    assert {links.nth(i).get_attribute('href') for i in range(2)} == {
        'https://www.yna.co.kr/view/AKR20261213016651001',
        'https://www.yna.co.kr/view/AKR20261213016600001',
    }
    expect(dialog).to_contain_text('보도 발췌')
    dialog.get_by_role('button', name='닫기', exact=True).click()


def method_page(page, url, data):
    page.goto(url + '#data', wait_until='commit')
    main = page.get_by_role('main')
    s = data['event_based']
    c = s['counts']
    before = sum(c['prevalidation_exclusions'].values())
    expect(main).to_contain_text(f"사전 분류에서 {before:,}문단 제외")
    expect(main).to_contain_text(f"화자 재검증에서 {c['excluded_paragraphs']:,}문단 추가 제외")
    expect(main).to_contain_text(f"두 단계에서 제외된 문단은 총 {before + c['excluded_paragraphs']:,}개")
    expect(main.get_by_text('화자 재검증을 통과한 유효 문단').locator('..')).to_contain_text(f"{c['validated_paragraphs']:,}문단")
    table = main.get_by_role('table')
    for row in s['raw_by_source']:
        tr = table.get_by_role('row').filter(has=page.get_by_text(row['source'], exact=True))
        expect(tr).to_contain_text(f"{row['documents']:,}")
        expect(tr).to_contain_text(row['latest'])
        if row['source'] == '대통령 공식 X':
            expect(tr).to_contain_text("공개 링크 대조")
            expect(tr).to_contain_text("트래커 공개 원장")
    latest = next(r['latest'] for r in s['raw_by_source'] if r['source'] == '대통령 공식 X')
    expect(main).to_contain_text(f'공식 X 원본의 최신 자료일은 {latest}')
    expect(main).to_contain_text('AI 심층 분석')
    expect(main).to_contain_text('OpenAI')


def local_only(route):
    url = urlsplit(route.request.url)
    if url.hostname in LOCAL or url.scheme in ('blob', 'data'):
        route.continue_()
    else:
        route.abort()


def run(browser, url, data):
    for width in (1280, 390):
        page = browser.new_page(viewport={'width': width, 'height': 844}, reduced_motion='reduce')
        page.route('**/*', local_only)
        page.set_default_timeout(60000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        archive_page(page, url)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'archive overflow'
        method_page(page, url, data)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'data overflow'
        assert not errors, errors
        page.close()
        print('PASS archive + methods', width)


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
    assert urlsplit(base).hostname in LOCAL
    dataset = check_data()
    expect.set_options(timeout=90000)
    with sync_playwright() as pw:
        for channel in (None, 'msedge', 'chrome'):
            try:
                instance = pw.chromium.launch(channel=channel, headless=True)
                break
            except Error:
                if channel == 'chrome':
                    raise
        try:
            run(instance, base, dataset)
        finally:
            instance.close()
