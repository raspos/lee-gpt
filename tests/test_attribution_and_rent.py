"""Exercise the source paragraphs as published, independently of generated IDs."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from build_nlp_corpus import (  # noqa: E402
    classify_policy, clean_sns_paragraphs, detect_directives, infer_speech_type, is_presidential_paragraph,
    load_taxonomy, meeting_metadata, policy_text, reported_subject, verified_x_comment,
)

TAXONOMY = load_taxonomy()


def raw(source):
    return json.loads((ROOT / 'data' / 'raw' / f'{source}.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize('text', [
    '<왜 이렇게 되었을까요?>', '4년만에 실행중', '약속한 건 꼭 합니다!', '🇹🇷 앙카라에 도착했습니다',
])
def test_verified_standalone_short_comment_is_presidential(text):
    doc = dict(source_type='official_x', text_verification='crosschecked_with_embed', full_text=text)
    _, parts = clean_sns_paragraphs([text], text)
    assert verified_x_comment(doc, parts)
    assert is_presidential_paragraph(parts[0], 'official_x', verified_comment=True) == (
        True, '대통령 직접 발언', [text.strip('<>')])


def test_privatisation_does_not_imply_film_in_an_x_event():
    from build_nlp_corpus import classify_policy, load_taxonomy
    taxonomy = load_taxonomy()
    text = '주요 인프라의 민영화는 종국적으로 국민의 부담을 늘립니다.'
    assert '문화·체육' not in classify_policy(text, '민영화', taxonomy)[0]
    assert '영화' in classify_policy(text + ' 한국 영화도 논의했습니다.', '', taxonomy)[2]


def test_short_comment_exception_does_not_include_fragments_or_media():
    doc = dict(source_type='official_x', text_verification='crosschecked', full_text='고맙습니다.')
    assert not verified_x_comment(doc, ['고맙습니다.', '다른 문단입니다.'])
    assert not verified_x_comment({**doc, 'text_verification': ''}, ['고맙습니다.'])
    assert not is_presidential_paragraph('고맙습니다.', 'official_x')[0]
    assert not is_presidential_paragraph('고맙습니다.', 'president_speeches', verified_comment=True)[0]
    for value in ['https://t.co/abc', 'pic.twitter.com/abc', '<1111.mp4>\n\nhttps://youtu.be/x', '#대한민국']:
        assert not verified_x_comment({**doc, 'full_text': value}, [value])


def test_quoted_article_and_source_credit_are_not_the_authors_words():
    comment = '#사람살리는정부. 올 상반기에 돌아가실 수도 있었던 849분이 살아계십니다.'
    paragraphs = [f'< {comment}>', "'올 상반기 자살사망자 수가 전년 동기보다 10% 넘게 감소했다.'",
                  '[출처] - 국민일보\n[원본링크] -']
    title, parts = clean_sns_paragraphs(paragraphs, '')
    assert title == comment
    assert parts == [comment]


@pytest.mark.parametrize('date,needle', [
    ('2026-12-14', '재외선거'),
    ('2026-12-13', '불확실성'),
    ('2026-10-21', 'WHO'),
    ('2026-09-10', '프랑스'),
    ('2026-04-22', '한국국제학교'),
])
def test_non_rental_sentences(date, needle):
    items = [p for source in ('president_sns_board', 'president_briefings')
             for doc in raw(source) if doc['speech_date'] == date and needle in doc['full_text']
             for p in doc['paragraphs'] if '전세계' in p]
    assert items, (date, needle)
    for text in items:
        categories, _, keywords = classify_policy(text, '', TAXONOMY)
        assert '전세' not in keywords
        assert '부동산' not in categories
        assert '전세' not in policy_text(text)


@pytest.mark.parametrize('term', ['전세', '전셋값', '전세대출', '전세사기', '전세계약', '전세 계약'])
def test_preserve_real_rental_terms(term):
    text = f'전세계의 사례를 참고해 {term} 문제를 살피겠습니다.'
    assert policy_text(text).count('전세') == 1
    categories, _, keywords = classify_policy(text, '', TAXONOMY)
    assert '부동산' in categories
    assert '전세' in keywords


def test_actual_chair_and_author_not_presidential_remarks():
    doc = next(d for d in raw('president_briefings') if d['url'].endswith('/2i27wGQS'))
    assert '1,200억원' in doc['paragraphs'][0]
    assert reported_subject(doc['paragraphs'][0]) == '임광현 비서실장'
    meta = meeting_metadata(doc['title'], doc['paragraphs'], doc['source_type'])
    assert meta['author'] == '전예현 부대변인'
    assert meta['chair'] == '임광현 비서실장'
    assert meta['meeting_type'] == '수석보좌관회의'
    assert not any(is_presidential_paragraph(p, doc['source_type'])[0] for p in doc['paragraphs'])


def test_real_presidential_staff_meeting_and_indirect_order():
    doc = next(d for d in raw('president_briefings') if d['url'].endswith('/DUDbJ2gY'))
    assert infer_speech_type(doc['title'], doc['source_type'], doc['full_text']).startswith('수석보좌관회의')
    meta = meeting_metadata(doc['title'], doc['paragraphs'], doc['source_type'])
    assert meta['chair'] == '이재명 대통령'
    assert meta['author'] == '김성완 대변인'
    assert is_presidential_paragraph(doc['paragraphs'][1], doc['source_type'])[2]
    doc = next(d for d in raw('president_briefings') if d['url'].endswith('/GEnsQ1U9'))
    i = next(i for i, p in enumerate(doc['paragraphs']) if '포인트의 활용' in p)
    speaker = reported_subject(doc['paragraphs'][i - 1])
    assert speaker == '이재명 대통령'
    p = doc['paragraphs'][i]
    assert is_presidential_paragraph(p, doc['source_type'], speaker) == (True, '대통령 발언·지시 브리핑', [])
    assert detect_directives(p, TAXONOMY)[0]
    assert not detect_directives('정부는 연내 개정 법안을 시행합니다.', TAXONOMY)[0]


def test_contiguous_briefing_quote_requires_previous_president_and_reporting_verb():
    doc = next(d for d in raw('president_briefings') if d['url'].endswith('/d0rBmJE3'))
    p = doc['paragraphs'][3]
    assert '주택이 유일한 투자 수단' in p
    assert is_presidential_paragraph(p, doc['source_type'], '이재명 대통령')[2][0] == '주택이 유일한 투자 수단일 경우 주거 불안정이 초래된다'
    assert not is_presidential_paragraph(p, doc['source_type'], '임광현 비서실장')[0]
    assert not is_presidential_paragraph(p, 'yonhap_news', '이재명 대통령')[0]


def test_other_persons_question_and_reported_request_are_not_presidential_orders():
    doc = next(d for d in raw('yonhap_news') if d['url'].endswith('AKR20261213016651001'))
    question = next(p for p in doc['paragraphs'] if '한 이용자가' in p)
    request = next(p for p in doc['paragraphs'] if '매수인 요청' in p)
    assert not is_presidential_paragraph(question, 'yonhap_news', '이재명 대통령')[0]
    assert not detect_directives(request, TAXONOMY)[0]


def test_ambiguous_loan_names_and_unclassified_directives():
    for term in ("버팀목", "디딤돌"):
        assert "부동산" not in classify_policy(f"동포 여러분의 든든한 {term}이 되겠습니다.", "", TAXONOMY)[0]
        assert "부동산" in classify_policy(f"{term} 대출 금리를 확인했습니다.", "", TAXONOMY)[0]
    assert classify_policy("고맙습니다.", "", TAXONOMY) == ([], [], [])
    assert detect_directives("확인해 주시기 바랍니다.", TAXONOMY)[1] == ["기타 지시"]
    assert "정책 시행" in detect_directives("신속히 시행해 주시기 바랍니다.", TAXONOMY)[1]


@pytest.mark.parametrize("party", ["국민의힘은", "더불어민주당은", "야당은"])
def test_party_criticizing_president_is_not_a_presidential_quote(party):
    text = f'{party} 이재명 대통령이 의원들과 회동한 것에 대해 "야당을 포섭하려는 꼼수"라고 비판했다.'
    assert not is_presidential_paragraph(text, "yonhap_news")[0]
    assert is_presidential_paragraph('이 대통령은 "야당은 물론 여당과도 대화하겠다"고 말했다.', "yonhap_news")[0]
