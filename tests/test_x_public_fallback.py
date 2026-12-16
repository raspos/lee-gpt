import sys
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import x_public_fallback as fallback


PID = "2132710548496335209"
URL = f"https://x.com/Jaemyung_Lee/status/{PID}"
TIME = "2026-12-16T08:00:00+09:00"
PREVIEW = "이번 회의에서 국민 여러분께 약속한"
TEXT = PREVIEW + " 사항을\n하나씩 점검했습니다."


def copies():
    fx = {
        "id": PID, "url": URL, "author": {"id": "106379129", "screen_name": "Jaemyung_Lee"},
        "created_timestamp": 1797312793, "text": TEXT + " https://example.com/story",
        "likes": 1, "retweets": 0, "quotes": -1, "views": None, "bookmarks": True,
        "quote": {"text": "인용된 다른 사람의 발언"}, "replying_to_status": None,
    }
    vx = {
        "tweetID": PID, "tweetURL": URL.replace("x.com", "twitter.com"),
        "user_screen_name": "Jaemyung_Lee", "date_epoch": 1797312793, "text": TEXT,
        "qrt": {"text": "인용된 다른 사람의 발언"}, "likes": 400, "views": 40, "replyingToID": None,
    }
    embed = {
        "url": URL, "author_url": "https://x.com/Jaemyung_Lee",
        "html": ('<blockquote class="twitter-tweet"><p>' + PREVIEW +
                 '… <a href="https://t.co/pic">pic.twitter.com/img</a></p>'
                 f'<a href="{URL}?ref_src=abc">Date</a></blockquote>'),
    }
    return fx, vx, embed


def verify(fx, vx, embed):
    return fallback.verify_copies(PID, {"code": 200, "tweet": fx}, vx, embed=embed, observed_at=TIME)


def test_matching_long_text_excludes_quote_and_keeps_one_metric_snapshot():
    result = verify(*copies())
    assert result["text"] == TEXT
    assert result["kind"] == "quote"
    assert result["metrics"] == {"likes": 1, "reposts": 0}
    assert result["metrics_at"] == TIME
    assert result["source_url"] == fallback.FX + PID and result["corroboration_url"] == fallback.VX + PID
    assert result["embed_verified"]


@pytest.mark.parametrize(("index", "key", "value"), [
    (0, "id", PID[:-2] + "00"), (1, "tweetID", int(PID)), (0, "author", None),
    (0, "author", {"id": "unknown", "screen_name": "Jaemyung_Lee"}),
    (1, "user_screen_name", "someone_else"), (1, "tweetURL", URL + "/photo/1"),
    (0, "url", URL.replace("x.com", "x.com.example.org")), (0, "created_timestamp", 0),
    (1, "date_epoch", 0), (0, "text", TEXT + "…"), (1, "text", TEXT + " 다른 주장"),
    (1, "retweet", {"text": TEXT}), (0, "reposted_by", {"name": "Someone"}),
    (1, "truncated", True), (0, "article", {"title": TEXT}),
    (2, "url", URL + "1"), (2, "author_url", "https://x.com/fake"),
    (2, "html", '<blockquote class="twitter-tweet"><p>무관한 내용</p></blockquote>'),
])
def test_do_not_publish_uncorroborated_records(index, key, value):
    inputs = copies()
    inputs[index][key] = value
    assert verify(*inputs) is None


def test_edit_aliases_and_nontruncated_embed_disagreement():
    fx, vx, embed = copies()
    fx["edit_history_tweet_ids"] = [str(int(PID) - 1), PID]
    assert verify(fx, vx, embed) is None
    vx["edit_history_tweet_ids"] = fx["edit_history_tweet_ids"]
    assert verify(fx, vx, embed)["edit_ids"] == fx["edit_history_tweet_ids"]
    embed["html"] = embed["html"].replace("…", "")
    assert verify(fx, vx, embed) is None
    assert not verify(fx, vx, None)["embed_verified"]


def test_matching_silently_clipped_api_bodies_are_not_a_complete_post():
    fx, vx, embed = copies()
    fx["text"] = vx["text"] = PREVIEW
    assert verify(fx, vx, embed) is None


@pytest.mark.parametrize("text", [TEXT + "… https://t.co/image", "RT @other " + TEXT, "", "https://t.co/media"])
def test_same_but_invalid_text(text):
    fx, vx, embed = copies()
    fx["text"] = vx["text"] = text
    assert verify(fx, vx, None) is None


def test_block_and_non_numeric_id_stop_before_second_request():
    class Blocked:
        requests_made = []

        def get(self, url, **kwargs):
            self.requests_made.append(url)
            assert kwargs["allow_redirects"] is False
            response = requests.Response()
            response.status_code = 429
            return response

    client = Blocked()
    assert fallback.fetch_verified_post(PID + "/other", session=client) is None
    with pytest.raises(requests.HTTPError):
        fallback.fetch_verified_post(PID, session=client)
    assert client.requests_made == [fallback.FX + PID]
