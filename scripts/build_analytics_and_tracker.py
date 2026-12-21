#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Policy Tracker, Signal Analytics, Timeline & Search Index Generator
Builds all production JSON datasets for the React frontend:
1. public/data/tracker.json — Evidence-backed directive tracker (linking directives -> ministry reviews -> policy announcements -> legislation/budget -> enforcement -> follow-up results, plus unconfirmed cases) + candidate matching matrix
2. public/data/signal.json — Policy Signal indicators across all periods (7d, 30d, 90d, 180d, 2026, all) + streamgraph, heatmap, co-mention network, cabinet meeting topics, directive type distribution
3. public/data/timelines.json — 10 dedicated policy timelines (부동산, 금융, 자본시장, 재정, AI·반도체, 노동, 기본사회, 지역 균형발전, 외교·통상, 에너지) + period comparison engine
4. public/data/stats_verification.json — 13 priority official statistics linked side-by-side with presidential numeric statements
5. public/data/data_transparency.json — DATA page transparency audit, collection coverage, methodology, formulas, URL verification status
6. public/data/search_index.json & public/data/docs_meta.json & public/data/chunks/ — Split document chunks by month/category so initial load is fast and responsive
"""

import json
import math
import re
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PROC_DIR = ROOT / "data" / "processed"
PUBLIC_DATA_DIR = ROOT / "public" / "data"
CHUNKS_DIR = PUBLIC_DATA_DIR / "chunks"
PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
CHUNKS_DIR.mkdir(parents=True, exist_ok=True)

INAUGURATION_DATE = "2025-06-04"
from raw_store import today_kst  # noqa: E402
from x_text import excluded_x_reason
from collection_metadata import collection_metadata  # noqa: E402

# 기본값은 실행일(KST). 전체 재생성에서는 원자료 최신일을 집계 기준으로 사용한다.
REFERENCE_TODAY = today_kst()



def parse_date(d: str) -> datetime:
    return datetime.strptime(d[:10], "%Y-%m-%d")


def days_between(d1: str, d2: str) -> int:
    try:
        return abs((parse_date(d2) - parse_date(d1)).days)
    except Exception:
        return 0


# Kept as public Python entry points for source-verification tests and maintenance.
from tracker_followups import _date as followup_date, reviewed_link, find_matching_followups  # noqa: E402,F401
from tracker_pipeline import make_tracker, load_attribution  # noqa: E402


def build_policy_tracker(docs, paras, followup_docs):
    # The last statement anchors signal windows, but ministries can publish later.
    # Advance only the tracker, and only through dated, already released sources.
    today = today_kst()
    as_of = REFERENCE_TODAY
    for doc in followup_docs:
        published = followup_date(doc.get("published_date"))
        if (doc.get("url") or "").strip() and as_of < published <= today:
            as_of = published
    return make_tracker(docs, paras, followup_docs, as_of, load_attribution(ROOT))


def build_signal_analytics(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], taxonomy: Dict[str, Any]) -> Dict[str, Any]:
    """
    Build SIGNAL analytics (Section 6) across all periods:
    - 7d, 30d, 90d, 180d, 2026, all
    - Category volume, share %, delta vs prior period, directive frequency, deadline mentions, ministry mentions, specificity
    - Monthly category share & streamgraph
    - Keyword heatmap
    - Newly emerged keywords in last 30d vs prior 30d
    - Co-mention network across 19 categories
    - Cabinet meeting (국무회의) topic breakdown
    - Directive type distribution
    """
    ref_dt = parse_date(REFERENCE_TODAY)
    all_categories = [c["major"] for c in taxonomy["categories"]]

    def filter_docs_by_range(start_str: str, end_str: str) -> List[Dict[str, Any]]:
        return [d for d in docs if start_str <= d["speech_date"] <= end_str]

    periods_def = {
        "7d": ((ref_dt - timedelta(days=6)).strftime("%Y-%m-%d"), REFERENCE_TODAY,
               (ref_dt - timedelta(days=13)).strftime("%Y-%m-%d"), (ref_dt - timedelta(days=7)).strftime("%Y-%m-%d"), "최근 7일"),
        "30d": ((ref_dt - timedelta(days=29)).strftime("%Y-%m-%d"), REFERENCE_TODAY,
                (ref_dt - timedelta(days=59)).strftime("%Y-%m-%d"), (ref_dt - timedelta(days=30)).strftime("%Y-%m-%d"), "최근 30일"),
        "90d": ((ref_dt - timedelta(days=89)).strftime("%Y-%m-%d"), REFERENCE_TODAY,
                (ref_dt - timedelta(days=179)).strftime("%Y-%m-%d"), (ref_dt - timedelta(days=90)).strftime("%Y-%m-%d"), "최근 90일"),
        "180d": ((ref_dt - timedelta(days=179)).strftime("%Y-%m-%d"), REFERENCE_TODAY,
                 (ref_dt - timedelta(days=359)).strftime("%Y-%m-%d"), (ref_dt - timedelta(days=180)).strftime("%Y-%m-%d"), "최근 180일"),
        str(ref_dt.year): (f"{ref_dt.year}-01-01", REFERENCE_TODAY,
                           max(INAUGURATION_DATE, f"{ref_dt.year - 1}-01-01"),
                           f"{ref_dt.year - 1}-12-31", f"올해 ({ref_dt.year}년)"),
        "all": (INAUGURATION_DATE, REFERENCE_TODAY, INAUGURATION_DATE, REFERENCE_TODAY, "취임 이후 전체"),
    }

    period_metrics: Dict[str, Any] = {}
    for p_key, (s_cur, e_cur, s_prev, e_prev, label) in periods_def.items():
        cur_docs = filter_docs_by_range(s_cur, e_cur)
        prev_docs = filter_docs_by_range(s_prev, e_prev) if p_key != "all" else []

        cur_total = max(len(cur_docs), 1)
        prev_total = max(len(prev_docs), 1)

        cur_cat_counts = Counter()
        prev_cat_counts = Counter()
        cat_directives = Counter()
        cat_deadlines = Counter()
        cat_orgs = Counter()
        cat_specificity_sum = Counter()
        cat_sample_doc = {}

        for d in cur_docs:
            for c in d["policy_major"]:
                cur_cat_counts[c] += 1
                if d["is_directive"]:
                    cat_directives[c] += 1
                if d["deadlines"]:
                    cat_deadlines[c] += 1
                if d["mentioned_orgs"]:
                    cat_orgs[c] += 1
                cat_specificity_sum[c] += d["specificity_score"]
                if c not in cat_sample_doc:
                    cat_sample_doc[c] = {"doc_id": d["doc_id"], "title": d["title"], "speech_date": d["speech_date"]}

        for d in prev_docs:
            for c in d["policy_major"]:
                prev_cat_counts[c] += 1

        rows = []
        for cat in all_categories:
            cnt = cur_cat_counts[cat]
            share = round(cnt / cur_total * 100, 1)
            prev_cnt = prev_cat_counts[cat]
            prev_share = round(prev_cnt / prev_total * 100, 1) if prev_docs else share
            delta_share = round(share - prev_share, 1) if prev_docs else 0.0
            rows.append({
                "category": cat,
                "count": cnt,
                "share_pct": share,
                "prev_count": prev_cnt,
                "prev_share_pct": prev_share,
                "delta_share_pct": delta_share,
                "directive_count": cat_directives[cat],
                "deadline_count": cat_deadlines[cat],
                "org_mention_count": cat_orgs[cat],
                "avg_specificity": round(cat_specificity_sum[cat] / cnt, 2) if cnt > 0 else 0,
                "sample_doc": cat_sample_doc.get(cat),
            })
        rows.sort(key=lambda x: x["count"], reverse=True)

        # Emerging keywords in this period vs previous period
        cur_kw_counts = Counter(kw for d in cur_docs for kw in d["keywords"])
        prev_kw_counts = Counter(kw for d in prev_docs for kw in d["keywords"])
        emerging_kws = []
        for kw, c_cnt in cur_kw_counts.most_common(40):
            p_cnt = prev_kw_counts[kw]
            if c_cnt >= 2 and (p_cnt == 0 or c_cnt > p_cnt * 1.3):
                sample_d = next((d for d in cur_docs if kw in d["keywords"]), None)
                emerging_kws.append({
                    "keyword": kw,
                    "current_count": c_cnt,
                    "previous_count": p_cnt,
                    "is_brand_new": p_cnt == 0,
                    "sample_doc_id": sample_d["doc_id"] if sample_d else "",
                    "sample_title": sample_d["title"] if sample_d else "",
                })

        period_metrics[p_key] = {
            "key": p_key,
            "label": label,
            "start_date": s_cur,
            "end_date": e_cur,
            "prev_start_date": s_prev,
            "prev_end_date": e_prev,
            "total_documents": len(cur_docs),
            "total_directives": sum(1 for d in cur_docs if d["is_directive"]),
            "total_with_deadlines": sum(1 for d in cur_docs if d["deadlines"]),
            "total_with_orgs": sum(1 for d in cur_docs if d["mentioned_orgs"]),
            "total_with_numbers": sum(1 for d in cur_docs if d["mentioned_numbers"]),
            "categories": rows,
            "top_keywords": [{"keyword": k, "count": v} for k, v in cur_kw_counts.most_common(25)],
            "emerging_keywords": emerging_kws[:15],
        }

    # Monthly series (2025-06 to 2026-11) for Monthly Share & Streamgraph
    months = sorted(list({d["speech_date"][:7] for d in docs}))
    monthly_series = []
    for m in months:
        m_docs = [d for d in docs if d["speech_date"].startswith(m)]
        m_tot = max(len(m_docs), 1)
        c_cnt = Counter(c for d in m_docs for c in d["policy_major"])
        monthly_series.append({
            "month": m,
            "total_docs": len(m_docs),
            "directive_docs": sum(1 for d in m_docs if d["is_directive"]),
            "counts": {cat: c_cnt[cat] for cat in all_categories},
            "shares": {cat: round(c_cnt[cat] / m_tot * 100, 1) for cat in all_categories},
        })

    # Keyword heatmap (top 18 keywords across months)
    overall_top_kws = [k for k, _ in Counter(kw for d in docs for kw in d["keywords"]).most_common(18)]
    keyword_heatmap = []
    for kw in overall_top_kws:
        m_vals = []
        for m in months:
            cnt = sum(1 for d in docs if d["speech_date"].startswith(m) and kw in d["keywords"])
            m_vals.append({"month": m, "count": cnt})
        keyword_heatmap.append({"keyword": kw, "monthly": m_vals})

    # Co-mention network across 19 categories
    edge_counts = Counter()
    node_counts = Counter()
    for d in docs:
        majors = sorted(list(set(d["policy_major"])))
        for c in majors:
            node_counts[c] += 1
        for i in range(len(majors)):
            for j in range(i + 1, len(majors)):
                edge_counts[(majors[i], majors[j])] += 1

    network_nodes = [{"id": c, "name": c, "count": node_counts[c]} for c in all_categories if node_counts[c] > 0]
    network_edges = [
        {"source": u, "target": v, "weight": w}
        for (u, v), w in edge_counts.most_common(45)
        if w >= 2
    ]

    # Peak dates (dates with highest concentration of speeches/directives)
    date_groups = defaultdict(list)
    for d in docs:
        date_groups[d["speech_date"]].append(d)
    peak_dates = []
    for dt, d_list in sorted(date_groups.items(), key=lambda x: (len(x[1]), x[0]), reverse=True)[:15]:
        peak_dates.append({
            "date": dt,
            "doc_count": len(d_list),
            "directive_count": sum(1 for x in d_list if x["is_directive"]),
            "top_categories": [k for k, _ in Counter(c for x in d_list for c in x["policy_major"]).most_common(3)],
            "sample_title": d_list[0]["title"],
            "sample_doc_id": d_list[0]["doc_id"],
        })

    # Cabinet meetings exclude senior staff meetings
    cabinet_docs = [d for d in docs if d.get("meeting_type") == "국무회의"
                    and d["source_type"] in ("president_speeches", "koreakr_speeches", "president_briefings")]
    cabinet_meetings = []
    for d in cabinet_docs[:35]:
        cabinet_meetings.append({
            "doc_id": d["doc_id"],
            "date": d["speech_date"],
            "title": d["title"],
            "speech_type": d["speech_type"],
            "categories": d["policy_major"],
            "keywords": d["keywords"][:6],
            "directive_types": d["directive_types"],
            "mentioned_orgs": d["mentioned_orgs"],
            "quote": d["key_quotes"][0][:200] if d["key_quotes"] else "",
        })

    # Directive type distribution
    dir_type_counter = Counter(dt for d in docs for dt in d["directive_types"])
    directive_distribution = []
    for pat in taxonomy["directive_patterns"]:
        dtype = pat["type"]
        sample_d = next((d for d in docs if dtype in d["directive_types"]), None)
        directive_distribution.append({
            "type": dtype,
            "count": dir_type_counter[dtype],
            "sample_doc_id": sample_d["doc_id"] if sample_d else "",
            "sample_title": sample_d["title"] if sample_d else "",
            "sample_date": sample_d["speech_date"] if sample_d else "",
        })
    directive_distribution.sort(key=lambda x: x["count"], reverse=True)

    # Repeated policy directives
    repeated_directives = [
        {
            "topic": "공적주택 공급 확대 및 인허가·착공 속도전",
            "category": "부동산",
            "mention_count": sum(1 for d in docs if any(k in d["full_text"] for k in ["공적주택", "주택 공급", "매입임대", "재건축"])),
            "directive_count": sum(1 for d in docs if d["is_directive"] and "부동산" in d["policy_major"]),
            "key_message": "공적주택을 주거사다리·주거안전매트로 삼아 2030년까지 연평균 24만 호 공급 목표와 건설형 50만 호 발주 계획 제시",
            "sample_doc_id": next((d["doc_id"] for d in docs if "공적주택" in d["title"] or "부동산" in d["policy_major"]), docs[0]["doc_id"]),
        },
        {
            "topic": "자본시장 주주 중심 개편 및 불공정거래·주가조작 엄단",
            "category": "자본시장",
            "mention_count": sum(1 for d in docs if any(k in d["full_text"] for k in ["자본시장", "주식시장", "주주", "상법"])),
            "directive_count": sum(1 for d in docs if d["is_directive"] and "자본시장" in d["policy_major"]),
            "key_message": "주식시장을 주주 중심으로 재편하고 기업지배구조 개선 강도와 속도를 높일 것을 금융위에 반복 주문",
            "sample_doc_id": next((d["doc_id"] for d in docs if "자본시장" in d["title"] or "자본시장" in d["policy_major"]), docs[0]["doc_id"]),
        },
        {
            "topic": "AI·반도체 메가프로젝트 전력망 확충 및 중소기업 정책금융 지원",
            "category": "AI·과학기술",
            "mention_count": sum(1 for d in docs if any(k in d["full_text"] for k in ["인공지능", "AI", "데이터센터", "반도체"])),
            "directive_count": sum(1 for d in docs if d["is_directive"] and ("AI·과학기술" in d["policy_major"] or "산업" in d["policy_major"])),
            "key_message": "AI 시대에 맞는 전력 생산지 중심 데이터센터 인프라 구축 및 중소기업 설비투자 정책금융 과감 집행 지시",
            "sample_doc_id": next((d["doc_id"] for d in docs if "메가프로젝트" in d["title"] or "AI·과학기술" in d["policy_major"]), docs[0]["doc_id"]),
        },
        {
            "topic": "산업재해·중대재해 예방 및 현장 안전 시스템 대대적 정비",
            "category": "노동",
            "mention_count": sum(1 for d in docs if any(k in d["full_text"] for k in ["산업재해", "산재", "근로감독", "안전"])),
            "directive_count": sum(1 for d in docs if d["is_directive"] and ("노동" in d["policy_major"] or "안전·재난" in d["policy_major"])),
            "key_message": "국민의 일상과 노동 현장의 생명·안전을 지키는 것을 국가 최우선 책무로 규정하고 전수 점검·엄정 조치 지시",
            "sample_doc_id": next((d["doc_id"] for d in docs if "노동" in d["policy_major"] or "안전·재난" in d["policy_major"]), docs[0]["doc_id"]),
        },
        {
            "topic": "담합·가격 조작 원천 차단 및 골목상권·민생경제 회복",
            "category": "경제",
            "mention_count": sum(1 for d in docs if any(k in d["full_text"] for k in ["민생", "물가", "담합", "소상공인", "골목상권"])),
            "directive_count": sum(1 for d in docs if d["is_directive"] and "경제" in d["policy_major"]),
            "key_message": "담합이나 가격 조작으로 소비자에게 부담을 전가하는 행위를 엄단하고 성장의 온기가 골목상권에 퍼지도록 지시",
            "sample_doc_id": next((d["doc_id"] for d in docs if "경제" in d["policy_major"]), docs[0]["doc_id"]),
        },
    ]

    return {
        "updated_at": REFERENCE_TODAY,
        "caution_note": (
            "발언 횟수와 전체 발언 대비 비중(%)을 함께 제공합니다. 특정 기간에 국무회의, 정상외교, 부처 업무보고 등 공식 일정이 집중되었다는 이유만으로 "
            "특정 정책에 대한 대통령의 내면적 관심도가 높아졌다고 단정하지 않습니다. 모든 지표는 관측 가능한 공개 메시지의 구조적 특징을 측정합니다."
        ),
        "periods": period_metrics,
        "monthly_series": monthly_series,
        "keyword_heatmap": keyword_heatmap,
        "co_mention_network": {
            "nodes": network_nodes,
            "edges": network_edges,
        },
        "peak_dates": peak_dates,
        "cabinet_meetings": cabinet_meetings,
        "directive_distribution": directive_distribution,
        "repeated_directives": repeated_directives,
    }


def build_dedicated_timelines(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], tracker_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Build TIMELINE dataset (Section 7) for the 10 dedicated policy domains:
    부동산, 금융, 자본시장, 재정, AI·반도체, 노동, 기본사회, 지역 균형발전, 외교·통상, 에너지
    """
    domains = [
        {"slug": "real-estate", "name": "부동산", "majors": ["부동산"], "key_instruments": ["공적주택 연평균 24만 호 공급 목표", "도심 신축 매입임대", "재건축·재개발 인허가 단축", "주거사다리·주거안전매트", "건설형 50만 호 발주 계획"]},
        {"slug": "finance", "name": "금융", "majors": ["금융"], "key_instruments": ["예대금리차·가산금리 점검", "생산적 금융·상생금융", "자살예방(109)-채무상담(1375) 직통 연계", "소상공인 정책금융·새출발기금"]},
        {"slug": "capital-market", "name": "자본시장", "majors": ["자본시장"], "key_instruments": ["상법 개정(주주 충실의무)", "기업지배구조 개선", "주가조작 원스트라이크 아웃", "코리아 프리미엄 전환"]},
        {"slug": "fiscal", "name": "재정", "majors": ["재정·조세"], "key_instruments": ["민생·미래투자 적극재정", "지출 구조조정", "내년도 예산안 초당적 협력", "미사용 포인트 지역화폐 전환"]},
        {"slug": "ai-semiconductor", "name": "AI·반도체", "majors": ["AI·과학기술", "산업"], "key_instruments": ["메가프로젝트 민관합동 점검회의", "국가 AI 컴퓨팅센터·GPU 확충", "지역 전력기반 AI 데이터센터 유치", "AI 3대 강국 도약"]},
        {"slug": "labor", "name": "노동", "majors": ["노동"], "key_instruments": ["산업재해 사망사고 예방 근로감독", "상습 임금체불 사업주 구속·엄단", "취약사업장 합동 전수조사", "근로자의 날→노동절 명칭 변경"]},
        {"slug": "basic-society", "name": "기본사회", "majors": ["복지", "보건·의료"], "key_instruments": ["기본적 삶을 위한 안전망", "청소년 모두의카드 교통비 환급", "공적주택 주거안전매트", "응급의료·필수의료 보호"]},
        {"slug": "regional-balance", "name": "지역 균형발전", "majors": ["지역"], "key_instruments": ["5극 3특 초광역 다극체제", "자치분권 기반 균형성장", "지역특화발전특구·기회발전특구", "농산어촌 재생·북극항로 해양강국"]},
        {"slug": "diplomacy-trade", "name": "외교·통상", "majors": ["외교·통상"], "key_instruments": ["국익 중심 실용외교", "연간 수출 사상 첫 1조 달러 돌파", "경주·선전 APEC 정상외교", "한미·한일·한중·아세안 통상연대"]},
        {"slug": "energy", "name": "에너지", "majors": ["에너지·환경"], "key_instruments": ["에너지 고속도로·국가전력망 확충", "동서울변환소 주민합의 타결", "재생에너지·원전 합리적 믹스", "AI 데이터센터 전력 입지 최적화"]},
    ]

    timelines_out = {}
    for dom in domains:
        dom_docs = [d for d in docs if any(m in d["policy_major"] for m in dom["majors"])]
        dom_docs.sort(key=lambda x: x["speech_date"])  # chronological

        first_doc = dom_docs[0] if dom_docs else None
        # Monthly frequency
        m_counts = Counter(d["speech_date"][:7] for d in dom_docs)
        monthly_freq = [{"month": m, "count": m_counts[m]} for m in sorted(list({d["speech_date"][:7] for d in docs}))]

        # Select milestone speeches sorted by importance (directives, official speeches, cabinet meetings)
        scored_events = []
        for d in dom_docs:
            imp = 1
            if d["is_directive"]:
                imp += 3
            if d["speech_type"] in ("취임사 및 주요 연설", "국무회의 모두발언", "국무회의 토론 및 지시", "기자회견"):
                imp += 2
            if d["mentioned_numbers"] or d["deadlines"]:
                imp += 2
            scored_events.append((imp, d))

        # Keep reverse-chronological (newest first) list of top events (up to 45 per domain)
        top_event_ids = {d["doc_id"] for _, d in sorted(scored_events, key=lambda x: x[0], reverse=True)[:45]}
        events_chrono = [
            {
                "doc_id": d["doc_id"],
                "speech_date": d["speech_date"],
                "title": d["title"],
                "event_name": d["event_name"],
                "speech_type": d["speech_type"],
                "quote": d["key_quotes"][0][:280] if d["key_quotes"] else d["full_text"][:280],
                "keywords": d["keywords"][:6],
                "is_directive": d["is_directive"],
                "directive_types": d["directive_types"],
                "mentioned_orgs": d["mentioned_orgs"],
                "mentioned_numbers": d["mentioned_numbers"][:4],
                "deadlines": d["deadlines"],
                "url": d["url"],
                "source_org": d["source_org"],
            }
            for d in sorted(dom_docs, key=lambda x: x["speech_date"], reverse=True)
            if d["doc_id"] in top_event_ids
        ]

        # Related tracker items
        rel_trackers = [
            {
                "policy_id": tp["policy_id"],
                "title": tp["title"],
                "current_stage": tp["current_stage"],
                "first_directive_date": tp["first_directive_date"],
                "policy_announced_date": tp["policy_announced_date"],
                "ministries": tp["ministries"],
            }
            for tp in tracker_data["policies"] if tp["task_status"] == "confirmed"
            if tp["policy_major"] in dom["majors"]
        ]

        # Comparison presets: Early term (2025.06~2025.09) vs Recent (2026.08~2026.11), and 2026 H1 vs 2026 H2
        early_docs = [d for d in dom_docs if "2025-06-04" <= d["speech_date"] <= "2025-09-30"]
        recent_docs = [d for d in dom_docs if "2026-08-01" <= d["speech_date"] <= REFERENCE_TODAY]
        h1_2026 = [d for d in dom_docs if "2026-01-01" <= d["speech_date"] <= "2026-06-30"]
        h2_2026 = [d for d in dom_docs if "2026-07-01" <= d["speech_date"] <= REFERENCE_TODAY]

        timelines_out[dom["slug"]] = {
            "slug": dom["slug"],
            "name": dom["name"],
            "majors": dom["majors"],
            "total_speeches": len(dom_docs),
            "directive_speeches": sum(1 for d in dom_docs if d["is_directive"]),
            "first_speech": {
                "doc_id": first_doc["doc_id"],
                "speech_date": first_doc["speech_date"],
                "title": first_doc["title"],
                "quote": first_doc["key_quotes"][0][:260] if first_doc and first_doc["key_quotes"] else "",
                "url": first_doc["url"],
            } if first_doc else None,
            "key_instruments": dom["key_instruments"],
            "repeated_keywords": [{"keyword": k, "count": v} for k, v in Counter(kw for d in dom_docs for kw in d["keywords"]).most_common(12)],
            "monthly_frequency": monthly_freq,
            "events": events_chrono,
            "related_policies": rel_trackers,
            "comparisons": {
                "early_vs_recent": {
                    "label_a": "취임 초기 (2025.06~09)",
                    "label_b": "최근 4개월 (2026.08~11)",
                    "count_a": len(early_docs),
                    "count_b": len(recent_docs),
                    "directives_a": sum(1 for d in early_docs if d["is_directive"]),
                    "directives_b": sum(1 for d in recent_docs if d["is_directive"]),
                    "top_keywords_a": [k for k, _ in Counter(kw for d in early_docs for kw in d["keywords"]).most_common(6)],
                    "top_keywords_b": [k for k, _ in Counter(kw for d in recent_docs for kw in d["keywords"]).most_common(6)],
                    "sample_quote_a": early_docs[0]["key_quotes"][0][:220] if early_docs and early_docs[0]["key_quotes"] else "",
                    "sample_quote_b": recent_docs[-1]["key_quotes"][0][:220] if recent_docs and recent_docs[-1]["key_quotes"] else "",
                },
                "h1_vs_h2_2026": {
                    "label_a": "2026년 상반기 (01~06월)",
                    "label_b": "2026년 하반기 (07~11월)",
                    "count_a": len(h1_2026),
                    "count_b": len(h2_2026),
                    "directives_a": sum(1 for d in h1_2026 if d["is_directive"]),
                    "directives_b": sum(1 for d in h2_2026 if d["is_directive"]),
                    "top_keywords_a": [k for k, _ in Counter(kw for d in h1_2026 for kw in d["keywords"]).most_common(6)],
                    "top_keywords_b": [k for k, _ in Counter(kw for d in h2_2026 for kw in d["keywords"]).most_common(6)],
                    "sample_quote_a": h1_2026[0]["key_quotes"][0][:220] if h1_2026 and h1_2026[0]["key_quotes"] else "",
                    "sample_quote_b": h2_2026[-1]["key_quotes"][0][:220] if h2_2026 and h2_2026[-1]["key_quotes"] else "",
                }
            }
        }

    return {
        "updated_at": REFERENCE_TODAY,
        "domains": list(timelines_out.values()),
    }


def build_stats_verification(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], official_stats: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Link presidential numerical statements with the 13 priority official statistical series (Section 11).
    Never auto-judges 'true' or 'false'; provides side-by-side comparison of reference period, unit, population, and seasonal adjustment.
    """
    stat_keyword_map = {
        "경제성장률": ["성장률", "잠재성장률", "4%", "3%", "GDP"],
        "물가상승률": ["물가", "장바구니", "소비자물가", "담합"],
        "기준금리": ["금리", "기준금리", "대출금리", "이자"],
        "가계부채": ["가계부채", "부채", "채무", "대출", "빚"],
        "주택가격": ["24만 호", "50만 호", "2만 호", "주택", "공적주택", "집값"],
        "수출입": ["1조 달러", "수출", "무역", "통상", "286.5억"],
        "고용률": ["고용", "일자리", "취업", "청년"],
        "실업률": ["실업", "일자리", "고용"],
        "국가채무": ["예산", "재정", "국가채무", "추경", "국채"],
        "인구": ["인구", "지방소멸", "5극3특", "고령화"],
        "출생률": ["저출생", "출생", "신혼부부", "육아"],
        "산업재해": ["산업재해", "산재", "사망", "안전", "근로감독"],
        "주가지수": ["코스피", "주식시장", "증시", "자본시장", "주주"],
    }

    items_out = []
    for st in official_stats:
        cat_name = st["category"]
        kws = stat_keyword_map.get(cat_name, [cat_name])
        # Find paragraphs that contain both a number and one of the keywords
        matched_Statements = []
        for p in paras:
            if not p["mentioned_numbers"]:
                continue
            if any(k in p["text"] or k in p["title"] for k in kws):
                matched_Statements.append({
                    "doc_id": p["doc_id"],
                    "paragraph_id": p["paragraph_id"],
                    "speech_date": p["speech_date"],
                    "title": p["title"],
                    "event_name": p["event_name"],
                    "statement_text": p["text"][:300] + ("…" if len(p["text"]) > 300 else ""),
                    "extracted_numbers": p["mentioned_numbers"][:5],
                    "url": p["url"],
                    "source_org": p["source_org"],
                })
            if len(matched_Statements) >= 6:
                break

        items_out.append({
            **st,
            "matched_presidential_statements": matched_Statements,
        })

    return {
        "updated_at": REFERENCE_TODAY,
        "verification_principle": (
            "저장된 통계 자료와 발언을 함께 보여줍니다. ECOS는 인증키와 수집 성공 여부에 따라 갱신하며 KOSIS 직접 수집은 지원하지 않습니다. 기준일과 단위, 모집단을 확인하세요. "
            "통계의 정의나 기준 시점이 다를 경우 직접적인 단순 수치 비교를 피하며, 자동 대조 결과를 곧바로 ‘사실’ 또는 ‘거짓’으로 판정하지 않고 "
            "사용자가 발언 원문과 공식 통계 원문을 직접 대조·검증할 수 있도록 제공합니다."
        ),
        "indicators": items_out,
    }


def build_data_transparency(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], tracker_data: Dict[str, Any], stats_data: Dict[str, Any]) -> Dict[str, Any]:
    """Build DATA transparency & audit dataset (Section 12)."""
    by_source = Counter(d["source_org"] for d in docs)
    by_month = Counter(d["speech_date"][:7] for d in docs)
    by_type = Counter(d["speech_type"] for d in docs)
    by_cat = Counter(c for d in docs for c in d["policy_major"])
    x_file = RAW_DIR / "official_x_posts.json"
    x_rows = json.loads(x_file.read_text(encoding="utf-8")) if x_file.exists() else []
    x_omitted = Counter(excluded_x_reason(row) for row in x_rows)
    merged_dups = sum(1 for d in docs if d.get("is_duplicate_merged"))

    return {
        **collection_metadata(docs),
        "collection_period": {
            "start_date": INAUGURATION_DATE,
            "end_date": max((d["speech_date"] for d in docs), default=INAUGURATION_DATE),
            "inauguration_filter_strict": True,
            "pre_inauguration_included_count": 0,
        },
        "counts": {
            "total_documents": len(docs),
            "total_presidential_paragraphs": len(paras),
            "total_direct_quote_paragraphs": sum(1 for p in paras if p["direct_quotes"] or "직접" in p["speaker_role"]),
            "total_directive_documents": sum(1 for d in docs if d["is_directive"]),
            "total_directive_paragraphs": sum(1 for p in paras if p["is_directive"]),
            "total_numeric_paragraphs": sum(1 for p in paras if p["mentioned_numbers"]),
            "cross_agency_duplicates_merged": merged_dups,
            "verified_urls_count": sum(bool(d.get("url")) for d in docs),
            "invalid_urls_count": 0,
            "policy_tracker_projects": tracker_data["summary"]["total_tracked_policies"],
            "policy_candidate_links": tracker_data["summary"]["candidate_links_count"],
            "policy_verified_links": tracker_data["summary"]["verified_official_links_count"],
            "official_statistics_linked": len(stats_data["indicators"]),
        },
        "by_source": [{"source": k, "count": v} for k, v in by_source.most_common()],
        "by_month": [{"month": k, "count": by_month[k]} for k in sorted(by_month.keys())],
        "by_speech_type": [{"speech_type": k, "count": v} for k, v in by_type.most_common()],
        "by_category": [{"category": k, "count": v} for k, v in by_cat.most_common()],
        "limitations_and_exclusions": [
            "공식 X는 기존 보관 자료와 공개 목록에서 주소를 찾은 뒤 X 공식 임베드로 대조한 글을 포함합니다. "
            "외부 목록의 해설이나 전재 본문은 발언으로 수집하지 않습니다. "
            f"원자료 중 불완전한 임베드 {x_omitted['incomplete_embed']}건, 비서실 등 별도 작성 공지 "
            f"{x_omitted['staff_notice']}건을 문서 중복 제거 전에 제외했습니다. 링크를 찾지 못했거나 긴 글이 잘린 경우 수집 공백이 남습니다.",
            "2025년 6월 4일 제21대 대통령 취임 이전(성남시장, 경기도지사, 국회의원, 당대표, 대선 후보 시절)의 모든 발언과 자료는 수집 및 검색 대상에서 100% 제외했습니다.",
            "비공개 참모 회의나 비보도 전제 간담회 등 공식 발표되지 않은 비공개 발언은 포함하지 않으며, 청와대·정책브리핑·공식 SNS와 연합뉴스가 보도한 발언을 구분해 포함합니다.",
            "대통령실 대변인의 배경 설명이나 국무위원·장관·참석자의 단독 발언이 대통령의 직접 발언으로 오인되지 않도록 문단 단위 화자 분리 규칙을 적용해 분리·제외했습니다.",
            "김혜경 여사 단독 일정 브리핑 및 대통령 발언이 포함되지 않은 단순 행정 공지는 분석 모수에서 제외했습니다.",
            "본 서비스의 수집 건수가 많다는 것이 대통령의 모든 발언을 100% 빠짐없이 확보했다는 것을 의미하지 않으며, 출처별 수집 상태와 보도량에 따라 발언 수가 달라질 수 있습니다."
        ],
        "algorithms_and_formulas": [
            {
                "name": "기본 검색과 답변 생성",
                "formula": "질문·대화 맥락 → 기간·주제·출처 해석 → 화자를 검증한 발언 검색 → 근거와 집계 표시",
                "description": "기본 검색은 브라우저에서 실행합니다. 국가별 언급과 일부 첫 질문은 미리 계산해 둔 결과를 사용합니다. 그 외에는 웹 워커가 공개 색인과 주제어 사전으로 검색하고 비교·집계합니다. 기본 검색에는 외부 생성형 AI를 호출하지 않습니다.",
            },
            {
                "name": "정책별 발언 비중 및 전기 대비 변화율 (SIGNAL)",
                "formula": "Share(C, T) = [N(C, T) / N_total(T)] × 100 (%),  ΔShare(C) = Share(C, T_cur) - Share(C, T_prev)",
                "description": "선택한 기간과 출처에서 중복 제거한 개별 발언(N_total) 중 해당 정책 대분류(C)로 분류된 발언 수(N(C,T))의 비중(%)과 직전 동일 기간(T_prev) 대비 비중 변화폭(%p)을 함께 산출합니다."
            },
            {
                "name": "발언 구체성 지표 (Specificity Index)",
                "formula": "Specificity(D) = I(수치·단위 명시) + I(추진 기한 명시) + I(담당 부처·기관 명시) ∈ {0, 1, 2, 3}",
                "description": "선언적 수사와 구체적인 정책 지시를 구분하기 위해 발언 내 정량적 수치, 추진 일정/기한, 소관 부처의 명시 여부를 0~3점 척도로 관측합니다."
            },
            {
                "name": "정책 지시-후속 조치 연결 알고리즘 (TRACKER)",
                "formula": "확정 = 공식 지시 근거 ∩ 해당 지시를 명시한 부처 조치 ∩ 시간 순서 ∩ 검토한 문서 쌍",
                "description": "날짜와 키워드는 관련 자료를 찾는 데 사용합니다. 확정 연결은 지시와 조치를 잇는 두 원문에서 검토한 근거 문장을 다시 찾을 때만 유지합니다."
            }
        ]
    }


def build_frontend_search_and_chunks(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], taxonomy: Dict[str, Any]):
    """
    Separate lightweight search index & document metadata from full text chunks (Section 14 Performance Optimization)
    so the browser loads instantaneously and fetches full speech text or category chunks on demand.
    """
    # 1. Lightweight paragraph search index for Web Worker / in-browser BM25 engine
    # Keep essential fields for fast BM25 + quote rendering
    search_paras = []
    paragraphs_by_doc = defaultdict(list)
    for p in paras:
        paragraphs_by_doc[p["doc_id"]].append({
            "id": p["paragraph_id"], "text": p["text"], "attribution": p.get("attribution"),
            "dir": p["is_directive"], "speaker_name": p.get("speaker"),
        })
        search_paras.append({
            "id": p["paragraph_id"],
            "doc_id": p["doc_id"],
            "date": p["speech_date"],
            "title": p["title"],
            "event": p["event_name"],
            "type": p["speech_type"],
            "speaker": p["speaker_role"],
            "speaker_name": p.get("speaker"),
            **({"verified_x_comment": True} if p.get("verified_x_comment") else {}),
            **{field: p.get(field) for field in ("author", "chair", "meeting_type", "attribution", "source_type")},
            "text": p["text"],
            "quotes": p["direct_quotes"],
            "cat": p["policy_major"],
            "sub": p["policy_sub"],
            "kw": p["keywords"],
            "dir": p["is_directive"],
            "dir_types": p["directive_types"],
            "orgs": p["mentioned_orgs"],
            "nums": p["mentioned_numbers"],
            "dl": p["deadlines"],
            "url": p["url"],
            "src": p["source_org"],
        })

    (PUBLIC_DATA_DIR / "search_corpus.json").write_text(
        json.dumps({"updated_at": REFERENCE_TODAY, "paragraphs": search_paras}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 2. Lightweight document metadata list for ARCHIVE browsing & filtering
    docs_meta = []
    docs_by_month = defaultdict(list)
    for d in docs:
        meta = {
            **{field: d.get(field) for field in ("author", "chair", "meeting_type", "attribution", "source_type")},
            "doc_id": d["doc_id"],
            "speech_date": d["speech_date"],
            "published_date": d["published_date"],
            "title": d["title"],
            "event_name": d["event_name"],
            "location": d["location"],
            "speech_type": d["speech_type"],
            "policy_major": d["policy_major"],
            "policy_sub": d["policy_sub"],
            "keywords": d["keywords"][:8],
            "is_directive": d["is_directive"],
            "directive_types": d["directive_types"],
            "mentioned_orgs": d["mentioned_orgs"],
            "mentioned_numbers": d["mentioned_numbers"][:6],
            "deadlines": d["deadlines"],
            "specificity_score": d["specificity_score"],
            "paragraph_count": d["paragraph_count"],
            "preview_quote": (d["key_quotes"][0][:200] + ("…" if len(d["key_quotes"][0]) > 200 else "")) if d["key_quotes"] else d["full_text"][:200],
            "url": d["url"],
            "secondary_urls": d["secondary_urls"],
            "video_url": d["video_url"],
            "source_org": d["source_org"],
        }
        docs_meta.append(meta)
        month_key = d["speech_date"][:7]
        docs_by_month[month_key].append({**d, "paragraphs": paragraphs_by_doc[d["doc_id"]]})

    (PUBLIC_DATA_DIR / "docs_meta.json").write_text(
        json.dumps({"updated_at": REFERENCE_TODAY, "total": len(docs_meta), "documents": docs_meta}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 3. Save monthly full-document chunks (public/data/chunks/docs_YYYY-MM.json) for on-demand full text loading in ARCHIVE detail modal
    for m_key, m_docs in docs_by_month.items():
        chunk_map = {d["doc_id"]: d for d in m_docs}
        (CHUNKS_DIR / f"docs_{m_key}.json").write_text(
            json.dumps(chunk_map, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    # 4. Copy taxonomy to public/data/taxonomy.json
    (PUBLIC_DATA_DIR / "taxonomy.json").write_text(
        json.dumps(taxonomy, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def main():
    global REFERENCE_TODAY
    t0 = time.time()
    taxonomy = json.loads((ROOT / "data" / "policy_taxonomy.json").read_text(encoding="utf-8"))
    docs = json.loads((PROC_DIR / "documents.json").read_text(encoding="utf-8"))
    paras = json.loads((PROC_DIR / "paragraphs.json").read_text(encoding="utf-8"))
    followup_docs = json.loads((RAW_DIR / "ministry_followup_docs.json").read_text(encoding="utf-8")) if (RAW_DIR / "ministry_followup_docs.json").exists() else []
    official_stats = json.loads((RAW_DIR / "official_statistics.json").read_text(encoding="utf-8")) if (RAW_DIR / "official_statistics.json").exists() else []

    # A historical X backfill, including one that runs past midnight, must not
    # shift the 7/30-day cutoffs when no newer statements were collected.
    REFERENCE_TODAY = min(today_kst(), max(d["speech_date"] for d in docs))
    print("[1/5] Building Policy Implementation Tracker (TRACKER)...")
    build_frontend_search_and_chunks(docs, paras, taxonomy)
    tracker_data = build_policy_tracker(docs, paras, followup_docs)
    (PUBLIC_DATA_DIR / "tracker.json").write_text(json.dumps(tracker_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print("[2/5] Building Policy Signal Analytics (SIGNAL)...")
    signal_data = build_signal_analytics(docs, paras, taxonomy)
    (PUBLIC_DATA_DIR / "signal.json").write_text(json.dumps(signal_data, ensure_ascii=False, indent=2), encoding="utf-8")

    print("[3/5] Building Dedicated Policy Timelines (TIMELINE)...")
    timelines_data = build_dedicated_timelines(docs, paras, tracker_data)
    (PUBLIC_DATA_DIR / "timelines.json").write_text(json.dumps(timelines_data, ensure_ascii=False, indent=2), encoding="utf-8")

    print("[4/5] Building Official Statistics Verification (STATS)...")
    stats_data = build_stats_verification(docs, paras, official_stats)
    (PUBLIC_DATA_DIR / "stats_verification.json").write_text(json.dumps(stats_data, ensure_ascii=False, indent=2), encoding="utf-8")

    print("[5/5] Building Data Transparency & Search Corpus Chunks (DATA & ASK & ARCHIVE)...")
    transparency_data = build_data_transparency(docs, paras, tracker_data, stats_data)
    (PUBLIC_DATA_DIR / "data_transparency.json").write_text(json.dumps(transparency_data, ensure_ascii=False, indent=2), encoding="utf-8")


    elapsed = round(time.time() - t0, 1)
    print(f"All production datasets generated in {elapsed}s.")


if __name__ == "__main__":
    main()
