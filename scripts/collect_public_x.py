#!/usr/bin/env python3
"""Discover public presidential post URLs from public indexes; verify via X oEmbed.

No paid X API, authentication, proxy rotation or access-control circumvention.
Only link discovery on public indexes that permit the crawler; never copy their
commentary or quoted-post bodies into the official corpus. Fail closed.
"""
import json
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup
from raw_store import RAW_DIR, record_run, safe_write_raw

HANDLE = "jaemyung_lee"
UA = "DataBrew-LeeGPT/1.0 (+https://raspos.github.io/lee-gpt/)"
SOURCES = (
    "https://www.instalker.org/Jaemyung_Lee",
    "https://www.twstalker.com/Jaemyung_Lee",
    "https://www.jaemayhem.com/x",
)
X_HOSTS = {"x.com", "www.x.com", "twitter.com", "www.twitter.com"}
INDEX_HOSTS = {"instalker.org", "www.instalker.org", "twstalker.com", "www.twstalker.com", "jaemayhem.com", "www.jaemayhem.com"}
KST = timezone(timedelta(hours=9))
SOURCE = "대통령 공식 X (공개 링크·원문 확인)"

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
    author = urlparse(str(data.get("author_url", "")))
    if author.hostname not in X_HOSTS or author.path.strip("/").lower() != HANDLE:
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
    if p.find("blockquote"):
        return None
    for br in p.find_all("br"):
        br.replace_with("\n")
    body = p.get_text().strip()
    body = re.sub(r"https://t\.co/\S+", "", body).strip()
    if len(body) < 15 or re.search(r"(?:…|\.\.\.|Show more|Read more|더 보기|더보기)\s*$", body, re.I):
        return None
    # A self-post link inside the text can indicate a long-post preview rather than full text.
    if any(post_id(a.get("href", "")) == pid for a in p.find_all("a", href=True)):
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
    pending = sorted((pid for pid in candidates if pid not in known and "2025-06-04" <= post_date(pid) <= datetime.now(KST).date().isoformat()), key=int, reverse=True)[:40]
    rows = []
    for pid in pending:
        try:
            res = session.get("https://publish.x.com/oembed", params={
                "url": "https://x.com/Jaemyung_Lee/status/" + pid,
                "omit_script": "true", "hide_thread": "true", "dnt": "true",
            }, timeout=12)
            if res.status_code == 429:
                print("[public-x] oEmbed rate limited; stopping")
                break
            res.raise_for_status()
            row = verified_record(res.json(), pid, candidates[pid])
            if row:
                rows.append(row)
        except (requests.RequestException, ValueError) as e:
            print(f"[public-x] {pid}: {e}")
    if rows:
        safe_write_raw("official_x_posts.json", rows, source_label=SOURCE)
    else:
        record_run(SOURCE, fetched=0, status="unavailable" if not candidates else "empty",
                   note=f"공개 링크 {len(candidates)}개, 신규 확인 {len(pending)}개, 원문 확인 0개. 기존 원본 보존. " + "; ".join(errors)[:500], total=len(old))
    print(f"[public-x] links={len(candidates)} new_candidates={len(pending)} verified={len(rows)}")

if __name__ == "__main__":
    main()
