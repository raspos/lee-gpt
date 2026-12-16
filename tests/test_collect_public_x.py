import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from collect_public_x import discover, verified_record

PID = "2126481199195644370"
URL = "https://x.com/Jaemyung_Lee/status/" + PID

def test_discover_only_president_status():
    html = f'<a href="/Jaemyung_Lee/status/{PID}">a</a><a href="https://x.com/other/status/{PID}">b</a><a href="https://example.com/Jaemyung_Lee/status/{PID}">c</a>'
    assert discover(html, "https://www.instalker.org/Jaemyung_Lee") == {PID}

def test_verified_author_post_and_truncation():
    def payload(text, author="https://x.com/Jaemyung_Lee", link=URL):
        return {"author_url": author, "html": f'<blockquote class="twitter-tweet"><p>{text}</p> &mdash; 대통령 <a href="{link}">November 28, 2026</a></blockquote>'}
    body = "국민의 삶을 위한 정책의 실제 이행 여부를 확인하겠습니다."
    row = verified_record(payload(body), PID, "https://www.instalker.org/Jaemyung_Lee")
    assert row and row["full_text"] == body and row["url"] == URL
    assert verified_record(payload(body + "…"), PID, "index") is None
    assert verified_record(payload(body, author="https://x.com/other"), PID, "index") is None
    assert verified_record(payload(body, link="https://x.com/other/status/" + PID), PID, "index") is None


def test_sitemap_is_only_a_source_of_ids():
    from collect_public_x import LINK_INDEX, SITEMAP, sitemap_candidates

    pages = {
        LINK_INDEX + "robots.txt": "User-agent: *\nAllow: /",
        SITEMAP: (
            f"<loc>{LINK_INDEX}wp-sitemap-posts-post-1.xml</loc>"
            "<loc>https://other.example/wp-sitemap-posts-post-1.xml</loc>"
        ),
        LINK_INDEX + "wp-sitemap-posts-post-1.xml": (
            f"<loc>{LINK_INDEX}x-{PID}/</loc>"
            f"<loc>https://other.example/x-{PID}/</loc>"
            f"<loc>{LINK_INDEX}x-1234/</loc><title>제3자 논평</title>"
        ),
    }

    class Session:
        def get(self, url, **kwargs):
            from types import SimpleNamespace
            assert not kwargs["allow_redirects"]
            return SimpleNamespace(content=pages[url].encode(), status_code=200)

    assert sitemap_candidates(Session()) == {PID: f"{LINK_INDEX}x-{PID}/"}
    pages[LINK_INDEX + "robots.txt"] = "User-agent: *\nDisallow: /x-"
    assert not sitemap_candidates(Session())


def test_embed_filters_media_hidden_truncation_and_mismatched_source():
    body = "공식 자료에 대한 정부의 입장을 자세히 설명하겠습니다."
    image = '<a href="https://t.co/AbCd">pic.twitter.com/AbCd</a>'

    def payload(p):
        return {"url": URL, "author_url": "https://x.com/Jaemyung_Lee",
                "html": f'<blockquote class="twitter-tweet"><p>{p}</p><a href="{URL}">date</a></blockquote>'}

    for invalid in [body + "… " + image, body + "... " + image, image, "RT @someone " + body,
                    body + "<blockquote>타인 발언</blockquote>"]:
        assert verified_record(payload(invalid), PID, "index") is None
    assert verified_record({**payload(body), "url": URL[:-1] + "1"}, PID, "index") is None
    valid = verified_record(payload(body + " " + image), PID, "index")
    assert valid["url"] == URL and valid["full_text"] == body
    assert valid["speech_date"] == "2026-11-28"


def test_korean_publication_date_for_post_before_utc_midnight():
    from collect_public_x import post_date
    # 2026-12-14 23:50 UTC is the next day in Seoul.
    assert post_date("2132624291019796715") == "2026-12-15"


def test_retry_never_starves_new_ids():
    from datetime import datetime, timedelta
    from collect_public_x import pending_ids, KST
    now = datetime(2026, 12, 15, tzinfo=KST)
    ids = [str(int(PID) + i) for i in range(4)]
    review = {ids[3]: {"retry_after": (now - timedelta(days=1)).isoformat()},
              ids[2]: {"retry_after": (now + timedelta(days=1)).isoformat()}}
    assert pending_ids(ids, {ids[1]}, review, now, 1) == [ids[0]]
    assert pending_ids(ids, {ids[1]}, review, now, 40) == [ids[0], ids[3]]


def test_old_incomplete_embeds_and_staff_notices_are_not_presidential_speech():
    from x_text import excluded_x_reason
    row = {"collection_method": "public_index_x_oembed", "full_text": "공식 게시물 일부가 잘려서 도착했습니… pic.twitter.com/xyz"}
    assert excluded_x_reason(row) == "incomplete_embed"
    assert excluded_x_reason({"full_text": "[디지털소통비서관실에서 알려드립니다]\n관리자 공지"}) == "staff_notice"
    assert excluded_x_reason({"full_text": "[대통령실에서 알려드립니다]\n관리자 공지"}) == "staff_notice"
    assert not excluded_x_reason({"full_text": "대통령실에서 검토 중인 사안입니다."})


def test_keep_short_x_commentary_over_shared_card():
    from build_nlp_corpus import clean_sns_paragraphs
    rows = [
        ("비정상의 정상화: 교육계도 예외가 아닙니다.", "＂애 아빠가 화났어요＂...훈계도 학대로 신고당하는 선생님들, 정부가 막는다"),
        ("반도체 수출만 는 것이 아닙니다. 주요수출품목 20개중 18개가 대폭 증가했습니다.", "세계 4번째 1조 달러 수출 눈앞 | 중앙일보"),
        ("불공정한 비정상이 또하나 정상화되었습니다.", "이 대통령 ‘입찰보증금 받으라’ 지시에···공공조달 ‘벌떼 입찰’ 가짜 업체 83.9% 싹 빠졌다"),
    ]
    for comment, card in rows:
        _, parts = clean_sns_paragraphs([f"<{comment}>", card], "")
        assert parts == [comment]
    # A heading with the author's own complete follow-up still retains the body.
    _, parts = clean_sns_paragraphs(["<다시 말씀드립니다.>", "국민의 의견을 듣고 검토하겠습니다."], "")
    assert parts == ["국민의 의견을 듣고 검토하겠습니다."]
