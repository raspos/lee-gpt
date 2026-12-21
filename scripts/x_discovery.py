"""Discover account-specific status IDs. External page text is never evidence.

Only visit a public profile and a public link feed, plus bounded older pages
on the same paths. The collector independently checks each post and author.
"""
import os
import re
import time
from urllib.parse import urljoin
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup

PROFILE = "https://www.nitter.cf/Jaemyung_Lee"
FEED = "https://t.me/s/batbat_field"
PROFILE_LINK = re.compile(r"/Jaemyung_Lee/status/([0-9]{17,20})/?(?:#m)?", re.I)
X_LINK = re.compile(
    r"https://(?:www\.)?(?:x|twitter)\.com/Jaemyung_Lee/status/([0-9]{17,20})/?(?:[?#].*)?", re.I
)


def _read(session, url, *, robots=False):
    with session.get(url, timeout=12, allow_redirects=False, stream=True) as response:
        if robots and response.status_code in (404, 410):
            return ""
        if response.status_code != 200:
            raise ValueError(f"HTTP {response.status_code}")
        data = bytearray()
        for chunk in response.iter_content(65536):
            data.extend(chunk)
            if len(data) > 2_000_000:
                raise ValueError("응답 크기 초과")
    return data.decode("utf-8", "replace")


def _profile_page(soup):
    links = {}
    for a in soup.select("a.tweet-link[href]"):
        match = PROFILE_LINK.fullmatch(a["href"])
        if match:
            pid = match.group(1)
            links[pid] = PROFILE + "/status/" + pid
    if not links:
        raise ValueError("계정 게시물 링크 없음")
    # Never fetch arbitrary destinations from third-party HTML.
    older = soup.find("a", href=re.compile(r"^/Jaemyung_Lee\?cursor=[a-zA-Z0-9%_=-]{1,512}$"))
    return links, urljoin(PROFILE, older["href"]) if older else None


def _feed_page(soup):
    links = {}
    messages = soup.find_all(attrs={"data-post": re.compile(r"^batbat_field/[0-9]+$")})
    if not messages:
        raise ValueError("채널 목록 확인 실패")
    for message in messages:
        for a in message.select("a[href]"):
            match = X_LINK.fullmatch(a["href"])
            if match:
                links[match.group(1)] = "https://t.me/" + message["data-post"]
    older = soup.find("a", href=re.compile(r"^/s/batbat_field\?before=[0-9]{1,12}$"))
    return links, urljoin(FEED, older["href"]) if older else None


def discover_additional(session, *, counts=None):
    """Return candidate ID -> discovery URL and a separate list of failures."""
    backfill = os.getenv("LEEGPT_X_BACKFILL") == "1"
    sources = (
        ("Nitter", PROFILE, _profile_page, 12 if backfill else 2),
        ("Telegram", FEED, _feed_page, 6 if backfill else 3),
    )
    candidates = {}
    errors = []
    for name, url, parse, limit in sources:
        seen = set()
        source_ids = set()
        try:
            policy = RobotFileParser()
            policy.parse(_read(session, urljoin(url, "/robots.txt"), robots=True).splitlines())
            for _ in range(limit):
                if not url or url in seen:
                    break
                if not policy.can_fetch(session.headers["User-Agent"], url):
                    raise ValueError("robots.txt 수집 제한")
                if seen:
                    time.sleep(0.6)
                seen.add(url)
                links, url = parse(BeautifulSoup(_read(session, url), "html.parser"))
                source_ids.update(links)
                for pid, origin in links.items():
                    candidates.setdefault(pid, origin)
            if counts is not None:
                counts[name] = len(source_ids)
        except requests.RequestException as exc:
            errors.append(f"{name} 공개 목록 조회 실패 ({type(exc).__name__})")
        except ValueError as exc:
            errors.append(f"{name} 공개 목록 조회 실패 ({exc})")
    return candidates, errors


def newer_id(html, pid):
    """Only accept a same-account edit notice on the requested post itself."""
    soup = BeautifulSoup(html, "html.parser")
    main = soup.select_one(".main-tweet > .timeline-item[data-username='Jaemyung_Lee']")
    if not main:
        return None
    stamp = main.select_one(".tweet-header .tweet-date a[href]")
    match = PROFILE_LINK.fullmatch(stamp["href"]) if stamp else None
    if not match or match[1] != pid:
        return None
    edit = main.select_one(".latest-post-version a[href]")
    if not edit or edit.find_parent(class_="quote"):
        return None
    target = PROFILE_LINK.fullmatch(edit["href"])
    return target[1] if target and int(target[1]) > int(pid) else None


def find_edits(session, ids):
    """The replacement must still pass the same independent body checks."""
    edits = {}
    if not ids:
        return edits
    policy = RobotFileParser()
    policy.parse(_read(session, urljoin(PROFILE, "/robots.txt"), robots=True).splitlines())
    for pid in ids:
        url = f"{PROFILE}/status/{pid}"
        if not policy.can_fetch(session.headers["User-Agent"], url):
            raise ValueError("수정 이력 접근 제한")
        time.sleep(0.5)
        try:
            latest = newer_id(_read(session, url), pid)
        except ValueError as exc:
            if str(exc) in ("HTTP 404", "HTTP 410"):
                continue
            raise
        if latest:
            edits[pid] = latest
    return edits
