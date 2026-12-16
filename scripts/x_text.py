"""Screen archived X material before merging it with full official SNS records."""
import html
import re

URL = re.compile(r"https?://[^\s<>]+", re.I)
PICTURE = re.compile(r"(?:https?://)?pic\.(?:twitter|x)\.com/\S+", re.I)
FILENAME = re.compile(r"[^<>\n/\\]{1,160}\.(mp4|mov|m4v|webm|avi|mkv|png|jpe?g|gif|webp|mp3|wav)", re.I)
VIDEO_LINK = re.compile(r"https?://(?:(?:www\.|m\.)?youtube\.com|youtu\.be)/", re.I)
NON_TEXT = frozenset({"link_only", "media_only", "video_only"})
PARTIAL = re.compile(r"(?:…|\.{3}|Show more|Read more|더\s*보기)\s*$", re.I)
STAFF = re.compile(
    r"^[<「\[]?\s*(?:(?:디지털소통비서관실|대통령실|청와대)(?:에서)?\s*알려\s*드립니다"
    r"|(?:청와대|대통령실)\s*(?:홍보수석실|대변인실)\s*(?:팩트체크|공지|알림))"
)


def authored_text(text):
    return URL.sub("", PICTURE.sub("", text)).strip()


def file_extension(body):
    if body.startswith("<") and body.endswith(">"):
        body = body[1:-1].strip()
    elif any(c.isspace() for c in body):
        # A caption followed by a filename remains authored text.
        return ""
    match = FILENAME.fullmatch(body)
    return match[1].lower() if match else ""


def content_kind(text, *, media_types=()):
    """Classify attachments separately from the author's caption, even for short replies."""
    body = authored_text(html.unescape(text))
    extension = file_extension(body)
    if body and not extension:
        return "text"
    links = URL.findall(text)
    if ("video" in media_types or extension in {"mp4", "mov", "m4v", "webm", "avi", "mkv"}
            or any(VIDEO_LINK.match(u) for u in links)):
        return "video_only"
    if extension or media_types or PICTURE.search(text):
        return "media_only"
    return "link_only"


def embed_body(text):
    body = authored_text(text)
    if not body or file_extension(body) or PARTIAL.search(body) or re.match(r"^(?:RT|QT)\s+@", body):
        return ""
    return body


def excluded_x_reason(row):
    text = row.get("full_text", "").strip()
    if row.get("content_kind") in NON_TEXT or content_kind(text) in NON_TEXT:
        return "no_authored_text"
    if row.get("collection_method") == "public_index_x_oembed" and not embed_body(text):
        return "incomplete_embed"
    if STAFF.match(text):
        return "staff_notice"
    return ""


def current_x_posts(rows, edits):
    """Retain an earlier revision until the replacement has been verified."""
    known = {row["post_id"] for row in rows}
    for row in rows:
        pid = row["post_id"]
        target = pid
        while target in edits:
            successor = edits[target]
            if int(successor) <= int(target):
                raise ValueError("invalid edit sequence")
            target = successor
        if pid == target or target not in known:
            yield row
