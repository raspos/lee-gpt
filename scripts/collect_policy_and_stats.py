#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Follow-up Policy, Legislation, Budget & Official Statistics Collector
Collects:
1. 대한민국 정책브리핑 부처 보도자료 (korea.kr/briefing/pressReleaseList.do) & 정책뉴스 (policyNewsList.do)
2. 대통령실 '알립니다' (/actually) & 국정과제/자료실 (/resources)
3. 국가법령정보센터 (law.go.kr) & 국무회의 심의·의결 법령·대통령령 현황
4. 국회 의안정보시스템 (likms.assembly.go.kr) 주요 정책 법안 현황
5. 한국은행 ECOS & 국가통계포털 KOSIS 13대 핵심 공식 경제·사회 통계 시계열
"""

import io
import zipfile
import zlib
import xml.etree.ElementTree as ET
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from bs4 import BeautifulSoup

from raw_store import normalize_date as _normalize_date, safe_write_raw, today_kst

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)

INAUGURATION_DATE = "2025-06-04"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}


def normalize_date(dt_str: str) -> str:
    return _normalize_date(dt_str)
    s = str(dt_str).strip()
    m = re.search(r"(202[5-9])[-./년\s]+(0?[1-9]|1[0-2])[-./월\s]+(0?[1-9]|[12]\d|3[01])", s)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return ""


def clean_html_text(html_or_text: str) -> str:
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
    lines = []
    for line in text.split("\n"):
        l = line.strip()
        if not l:
            continue
        if any(skip in l for skip in [
            "공공누리", "무단전재 및 재배포 금지", "정책브리핑의 정책뉴스자료는", "출처표시"
        ]):
            continue
        lines.append(l)
    return "\n\n".join(lines)


_REPRINT = re.compile(r'^[\W_]*이자료는.{1,60}의보도자료를전재하여제공함을알려드립니다[\W_]*$')


def press_publisher(notice):
    """Use the credited publisher, including agencies missing from the title-based fallback."""
    match = re.fullmatch(r'[\W_]*이자료는([가-힣·]{2,48})의보도자료를전재하여제공함을알려드립니다[\W_]*',
                         "".join((notice or "").split()))
    return match.group(1) if match else ""


def policy_news_author(html, published):
    """Read the credited organization on this dated article, not the site's publisher."""
    for attrs, block in re.findall(r"<script\b([^>]*)>(.*?)</script>", html, re.I | re.S):
        if "application/ld+json" not in attrs.lower():
            continue
        try:
            obj = json.loads(block)
        except ValueError:
            continue
        if not isinstance(obj, dict) or str(obj.get("datePublished", ""))[:10] != published:
            continue
        author = obj.get("author")
        if not isinstance(author, dict) or author.get("@type") != "Organization":
            continue
        name = (author.get("name") or "").strip() if isinstance(author.get("name"), str) else ""
        if re.fullmatch(r"[가-힣A-Z· ]{2,40}", name):
            return name
    return ""


def credit_publisher(doc):
    name = press_publisher(doc.get("page_text") or doc.get("full_text")) if doc.get("doc_type") == "press_release" else ""
    return {**doc, "ministry": name} if name else doc


def _hwpx_body(data: bytes) -> str:
    """Read paragraph runs in section order, without extracting files or embedded images."""
    if len(data) > 6_000_000 or not data.startswith(b"PK"):
        return ""
    try:
        return _read_sections(data)
    except (zipfile.BadZipFile, ET.ParseError, UnicodeError, ValueError, RuntimeError, OSError, EOFError, zlib.error):
        return ""


def _read_sections(data):
    with zipfile.ZipFile(io.BytesIO(data)) as doc:
        sections = [f for f in doc.infolist() if re.fullmatch(r"Contents/section\d+\.xml", f.filename)]
        if (not sections or len(sections) > 40 or len(doc.infolist()) > 1000
                or len({f.filename for f in sections}) != len(sections)
                or any(f.compress_type not in (zipfile.ZIP_DEFLATED, zipfile.ZIP_STORED) for f in sections)
                or sum(f.file_size for f in sections) > 8_000_000):
            return ""
        lines = []
        for part in sorted(sections, key=lambda f: int(re.search(r"\d+", f.filename).group())):
            xml = doc.read(part).decode("utf-8-sig")
            if "\0" in xml or "<!DOCTYPE" in xml or "<!ENTITY" in xml:
                return ""
            root = ET.fromstring(xml)
            if root.tag != "{http://www.hancom.co.kr/hwpml/2011/section}sec":
                return ""
            for p in root.iterfind(".//{*}p"):
                text = "".join(t.text or "" for t in p.findall("./{*}run/{*}t")).strip()
                if text:
                    lines.append(text)
        return "\n\n".join(lines)


def same_subject(title, body):
    """Reject unrelated files even when they really were attached to the official page."""
    def compact(text):
        return re.sub("[^가-힣a-z0-9]", "", text.lower())
    name = _headline_key(title)
    intro = compact(body[:2500])
    if len(name) < 4:
        return len(name) >= 2 and name in intro
    # Allow a paraphrased headline while requiring distinctive shared terms.
    grams = {name[i:i+4] for i in range(len(name)-3)} - {"정책브리", "대한민국", "자료배포", "보도시점", "개최한다"}
    return any(g in intro for g in grams)


def legacy_date_match(old, new):
    """Recognize only the former first-digit-of-day parsing error."""
    try:
        date = datetime.strptime(new, "%Y-%m-%d")
    except (ValueError, TypeError):
        return False
    return date.day >= 10 and old == new[:8] + "0" + new[8]


def _headline_key(text):
    return re.sub("[^가-힣a-z0-9]", "", re.sub(
        "보도자료|보도참고자료|보도참고|보도설명자료|보도설명|보도해명|동정자료|브리핑", "", text.lower()))


def press_files(soup, title=None):
    """Return only the main release, in order of format preference. Never combine files."""
    by_type = {ext: {} for ext in (".hwpx", ".hwp", ".pdf")}
    for a in soup.select("a[href]"):
        path = a["href"]
        if not re.fullmatch(r"/common/download\.do\?fileId=\d+&tblKey=GMN", path):
            continue
        name = "".join(a.get_text(strip=True).lower().split())
        ext = Path(name).suffix
        if ext not in by_type or re.search(r"별첨|붙임|참고자료집|설명자료집|첨부(?:[0-9]|자료|\])|축사\.|발표자료|인포그래픽|카드뉴스|사진자료|모두발언|행사사진", name):
            continue
        by_type[ext][path] = name
    marked = {path for files in by_type.values() for path, name in files.items()
              if re.search(r"보도자료|보도참고|보도설명|보도해명", name)}
    # Some pages bundle other ministries' releases or meeting agendas. Use a unique
    # headline match within a format, never the first attachment by position.
    if title and any(len(v) > 1 for v in by_type.values()):
        key = _headline_key(title)
        anchors = {key[i:i+9] for i in range(len(key)-8)}
        matches = {path for files in by_type.values() for path, name in files.items()
                   if any(anchor in _headline_key(name) for anchor in anchors)}
        if matches:
            marked = matches
    choices = []
    for ext, files in by_type.items():
        paths = set(files).intersection(marked) if marked else set(files)
        if len(paths) > 1:
            continue
        if paths:
            choices.append(("https://www.korea.kr" + paths.pop(), ext))
    return choices


def _read_attachment(url, page_url, ext):
    with requests.get(url, headers={**HEADERS, "Referer": page_url, "Accept-Encoding": "identity"}, timeout=15,
                      stream=True, allow_redirects=False) as response:
        if response.status_code != 200 or response.headers.get("Content-Encoding", "identity") != "identity":
            return ""
        buf = bytearray()
        for chunk in response.iter_content(65536):
            buf.extend(chunk)
            if len(buf) > 6_000_000:
                return ""
        if ext == ".hwpx":
            return _hwpx_body(buf)
        from press_formats import extract_attachment
        return extract_attachment(bytes(buf), ext)


def _press_attachment(soup, page_url, title=None):
    for url, ext in press_files(soup, title):
        try:
            body = _read_attachment(url, page_url, ext)
        except requests.RequestException:
            continue
        if (len(body) >= 100 and not _REPRINT.fullmatch("".join(body.split()))
                and (title is None or same_subject(title, body))):
            return body, url
    return "", ""


def fetch_koreakr_article(url: str, default_type: str, *, keep_notice=False) -> Optional[Dict[str, Any]]:
    """Fetch a single press release or policy news detail page from korea.kr."""
    if default_type == "press_release" and not re.fullmatch(
            r"https://www\.korea\.kr/briefing/pressReleaseView\.do\?newsId=\d+", url):
        return None
    m_id = re.search(r"newsId=(\d+)", url)
    news_id = m_id.group(1) if m_id else ""
    if not news_id:
        return None
    for attempt in range(3):
        try:
            r = requests.get(url, headers=HEADERS, timeout=15, allow_redirects=default_type != "press_release")
            if r.status_code != 200:
                time.sleep(0.4)
                continue
            soup = BeautifulSoup(r.text, "html.parser")
            title_el = soup.select_one(".view_title h1, .article_head h1, .subject, h1")
            title = title_el.get_text(" ", strip=True) if title_el else ""
            info_text = " ".join(el.get_text(" ", strip=True) for el in soup.select(".view_info, .info, .department, .date"))
            dt = normalize_date(info_text)
            # Extract ministry name if available
            ministry = ""
            for dept in [
                "재정경제부", "기획재정부", "금융위원회", "금융감독원", "국토교통부",
                "산업통상자원부", "과학기술정보통신부", "고용노동부", "보건복지부",
                "교육부", "행정안전부", "문화체육관광부", "외교부", "국방부",
                "법무부", "중소벤처기업부", "환경부", "기후에너지환경부", "농림축산식품부",
                "해양수산부", "성평등가족부", "여성가족부", "공정거래위원회", "국세청",
                "경찰청", "소방청", "병무청", "국무조정실", "인사혁신처", "법제처"
            ]:
                if dept in info_text or dept in title:
                    ministry = dept
                    break

            body_el = soup.select_one(".view_cont, .article_body")
            if not body_el:
                return None
            body_text = clean_html_text(str(body_el))
            if not dt:
                dt = normalize_date(body_text[:400])
            if not dt or dt < INAUGURATION_DATE:
                return None
            if not ministry:
                for dept in [
                    "재정경제부", "기획재정부", "금융위원회", "금융감독원", "국토교통부",
                    "산업통상자원부", "과학기술정보통신부", "고용노동부", "보건복지부",
                    "교육부", "행정안전부", "문화체육관광부", "외교부", "국방부",
                    "법무부", "중소벤처기업부", "환경부", "공정거래위원회", "국무조정실"
                ]:
                    if dept in body_text[:600]:
                        ministry = dept
                        break
            source = {}
            if default_type == "policy_news":
                ministry = policy_news_author(r.text, dt) or ministry
            if default_type == "press_release" and _REPRINT.fullmatch("".join(body_text.split())):
                page_text = body_text
                body_text, attachment_url = _press_attachment(soup, url, title)
                ministry = press_publisher(page_text) or ministry
                if len(body_text) < 100:
                    if not keep_notice:
                        return None
                    body_text = page_text
                else:
                    source = {"attachment_url": attachment_url, "page_text": page_text}
                    # Only an archived notice with the known truncation can use this cross-check.
                    published = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d\d-\d\d)T', r.text)
                    if published and published[1] == dt and any(
                            normalize_date(n.get_text(strip=True)) == dt for n in soup.select(".variety .info span")):
                        source["verified_publication_date"] = dt
            paras = [p.strip() for p in body_text.split("\n\n") if len(p.strip()) >= 8]
            return {
                "doc_id": f"koreakr_{default_type}_{news_id}",
                "news_id": news_id,
                "doc_type": default_type,
                "ministry": ministry or "정부 합동·관계부처",
                "title": title,
                "published_date": dt,
                "url": f"https://www.korea.kr/{'briefing/pressReleaseView.do' if default_type == 'press_release' else 'news/policyNewsView.do'}?newsId={news_id}",
                "summary": press_summary(paras) if source else "\n".join(paras[:4])[:800],
                "full_text": body_text if source else "\n\n".join(paras[:15]),
                **source,
            }
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return None


def recover_press_release(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Read-only retry. Do not replace an existing original or change the identity of a record."""
    url = item.get("url") or ""
    if (item.get("doc_type") != "press_release"
            or not re.fullmatch(r"https://www\.korea\.kr/briefing/pressReleaseView\.do\?newsId=\d+", url)
            or not _REPRINT.fullmatch("".join((item.get("full_text") or "").split()))):
        return None
    fresh = fetch_koreakr_article(url, "press_release")
    if not fresh or not fresh.get("attachment_url"):
        return None
    if any(item.get(key) != fresh[key] for key in ("url", "doc_id", "news_id")):
        return None
    if "".join((item.get("title") or "").split()) != "".join(fresh["title"].split()):
        return None
    # The release must come from the same credited publisher as the archived notice.
    if press_publisher(item["full_text"]) != press_publisher(fresh["page_text"]):
        return None
    if item.get("published_date") != fresh["published_date"]:
        if (fresh.get("verified_publication_date") != fresh["published_date"]
                or not legacy_date_match(item.get("published_date"), fresh["published_date"])):
            return None
        item = {**item, "original_published_date": item["published_date"], "published_date": fresh["published_date"],
                "verified_publication_date": fresh["published_date"]}
    return credit_publisher({**item, "page_text": item["full_text"], "full_text": fresh["full_text"],
                             "summary": fresh["summary"], "attachment_url": fresh["attachment_url"]})


def press_summary(paras):
    # Contact sheets and release embargoes are not a summary of the measure.
    lines = [p for p in paras if len(p) >= 32 and not re.search(
        r"보도시점|배포시점|담당자|담당부서|전화번호|[\w.-]+@|0\d{1,2}[-) ]\s*\d{3,4}[- ]\d{4}", p)]
    return "\n".join(lines[:3])[:800]


def retry_batch(items, day, limit):
    """Rotate through notice-only records without retrying the same failed prefix every day."""
    pending = sorted([r for r in items if r.get("doc_type") == "press_release"
                      and press_publisher(r.get("full_text"))], key=lambda r: r["news_id"])
    if not pending or limit <= 0:
        return []
    start = (datetime.fromisoformat(day).toordinal() * limit) % len(pending)
    return (pending[start:] + pending[:start])[:limit]


def merge_press_results(existing, fresh):
    """Only replace an archived notice with its own verified body, never a shorter fallback."""
    current = {item["doc_id"]: credit_publisher(item) for item in existing}
    for row in fresh:
        if not row:
            continue
        row = credit_publisher(row)
        old = current.get(row["doc_id"])
        if old and old.get("doc_type") == "press_release":
            if not press_publisher(old.get("full_text")):
                continue
            if old["published_date"] != row["published_date"] and not (
                    legacy_date_match(old["published_date"], row["published_date"])
                    and row.get("original_published_date") == old["published_date"]
                    and row.get("verified_publication_date") == row["published_date"]):
                continue
            if (not row.get("attachment_url") or row.get("page_text") != old["full_text"]
                    or not row.get("full_text") or press_publisher(row["full_text"])
                    or not same_subject(row["title"], row["full_text"])
                    or any(old.get(k) != row.get(k) for k in ("news_id", "url", "title"))):
                continue
        current[row["doc_id"]] = row
    return sorted(current.values(), key=lambda r: (r["published_date"], r["doc_id"]), reverse=True)


def collect_ministry_followup_docs() -> int:
    """Search korea.kr press releases and policy news across key policy directives."""
    print("[Follow-up 1/3] Searching korea.kr ministry press releases & policy news...")
    session = requests.Session()
    session.headers.update(HEADERS)

    # Search queries covering all 19 policy categories and presidential directives
    queries = [
        "대통령 지시", "국무회의", "후속조치", "이재명 대통령",
        "공적주택 공급", "주택공급 확대", "매입임대", "재건축",
        "가계부채 관리", "예대마진", "서민금융", "채무조정",
        "자본시장 개혁", "상법 개정", "기업지배구조", "주주 보호",
        "AI 데이터센터", "인공지능 기본법", "반도체 클러스터", "메가프로젝트",
        "산업재해 예방", "중대재해", "임금체불", "근로감독",
        "기본사회", "민생회복 소비쿠폰", "지역화폐", "골목상권",
        "수능 부정행위", "국가시험 공정성", "사이비 종교",
        "담합 엄단", "공정거래", "물가 안정",
        "저출생 대책", "육아휴직", "돌봄",
        "5극 3특", "지역 균형발전", "지방시대",
        "APEC 정상회의", "수출 1조 달러", "통상 대응",
        "전력망 확충", "재생에너지", "원전",
        "자주국방", "방위산업", "사이버안보",
        "응급실", "필수의료", "지역의사",
        "예산안", "국가채무", "재정 건전성"
    ]

    candidate_urls: Dict[str, Tuple[str, str]] = {}

    if os.environ.get("LEEGPT_INCREMENTAL"):
        queries = queries[:5]
    for q in queries:
        # 1. pressReleaseList.do
        try:
            r = session.get(
                "https://www.korea.kr/briefing/pressReleaseList.do",
                params={
                    "pageIndex": "1",
                    "startDate": INAUGURATION_DATE,
                    "endDate": today_kst(),
                    "srchWord": q,
                    "period": "direct",
                },
                timeout=12,
            )
            soup = BeautifulSoup(r.text, "html.parser")
            for a in soup.find_all("a", href=re.compile(r"pressReleaseView\.do\?newsId=\d+")):
                m = re.search(r"newsId=(\d+)", a["href"])
                if m:
                    nid = m.group(1)
                    if nid not in candidate_urls:
                        candidate_urls[nid] = (f"https://www.korea.kr/briefing/pressReleaseView.do?newsId={nid}", "press_release")
        except Exception:
            pass

        # 2. policyNewsList.do
        try:
            r2 = session.get(
                "https://www.korea.kr/news/policyNewsList.do",
                params={
                    "pageIndex": "1",
                    "startDate": INAUGURATION_DATE,
                    "endDate": today_kst(),
                    "srchWord": q,
                    "period": "direct",
                },
                timeout=12,
            )
            soup2 = BeautifulSoup(r2.text, "html.parser")
            for a in soup2.find_all("a", href=re.compile(r"policyNewsView\.do\?newsId=\d+")):
                m = re.search(r"newsId=(\d+)", a["href"])
                if m:
                    nid = m.group(1)
                    if nid not in candidate_urls:
                        candidate_urls[nid] = (f"https://www.korea.kr/news/policyNewsView.do?newsId={nid}", "policy_news")
        except Exception:
            pass

    known = RAW_DIR / "ministry_followup_docs.json"
    existing = json.loads(known.read_text(encoding="utf-8")) if known.exists() else []
    urls = {d["url"] for d in existing}
    incremental = bool(os.environ.get("LEEGPT_INCREMENTAL"))
    from ministry_discovery import discover_candidates
    candidate_urls.update(discover_candidates(session, ROOT / "public/data/tracker.json", urls,
                                               today_kst(), limit=6 if incremental else 12))
    # A notice needs identity checks on retry. An existing attachment needs no repeat download.
    candidate_urls = {k: v for k, v in candidate_urls.items()
                      if v[0] not in urls or (not incremental and v[1] != "press_release")}
    retries = retry_batch(existing, today_kst(), 10 if incremental else 40)
    print(f"  Fetching {len(candidate_urls)} ministry documents and retrying {len(retries)} notices")
    docs_out = []
    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = [ex.submit(fetch_koreakr_article, url, dtype, keep_notice=True)
                   for url, dtype in candidate_urls.values()]
        futures += [ex.submit(recover_press_release, row) for row in retries]
        for fut in as_completed(futures):
            res = fut.result()
            if res:
                docs_out.append(res)

    # Also fetch president.go.kr /actually (청와대 알립니다 - TF 구성, 후속조치 점검)
    try:
        r_act = session.post(
            "https://www.president.go.kr/ajaxf/frBoard/bbsViewGalleryList.do",
            data={
                "pageNo": "1",
                "pagePerCnt": "100",
                "MENU_CD": "cEQXOZ1h",
                "CONTENTS_CD": "vqNUjDNc",
                "pSiteNo": "2",
                "pBoardSeq": "19",
                "SHORT_URL": "actually",
            },
            headers={"Referer": "https://www.president.go.kr/actually", "X-Requested-With": "XMLHttpRequest"},
            timeout=15,
        )
        act_list = r_act.json().get("data", {}).get("list", [])
        for item in act_list:
            dt = normalize_date(item.get("WRITE_DT") or item.get("WRITE_DATE", ""))
            if dt and dt >= INAUGURATION_DATE:
                cd = item.get("BBS_CD")
                subj = item.get("SUBJECT") or ""
                cont = clean_html_text(item.get("CONTENTS") or "")
                docs_out.append({
                    "doc_id": f"pres_actually_{cd}",
                    "news_id": cd,
                    "doc_type": "presidential_office_action",
                    "ministry": "대통령비서실·국가안보실",
                    "title": subj,
                    "published_date": dt,
                    "url": f"https://www.president.go.kr/actually/{cd}",
                    "summary": cont[:800],
                    "full_text": cont,
                })
    except Exception as e:
        print("  Warning fetching /actually:", e)

    original = {row["doc_id"]: row for row in existing}
    downloaded = {row["doc_id"] for row in docs_out}
    docs_out = [row for row in merge_press_results(existing, docs_out)
                if row["doc_id"] in downloaded or row != original.get(row["doc_id"])]
    safe_write_raw("ministry_followup_docs.json", docs_out, key="doc_id", sort_key="published_date", source_label="관계 부처 후속 자료")
    print(f"  Saved {len(docs_out)} verified ministry follow-up documents")
    return len(docs_out)


def recover_press_releases(items, *, limit=10, after_id=0, urls=None):
    """One sequential, bounded retry batch. No file writes. Resume by passing the last attempted news ID."""
    if not 1 <= limit <= 100 or after_id < 0:
        raise ValueError("limit must be 1..100 and after_id must be nonnegative")
    selected = {str(url).strip() for url in urls} if urls is not None else None
    pending = {int(d["news_id"]): d for d in items if d.get("doc_type") == "press_release"
               and str(d.get("news_id", "")).isdigit() and int(d["news_id"]) > after_id
               and (selected is None or d.get("url") in selected)
               and _REPRINT.fullmatch("".join((d.get("full_text") or "").split()))}
    ids = sorted(pending)[:limit]
    recovered = []
    for news_id in ids:
        result = recover_press_release(pending[news_id])
        if result:
            recovered.append(result)
    return {"last_attempted_id": ids[-1] if ids else after_id, "attempted": len(ids), "documents": recovered}


def _main():
    import argparse

    parser = argparse.ArgumentParser(description="Collect ministry releases or recover HWPX, HWP and PDF attachments.",
                                     epilog="본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.")
    parser.add_argument("--recover-press", action="store_true", help="Preview attachment recovery. Use --apply-recovered to save verified documents.")
    parser.add_argument("--urls", type=Path, help="Optional UTF-8 file containing one official article URL per line")
    parser.add_argument("--after-id", type=int, default=0, help="Resume after the last_attempted_id")
    parser.add_argument("--limit", type=int, default=10, help="Maximum retry batch size (1..100)")
    parser.add_argument("--apply-recovered", action="store_true", help="Save reviewed-source attachments for --recover-press")
    args = parser.parse_args()
    if args.recover_press:
        old = json.loads((RAW_DIR / "ministry_followup_docs.json").read_text(encoding="utf-8"))
        urls = args.urls.read_text(encoding="utf-8-sig").splitlines() if args.urls else None
        result = recover_press_releases(old, urls=urls, limit=args.limit, after_id=args.after_id)
        if args.apply_recovered:
            fresh = result.pop("documents")
            merged = merge_press_results(old, fresh)
            before = {d["doc_id"]: d for d in old}
            changes = [r for r in merged if r != before.get(r["doc_id"])]
            if changes:
                safe_write_raw("ministry_followup_docs.json", changes, key="doc_id",
                               sort_key="published_date", source_label="관계 부처 후속 자료 원문 복구")
            result.update(recovered=len(fresh), changed=len(changes))
        print(json.dumps(result, ensure_ascii=False))
    elif args.apply_recovered or args.urls is not None or args.after_id or args.limit != 10:
        parser.error("--urls, --after-id and --limit require --recover-press")
    else:
        collect_ministry_followup_docs()


if __name__ == "__main__":
    _main()
