"""Screen archived X material before merging it with full official SNS records."""
import re

MEDIA = re.compile(r"(?:https?://)?pic\.twitter\.com/\S+|https://t\.co/\S+", re.I)
PARTIAL = re.compile(r"(?:…|\.{3}|Show more|Read more|더\s*보기)\s*$", re.I)
STAFF = re.compile(
    r"^[<「\[]?\s*(?:(?:디지털소통비서관실|대통령실|청와대)(?:에서)?\s*알려\s*드립니다"
    r"|(?:청와대|대통령실)\s*(?:홍보수석실|대변인실)\s*(?:팩트체크|공지|알림))"
)


def embed_body(text):
    body = MEDIA.sub("", text).strip()
    if len(body) < 15 or PARTIAL.search(body) or re.match(r"^(?:RT|QT)\s+@", body):
        return ""
    return body


def excluded_x_reason(row):
    text = row.get("full_text", "").strip()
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
