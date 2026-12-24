#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Official Presidential Speech & Briefing Data Collector
Strictly collects public speeches, opening remarks, cabinet discussions,
press conferences, briefings, and official SNS messages of President Lee Jae-myung
from inauguration (2025-06-04) onwards.

Official Sources:
1. 대통령 공식 홈페이지 (president.go.kr) - 연설문(/speeches), 브리핑(/briefings), SNS(/social-media), 알립니다(/actually)
2. 대한민국 정책브리핑 (korea.kr) - 대통령 연설문(speechList.do), 정책뉴스(policyNewsList.do), 부처 보도자료(pressReleaseList.do)
3. KTV 국민방송 (ktv.go.kr) - 국무회의·업무보고·정상회담 영상 및 발언록
4. 대통령 공식 X 계정 (@Jaemyung_Lee) - X API v2 검증 아카이브 연동
"""

import csv
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union

import requests
import raw_store
from bs4 import BeautifulSoup

from raw_store import normalize_date as _normalize_date, safe_write_raw, today_kst, record_run

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)

INAUGURATION_DATE = "2025-06-04"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}


def normalize_date(dt_str: str) -> str:
    """Normalize various date formats to YYYY-MM-DD (일 두 자리 보존, raw_store 공용 함수)."""
    return _normalize_date(dt_str)
    s = str(dt_str).strip()
    m = re.search(r"(202[5-9])[-./년\s]+(0?[1-9]|1[0-2])[-./월\s]+(0?[1-9]|[12]\d|3[01])", s)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return ""


def clean_html_text(html_or_text: str) -> str:
    """Clean HTML tags and normalize whitespace while preserving paragraphs."""
    if not html_or_text:
        return ""
    if "<" in html_or_text and ">" in html_or_text:
        soup = BeautifulSoup(html_or_text, "html.parser")
        for tag in soup(["script", "style"]):
            tag.decompose()
        text = soup.get_text("\n")
    else:
        text = html_or_text
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")
    # Remove copyright footer lines from president.go.kr / korea.kr
    lines = []
    for line in text.split("\n"):
        l = line.strip()
        if not l:
            continue
        if any(skip in l for skip in [
            "청와대 홈페이지에서 제공하는 자료는 저작권법에 의하여",
            "공공누리 제",
            "출처표시, 비상업적 이용만 가능",
            "의 조건에 따라 이용이 가능합니다",
            "무단전재 및 재배포 금지",
            "KTV 국민방송 케이블방송",
        ]):
            continue
        lines.append(l)
    return "\n\n".join(lines)


def fetch_president_board_list(session: requests.Session, menu_cd: str, board_seq: str, short_url: str, max_count: int = 1500) -> List[Dict[str, Any]]:
    """Fetch complete list metadata from president.go.kr AJAX board endpoint."""
    url = "https://www.president.go.kr/ajaxf/frBoard/bbsViewGalleryList.do"
    data = {
        "pageNo": "1",
        "pagePerCnt": str(max_count),
        "MENU_CD": menu_cd,
        "CONTENTS_CD": "vqNUjDNc",
        "pSiteNo": "2",
        "pBoardSeq": board_seq,
        "SHORT_URL": short_url,
    }
    headers = {
        **HEADERS,
        "Referer": f"https://www.president.go.kr/{short_url}",
        "X-Requested-With": "XMLHttpRequest",
    }
    r = session.post(url, data=data, headers=headers, timeout=30)
    r.raise_for_status()
    payload = r.json().get("data", {})
    return payload.get("list", [])


def fetch_president_detail(url: str, *, sns=False) -> Union[Tuple[str, str, List[str]], Tuple[str, str, List[str], bool]]:
    """Fetch full article text and registration date from a president.go.kr detail page."""
    for attempt in range(3):
        try:
            r = requests.get(url, headers=HEADERS, timeout=15)
            if r.status_code != 200:
                time.sleep(0.5)
                continue
            soup = BeautifulSoup(r.text, "html.parser")
            title_el = soup.select_one(".txtL")
            title = title_el.get_text(" ", strip=True) if title_el else ""
            date_el = soup.select_one(".txtInfo .date")
            reg_date = normalize_date(date_el.get_text(" ", strip=True) if date_el else "")
            view_txt = soup.select_one(".view_txt")
            if not view_txt:
                return (title, reg_date, [], False) if sns else (title, reg_date, [])
            # Extract paragraphs cleanly
            raw_text = clean_html_text(str(view_txt))
            paragraphs = [p.strip() for p in raw_text.split("\n\n") if len(p.strip()) >= 5]
            if sns:
                image_only = bool(view_txt.find("img")) and not raw_text.strip()
                return title, reg_date, paragraphs, image_only
            return title, reg_date, paragraphs
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return ("", "", [], False) if sns else ("", "", [])


def is_relevant_president_briefing(subject: str) -> bool:
    """Filter out First Lady solo events or purely administrative notices without presidential remarks."""
    s = str(subject or "").strip()
    if not s:
        return False
    # Exclude First Lady solo events unless President is also mentioned
    if "김혜경 여사" in s and "대통령" not in s:
        return False
    # Prioritize briefings with presidential remarks, meetings, directives, visits, summits
    positive_markers = [
        "대통령", "국무회의", "수석보좌관", "수석·보좌관", "업무보고", "간담회",
        "기자회견", "정상회담", "모두발언", "점검회의", "전략회의", "토론회",
        "타운홀", "방문", "현장", "지시", "주재", "만찬", "오찬", "통화", "접견",
        "연설", "담화", "메시지", "비상경제", "민생", "국정",
    ]
    return any(m in s for m in positive_markers)


def collect_president_go_kr() -> Dict[str, Any]:
    """Collect speeches, briefings, and official SNS records from president.go.kr."""
    session = requests.Session()
    session.headers.update(HEADERS)
    log = {"speeches": 0, "briefings": 0, "social_media": 0, "errors": []}

    # 1. Speeches (/speeches) - 120 items
    print("[1/5] Fetching president.go.kr /speeches list...")
    speech_list = fetch_president_board_list(session, "puvIc0NF", "12", "speeches", 300)
    if os.environ.get("LEEGPT_INCREMENTAL"):
        speech_list = speech_list[:10]
    print(f"  Found {len(speech_list)} speech records on president.go.kr")

    speeches_out = []
    with ThreadPoolExecutor(max_workers=10) as ex:
        future_map = {}
        for item in speech_list:
            bbs_cd = item.get("BBS_CD")
            write_dt = normalize_date(item.get("WRITE_DT") or item.get("WRITE_DATE", ""))
            if not bbs_cd or (write_dt and write_dt < INAUGURATION_DATE):
                continue
            url = f"https://www.president.go.kr/speeches/{bbs_cd}"
            future_map[ex.submit(fetch_president_detail, url)] = (item, url, write_dt)

        for fut in as_completed(future_map):
            item, url, write_dt = future_map[fut]
            title, reg_date, paras = fut.result()
            final_date = write_dt or reg_date
            if not final_date or final_date < INAUGURATION_DATE or not paras:
                continue
            speeches_out.append({
                "source_id": f"pres_speech_{item.get('BBS_CD')}",
                "bbs_cd": item.get("BBS_CD"),
                "source_org": "대통령실 홈페이지 (연설문)",
                "source_type": "president_speeches",
                "title": title or item.get("SUBJECT") or "",
                "speech_date": final_date,
                "published_date": reg_date or final_date,
                "url": url,
                "speaker": "이재명 대통령",
                "paragraphs": paras,
                "full_text": "\n\n".join(paras),
            })

    speeches_out.sort(key=lambda x: x["speech_date"], reverse=True)
    safe_write_raw("president_speeches.json", speeches_out, source_label="대통령실 연설문")
    log["speeches"] = len(speeches_out)
    print(f"  Saved {len(speeches_out)} full speeches from president.go.kr")

    # 2. Briefings (/briefings)
    print("[2/5] Fetching president.go.kr /briefings list...")
    briefing_list = fetch_president_board_list(session, "nFSy219D", "2", "briefings", 1500)
    relevant_briefings = [
        b for b in briefing_list
        if is_relevant_president_briefing(b.get("SUBJECT", ""))
        and normalize_date(b.get("WRITE_DT") or b.get("WRITE_DATE", "")) >= INAUGURATION_DATE
    ]
    print(f"  Found {len(briefing_list)} total briefings, {len(relevant_briefings)} relevant presidential briefings")

    if os.environ.get("LEEGPT_INCREMENTAL"):
        relevant_briefings = relevant_briefings[:15]
    briefings_out = []
    with ThreadPoolExecutor(max_workers=12) as ex:
        future_map = {}
        for item in relevant_briefings:
            bbs_cd = item.get("BBS_CD")
            write_dt = normalize_date(item.get("WRITE_DT") or item.get("WRITE_DATE", ""))
            url = f"https://www.president.go.kr/briefings/{bbs_cd}"
            future_map[ex.submit(fetch_president_detail, url)] = (item, url, write_dt)

        for fut in as_completed(future_map):
            item, url, write_dt = future_map[fut]
            title, reg_date, paras = fut.result()
            final_date = write_dt or reg_date
            if not final_date or final_date < INAUGURATION_DATE or not paras:
                continue
            briefings_out.append({
                "source_id": f"pres_briefing_{item.get('BBS_CD')}",
                "bbs_cd": item.get("BBS_CD"),
                "source_org": "대통령실 홈페이지 (브리핑)",
                "source_type": "president_briefings",
                "title": title or item.get("SUBJECT") or "",
                "speech_date": final_date,
                "published_date": reg_date or final_date,
                "url": url,
                "speaker": "대통령실 브리핑 (대통령 발언 포함)",
                "paragraphs": paras,
                "full_text": "\n\n".join(paras),
            })

    briefings_out.sort(key=lambda x: x["speech_date"], reverse=True)
    safe_write_raw("president_briefings.json", briefings_out, source_label="대통령실 브리핑")
    log["briefings"] = len(briefings_out)
    print(f"  Saved {len(briefings_out)} full briefings from president.go.kr")

    # 3. Official SNS board on president.go.kr (/social-media) - especially October-November 2026 posts
    print("[3/5] Fetching president.go.kr /social-media list...")
    sns_list = fetch_president_board_list(session, "3nsCRPk3", "5", "social-media", 1200)
    print(f"  Found {len(sns_list)} SNS items on president.go.kr")
    # Fetch details for recent posts (or use CONTENTS from list if complete, fetch detail when len >= 500 or SUBJECT present)
    sns_out = []
    excluded = image_only = unverified = 0
    # Treat the SNS board separately. It does not supply X post IDs.
    # 증분 수집: 이미 저장된 게시물(bbs_cd)은 다시 받지 않는다
    stored_ids = set()
    try:
        if os.environ.get("LEEGPT_FULL_REFRESH"):
            raise RuntimeError("full refresh")
        stored_ids = {x.get("bbs_cd") for x in json.loads((RAW_DIR / "president_sns_board.json").read_text(encoding="utf-8"))}
    except Exception:
        pass
    recent_sns = [
        item for item in sns_list
        if normalize_date(item.get("WRITE_DT") or item.get("WRITE_DATE", "")) >= INAUGURATION_DATE
        and item.get("BBS_CD") not in stored_ids
    ]
    print(f"  Fetching full detail for {len(recent_sns)} new official SNS posts (since {INAUGURATION_DATE})...")
    with ThreadPoolExecutor(max_workers=10) as ex:
        future_map = {}
        for item in recent_sns:
            bbs_cd = item.get("BBS_CD")
            write_dt = normalize_date(item.get("WRITE_DT") or item.get("WRITE_DATE", ""))
            if any(v in (item.get("SUBJECT") or "") for v in ("2부속실", "김혜경 여사")):
                excluded += 1
                continue
            url = f"https://www.president.go.kr/social-media/{bbs_cd}"
            future_map[ex.submit(fetch_president_detail, url, sns=True)] = (item, url, write_dt)

        for fut in as_completed(future_map):
            item, url, write_dt = future_map[fut]
            title, reg_date, paras, only_image = fut.result()
            final_date = write_dt or reg_date
            if not final_date or final_date < INAUGURATION_DATE or not paras:
                if only_image:
                    image_only += 1
                else:
                    unverified += 1
                continue
            # Exclude 2부속실 (First Lady office) posts
            subj = title or item.get("SUBJECT") or ""
            full_t = "\n\n".join(paras)
            if "2부속실" in subj or "김혜경 여사" in subj:
                excluded += 1
                continue
            sns_out.append({
                "source_id": f"pres_sns_{item.get('BBS_CD')}",
                "bbs_cd": item.get("BBS_CD"),
                "source_org": "대통령 공식 SNS (청와대 아카이브)",
                "source_type": "president_sns_board",
                "title": subj if subj else full_t.split("\n")[0][:60],
                "speech_date": final_date,
                "published_date": reg_date or final_date,
                "url": url,
                "speaker": "이재명 대통령",
                "paragraphs": paras,
                "full_text": full_t,
            })

    sns_out.sort(key=lambda x: x["speech_date"], reverse=True)
    label = "대통령실 공식 SNS 게시판"
    if sns_out:
        safe_write_raw("president_sns_board.json", sns_out, source_label=label)
    if not sns_out or unverified:
        status = "unavailable" if not sns_list else ("partial" if unverified else "unchanged")
        record_run(label, fetched=len(sns_out), status=status,
                   note=(f"목록 {len(sns_list)}건 · 상세 후보 {len(recent_sns)}건 · "
                         f"이미지만 {image_only}건 · 대상 외 {excluded}건 · 원문 미확인 {unverified}건"))
    log["social_media"] = len(sns_out)
    print(f"  Saved {len(sns_out)} recent SNS posts from president.go.kr")
    return log


def _korea_get(client, url):
    """Retry the same page once on transport failure. Never retry an HTTP denial."""
    try:
        response = client.get(url, headers=HEADERS, timeout=15)
    except requests.exceptions.SSLError:
        raise
    except (requests.Timeout, requests.ConnectionError):
        time.sleep(1)
        response = client.get(url, headers=HEADERS, timeout=15)
    response.raise_for_status()
    return response


def _speech_id(href):
    m = re.search(r"(?:[?&]|^)newsId=(\d+)(?:&|$)", href)
    return m.group(1) if m else href if href.isascii() and href.isdigit() else ""


def _speech_plan(metas, archive, day):
    """Always read new/changed speeches and the newest six. Rotate older
    matching bodies over 28 KST dates to catch text-only corrections."""
    bucket = datetime.fromisoformat(day).toordinal() % 28
    plan = []
    for i, meta in enumerate(metas):
        dt, title, href = meta
        key = _speech_id(href)
        old = archive.get("koreakr_speech_" + key, {})
        paragraphs = old.get("paragraphs")
        if (i >= 6 and key and int(key) % 28 != bucket
                and old.get("source_type") == "koreakr_speeches"
                and old.get("news_id") == key and old.get("title") == title
                and old.get("url") == f"https://www.korea.kr/briefing/speechView.do?newsId={key}"
                and old.get("published_date") == old.get("speech_date") == normalize_date(dt)
                and isinstance(paragraphs, list) and paragraphs
                and all(isinstance(p, str) and p.strip() for p in paragraphs)
                and old.get("full_text") == "\n\n".join(paragraphs)):
            continue
        plan.append(meta)
    return plan


def fetch_koreakr_speech_detail(item_meta: Tuple[str, str, str], *, session=None) -> Optional[Dict[str, Any]]:
    """Fetch a single presidential speech from korea.kr/briefing/speechView.do."""
    dt_raw, title_raw, href = item_meta
    speech_date = normalize_date(dt_raw)
    if not speech_date or speech_date < INAUGURATION_DATE:
        return None
    news_id = _speech_id(href)
    if not news_id:
        return None
    url = f"https://www.korea.kr/briefing/speechView.do?newsId={news_id}"
    try:
        r = _korea_get(session or requests, url)
    except requests.HTTPError as exc:
        if exc.response is not None and exc.response.status_code in (404, 410):
            return None  # A removed individual record does not close the entire origin.
        raise
    soup = BeautifulSoup(r.text, "html.parser")
    view_cont = soup.select_one(".view_cont, .article_body")
    if not view_cont:
        return None
    text = clean_html_text(str(view_cont))
    paras = [p.strip() for p in text.split("\n\n") if len(p.strip()) >= 5]
    # Remove duplicate title line if first paragraph is just title
    if paras and paras[0].replace(" ", "") == title_raw.replace(" ", ""):
        paras = paras[1:]
    if not paras:
        return None
    return {
        "source_id": f"koreakr_speech_{news_id}",
        "news_id": news_id,
        "source_org": "대한민국 정책브리핑 (연설문)",
        "source_type": "koreakr_speeches",
        "title": title_raw,
        "speech_date": speech_date,
        "published_date": speech_date,
        "url": url,
        "speaker": "이재명 대통령",
        "paragraphs": paras,
        "full_text": "\n\n".join(paras),
    }


def collect_koreakr_speeches() -> int:
    """Keep the previous archive on an incomplete or unreachable source."""
    with requests.Session() as session:
        session.headers.update(HEADERS)
        return _collect_koreakr_speeches(session)


def _collect_koreakr_speeches(session):
    print("[4/5] Fetching korea.kr presidential speech list...")
    label = "정책브리핑 연설문"

    def stop(stage, error, fetched=0):
        if isinstance(error, requests.RequestException):
            error = f"HTTP {error.response.status_code}" if error.response is not None else type(error).__name__
        note = f"{stage} · {error} · 수집 중단, 기존 원본 보존"
        print(f"  korea.kr: {note}")
        record_run(label, fetched=fetched, status="partial" if fetched else "error", note=note)
        return 0

    day = today_kst()
    metas: List[Tuple[str, str, str]] = []
    seen_ids = set()

    for page in range(1, 3 if os.environ.get("LEEGPT_INCREMENTAL") else 50):
        try:
            r = _korea_get(session, f"https://www.korea.kr/briefing/speechList.do?pageIndex={page}&startDate=2025-06-04&endDate={day}")
            soup = BeautifulSoup(r.text, "html.parser")
            rows = soup.select("table.table_list tbody tr")
            if not rows:
                if page == 1 or not soup.select_one("table.table_list"):
                    return stop(f"목록 {page}쪽", "목록 구조 미확인")
                break
            for tr in rows:
                tds = tr.find_all("td")
                if len(tds) >= 3:
                    speaker = tds[0].get_text(strip=True)
                    a = tds[1].find("a")
                    title = a.get_text(" ", strip=True) if a else tds[1].get_text(" ", strip=True)
                    href = a.get("href", "") if a else ""
                    dt = tds[2].get_text(strip=True)
                    if speaker == "대통령" and normalize_date(dt) >= INAUGURATION_DATE:
                        key = _speech_id(href)
                        if not key or not title:
                            return stop(f"목록 {page}쪽", "연설문 식별자·제목 미확인")
                        if key not in seen_ids:
                            seen_ids.add(key)
                            metas.append((dt, title, href))
        except requests.RequestException as e:
            return stop(f"목록 {page}쪽", e)

    if not metas:
        return stop("목록", "대통령 연설문 없음")
    path = raw_store.RAW_DIR / "koreakr_speeches.json"
    try:
        rows = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        archive = {row["source_id"]: row for row in rows}
        if len(archive) != len(rows):
            return stop("기존 원본", "식별자 중복")
    except (OSError, ValueError, KeyError, TypeError):
        return stop("기존 원본", "보관 자료 판독 실패")

    plan = _speech_plan(metas, archive, day)
    print(f"  korea.kr: 목록 {len(metas)}건 · 본문 조회 대상 {len(plan)}건 · 기존 보존 {len(metas) - len(plan)}건")
    # One shared session and no in-flight requests when a denial arrives.
    # A connection error never replaces the verified archive with a partial batch.
    speeches_out = []
    for meta in plan:
        time.sleep(0.3)
        try:
            res = fetch_koreakr_speech_detail(meta, session=session)
        except requests.RequestException as exc:
            return stop("본문", exc, len(speeches_out))
        if res:
            speeches_out.append(res)

    # Count only bodies retrieved on this run. Never redate retained records.
    missing = len(plan) - len(speeches_out)
    if missing and not speeches_out:
        return stop("본문", f"{missing}건 미확인")

    speeches_out.sort(key=lambda x: (x["speech_date"], x["news_id"]), reverse=True)
    safe_write_raw("koreakr_speeches.json", speeches_out, source_label=label,
                   partial_note=f"본문 {missing}건 미확인 · 기존 원본 보존" if missing else "")
    print(f"  Saved {len(speeches_out)} full presidential speeches from korea.kr")
    return len(speeches_out)


def collect_x_posts() -> int:
    """Import verified presidential X posts from x_president_analysis (strictly >= 2025-06-04)."""
    print("[5/5] Importing verified official X posts (@Jaemyung_Lee)...")
    csv_path = ROOT.parent / "x_president_analysis" / "x_president_analysis" / "results_combined" / "posts_fulltext.csv"
    if not csv_path.exists():
        print("  Warning: posts_fulltext.csv not found (X 아카이브 CSV는 로컬 전용) - 기존 원본 보존")
        record_run("대통령 공식 X", fetched=0, status="unavailable", note="X 게시물 원본 CSV(x_president_analysis)가 이 실행 환경에 없어 갱신하지 못함")
        return 0

    posts_out = []
    with csv_path.open("r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            dt_iso = row.get("first_created_kst") or row.get("latest_created_kst") or ""
            speech_date = dt_iso[:10]
            if not speech_date or speech_date < INAUGURATION_DATE:
                continue
            kind = row.get("kind", "original")
            # Exclude pure reposts of others without presidential statement
            if kind == "repost":
                continue
            full_text = (row.get("full_text") or "").strip()
            # Clean t.co links at the end
            full_text_clean = re.sub(r"https://t\.co/\S+", "", full_text).strip()
            if len(full_text_clean) < 15:
                continue
            paras = [p.strip() for p in full_text_clean.split("\n\n") if len(p.strip()) >= 5]
            if not paras:
                paras = [full_text_clean]
            # Extract title from <...> if present, else first line
            first_line = paras[0].split("\n")[0].strip()
            m_title = re.match(r"^[<\[「『]([^>\」』\]]+)[>\]」』]", first_line)
            title = m_title.group(1).strip() if m_title else (first_line[:65] + ("…" if len(first_line) > 65 else ""))
            post_id = row.get("post_id", "")
            posts_out.append({
                "source_id": f"x_post_{post_id}",
                "post_id": post_id,
                "source_org": "대통령 공식 X (@Jaemyung_Lee)",
                "source_type": "official_x",
                "kind": kind,
                "title": title,
                "speech_date": speech_date,
                "published_date": speech_date,
                "url": row.get("url") or f"https://x.com/Jaemyung_Lee/status/{post_id}",
                "speaker": "이재명 대통령",
                "paragraphs": paras,
                "full_text": "\n\n".join(paras),
                "metrics": {
                    "like_count": int(row.get("like_count") or 0),
                    "repost_count": int(row.get("repost_count") or 0),
                    "reply_count": int(row.get("reply_count") or 0),
                },
            })

    posts_out.sort(key=lambda x: x["speech_date"], reverse=True)
    safe_write_raw("official_x_posts.json", posts_out, source_label="대통령 공식 X")
    print(f"  Saved {len(posts_out)} verified official X posts (>= 2025-06-04)")
    return len(posts_out)


if __name__ == "__main__":
    t0 = time.time()
    p_log = collect_president_go_kr()
    k_cnt = collect_koreakr_speeches()
    # The normal X collector consumes the existing tracker response once.
    # Private CSV import remains available locally only when requested explicitly.
    x_cnt = collect_x_posts() if not os.environ.get("GITHUB_ACTIONS") and os.environ.get("LEEGPT_X_CSV_IMPORT") == "1" else 0
    elapsed = round(time.time() - t0, 1)
    print(f"\nDone in {elapsed}s: president.go.kr={p_log}, korea.kr_speeches={k_cnt}, official_x={x_cnt}")
