#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Yonhap News (연합뉴스 yna.co.kr) Presidential Remarks & Directive Collector
Collects verified Yonhap News articles reporting President Lee Jae-myung's direct remarks,
Cabinet meeting directives, press conferences, summit statements, and policy Q&As
strictly from inauguration (2025-06-04) onwards.

Key Refinement Rules (Section 2 & Section 3-4):
1. Strictly >= 2025-06-04 (inauguration date).
2. Deduplicate속보/1보/2보/종합 by base article stem (preferring final (종합) version).
3. Exclude opposition/party commentary articles where the President is not the speaker.
4. Clean photo captions, reporter bylines, and copyright footers.
5. Extract paragraphs containing presidential direct quotes and policy directives.
"""

import html
import os
import json
import re
import ssl
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
import urllib3
from bs4 import BeautifulSoup
from requests.adapters import HTTPAdapter

from raw_store import safe_write_raw, today_kst

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)

INAUGURATION_DATE = "2025-06-04"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}


class LegacySSLAdapter(HTTPAdapter):
    """Enable OpenSSL OP_LEGACY_SERVER_CONNECT for ars.yna.co.kr search API."""

    def init_poolmanager(self, connections, maxsize, block=False, **pool_kwargs):
        ctx = ssl.create_default_context()
        ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
        self.poolmanager = urllib3.PoolManager(
            num_pools=connections,
            maxsize=maxsize,
            block=block,
            ssl_context=ctx,
            **pool_kwargs,
        )


def make_session() -> requests.Session:
    s = requests.Session()
    s.mount("https://", LegacySSLAdapter())
    s.headers.update(HEADERS)
    return s


def clean_search_title(raw_title: str) -> str:
    t = html.unescape(raw_title or "")
    t = re.sub(r"</?b>", "", t)
    return " ".join(t.split()).strip()


def is_presidential_speech_title(title: str) -> bool:
    """Ensure the article is about President Lee's remarks/directives/actions, not opposition commentary or unrelated photos."""
    t = title.strip()
    if not t:
        return False
    # Exclude photo-only/graphic-only items
    if any(t.startswith(prefix) for prefix in ["[사진]", "[포토]", "[그래픽]", "[영상]", "[동영상]", "[표]", "[일지]"]):
        return False
    # Must contain 李대통령 or 이 대통령 or 이재명 대통령
    if not any(k in t for k in ["李대통령", "이 대통령", "이재명 대통령"]):
        return False
    # Exclude articles where another politician is the primary speaker criticizing the President
    if re.match(r"^(국민의힘|국힘|민주|더불어민주당|한동훈|장동혁|오세훈|이준석|조국|권성동|추경호|박찬대)\s*[,\·\"']", t):
        return False
    return True


def extract_cid_stem(cid: str) -> Tuple[str, int]:
    """
    Yonhap CID format: AKR20261129041300001 (initial) -> AKR20261129041351001 (종합) -> AKR20261129041352001 (종합2보)
    First 15 chars (AKR + YYYYMMDD + 4-digit seq) identify the article stem; chars 15:17 indicate revision level.
    """
    if len(cid) >= 17 and cid.startswith("AKR"):
        stem = cid[:15]
        try:
            rev = int(cid[15:17])
        except ValueError:
            rev = 0
        return stem, rev
    return cid, 0


def search_yna_page(page_no: int) -> List[Dict[str, Any]]:
    s = make_session()
    for attempt in range(3):
        try:
            r = s.get(
                "https://ars.yna.co.kr/api/v2/search.basic",
                params={
                    "query": "李대통령",
                    "scope": "title",
                    "page_no": page_no,
                    "page_size": 10,
                    "from": "20250604",
                    "to": today_kst().replace("-", ""),
                    "sort": "date",
                    "channel": "basic_kr",
                    "cattr": "A",
                },
                timeout=12,
            )
            if r.status_code == 200:
                return r.json().get("YIB_KR_A", {}).get("result") or []
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return []


def clean_yna_paragraph(p_text: str) -> str:
    """Clean Yonhap News paragraph: remove photo captions, email footers, and datelines."""
    txt = " ".join(p_text.split()).strip()
    if not txt:
        return ""
    # Skip photo caption paragraphs e.g. "[청와대통신사진기자단] hkmpooh@yna.co.kr" or "2026.11.29 [대통령실 제공]"
    if re.search(r"\[[^\]]*(?:사진기자단|제공|재판매|DB)[^\]]*\]", txt):
        return ""
    if re.match(r"^[a-zA-Z0-9._%+-]+@yna\.co\.kr$", txt):
        return ""
    if "제보는 카카오톡" in txt or "저작권자(c) 연합뉴스" in txt or "무단 전재-재배포" in txt:
        return ""
    # Strip leading dateline "(서울=연합뉴스) 임형섭 기자 = "
    txt = re.sub(r"^\([가-힣A-Za-z·\s]+=연합뉴스\)\s*[가-힣\s]+기자\s*=\s*", "", txt).strip()
    # If after stripping dateline it's a photo caption ending with email or date
    if re.search(r"202[5-9]\.\d{1,2}\.\d{1,2}\s*$", txt) and len(txt) < 130:
        return ""
    if re.search(r"[a-zA-Z0-9._%+-]+@yna\.co\.kr", txt):
        txt = re.sub(r"[a-zA-Z0-9._%+-]+@yna\.co\.kr", "", txt).strip()
    return txt


def fetch_yna_article_detail(meta: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    cid = meta["cid"]
    url = f"https://www.yna.co.kr/view/{cid}"
    s = make_session()
    for attempt in range(3):
        try:
            r = s.get(url, timeout=12)
            if r.status_code != 200:
                time.sleep(0.4)
                continue
            soup = BeautifulSoup(r.text, "html.parser")
            title_el = soup.select_one("h1.tit01, h1.tit, h1")
            title = title_el.get_text(" ", strip=True) if title_el else meta["title"]
            # Clean 李대통령 -> 이재명 대통령 (or keep original title while normalizing whitespace)
            story = soup.select_one(".story-news, article.story-news, #articleWrap")
            if not story:
                return None

            paras = []
            for p_el in story.find_all("p"):
                cleaned = clean_yna_paragraph(p_el.get_text(" ", strip=True))
                if len(cleaned) >= 18:
                    paras.append(cleaned)

            if not paras:
                return None

            full_text = "\n\n".join(paras)
            # Ensure the article actually contains President's remarks or directives
            if not any(k in full_text for k in ["이재명 대통령", "이 대통령", "대통령은", "대통령이"]):
                return None

            return {
                "source_id": f"yna_{cid}",
                "cid": cid,
                "source_org": "연합뉴스 (대통령 발언 보도)",
                "source_type": "yonhap_news",
                "title": title,
                "speech_date": meta["speech_date"],
                "published_date": meta["speech_date"],
                "url": url,
                "speaker": "이재명 대통령 (연합뉴스 보도)",
                "paragraphs": paras,
                "full_text": full_text,
            }
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return None


def collect_yonhap_news(max_pages: int = 85) -> int:
    print(f"[Yonhap] Searching ars.yna.co.kr across {max_pages} pages (2025-06-04 ~ today)...")
    raw_items: List[Dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=10) as ex:
        futures = [ex.submit(search_yna_page, p) for p in range(1, max_pages + 1)]
        for fut in as_completed(futures):
            res = fut.result()
            if res:
                raw_items.extend(res)

    print(f"  Retrieved {len(raw_items)} raw search items from Yonhap News API.")

    # Deduplicate by CID stem (prefer highest revision e.g. 종합/종합2보)
    stem_map: Dict[str, Dict[str, Any]] = {}
    for item in raw_items:
        cid = item.get("CID") or ""
        dt_raw = str(item.get("DATETIME") or "")
        if len(dt_raw) < 8 or not cid.startswith("AKR"):
            continue
        speech_date = f"{dt_raw[:4]}-{dt_raw[4:6]}-{dt_raw[6:8]}"
        if speech_date < INAUGURATION_DATE:
            continue
        title = clean_search_title(item.get("TITLE") or "")
        if not is_presidential_speech_title(title):
            continue

        stem, rev = extract_cid_stem(cid)
        prev = stem_map.get(stem)
        if not prev or rev > prev["rev"] or ("종합" in title and "종합" not in prev["title"]):
            stem_map[stem] = {
                "cid": cid,
                "stem": stem,
                "rev": rev,
                "title": title,
                "speech_date": speech_date,
                "datetime": dt_raw,
            }

    candidates = sorted(stem_map.values(), key=lambda x: x["datetime"], reverse=True)
    print(f"  Filtered to {len(candidates)} unique presidential speech/directive articles (속보/종합 deduplicated). Fetching full article bodies...")

    articles_out = []
    with ThreadPoolExecutor(max_workers=14) as ex:
        futures = [ex.submit(fetch_yna_article_detail, c) for c in candidates]
        for fut in as_completed(futures):
            art = fut.result()
            if art:
                articles_out.append(art)

    articles_out.sort(key=lambda x: (x["speech_date"], x["cid"]), reverse=True)
    for a in articles_out:
        a.setdefault("source_id", f"yna_{a.get('cid')}")
    # 기존 원본과 병합: 검색 API가 최근 기사만 돌려줘도 과거 기사는 보존된다
    safe_write_raw("yonhap_news.json", articles_out, key="source_id", source_label="연합뉴스 (2차 출처)")
    print(f"  Saved {len(articles_out)} full Yonhap News presidential articles to data/raw/yonhap_news.json")
    return len(articles_out)


if __name__ == "__main__":
    t0 = time.time()
    cnt = collect_yonhap_news(max_pages=4 if os.environ.get("LEEGPT_INCREMENTAL") else 85)
    print(f"Completed in {round(time.time() - t0, 1)}s ({cnt} articles).")
