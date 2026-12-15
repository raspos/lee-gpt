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
from x_text import embed_body
from raw_store import RAW_DIR, record_run, safe_write_raw

HANDLE = "jaemyung_lee"
UA = "DataBrew-LeeGPT/1.0 (+https://leegpt.databrew.co.kr/)"
SOURCES = (
    "https://www.instalker.org/Jaemyung_Lee",
    "https://www.twstalker.com/Jaemyung_Lee",
    "https://www.jaemayhem.com/x",
)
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
    root = urlparse(url)
    robots = f"{root.scheme}://{root.netloc}/robots.txt"
    r = session.get(robots, timeout=10)
    if r.status_code == 200:
        rp = RobotFileParser()
        rp.parse(r.text.splitlines())
        if not rp.can_fetch(UA, url):
            raise ValueError("robots.txt disallows collection")
    elif r.status_code not in (404, 410):
        raise ValueError(f"robots.txt unavailable: {r.status_code}")
    r = session.get(url, timeout=15)
    r.raise_for_status()
    if urlparse(r.url).hostname not in INDEX_HOSTS:
        raise ValueError("unexpected index redirect")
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
    paras = [v.strip() for v in re.split(r"\n\s*\n", body) if v.strip()]
    return {
        "source_id": "x_post_" + pid, "post_id": pid,
        "source_org": "대통령 공식 X (@Jaemyung_Lee)", "source_type": "official_x",
        "kind": "original", "title": body.splitlines()[0][:65],
        "speech_date": dt, "published_date": dt,
        "url": "https://x.com/Jaemyung_Lee/status/" + pid,
        "speaker": "이재명 대통령", "paragraphs": paras, "full_text": body,
        "collection_method": "public_index_x_oembed",
        "discovery_url": discovery_url,
        "text_verification": "official_embed_text_no_visible_truncation",
    }

def main():
    session = requests.Session()
    session.headers["User-Agent"] = UA
    file = RAW_DIR / "official_x_posts.json"
    old = json.loads(file.read_text(encoding="utf-8")) if file.exists() else []
    known = {str(row.get("post_id")) for row in old}
    candidates = {}
    errors = []
    review_file = RAW_DIR / "_x_review.json"
    review = json.loads(review_file.read_text(encoding="utf-8")) if review_file.exists() else {}
    review = {pid: item for pid, item in review.items() if pid not in known}
    try:
        candidates.update(sitemap_candidates(session))
        print(f"[public-x] sitemap: {len(candidates)} links")
    except (requests.RequestException, ValueError) as exc:
        errors.append(f"공개 사이트맵 확인 실패 ({type(exc).__name__})")
    sitemap_count = len(candidates)
    for url in SOURCES:
        try:
            ids = get_public_index(session, url)
            print(f"[public-x] {url}: {len(ids)} links")
            for pid in ids:
                candidates.setdefault(pid, url)
        except (requests.RequestException, ValueError) as e:
            errors.append(f"{url}: {e}")
            print(f"[public-x] {errors[-1]}")
    # Bounded recent-first collection, without repeatedly fetching known posts.
    limit = 400 if os.environ.get("LEEGPT_X_BACKFILL") == "1" else 40
    pending = pending_ids(candidates, known, review, datetime.now(KST), limit)
    rows = []
    stats = Counter()
    for pid in pending:
        time.sleep(0.4)
        now = datetime.now(KST)
        reason = "incomplete_or_unverified"
        try:
            res = session.get("https://publish.x.com/oembed", params={
                "url": "https://x.com/Jaemyung_Lee/status/" + pid,
                "omit_script": "true", "hide_thread": "true", "dnt": "true",
            }, timeout=12)
            if res.status_code in (401, 403, 429):
                errors.append(f"X oEmbed HTTP {res.status_code} · 추가 요청 중단")
                break
            res.raise_for_status()
            row = verified_record(res.json(), pid, candidates[pid])
            if row:
                rows.append(row)
                review.pop(pid, None)
        except (requests.RequestException, ValueError):
            row = None
            reason = "request_error"
        if not row:
            wait = 1 if reason == "request_error" else 14
            review[pid] = {"reason": reason, "discovery_url": candidates[pid],
                           "retry_after": (now + timedelta(days=wait)).isoformat(timespec="seconds")}
        stats["verified" if row else reason] += 1
        if sum(stats.values()) % 20 == 0:
            print("[public-x]", dict(stats))
        if stats["request_error"] >= 10 and stats["request_error"] == sum(stats.values()):
            errors.append("X oEmbed 응답 오류 반복 · 추가 요청 중단")
            break
    total = len(old)
    if rows:
        total = safe_write_raw("official_x_posts.json", rows, source_label=SOURCE)
    review_file.write_text(json.dumps(review, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    note = (f"링크 후보 {len(candidates)}개(반론노트 공개 사이트맵 {sitemap_count}개 포함). "
            f"이번 대조 {sum(stats.values())}개 중 X 공식 임베드 확인 {len(rows)}개, "
            f"본문 잘림·검증 미충족 {stats['incomplete_or_unverified']}개, 요청 오류 {stats['request_error']}개. "
            "외부 목록에서는 게시물 번호만 수집하며 전체 게시물 수를 뜻하지 않습니다.")
    status = "ok" if rows else ("unavailable" if not candidates or (pending and not stats["incomplete_or_unverified"]) else "empty")
    record_run(SOURCE, fetched=len(rows), new=len(rows), total=total, status=status,
               note=note + (" " + " · ".join(errors)[:400] if errors else ""))
    print(f"[public-x] links={len(candidates)} new_candidates={len(pending)} verified={len(rows)}")

if __name__ == "__main__":
    main()
