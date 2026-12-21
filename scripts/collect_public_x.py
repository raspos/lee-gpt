#!/usr/bin/env python3
"""Discover public presidential post URLs from public indexes; verify via X oEmbed.

No paid X API, authentication, proxy rotation or access-control circumvention.
Only link discovery on public indexes that permit the crawler; never copy their
commentary or quoted-post bodies into the official corpus. Fail closed.
"""
import json
import os
import re
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup
from tracker_archive import TRACKER, SOURCE as TRACKER_SOURCE, sync_archive
from x_text import NON_TEXT, content_kind, embed_body
from raw_store import ROOT, RAW_DIR, record_run, safe_write_raw

HANDLE = "jaemyung_lee"
UA = "DataBrew-LeeGPT/1.0 (+https://leegpt.databrew.co.kr/)"
SOURCES = ("https://www.jaemayhem.com/x",)
# Historical link parsers still accept the old domains. Do not contact these
# indexes again unless the operators explicitly allow access.
SUSPENDED = {
    "www.instalker.org": "2026-12-21 공개 목록 HTTP 403",
    "www.twstalker.com": "2026-12-21 robots.txt HTTP 403",
}
X_HOSTS = {"x.com", "www.x.com", "twitter.com", "www.twitter.com"}
INDEX_HOSTS = {"instalker.org", "www.instalker.org", "twstalker.com", "www.twstalker.com", "jaemayhem.com", "www.jaemayhem.com"}
KST = timezone(timedelta(hours=9))
SOURCE = "대통령 공식 X (공개 링크·원문 확인)"
LINK_INDEX = "https://banronnote.com/"
SITEMAP = LINK_INDEX + "wp-sitemap.xml"


def sitemap_links(xml, pattern):
    # Only absolute <loc> URLs on the allowlisted origin. No article text,
    # publication dates, comments or embedded media from the third party.
    for url in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", xml, flags=re.I):
        if re.fullmatch(re.escape(LINK_INDEX) + pattern, url):
            yield url


def sitemap_candidates(session):
    robot = session.get(LINK_INDEX + "robots.txt", timeout=10, allow_redirects=False)
    if robot.status_code != 200:
        raise ValueError(f"robots.txt unavailable: {robot.status_code}")
    policy = RobotFileParser()
    policy.parse(robot.content.decode("utf-8", "replace").splitlines())

    def read(url):
        if not policy.can_fetch(UA, url):
            raise ValueError("sitemap disallowed")
        response = session.get(url, timeout=15, allow_redirects=False)
        if response.status_code != 200 or len(response.content) > 5_000_000:
            raise ValueError(f"sitemap unavailable: {response.status_code}")
        return response.content.decode("utf-8", "replace")

    candidates = {}
    pages = list(sitemap_links(read(SITEMAP), r"wp-sitemap-posts-post-\d+\.xml"))
    for page in pages[-3:]:
        for url in sitemap_links(read(page), r"x-\d{17,20}/"):
            if policy.can_fetch(UA, url):
                candidates[url.rstrip("/").rsplit("-", 1)[-1]] = url
    return candidates


def pending_ids(candidates, known, review, now, limit):
    """Prioritize unseen posts, then retry older failures without starving the backlog."""
    eligible = []
    for pid in candidates:
        if pid in known or not ("2025-06-04" <= post_date(pid) <= now.date().isoformat()):
            continue
        item = review.get(pid, {})
        after = item.get("retry_after", "")
        if after <= now.isoformat():
            eligible.append(pid)
    return sorted(eligible, key=lambda pid: (pid in review, -int(pid)))[:limit]

def post_id(url):
    u = urlparse(url)
    if u.scheme != "https" or u.hostname not in X_HOSTS | INDEX_HOSTS:
        return None
    m = re.fullmatch(r"/jaemyung_lee/status/(\d{17,20})/?", u.path, re.I)
    return m.group(1) if m else None

def post_date(pid):
    return datetime.fromtimestamp(((int(pid) >> 22) + 1288834974657) / 1000, KST).date().isoformat()

def discover(html, url):
    soup = BeautifulSoup(html, "html.parser")
    found = set()
    for a in soup.select("a[href]"):
        pid = post_id(urljoin(url, a["href"]))
        if pid:
            found.add(pid)
    return found

def get_public_index(session, url):
    if url not in SOURCES:
        raise ValueError("수집 대상 외 경로")
    root = urlparse(url)
    robots = f"{root.scheme}://{root.netloc}/robots.txt"
    r = session.get(robots, timeout=10, allow_redirects=False)
    if r.status_code == 200:
        if re.search(r"<(?:html|!doctype html)\b", r.text, re.I):
            raise ValueError("robots.txt 응답 형식 오류")
        rp = RobotFileParser()
        rp.parse(r.text.splitlines())
        if not rp.can_fetch(UA, url):
            raise ValueError("robots.txt disallows collection")
    elif r.status_code not in (404, 410):
        raise ValueError(f"robots.txt unavailable: {r.status_code}")
    r = session.get(url, timeout=15, allow_redirects=False)
    if r.status_code != 200:
        raise ValueError(f"목록 HTTP {r.status_code}")
    return discover(r.text, r.url)

def verified_record(data, pid, discovery_url):
    if not isinstance(data, dict) or ("url" in data and post_id(str(data["url"])) != pid):
        return None
    author = urlparse(str(data.get("author_url", "")))
    if author.scheme != "https" or author.hostname not in X_HOSTS or author.path.strip("/").lower() != HANDLE:
        return None
    soup = BeautifulSoup(str(data.get("html", "")), "html.parser")
    block = soup.select_one("blockquote.twitter-tweet")
    if not block:
        return None
    p = block.find("p", recursive=False)
    if not p:
        return None
    links = [a for a in block.find_all("a", href=True) if a.find_parent("p") is None]
    if not any(post_id(a["href"]) == pid and urlparse(a["href"]).hostname in X_HOSTS for a in links):
        return None
    # Ignore quoted posts, pure reposts, media-only and visibly truncated previews.
    if block.find("blockquote") or len(block.find_all("p", recursive=False)) != 1:
        return None
    if any(post_id(a.get("href", "")) == pid for a in p.find_all("a", href=True)):
        return None
    # A media card after an ellipsis can hide that X returned only a preview.
    for link in p.find_all("a", href=True):
        if re.search(r"(?:…|\.{3}|Show more|Read more|더\s*보기)\s*$",
                     link.get_text(strip=True), re.I):
            return None
        if urlparse(link["href"]).hostname == "t.co":
            link.decompose()
    for br in p.find_all("br"):
        br.replace_with("\n")
    body = embed_body(p.get_text())
    if not body:
        return None
    dt = post_date(pid)
    if not ("2025-06-04" <= dt <= datetime.now(KST).date().isoformat()):
        return None
    return x_record(body, pid, discovery_url)


def x_record(body, pid, discovery_url):
    dt = post_date(pid)
    paras = [v.strip() for v in re.split(r"\n\s*\n", body) if v.strip()]
    return {
        "source_id": "x_post_" + pid, "post_id": pid,
        "source_org": "대통령 공식 X (@Jaemyung_Lee)", "source_type": "official_x",
        "kind": "unknown", "title": body.splitlines()[0][:65],
        "speech_date": dt, "published_date": dt,
        "url": "https://x.com/Jaemyung_Lee/status/" + pid,
        "speaker": "이재명 대통령", "paragraphs": paras, "full_text": body,
        "collection_method": "public_index_x_oembed",
        "discovery_url": discovery_url,
        "text_verification": "official_embed_text_no_visible_truncation",
    }

FEED = ROOT / "public/data/x_posts.json"
ID = re.compile(r"[1-9][0-9]{16,19}")


def tracker_index(data):
    """Use only identity and edit aliases from the legacy tracker, never its prose."""
    latest, reposts = {}, set()
    for post in data["posts"]:
        if post.get("supplemental") or post.get("author", {}).get("handle", "").lower() != HANDLE:
            continue
        ids = {post["id"], post["latest_id"], *post.get("edit_ids", [])}
        if not all(isinstance(i, str) and ID.fullmatch(i) for i in ids):
            raise ValueError("invalid tracker ID")
        if post["kind"] == "repost":
            reposts.update(ids)
        else:
            for i in ids:
                latest[i] = post["latest_id"]
    return latest, reposts


def discover_all(session):
    from x_discovery import discover_additional
    candidates, errors, counts = {}, [], {}
    for name, fetch in [("반론노트", lambda: sitemap_candidates(session))] + [
        (urlparse(url).hostname, lambda url=url: dict.fromkeys(get_public_index(session, url), url))
        for url in SOURCES
    ]:
        try:
            ids = fetch()
            if not ids:
                raise ValueError("대상 계정 링크 없음")
            counts[name] = len(ids)
            for pid, origin in ids.items():
                candidates.setdefault(pid, origin)
        except requests.RequestException as exc:
            errors.append(f"{name} 조회 실패 ({type(exc).__name__})")
        except ValueError as exc:
            errors.append(f"{name} 조회 실패 ({exc})")
    more, warnings = discover_additional(session, counts=counts)
    errors.extend(warnings)
    for pid, url in more.items():
        candidates.setdefault(pid, url)
    return candidates, counts, errors


def alias_index(session, errors):
    try:
        response = session.get(TRACKER, timeout=20, allow_redirects=False)
        response.raise_for_status()
        if response.status_code != 200:
            raise ValueError("unexpected archive response")
        data = response.json()
        index = tracker_index(data)
        sync_archive(data, RAW_DIR / "official_x_posts.json")
        return index
    except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError):
        note = "X 트래커 공개 원장 확인 불가 · 기존 원본 보존"
        record_run(TRACKER_SOURCE, fetched=0, status="unavailable", note=note)
        errors.append(note)
        return {}, set()


def make_fallback(result, pid, origin):
    if not result or result.get("source") != "fxtwitter_vxtwitter":
        return None
    canonical = result["post_id"]
    aliases = result.get("edit_ids") or [canonical]
    if (pid not in aliases or canonical not in aliases or not all(ID.fullmatch(i) for i in aliases)
            or result.get("kind") not in ("unknown", "original", "quote", "reply")):
        return None
    original = result.get("text") or ""
    category = result.get("content_kind", "text")
    if category in NON_TEXT:
        if not result.get("embed_verified") or not result.get("media_links") or content_kind(original) == "text":
            return None
        body = original
    else:
        body = embed_body(original)
    if not body or not "2025-06-04" <= post_date(canonical) <= datetime.now(KST).date().isoformat():
        return None
    row = x_record(body, canonical, origin)
    row["content_kind"] = category
    for key in ("media_links", "raw_post_text"):
        if result.get(key):
            row[key] = result[key]
    if category in NON_TEXT:
        row["paragraphs"] = []
    row.update(kind=result["kind"], edit_ids=aliases, collection_method="public_x_crosscheck",
               text_verification="crosschecked_with_embed" if result.get("embed_verified") else "crosschecked",
               verification_urls=[result["source_url"], result["corroboration_url"]],
               metrics=result.get("metrics"), metrics_at=result.get("metrics_at"))
    return row


def probe(session, pid, origin, stopped, errors):
    from x_public_fallback import fetch_verified_post
    time.sleep(0.4)
    embed, direct, alternate = None, None, None
    if "oembed" not in stopped:
        try:
            res = session.get("https://publish.x.com/oembed", params={
                "url": "https://x.com/Jaemyung_Lee/status/" + pid,
                "omit_script": "true", "hide_thread": "true", "dnt": "true",
            }, timeout=12)
            res.raise_for_status()
            embed = res.json()
            direct = verified_record(embed, pid, origin)
        except (requests.RequestException, ValueError) as exc:
            if getattr(getattr(exc, "response", None), "status_code", 0) in (401, 403, 429):
                errors.append("X oEmbed 요청 제한")
                stopped.add("oembed")
    if "crosscheck" not in stopped:
        try:
            result = fetch_verified_post(pid, session=session, embed=embed)
            alternate = make_fallback(result, pid, origin)
        except (requests.RequestException, ValueError) as exc:
            if getattr(getattr(exc, "response", None), "status_code", 0) in (401, 403, 429):
                errors.append("공개 원문 대조 요청 제한")
                stopped.add("crosscheck")
    return alternate or direct


def write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def feed_posts(rows):
    # Only recent, individually verified records. Historical CSV and unverified
    # candidates never become an unchecked export of the old archive.
    posts = []
    for row in rows:
        if row.get("text_verification") not in ("official_embed_text_no_visible_truncation",
                                                 "crosschecked_with_embed", "crosschecked"):
            continue
        category = row.get("content_kind") or content_kind(row["full_text"])
        if row.get("kind") == "repost":
            continue
        links = row.get("media_links", [])
        if category in NON_TEXT:
            # Older verified embeds stored only the visible picture permalink.
            # Keep it as an attachment without reinterpreting CSV or plain URLs.
            if (category == "media_only" and row.get("collection_method") == "public_index_x_oembed"
                    and row["text_verification"] == "official_embed_text_no_visible_truncation"
                    and re.fullmatch(r"pic\.twitter\.com/[a-zA-Z0-9]+", row["full_text"])):
                links = ["https://" + row["full_text"]]
            elif not links or row["text_verification"] != "crosschecked_with_embed":
                continue
        elif not embed_body(row["full_text"]):
            continue
        pid = row["post_id"]
        posts.append({"id": pid, "edit_ids": row.get("edit_ids") or [pid],
                      "content_kind": category,
                      **({"media_links": links} if links else {}),
                      "kind": row["kind"] if row.get("collection_method") == "public_x_crosscheck" else "unknown",
                      "text": row["full_text"], "url": row["url"], "verification": row["text_verification"],
                      "metrics": row.get("metrics"), "metrics_at": row.get("metrics_at")})
    return posts


def publish_feed(rows, review, counts, errors, checked, added, available, failed):
    posts = feed_posts(rows)
    warnings = []
    if not available:
        warnings.append("공개 게시물 목록 확인 실패")
    if failed:
        warnings.append("이번 확인에서 검증 가능한 신규 원문을 확보하지 못했습니다.")
    if review:
        warnings.append(f"검증을 보류한 후보 {len(review)}건은 게시물 수에 더하지 않습니다.")
    if errors:
        warnings.append(f"일부 수집 경로 오류 {len(errors)}건")
    status = "failed" if not available or failed else "partial" if warnings else "ok"
    feed = {"version": 1, "handle": "Jaemyung_Lee", "status": status,
            "checked_at": checked, "added": added, "pending": len(review),
              "indexes": counts, "suspended_indexes": SUSPENDED, "warnings": warnings, "posts": posts}
    write_json(FEED, feed)
    return feed


def collect(session, *, refresh=False, retry_held=False):
    from x_discovery import find_edits
    candidates, counts, errors = discover_all(session)
    # Do not issue a second request to a failed profile for edit history.
    if "Nitter" not in counts:
        find_edits = lambda *_: {}
    latest, reposts = alias_index(session, errors)
    return process_batch(session, candidates, counts, errors, latest, reposts, refresh, find_edits, probe,
                         retry_held=retry_held)


def process_batch(session, candidates, counts, errors, latest, reposts, refresh, find_edits, lookup,
                  *, retry_held=False):
    file = RAW_DIR / "official_x_posts.json"
    review_file = RAW_DIR / "_x_review.json"
    old = json.loads(file.read_text(encoding="utf-8"))
    review = json.loads(review_file.read_text(encoding="utf-8")) if review_file.exists() else {}
    print(f"[public-x] discovery={counts} errors={errors}")
    available = bool(candidates)
    previous = {row["post_id"]: row for row in old}
    if len(previous) != len(old) or len({row["source_id"] for row in old}) != len(old):
        raise ValueError("duplicate X archive identities")
    known = {i for row in old for i in [row["post_id"], *row.get("edit_ids", [])]}
    known.update(latest[i] for i in list(known) if i in latest)
    for pid in latest.values():
        candidates.setdefault(pid, TRACKER)
    for pid, item in review.items():
        candidates.setdefault(pid, item["discovery_url"])
    candidates = {latest.get(pid, pid): url for pid, url in candidates.items()
                  if ID.fullmatch(pid) and pid not in reposts}
    review = {latest.get(pid, pid): item for pid, item in review.items()
              if pid not in reposts and latest.get(pid, pid) not in known}
    now = datetime.now(KST)
    limit = 400 if refresh else 40
    schedule = {} if (refresh or retry_held) else review
    pending = pending_ids(candidates, known, schedule, now, limit)
    edits_file = RAW_DIR / "_x_edits.json"
    edits = json.loads(edits_file.read_text(encoding="utf-8")) if edits_file.exists() else {}
    try:
        # Also recheck recent versions once the author's edit window has passed.
        recent = [i for i in sorted(known, reverse=True)
                  if i not in latest and post_date(i) >= (now - timedelta(days=1)).date().isoformat()]
        edits.update(find_edits(session, list(dict.fromkeys(
            [i for i in pending if i not in latest and i not in edits] + recent))))
    except (requests.RequestException, ValueError) as exc:
        errors.append(f"공개 수정 이력 확인 제한 ({type(exc).__name__})")
    for alias, target in edits.items():
        while target in edits:
            target = edits[target]
        if alias in candidates or alias in known:
            candidates.setdefault(target, candidates.get(alias, f"https://www.nitter.cf/Jaemyung_Lee/status/{target}"))
            candidates.pop(alias, None)
            review.pop(alias, None)
    write_json(edits_file, edits)
    pending = pending_ids(candidates, known, schedule, now, limit)
    new_attempts = any(pid not in review or review[pid]["reason"] == "queued" for pid in pending)
    # Never drop IDs discovered in a burst when the index rotates before next run.
    for pid in pending_ids(candidates, known, {}, now, len(candidates)):
        review.setdefault(pid, {"reason": "queued", "discovery_url": candidates[pid]})
    print(f"[public-x] pending={len(pending)} backlog={len(review)}")
    stopped, rows = set(), {}
    stats = Counter()
    for pid in pending:
        origin = candidates[pid]
        row = lookup(session, pid, origin, stopped, errors)
        if row:
            aliases = {row["post_id"], *row.get("edit_ids", [])}
            if not known.intersection(aliases):
                rows[row["post_id"]] = row
                known.update(aliases)
                stats[row["text_verification"]] += 1
            for i in aliases:
                review.pop(i, None)
        else:
            review[pid] = {"reason": "incomplete_or_unverified", "discovery_url": origin,
                           "retry_after": (now + timedelta(days=1)).isoformat(timespec="seconds")}
            stats["held"] += 1
        if len(stopped) == 2:
            break
        if sum(stats.values()) % 20 == 0:
            print("[public-x]", dict(stats))
    # A manually requested historical check may enrich an existing full
    # embed without replacing its stored body or its primary URL.
    enriched = []
    if refresh:
        for pid, existing in previous.items():
            if existing.get("text_verification") != "official_embed_text_no_visible_truncation":
                continue
            origin = existing["discovery_url"]
            row = lookup(session, pid, origin, stopped, errors)
            if (row and row["post_id"] == pid and row.get("collection_method") == "public_x_crosscheck"
                    and re.sub(r"\s+", "", row["full_text"]) == re.sub(r"\s+", "", existing["full_text"])):
                enriched.append({**existing, **{k: row[k] for k in ("kind", "edit_ids", "collection_method",
                    "text_verification", "verification_urls", "metrics", "metrics_at")}})
    # Keep the original raw objects byte-for-byte equivalent during enrichment.
    enrichment_path = RAW_DIR / "_x_enrichment.json"
    metadata = json.loads(enrichment_path.read_text(encoding="utf-8")) if enrichment_path.exists() else {}
    for row in enriched:
        metadata[row["post_id"]] = {k: row[k] for k in ("kind", "edit_ids", "collection_method",
            "text_verification", "verification_urls", "metrics", "metrics_at")}
    if enriched:
        write_json(enrichment_path, metadata)
    updates = [*rows.values(), *enriched]
    total = len(old)
    if rows:
        total = safe_write_raw(file.name, list(rows.values()), source_label=SOURCE)
    write_json(review_file, review)
    checked = datetime.now(KST).isoformat(timespec="seconds")
    feed = publish_feed(archive_rows(file, metadata, edits), review, counts, errors,
                        checked, len(rows), available, bool((new_attempts or len(stopped) == 2) and not rows))
    note = (f"공개 목록 {sum(counts.values())}개 링크(중복 포함), 트래커 수정 이력 대조 후 "
            f"신규 {len(rows)}건, 기존 정보 보완 {len(enriched)}건, 검증 보류 {len(review)}건. "
            "X 공식 임베드 또는 공개 원문 두 경로의 작성자·ID·본문을 대조합니다. "
            "공개 목록이 모든 게시물을 포함하지는 않습니다.")
    note += " 자동 요청 중단 · " + " · ".join(f"{k} {v}" for k, v in SUSPENDED.items())
    status = {"failed": "unavailable", "partial": "partial",
              "ok": "ok" if updates else "unchanged"}[feed["status"]]
    record_run(SOURCE, fetched=len(updates), new=len(rows), total=total, status=status,
               note=note + (" " + " · ".join(errors)[:360] if errors else ""))
    print(f"[public-x] added={len(rows)} enriched={len(enriched)} held={len(review)} status={feed['status']} {stats}")
    return feed


def archive_rows(file, metadata, edits):
    archive = [{**r, **metadata.get(r["post_id"], {})} for r in json.loads(file.read_text(encoding="utf-8"))]
    by_id = {r["post_id"]: r for r in archive}
    for alias, target in edits.items():
        while target in edits:
            target = edits[target]
        if target in by_id:
            current = by_id[target]
            current["edit_ids"] = sorted({*current.get("edit_ids", []), alias, target}, key=int)
            by_id.pop(alias, None)
    return list(by_id.values())


def main():
    session = requests.Session()
    session.headers["User-Agent"] = UA
    collect(session, refresh=os.environ.get("LEEGPT_X_BACKFILL") == "1",
            retry_held=os.environ.get("LEEGPT_X_RETRY_HELD") == "1")


if __name__ == "__main__":
    main()
