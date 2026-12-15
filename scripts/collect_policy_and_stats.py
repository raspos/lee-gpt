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


def fetch_koreakr_article(url: str, default_type: str) -> Optional[Dict[str, Any]]:
    """Fetch a single press release or policy news detail page from korea.kr."""
    m_id = re.search(r"newsId=(\d+)", url)
    news_id = m_id.group(1) if m_id else ""
    if not news_id:
        return None
    for attempt in range(3):
        try:
            r = requests.get(url, headers=HEADERS, timeout=15)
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
            paras = [p.strip() for p in body_text.split("\n\n") if len(p.strip()) >= 8]
            return {
                "doc_id": f"koreakr_{default_type}_{news_id}",
                "news_id": news_id,
                "doc_type": default_type,
                "ministry": ministry or "정부 합동·관계부처",
                "title": title,
                "published_date": dt,
                "url": f"https://www.korea.kr/{'briefing/pressReleaseView.do' if default_type == 'press_release' else 'news/policyNewsView.do'}?newsId={news_id}",
                "summary": "\n".join(paras[:4])[:800],
                "full_text": "\n\n".join(paras[:15]),
            }
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return None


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

    print(f"  Found {len(candidate_urls)} unique candidate ministry documents on korea.kr. Fetching details...")
    if os.environ.get("LEEGPT_INCREMENTAL"):
        known = RAW_DIR / "ministry_followup_docs.json"
        if known.exists():
            urls = {d["url"] for d in json.loads(known.read_text(encoding="utf-8"))}
            candidate_urls = {k: v for k, v in candidate_urls.items() if v[0] not in urls}
    docs_out = []
    with ThreadPoolExecutor(max_workers=12) as ex:
        futures = [ex.submit(fetch_koreakr_article, url, dtype) for url, dtype in candidate_urls.values()]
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

    docs_out.sort(key=lambda x: x["published_date"], reverse=True)
    safe_write_raw("ministry_followup_docs.json", docs_out, key="doc_id", sort_key="published_date", source_label="관계 부처 후속 자료")
    print(f"  Saved {len(docs_out)} verified ministry follow-up documents")
    return len(docs_out)


if __name__ == "__main__":
    collect_ministry_followup_docs()
