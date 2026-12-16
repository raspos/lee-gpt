"""Cross-check a known public X status ID using two public embed APIs.

Direct status lookups only. Never discover links by crawling these hosts.
https://github.com/FxEmbed/FxEmbed/wiki/Status-Fetch-API
https://github.com/dylanpdx/BetterTwitFix#api
"""
import html
import re
import unicodedata
from datetime import datetime, timedelta, timezone

import requests
from bs4 import BeautifulSoup

from x_text import URL, NON_TEXT, authored_text, content_kind, embed_body


FX = "https://api.fxtwitter.com/Jaemyung_Lee/status/"
VX = "https://api.vxtwitter.com/Jaemyung_Lee/status/"
USER_ID = "106379129"
POST_ID = re.compile(r"[0-9]{17,20}")
KST = timezone(timedelta(hours=9))
PROFILE = r"https://(?:www\.)?(?:x|twitter)\.com/Jaemyung_Lee"


def _status_url(value, pid):
    return re.fullmatch(PROFILE + "/status/" + pid + r"/?(?:\?[^#]*)?", str(value), re.I)


def _body(text):
    # Fx expands links, vx omits or shortens them. Never append card titles,
    # quoted tweets, translations, replies or a community note to this text.
    if not isinstance(text, str) or "\ufffd" in text:
        return ""
    return re.sub(r"https?://\S+", "", unicodedata.normalize("NFC", text), flags=re.I).strip()


def _compact(text):
    return "".join(text.split())


def _matches_embed(embed, pid, text, *, attachments=(), trailing_link=False):
    """A truncated official preview must match the beginning of both copies."""
    if not isinstance(embed, dict) or not _status_url(embed.get("url"), pid):
        return False
    if not re.fullmatch(PROFILE + "/?", str(embed.get("author_url")), re.I):
        return False
    soup = BeautifulSoup(str(embed.get("html", "")), "html.parser")
    blocks = soup.select("blockquote.twitter-tweet")
    if len(blocks) != 1 or blocks[0].find("blockquote"):
        return False
    paragraphs = blocks[0].find_all("p", recursive=False)
    if len(paragraphs) != 1 or not any(
        _status_url(a.get("href"), pid) for a in blocks[0].find_all("a", recursive=False)
    ):
        return False
    para = paragraphs[0]
    short_links = [a["href"] for a in para.select('a[href^="https://t.co/"]')]
    for link in para.select('a[href^="https://t.co/"]'):
        link.decompose()
    preview = _compact(_body(para.get_text()))
    if attachments:
        # Identity alone never proves a media-only post. Match the actual X
        # attachment link and the file caption, including the empty caption.
        return bool(set(short_links).intersection(attachments)) and preview == _compact(text)
    prefix = re.sub(r"(?:…|\.{3}|Showmore|Readmore|더보기)$", "", preview, flags=re.I)
    if not prefix:
        return False
    full = _compact(text)
    # Some API responses silently omit the final ellipsis on a short preview.
    return full == preview or (
        prefix != preview and len(prefix) >= 10 and full.startswith(prefix)
        and (len(prefix) < len(full) or trailing_link)
    )


def _article_text(left, right):
    """A repeated article URL can append the card title to just one copy."""
    if _compact(_body(left)) == _compact(_body(right)):
        return _body(left)
    # Keep only the shared text. Do not accept a generic prefix match,
    # or a second link pointing to a different story.
    match = re.fullmatch(
        r"(.+\n\[출처\][^\n]+\n\[원본링크\]\s*-\s*)(https?://\S+)\s*\n\n[^\n]{1,140}\s+\2\s*",
        left, re.S)
    if match and _compact(match[1]) == _compact(_body(right)) and all(
            link == match[2] for link in URL.findall(right)):
        return _body(right)
    return None


def _edit_ids(fx, vx, pid):
    # An old revision must never replace the current one. Require agreement
    # on any reported aliases before using them for cross-service deduplication.
    left, right = fx.get("edit_history_tweet_ids", [pid]), vx.get("edit_history_tweet_ids", [pid])
    if not isinstance(left, list) or left != right or not left or left[-1] != pid:
        return None
    if not all(isinstance(i, str) and POST_ID.fullmatch(i) for i in left):
        return None
    return left if left == sorted(set(left), key=int) else None


def _kind(fx, vx):
    if fx.get("quote") or vx.get("qrt") or vx.get("qrtURL"):
        return "quote" if fx.get("quote") and (vx.get("qrt") or vx.get("qrtURL")) else "unknown"
    if fx.get("replying_to") or fx.get("replying_to_status") or vx.get("replyingTo") or vx.get("replyingToID"):
        return "reply" if fx.get("replying_to_status") and vx.get("replyingToID") else "unknown"
    if "replying_to_status" in fx and "replyingToID" in vx and "qrt" in vx:
        return "original"
    return "unknown"


def verify_copies(pid, fx_data, vx, *, observed_at, embed=None):
    """Return corroborated top-level text with provider provenance or None."""
    if not isinstance(pid, str) or not POST_ID.fullmatch(pid):
        return None
    if not isinstance(fx_data, dict) or fx_data.get("code") != 200 or not isinstance(vx, dict):
        return None
    fx = fx_data.get("tweet")
    if not isinstance(fx, dict) or not isinstance(fx.get("author"), dict):
        return None
    author = fx["author"]
    if (author.get("id") != USER_ID or str(author.get("screen_name")).lower() != "jaemyung_lee"
            or str(vx.get("user_screen_name")).lower() != "jaemyung_lee"):
        return None
    if (fx.get("id") != pid or vx.get("tweetID") != pid
            or not _status_url(fx.get("url"), pid) or not _status_url(vx.get("tweetURL"), pid)):
        return None
    timestamp = ((int(pid) >> 22) + 1288834974657) // 1000
    if fx.get("created_timestamp") != timestamp or vx.get("date_epoch") != timestamp:
        return None
    if any(item.get(k) for item in (fx, vx) for k in
           ("truncated", "is_truncated", "reposted_by", "retweet", "retweetURL", "retweeted_status", "article")):
        return None
    aliases = _edit_ids(fx, vx, pid)
    left, right = fx.get("text"), vx.get("text")
    if not aliases or any(not isinstance(s, str) or "\ufffd" in s for s in (left, right)):
        return None
    common = _article_text(left, right)
    if common is None:
        return None
    raw = fx.get("raw_text") or {}
    original = html.unescape(raw.get("text") or "") if isinstance(raw, dict) else ""
    media = (fx.get("media") or {}).get("all") or []
    kind = content_kind(left, media_types=[m.get("type") for m in media if isinstance(m, dict)])
    extra = {}
    if kind in NON_TEXT:
        # Require a real link in the original and an independently verified
        # official embed. A blank, inaccessible or clipped response fails.
        links = URL.findall(original)
        if (not links or authored_text(original) != common
                or not _matches_embed(embed, pid, common, attachments=links)):
            return None
        body = original
        extra["media_links"] = list(dict.fromkeys(
            [link for link in URL.findall(left) if link in URL.findall(right)] or links))
    else:
        body = embed_body(common)
        trailing_link = bool(re.search(r"https://t\.co/\w+\s*$", original)
                             and _compact(_body(original)) == _compact(body)
                             and re.search(r"https?://\S+\s*$", left))
        if not body or (embed is not None and not _matches_embed(embed, pid, body, trailing_link=trailing_link)):
            return None
    if original:
        extra["raw_post_text"] = original
    # Keep one provider's observation together. vx may have a different cache
    # timestamp. Never substitute zero or mix two snapshots of counters.
    metrics = {}
    for key in ("views", "likes", "reposts", "replies", "quotes", "bookmarks"):
        value = fx.get("retweets" if key == "reposts" else key)
        if type(value) is int and value >= 0:
            metrics[key] = value
    return {
        "post_id": pid, "edit_ids": aliases, "kind": _kind(fx, vx), "text": body,
        "content_kind": kind, **extra,
        "source": "fxtwitter_vxtwitter", "source_url": FX + pid, "corroboration_url": VX + pid,
        "embed_verified": embed is not None, "metrics": metrics or None,
        "metrics_at": observed_at if metrics else None,
    }


def _get(client, url, timeout):
    response = client.get(url, timeout=timeout, allow_redirects=False)
    if response.status_code in (404, 410):
        return None
    response.raise_for_status()
    if response.status_code != 200 or len(response.content) > 2_000_000:
        return None
    return response.json()


def fetch_verified_post(post_id, *, session=None, timeout=10, embed=None):
    """Propagate network/auth/rate errors so a batch can stop responsibly."""
    if not isinstance(post_id, str) or not POST_ID.fullmatch(post_id):
        return None
    client = session or requests
    fx = _get(client, FX + post_id, timeout)
    if not fx:
        return None
    observed = datetime.now(KST).isoformat(timespec="seconds")
    vx = _get(client, VX + post_id, timeout)
    return verify_copies(post_id, fx, vx, observed_at=observed, embed=embed)
