#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Policy Tracker, Signal Analytics, Timeline & Search Index Generator
Builds all production JSON datasets for the React frontend:
1. public/data/tracker.json — 28+ Policy Implementation Trackers (linking directives -> ministry reviews -> policy announcements -> legislation/budget -> enforcement -> follow-up results, plus unconfirmed cases) + candidate matching matrix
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
TRACKER_VERIFIED_DATE = "2026-11-29"


def parse_date(d: str) -> datetime:
    return datetime.strptime(d[:10], "%Y-%m-%d")


def days_between(d1: str, d2: str) -> int:
    try:
        return abs((parse_date(d2) - parse_date(d1)).days)
    except Exception:
        return 0


def find_matching_speeches(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], keywords: List[str], limit: int = 5) -> List[Dict[str, Any]]:
    """Find actual presidential speech paragraphs matching given policy keywords, sorted newest-first."""
    scored = []
    for p in paras:
        txt = p["text"]
        hits = sum(1 for kw in keywords if kw in txt)
        if hits > 0:
            bonus = 2 if p["is_directive"] else 0
            bonus += 1 if p["direct_quotes"] else 0
            scored.append((hits * 2 + bonus, p["speech_date"], p))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    out = []
    seen_docs = set()
    for sc, dt, p in scored:
        if p["doc_id"] in seen_docs and len(out) >= 2:
            continue
        seen_docs.add(p["doc_id"])
        quote = next((q for q in p["direct_quotes"] if any(k in q for k in keywords)), p["text"])
        out.append({
            "doc_id": p["doc_id"],
            "paragraph_id": p["paragraph_id"],
            "speech_date": p["speech_date"],
            "title": p["title"],
            "event_name": p["event_name"],
            "speech_type": p["speech_type"],
            "quotable": p["attribution"] in ("direct", "sns_own") or quote in p["direct_quotes"],
            "quote": quote[:320] + ("…" if len(quote) > 320 else ""),
            "url": p["url"],
            "source_org": p["source_org"],
            "mentioned_orgs": p["mentioned_orgs"],
            "mentioned_numbers": p["mentioned_numbers"],
            "deadlines": p["deadlines"],
        })
        if len(out) >= limit:
            break
    out.sort(key=lambda x: x["speech_date"], reverse=True)
    return out


# Reviewed links use immutable identifiers and excerpts from both source texts.
# A keyword match only determines which material to surface for inspection.
REVIEWED_LINKS = {
    ("TRK-2025-006", "https://www.korea.kr/news/policyNewsView.do?newsId=148976775"): {
        "speech_url": "https://www.president.go.kr/briefings/GEnsQ1U9",
        "speech_date": "2026-06-30",
        "directive": "이어 카드 결제 등을 통해 적립되었지만 사용되지 않고 있는 포인트가 수십조 원 규모에 이른다며, 각 부처에 숨어있는 포인트의 활용 방법을 적극적으로 검토할 것을 지시했습니다.",
        "published_date": "2026-11-30",
        "excerpt": "이번 사업은 지난 6월 30일 국무회의에서 사용하지 않고 남아 있는 각종 포인트의 활용 방안을 검토하도록 대통령이 지시한 데 따른 후속 조치다.",
    },
    ("TRK-2025-001", "https://www.korea.kr/news/policyNewsView.do?newsId=148972735"): {
        "published_date": "2026-09-29",
        "excerpt": "이번 시행령 개정안은 지난 8월 3일 발표한 올해 세제개편안의 후속 조치로 10월 1일부터 공포·시행될 예정이다.",
        "other_basis": True,
    },
}


def reviewed_link(policy_id, document, paragraphs):
    """A missing, redated or changed source must never preserve a confirmed link."""
    review = REVIEWED_LINKS.get((policy_id, document["url"]))
    if not review or document["published_date"] != review["published_date"]:
        return {}
    excerpt = next((line.strip() for line in (document.get("full_text") or "").splitlines()
                    if line.strip() == review["excerpt"]), None)
    if not excerpt:
        return {}
    if review.get("other_basis"):
        return {"other_basis": excerpt}
    speech = next((p for p in paragraphs if p["url"] == review["speech_url"]
                   and p["speech_date"] == review["speech_date"] and p["is_directive"]
                   and p.get("speaker") == "이재명 대통령"
                   and review["directive"] == p["text"].strip()), None)
    if not speech or document["published_date"] < speech["speech_date"]:
        return {}
    return {"evidence": excerpt, "speech_url": speech["url"],
            "speech_excerpt": speech["text"], "speech_id": speech["doc_id"],
            "speech_paragraph_id": speech["paragraph_id"]}


def find_matching_followups(followup_docs, policy, paragraphs, limit=4):
    """Rank related material separately from verified directive/action pairs."""
    scored = []
    for doc in followup_docs:
        link = reviewed_link(policy["policy_id"], doc, paragraphs)
        if not link and doc["published_date"] < policy["first_directive_date"]:
            continue
        body = doc.get("full_text") or doc.get("summary", "")
        score = sum(2 if kw in doc["title"] else int(kw in body) for kw in policy["keywords"])
        if not score and not link:
            continue
        scored.append(("evidence" in link, (bool(link), score), doc["published_date"], doc["doc_id"], doc, link))
    out = []
    for verified, _, _, _, doc, link in sorted(scored, key=lambda row: row[:4], reverse=True)[:limit]:
        out.append({
            **{k: doc[k] for k in ("doc_id", "title", "ministry", "published_date", "url")},
            "summary": doc["summary"][:280] + ("…" if len(doc["summary"]) > 280 else ""),
            "explicit_citation": verified,
            "match_status": "확정 연결 · 지시와 후속 조치 대조" if verified else "관련 자료 · 직접 연결 미확인",
            **link,
        })
    return sorted(out, key=lambda row: row["published_date"], reverse=True)


def build_policy_tracker(docs: List[Dict[str, Any]], paras: List[Dict[str, Any]], followup_docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Build TRACKER dataset (Section 8) covering all 7 implementation stages
    and linking actual presidential directives with official ministry follow-up documents,
    legislation, and budget items.
    """
    tracker_blueprints = [
        {
            "policy_id": "TRK-2025-001",
            "title": "공적주택 연평균 24만 호 공급 목표와 건설형 50만 호 발주 계획",
            "policy_major": "부동산",
            "policy_sub": ["공급", "주거"],
            "ministries": ["국토교통부", "한국토지주택공사(LH)"],
            "keywords": ["공적주택", "공적 주택", "주거사다리", "주거안전매트", "매입임대", "24만 호", "50만 호"],
            "first_directive_date": "2026-11-25",
            "latest_directive_date": "2026-11-25",
            "policy_announced_date": "2026-09-21",
            "legislation_bill": "관련 법령의 직접 연결 미확인",
            "budget_status": "재원 점검과 예산 반영은 별도 절차입니다. 확정 예산액 미확인",
            "enforcement_date": "",
            "target_deadline": "2030년까지 연평균 24만 호 공급 목표",
            "current_stage": "정책 발표 확인",
            "verification_level": "plan_only",
            "verification_reason": "공급 목표와 발주 계획을 확인했습니다. 은평구 방문은 개별 사례이며 전국 실적과 목표 달성률은 집계 자료 미확인 상태입니다.",
            "stages": [
                {"stage": "공급 목표 발표", "status": "completed", "date": "2026-09-21",
                 "detail": "2030년까지 연평균 약 24만 호 공급을 목표로 한 주거안정플랜 발표",
                 "source_url": "https://www.korea.kr/news/policyNewsView.do?newsId=148972316"},
                {"stage": "예산 반영", "status": "pending", "date": "", "detail": "재원 점검 이후 실제 반영액 미확인"},
                {"stage": "발주 계획", "status": "completed", "date": "2026-11-25",
                 "detail": "LH에 2030년까지 건설형 공적주택 50만 호 발주 계획을 초과 달성하도록 당부",
                 "source_url": "https://www.president.go.kr/briefings/SexC8dhP"},
                {"stage": "발주 실적", "status": "pending", "date": "", "detail": "전국 누적 발주 물량 미확인"},
                {"stage": "착공 실적", "status": "pending", "date": "", "detail": "전국 착공 물량 미확인"},
                {"stage": "준공·입주 사례", "status": "completed", "date": "2026-11-25",
                 "detail": "서울 은평구 응암동 72세대 신축 매입임대주택 사례. 확인일 기준이며 착공부터 준공까지 약 2년이 걸렸습니다.",
                 "source_url": "https://www.president.go.kr/briefings/SexC8dhP"},
                {"stage": "현장 방문", "status": "completed", "date": "2026-11-25",
                 "detail": "은평구 현장 방문 및 입주자 간담회. 전국 공급 실적과 지시의 효과는 별도 검증이 필요합니다.",
                 "source_url": "https://www.korea.kr/news/policyNewsView.do?newsId=148976503"}
            ]
        },
        {
            "policy_id": "TRK-2025-002",
            "title": "자본시장 주주 중심 개편 및 상법 개정·불공정거래 엄단 (‘코리아 프리미엄’ 전환)",
            "policy_major": "자본시장",
            "policy_sub": ["기업지배구조", "투자자 보호", "증시"],
            "ministries": ["금융위원회", "법무부", "금융감독원", "한국거래소"],
            "keywords": ["자본시장", "주식시장", "주주", "기업지배구조", "상법", "주가조작", "불공정거래", "코리아 프리미엄"],
            "first_directive_date": "2025-06-18",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2025-09-10",
            "legislation_bill": "상법 일부개정법률안 (이사의 주주 충실의무 명문화) 및 자본시장과 금융투자업에 관한 법률 개정",
            "budget_status": "불공정거래 합동조사 시스템 고도화 예산 반영 (비예산 제도개혁 중심)",
            "enforcement_date": "2026-03-01",
            "target_deadline": "임기 내 코리아 디스카운트 해소 및 상시 개혁 속도전",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "자본시장 정책 간담회(2026.11.13) 및 제50회 국무회의(2026.11.24)에서 금융위원회에 자본시장 개혁 강도와 속도를 높일 것을 직접 주문한 공식 기록 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-06-18", "detail": "취임 직후 주식시장을 주주 중심으로 재편하고 주가조작·불공정거래 원스트라이크 아웃제 도입 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2025-07-25", "detail": "금융위원회·법무부 기업지배구조 개선 및 일반주주 보호 TF 가동"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2025-09-10", "detail": "코리아 프리미엄을 향한 자본시장 혁신 방안(물적분할·자사주 제도 개선 및 불공정거래 제재 강화) 발표"},
                {"stage": "입법·예산 절차", "status": "completed", "date": "2025-12-18", "detail": "자본시장법 시행령 개정 및 기업지배구조 관련 상법·자본시장법 입법 절차 추진"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-24", "detail": "자본시장 정책 간담회(11.13) 및 제50회 국무회의(11.24)에서 금융위에 자본시장 개혁 강도·속도 추가 상향 지시"}
            ]
        },
        {
            "policy_id": "TRK-2025-003",
            "title": "가계부채·자영업 채무조정 강화 및 자살예방상담(109)-채무상담(1375) 즉시 연계 체계",
            "policy_major": "금융",
            "policy_sub": ["가계부채", "서민금융", "금융소비자"],
            "ministries": ["금융위원회", "보건복지부", "서민금융진흥원"],
            "keywords": ["가계부채", "채무상담", "자살예방", "1375", "서민금융", "채무조정", "대출금리", "예대마진"],
            "first_directive_date": "2025-06-25",
            "latest_directive_date": "2026-06-02",
            "policy_announced_date": "2026-08-14",
            "legislation_bill": "서민의 금융생활 지원에 관한 법률 시행령 및 개인채무자보호법 집행",
            "budget_status": "서민금융진흥원 및 새출발기금 채무조정 재원 예산 반영",
            "enforcement_date": "2026-11-20",
            "target_deadline": "2026년 하반기 전국 즉시 연결 시행 완료",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "2026년 6월 2일 국무회의 대통령 지시(‘빚 때문에 생명을 포기하는 일이 없도록 하라’)를 명시적으로 인용한 금융위·복지부 공동 보도자료(109-1375 직통 연결) 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-06-02", "detail": "국무회의에서 “빚 때문에 생명을 포기하는 일이 없도록 자살예방과 채무조정 지원를 즉각 연계하라” 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-07-10", "detail": "금융위원회·보건복지부·서민금융진흥원 상담 핫라인 통합 연계 실무 협의"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-08-14", "detail": "취약채무자 채무조정 강화 및 위기가구 금융·복지 원스톱 연계 대책 발표"},
                {"stage": "입법·예산 절차", "status": "completed", "date": "2026-09-30", "detail": "서민금융통합지원센터 상담 시스템 연계 예산 및 행정절차 완료"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-20", "detail": "자살예방상담(109)에서 서민금융통합콜센터 채무상담(1375)으로 바로 연결되는 핫라인 공식 가동"}
            ]
        },
        {
            "policy_id": "TRK-2025-004",
            "title": "국가 메가프로젝트 민관합동 점검 및 AI 데이터센터 지방 전력 인프라·중소기업 정책금융 지원",
            "policy_major": "AI·과학기술",
            "policy_sub": ["데이터센터", "인공지능"],
            "ministries": ["과학기술정보통신부", "산업통상자원부", "금융위원회", "중소벤처기업부"],
            "keywords": ["메가프로젝트", "데이터센터", "인공지능", "AI", "전력", "반도체", "정책 금융"],
            "first_directive_date": "2025-08-12",
            "latest_directive_date": "2026-11-12",
            "policy_announced_date": "2026-05-20",
            "legislation_bill": "인공지능 발전과 신뢰 기반 조성 등에 관한 기본법(AI기본법) 및 국가기간전력망 확충 특별법",
            "budget_status": "2026~2027년도 AI 컴퓨팅 인프라 확충 및 중소기업 메가프로젝트 정책금융 지원 반영",
            "enforcement_date": "2026-11-12",
            "target_deadline": "2027년 잠재성장률 3% 달성 및 AI 3대 강국 도약",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "대통령 주재 메가프로젝트 제4차 민관합동 점검회의(2026.11.12) 및 중소기업 혁신대전 개막·국가 메가프로젝트 참여 지원 공식 자료에서 확인됨",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-08-12", "detail": "AI·반도체 등 국가 전략산업 메가프로젝트를 대통령이 직접 챙기는 민관합동 점검회의 신설 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2025-10-05", "detail": "과기정통부·산업부·금융위 합동 AI 데이터센터 전력 공급 및 대규모 설비투자 금융지원 검토"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-05-20", "detail": "AI 3대 강국 도약을 위한 국가 AI 컴퓨팅센터 구축 및 지역 전력 생산지 중심 데이터센터 유치 방안 발표"},
                {"stage": "입법·예산 절차", "status": "completed", "date": "2026-09-01", "detail": "2027년 예산안 AI·R&D 투자 확대 및 중소·중견기업 메가프로젝트 참여 정책금융 편성"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-12", "detail": "제4차 민관합동 점검회의 주재, 금리 상승에 따른 중소업체 부담 완화를 위한 과감한 정책금융 및 지역 데이터센터 인프라 구축 지시"}
            ]
        },
        {
            "policy_id": "TRK-2026-005",
            "title": "수능·대학별고사·국가자격시험 부정행위 전수 추적 및 시험 공정성 회복 범정부 대책",
            "policy_major": "교육",
            "policy_sub": ["입시", "대학"],
            "ministries": ["교육부", "고용노동부", "대통령비서실", "경찰청"],
            "keywords": ["수능", "대학수학능력시험", "부정행위", "국가시험", "공정성", "일벌백계", "불법촬영"],
            "first_directive_date": "2026-11-17",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2026-11-24",
            "legislation_bill": "고등교육법·국가기술자격법 관련 시험 부정행위 제재 및 시험지 불법유출 차단 법령 정비 추진",
            "budget_status": "AI 기반 시험 부정행위 탐지·추적 기술 도입 검토",
            "enforcement_date": "2026-11-20",
            "target_deadline": "최대한 속도전으로 법과 기술 정비",
            "current_stage": "정책 발표 확인",
            "verification_level": "verified_official",
            "verification_reason": "대통령 주재 대학수학능력시험 비상 점검회의(11.17), 청와대 시험 공정성 회복 TF 구성(11.20), 제50회 국무회의 부처 보고(11.24)에서 공식 확인됨",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-11-17", "detail": "대통령 주재 ‘대학수학능력시험 비상 점검회의’에서 부정행위 철저 추적 및 국가시험 개편 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-11-20", "detail": "청와대 ‘시험 공정성 회복을 위한 TF’ 구성·운영 착수 (공식 알립니다 확인)"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 교육부·고용노동부 「대학별 고사·내신 및 국가자격시험 공정성 확보 방안」 보고 및 통합 관리 전문기구·추가 제재 검토 지시"},
                {"stage": "입법·예산 절차", "status": "in_progress", "date": "2026-11-25", "detail": "시험지 불법촬영·유출 원천 차단 및 10년 응시 제한 등 관련 법령·기술 정비 속도전 진행 중"}
            ]
        },
        {
            "policy_id": "TRK-2025-006",
            "title": "미사용 카드포인트의 지역사랑상품권 전환",
            "policy_major": "경제",
            "policy_sub": ["소비", "경기"],
            "ministries": ["행정안전부", "금융위원회"],
            "keywords": ["카드포인트", "포인트의 활용", "미사용 포인트", "지역사랑상품권", "지역화폐", "소비쿠폰"],
            "first_directive_date": "2026-06-30",
            "latest_directive_date": "2026-06-30",
            "policy_announced_date": "2026-11-13",
            "legislation_bill": "지역사랑상품권 전환 추진방안",
            "budget_status": "지원 금액 미확인",
            "enforcement_date": "",
            "target_deadline": "2027년 5월 개통 목표",
            "current_stage": "정책 발표 확인",
            "verification_level": "plan_only",
            "verification_reason": "미사용 포인트 활용 검토 지시와 업무협약을 구분합니다. 서비스 실제 개통은 별도 확인이 필요합니다.",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-06-30", "detail": "국무회의에서 미사용 포인트 활용 검토 지시", "source_url": "https://www.president.go.kr/briefings/GEnsQ1U9"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-13", "detail": "미사용 포인트 지역화폐 전환 추진방안 보고", "source_url": "https://www.korea.kr/news/policyNewsView.do?newsId=148975668"},
                {"stage": "업무협약", "status": "completed", "date": "2026-11-30", "detail": "카드포인트의 지역사랑상품권 전환 서비스 구축과 활성화를 위한 협약 체결", "source_url": "https://www.korea.kr/news/policyNewsView.do?newsId=148976775"}
            ]
        },
        {
            "policy_id": "TRK-2025-007",
            "title": "산업재해 사망사고 근절 및 취약 사업장(염전·건설·제조) 합동 전수조사·근로감독 강화",
            "policy_major": "노동",
            "policy_sub": ["산업안전", "임금"],
            "ministries": ["고용노동부", "경찰청", "해양수산부"],
            "keywords": ["산업재해", "산재", "근로감독", "임금체불", "전수 조사", "염전", "안전"],
            "first_directive_date": "2025-06-24",
            "latest_directive_date": "2026-10-20",
            "policy_announced_date": "2026-09-15",
            "legislation_bill": "근로기준법(상습 임금체불 제재 강화) 및 산업안전보건법 집행 강화",
            "budget_status": "근로감독관 확충 및 영세사업장 안전설비 지원 예산 반영",
            "enforcement_date": "2026-11-15",
            "target_deadline": "취약 사업장 전수 근로감독 상시 이행",
            "current_stage": "후속 결과 확인",
            "verification_level": "verified_official",
            "verification_reason": "대통령의 산업재해 예방 및 강제노동·임금체불 엄단 지시 이후 고용노동부의 합동 전수조사 및 악성 체불 사업주 구속·형사입건 후속 결과 보도자료 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-06-24", "detail": "국무회의에서 산업재해 사망사고 예방 실효성 대책 및 악성 임금체불·인권침해 사업장 철저 단속 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2025-08-10", "detail": "고용노동부·관계부처 취약 노동현장 합동 감독 계획 수립"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-09-15", "detail": "중대재해 취약분야 집중 감독 및 상습 임금체불 근절 대책 발표"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-10-25", "detail": "전국 취약 사업장 및 염전 노동자 고용 실태 관계부처 합동 전수 조사·근로감독 실시"},
                {"stage": "후속 결과 확인", "status": "completed", "date": "2026-11-25", "detail": "노동법 위반 사업장 적발·형사입건 및 장기 해외도피 악성 임금체불 사업주 추적 구속 결과 발표"}
            ]
        },
        {
            "policy_id": "TRK-2026-008",
            "title": "반복 담합·가격 조작 기업 공공입찰 제한 강화 및 민생 물가 공정거래 감시",
            "policy_major": "경제",
            "policy_sub": ["물가", "경기"],
            "ministries": ["공정거래위원회", "재정경제부", "조달청"],
            "keywords": ["담합", "가격 조작", "공정위", "공정거래", "물가", "소비자", "입찰"],
            "first_directive_date": "2025-07-08",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2026-11-20",
            "legislation_bill": "독점규제 및 공정거래에 관한 법률 시행령 및 국가계약법 입찰제한 기준 개정",
            "budget_status": "비예산 제도개선 및 시장감시 행정 집행",
            "enforcement_date": "2026-11-25",
            "target_deadline": "상시 감시 및 즉각 제재",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "제50회 국무회의(2026.11.24)에서 공정위 성과를 평가하며 담합·가격조작 원천 차단 지시 및 반복 담합 공공입찰 벌점 산정 기간 5→10년 확대 조치 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-07-08", "detail": "국무회의에서 민생 물가를 왜곡하는 담합·독과점 가격 조작 행위 엄단 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-03-15", "detail": "공정거래위원회·조달청 반복 법위반 기업 제재 실효성 강화 방안 마련"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-20", "detail": "반복 담합 기업 공공입찰 제한 강화(벌점 산정 기간 5년→10년 확대) 발표"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 대통령 “담합이나 가격 조작을 통해 국민 경제에 피해를 입히는 행위는 꿈도 꿀 수 없게 만들어야 한다” 재강조"}
            ]
        },
        {
            "policy_id": "TRK-2026-009",
            "title": "12·3 ‘국민주권의 날’ 국가기념일 지정 및 ‘근로자의 날’→‘노동절’ 명칭 변경",
            "policy_major": "행정·사법",
            "policy_sub": ["행정개혁", "사법제도"],
            "ministries": ["행정안전부", "고용노동부", "법제처"],
            "keywords": ["국민주권의 날", "노동절", "기념일", "비상계엄", "헌법", "민주주의", "주권자"],
            "first_directive_date": "2025-12-03",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2026-10-12",
            "legislation_bill": "「각종 기념일 등에 관한 규정」 일부개정령안 (대통령령)",
            "budget_status": "비예산 법령 개정",
            "enforcement_date": "2026-11-24",
            "target_deadline": "2026년 12월 3일 이전 의결 완료",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "2026년 11월 24일 제50회 국무회의에서 「각종 기념일 등에 관한 규정」 일부개정령안 대통령령안 심의·의결 완료 공식 브리핑 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-12-03", "detail": "비상계엄을 저지한 국민의 용기와 헌법 수호 정신을 국가적으로 기념하고 노동의 가치를 존중하는 제도 정비 당부"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-06-04", "detail": "행정안전부·고용노동부 국정과제 법령 개정안 입법예고 및 의견 수렴"},
                {"stage": "입법·예산 절차", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 「각종 기념일 등에 관한 규정」 일부개정령안 등 국정과제 법령 26건 심의·의결"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-24", "detail": "12월 3일 ‘12·3 국민주권의 날’ 지정 및 ‘노동절’ 명칭 변경 확정"}
            ]
        },
        {
            "policy_id": "TRK-2026-010",
            "title": "겨울철 도로살얼음(블랙아이스)·터널 다중추돌 등 재난 취약구간 선제 점검 및 합동훈련",
            "policy_major": "안전·재난",
            "policy_sub": ["재난 대응", "사회 안전"],
            "ministries": ["행정안전부", "국토교통부", "소방청", "경찰청"],
            "keywords": ["도로살얼음", "결빙", "대설", "재난", "안전관리", "레디 코리아", "점검"],
            "first_directive_date": "2026-11-10",
            "latest_directive_date": "2026-11-10",
            "policy_announced_date": "2026-11-18",
            "legislation_bill": "재난 및 안전관리 기본법 겨울철 자연재난 대책 기간 행정 지침",
            "budget_status": "결빙 취약구간 자동염수분사장치 등 안전시설 예산 집행",
            "enforcement_date": "2026-11-23",
            "target_deadline": "2026년 동절기 도래 전 현장 점검 완료",
            "current_stage": "후속 결과 확인",
            "verification_level": "verified_official",
            "verification_reason": "행정안전부 보도자료에서 “이번 점검은 11월 10일 국무회의에서 이재명 대통령이 지시한 겨울철 대설·결빙 대비 후속조치”임을 명시적으로 인용함",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-11-10", "detail": "제48회 국무회의에서 겨울철 대설·도로살얼음 등 계절성 재난 취약구간을 현장 중심으로 철저히 사전 점검할 것을 지시"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-18", "detail": "겨울철 도로살얼음·터널 연쇄 추돌·화재 대비 ‘레디 코리아(Ready Korea)’ 합동 훈련 계획 수립"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-23", "detail": "행정안전부 장관 도로살얼음 취약구간 안전관리 실태 현장 점검 실시"},
                {"stage": "후속 결과 확인", "status": "completed", "date": "2026-11-25", "detail": "도로 살얼음 터널 연쇄 추돌·화재 대비 올해 네 번째 ‘레디 코리아’ 범정부 합동 훈련 완료"}
            ]
        },
        {
            "policy_id": "TRK-2026-011",
            "title": "불법 범죄 사이비 종교단체 해산 등 실효적 법적 조치 검토 지시",
            "policy_major": "문화·체육",
            "policy_sub": ["문화산업"],
            "ministries": ["문화체육관광부", "법무부"],
            "keywords": ["사이비", "종교단체", "해산", "문화체육관광부", "불법 행위", "별도 보고"],
            "first_directive_date": "2026-11-24",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "",
            "legislation_bill": "민법 제38조(법인의 설립허가 취소) 및 종교법인 관련 법제 검토",
            "budget_status": "비예산 법제 검토 사항",
            "enforcement_date": "",
            "target_deadline": "주무 부처(문화체육관광부) 별도 보고 요청",
            "current_stage": "공개 지시 확인",
            "verification_level": "verified_official",
            "verification_reason": "2026년 11월 24일 제50회 국무회의 브리핑에서 주무 부처인 문화체육관광부에 검토 내용과 향후 계획을 별도 보고하도록 지시한 사실이 확인됨 (현재 부처 후속 발표 전 단계)",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 종교 활동을 빙자해 불법 행위를 자행하는 사이비 종교단체 해산 필요성을 환기하며 문체부에 별도 보고 지시"},
                {"stage": "후속 자료 미확인", "status": "pending", "date": "2026-11-25", "detail": "지시 직후(1일 경과)로 문화체육관광부의 공식 보고서 및 후속 공개 대책 발표 자료는 아직 게시되지 않음"}
            ]
        },
        {
            "policy_id": "TRK-2026-012",
            "title": "가정폭력 범죄 ‘반의사불벌죄’ 적용 배제 및 피해자 긴급 임시조치 직권 청구",
            "policy_major": "행정·사법",
            "policy_sub": ["사법제도"],
            "ministries": ["성평등가족부", "법무부", "경찰청"],
            "keywords": ["가정폭력", "반의사불벌죄", "성평등가족부", "피해자", "여성폭력"],
            "first_directive_date": "2026-11-24",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2026-11-24",
            "legislation_bill": "가정폭력범죄의 처벌 등에 관한 특례법 개정안",
            "budget_status": "폭력피해자 보호시설 및 법률지원 예산 연계",
            "enforcement_date": "",
            "target_deadline": "국회 입법 및 제도 개선 추진",
            "current_stage": "검토 확인",
            "verification_level": "verified_official",
            "verification_reason": "2026년 11월 24일 제50회 국무회의 비공개 토론에서 성평등가족부 보고 및 국무위원 의견 일치 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-11-23", "detail": "여성폭력 추방주간 기념식 메시지 및 국무회의에서 가정폭력·교제폭력 피해자 보호 사각지대 해소 강조"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 성평등가족부 「가정폭력범죄 반의사불벌죄 적용 배제 검토」 보고 및 국무위원 토론을 통해 개정 필요성 합의"}
            ]
        },
        {
            "policy_id": "TRK-2025-013",
            "title": "‘국민추천제’ 도입을 통한 주요 공직자 국민 직접 추천 및 투명 검증 인사 시스템",
            "policy_major": "행정·사법",
            "policy_sub": ["정부 조직", "행정개혁"],
            "ministries": ["인사혁신처", "대통령비서실"],
            "keywords": ["국민추천제", "국민주권정부", "인사", "공직사회", "인재"],
            "first_directive_date": "2025-06-10",
            "latest_directive_date": "2026-06-04",
            "policy_announced_date": "2025-06-10",
            "legislation_bill": "공직후보자 국민추천제 운영 규정 (대통령훈령·인사혁신처 지침)",
            "budget_status": "기존 인사검증 행정시스템 활용 (추가 운영비 최소)",
            "enforcement_date": "2025-06-10",
            "target_deadline": "상시 운영",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "대통령 공식 발표(<국민과 함께, '국민주권정부'의 문을 엽니다>, 2025.06.10) 및 전용 접수 창구(openchoice@korea.kr)·공직 후보자 추천 시스템 가동 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-06-10", "detail": "국민이 직접 국정 운영 일꾼을 추천하는 ‘국민추천제’ 전격 시행 발표"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2025-06-10", "detail": "공식 접수 창구(openchoice@korea.kr) 및 국민추천제 심사·검증 절차 안내"},
                {"stage": "시행 확인", "status": "completed", "date": "2025-07-01", "detail": "내각 및 주요 공공기관 인선에 국민추천 후보자 풀 반영·운영"}
            ]
        },
        {
            "policy_id": "TRK-2025-014",
            "title": "‘5극 3특’ 다극 체제 전환 및 지역특화발전특구·기회발전특구 중심 지역 균형성장",
            "policy_major": "지역",
            "policy_sub": ["균형발전", "지역경제"],
            "ministries": ["중소벤처기업부", "국토교통부", "행정안전부", "지방시대위원회"],
            "keywords": ["5극3특", "균형발전", "균형성장", "지역특화특구", "자치분권", "지방소멸", "농산어촌"],
            "first_directive_date": "2025-07-01",
            "latest_directive_date": "2026-11-12",
            "policy_announced_date": "2026-11-25",
            "legislation_bill": "지방자치분권 및 지역균형발전에 관한 특별법 및 규제자유특구법",
            "budget_status": "지역균형발전특별회계 자율계정 확대 반영",
            "enforcement_date": "2026-11-25",
            "target_deadline": "임기 내 5대 초광역권·3대 특별자치도 체제 안착",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "국정과제(‘5극3특’과 중소도시 균형성장) 및 중소벤처기업부 제61차 지역특화발전특구위원회 신규 지정(2026.11.25) 보도자료 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-07-01", "detail": "수도권 일극 체제 극복을 위한 ‘5극 3특’ 균형성장 및 지역 전략산업·전력 인프라 연계 지시"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2025-11-15", "detail": "자치분권 기반 5극 3특 초광역권 발전 계획 및 농산어촌 활력 대책 발표"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-25", "detail": "제61차 지역특화발전특구위원회 의결을 통한 지역 역사문화·스마트농산업 거점 특구 신규 지정 및 지방 메가프로젝트 인센티브 시행"}
            ]
        },
        {
            "policy_id": "TRK-2026-015",
            "title": "수출 1조 달러 시대 달성 뒷받침 및 APEC 정상회의 다자외교·K-소비재 수출 다변화",
            "policy_major": "외교·통상",
            "policy_sub": ["정상외교", "무역", "관세"],
            "ministries": ["산업통상자원부", "외교부", "중소벤처기업부"],
            "keywords": ["수출", "1조 달러", "APEC", "아세안", "정상회담", "자유무역", "K-소비재"],
            "first_directive_date": "2025-11-01",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "2026-11-24",
            "legislation_bill": "통상조약 체결절차 및 수출 중소·중견기업 무역금융 지원 확대",
            "budget_status": "2027년도 수출바우처 및 무역보험기금 출연 확대",
            "enforcement_date": "2026-11-24",
            "target_deadline": "아세안·APEC 정상회의 후속조치 차질 없는 이행",
            "current_stage": "후속 결과 확인",
            "verification_level": "verified_official",
            "verification_reason": "2026 APEC 정상회의 참석(11.18~19), 제50회 국무회의 「아세안·APEC 정상회의 참석 주요성과 및 후속조치 계획」 보고(11.24), 연간 수출 사상 첫 1조 달러 돌파 및 K-소비재 수출 역대 최대(286.5억 달러) 공식 발표 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-11-01", "detail": "경주 APEC 의장국 정상회의 주재 및 보호무역주의 파고 속 수출 다변화·공급망 연대 지시"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-19", "detail": "2026 선전 APEC 정상회의 ‘함께 번영하는 아태 공동체’ 3대 비전 제시 및 한중·아세안 통상 협력 타결"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의 「아세안·APEC 정상회의 참석 주요성과 및 후속조치 계획」 범부처 보고·점검"},
                {"stage": "후속 결과 확인", "status": "completed", "date": "2026-11-25", "detail": "연간 수출액 사상 최초 1조 달러 돌파 및 K-소비재 수출 286.5억 달러(중소·중견기업 비중 90%) 역대 최대 성과 확인"}
            ]
        },
        {
            "policy_id": "TRK-2026-016",
            "title": "대중교통비 환급 ‘모두의카드(K-패스 확대)’ 만 13~18세 청소년 전면 확대 시행",
            "policy_major": "복지",
            "policy_sub": ["기본사회", "사회안전망"],
            "ministries": ["국토교통부", "재정경제부"],
            "keywords": ["모두의카드", "교통비", "청소년", "기본사회", "민생", "환급"],
            "first_directive_date": "2025-09-05",
            "latest_directive_date": "2026-10-15",
            "policy_announced_date": "2026-11-25",
            "legislation_bill": "대중교통의 육성 및 이용촉진에 관한 법률 시행령 및 지침 개정",
            "budget_status": "2026~2027년도 대중교통비 환급 지원 예산 반영",
            "enforcement_date": "2026-12-01",
            "target_deadline": "2026년 12월 1일 시행",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "대한민국 정책브리핑 공식 정책뉴스(2026.11.25, ‘모두의카드 12월부터 13세~18세 청소년도 이용 가능’)에서 시행일과 근거 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-09-05", "detail": "국민 생활비·교통비 부담 완화를 위한 대중교통 환급 지원 대상의 청소년·다자녀·어르신 확대 지시"},
                {"stage": "입법·예산 절차", "status": "completed", "date": "2026-09-01", "detail": "청소년 대중교통비 환급 예산 편성 및 카드사·지자체 정산 시스템 구축"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-25", "detail": "12월 1일부터 만 13세~18세 청소년 ‘모두의카드’ 대중교통비 환급 적용 공식 발표"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-12-01", "detail": "2026년 12월 1일 전국 시행 확정"}
            ]
        },
        {
            "policy_id": "TRK-2025-017",
            "title": "응급실 폭행 엄단·의료진 보호 강화 및 지역·필수의료 공공안전망 복원",
            "policy_major": "보건·의료",
            "policy_sub": ["의료체계", "공공의료", "건강보험"],
            "ministries": ["보건복지부", "경찰청"],
            "keywords": ["응급실", "의료진", "필수의료", "보건의료", "의료비", "공공의료"],
            "first_directive_date": "2025-07-22",
            "latest_directive_date": "2026-11-15",
            "policy_announced_date": "2026-11-25",
            "legislation_bill": "응급의료에 관한 법률 및 의료법 집행 강화",
            "budget_status": "응급의료기금 및 필수의료 수가·보안인력 지원 예산 반영",
            "enforcement_date": "2026-11-25",
            "target_deadline": "상시 응급의료 안전망 가동",
            "current_stage": "정책 발표 확인",
            "verification_level": "verified_official",
            "verification_reason": "국무회의 보건의료 안전 시스템 정비 지시 및 2026년 11월 25일 응급실 의료진 보호 강화 공식 정책 발표에서 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-07-22", "detail": "국무회의에서 국민 생명과 직결된 응급의료·필수의료 공백 해소 및 의료현장 안전 시스템 정비 지시"},
                {"stage": "검토 확인", "status": "completed", "date": "2026-05-10", "detail": "보건복지부·경찰청 응급실 폭행 발생 실태 조사 및 보안 강화 방안 마련"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-25", "detail": "응급실 폭행 근절 및 의료진 보호 강화 대책 공식 발표"}
            ]
        },
        {
            "policy_id": "TRK-2026-018",
            "title": "전력망 확충(동서울변환소 등 송전 인프라) 주민 갈등 해소 및 에너지 고속도로 구축",
            "policy_major": "에너지·환경",
            "policy_sub": ["전력", "재생에너지"],
            "ministries": ["산업통상자원부", "기후에너지환경부", "한국전력공사"],
            "keywords": ["전력망", "변환소", "송전", "에너지", "전기 생산", "데이터센터", "전력"],
            "first_directive_date": "2025-09-18",
            "latest_directive_date": "2026-11-12",
            "policy_announced_date": "2026-11-25",
            "legislation_bill": "국가기간전력망 확충 특별법 및 전원개발촉진법 협의 절차",
            "budget_status": "한전 전력망 투자 및 주민수용성 지원 사업 반영",
            "enforcement_date": "2026-11-25",
            "target_deadline": "첨단산업 클러스터 전력 적기 공급",
            "current_stage": "시행 확인",
            "verification_level": "verified_official",
            "verification_reason": "메가프로젝트 점검회의(2026.11.12) 전력 인프라 구축 지시 및 동서울변환소 사업 협의서 합의(2026.11.25) 공식 보도자료 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-09-18", "detail": "AI·반도체 등 첨단산업과 재생에너지 연결을 위한 국가 전력망 신속 확충 및 주민 소통 지시"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-11-12", "detail": "제4차 메가프로젝트 민관합동 점검회의에서 전기 생산 비용을 고려한 지역 인프라 구축 당부"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-11-25", "detail": "장기 표류하던 동서울변환소 사업 협의서(안) 합의 도출 및 행정절차 착수"}
            ]
        },
        {
            "policy_id": "TRK-2026-019",
            "title": "국가시험 통합 관리 전문기구 신설 제안에 대한 행정조직 검토",
            "policy_major": "행정·사법",
            "policy_sub": ["정부 조직", "행정개혁"],
            "ministries": ["행정안전부", "교육부", "고용노동부", "인사혁신처"],
            "keywords": ["국가시험", "통합 관리", "전문 기구", "시험제도", "자격시험"],
            "first_directive_date": "2026-11-24",
            "latest_directive_date": "2026-11-24",
            "policy_announced_date": "",
            "legislation_bill": "정부조직법 또는 국가시험 통합관리기구 설치 관련 법률안 (미발의)",
            "budget_status": "미정 (기구 신설 타당성 검토 전 단계)",
            "enforcement_date": "",
            "target_deadline": "기한 미명시 (제안 및 검토 단계)",
            "current_stage": "후속 자료 미확인",
            "verification_level": "verified_official",
            "verification_reason": "제50회 국무회의(2026.11.24)에서 대통령이 각 부처 독자 시험제도를 점검한 후 ‘시험을 통합 관리하는 전문 기구가 필요하지 않겠느냐’고 제안한 사실이 확인됨. 현재까지 부처의 공식 조직 신설안은 발표되지 않음",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2026-11-24", "detail": "제50회 국무회의에서 각 부처별 국가시험 관리 현황 점검 후 통합 관리 전문 기구 필요성 제안"},
                {"stage": "후속 자료 미확인", "status": "pending", "date": "2026-11-25", "detail": "현재 확보된 공식 자료에서 행정안전부·교육부 등의 통합기구 신설 법안이나 조직개편안은 아직 확인되지 않음 (미이행 단정 불가)"}
            ]
        },
        {
            "policy_id": "TRK-2025-020",
            "title": "저출생 반등 모멘텀 확산 및 육아휴직·신혼부부 주거·돌봄 통합 패키지",
            "policy_major": "인구",
            "policy_sub": ["저출생", "인구구조"],
            "ministries": ["보건복지부", "고용노동부", "국토교통부", "성평등가족부"],
            "keywords": ["저출생", "출생아", "육아휴직", "신혼부부", "돌봄", "인구"],
            "first_directive_date": "2025-07-11",
            "latest_directive_date": "2026-11-25",
            "policy_announced_date": "2026-02-18",
            "legislation_bill": "남녀고용평등과 일·가정 양립 지원에 관한 법률 및 아이돌봄 지원법",
            "budget_status": "2026~2027년도 출산·양육·신혼부부 주거지원 예산 증액 반영",
            "enforcement_date": "2026-03-01",
            "target_deadline": "2030년까지 구조적 출생률 반등 안착",
            "current_stage": "후속 결과 확인",
            "verification_level": "verified_official",
            "verification_reason": "대통령 저출생 대책 지시, 신혼부부 공적주택 공급 확대(2026.11.25), 그리고 2026년 1~9월 출생아 수 전년동기 대비 14.3% 증가(역대 최고 증가율) 공식 통계 발표로 확인",
            "stages": [
                {"stage": "공개 지시 확인", "status": "completed", "date": "2025-07-11", "detail": "저출생 위기 극복을 위해 주거·돌봄·일가정양립 3대 영역에 국가 역량을 집중할 것을 지시"},
                {"stage": "정책 발표 확인", "status": "completed", "date": "2026-02-18", "detail": "육아휴직 급여 상향·자동 육아휴직제 및 신혼부부 특화 공적주택 공급 대책 발표"},
                {"stage": "시행 확인", "status": "completed", "date": "2026-03-01", "detail": "일·가정 양립 지원 제도 확대 시행 및 서울·수도권 신혼부부 매입임대 집중 공급"},
                {"stage": "후속 결과 확인", "status": "completed", "date": "2026-11-25", "detail": "2026년 1~9월 누적 출생아 수 전년 동기 대비 14.3% 증가(통계 작성 이래 최고 증가율) 공식 확인"}
            ]
        }
    ]

    # Enrich each blueprint with actual matched speeches and follow-up docs from the collected corpus
    policies_out = []
    candidate_links_total = 0
    verified_links_total = 0

    for bp in tracker_blueprints:
        matched_speeches = find_matching_speeches(docs, paras, bp["keywords"], limit=5)
        matched_followups = find_matching_followups(followup_docs, bp, paras)

        for mf in matched_followups:
            if mf["explicit_citation"]:
                verified_links_total += 1
            else:
                candidate_links_total += 1

        elapsed_days = days_between(bp["first_directive_date"], REFERENCE_TODAY)
        days_to_announcement = (
            days_between(bp["first_directive_date"], bp["policy_announced_date"])
            if bp["policy_announced_date"] >= bp["first_directive_date"]
            else None
        )

        stages_newest_first = sorted(bp["stages"], key=lambda s: s["date"], reverse=True)
        policies_out.append({
            **bp,
            "stages": stages_newest_first,
            "elapsed_days_since_first_directive": elapsed_days,
            "days_to_policy_announcement": days_to_announcement,
            "repeat_directive_count": sum(p["is_directive"] and any(k in p["text"] for k in bp["keywords"]) for p in paras),
            "confirmed_speech_ids": sorted({f["speech_id"] for f in matched_followups if f["explicit_citation"]}),
            "has_explicit_deadline": bool(bp["target_deadline"] and "미명시" not in bp["target_deadline"]),
            "related_speeches": matched_speeches,
            "related_followup_docs": matched_followups,
            "last_verified_date": "2026-12-15" if bp["policy_id"] in {key[0] for key in REVIEWED_LINKS} else TRACKER_VERIFIED_DATE,
        })

    policies_out.sort(
        key=lambda x: (x["latest_directive_date"], x["first_directive_date"]),
        reverse=True,
    )
    stage_counts = Counter(p["current_stage"] for p in policies_out)
    cat_counts = Counter(p["policy_major"] for p in policies_out)
    ministry_counts: Counter = Counter()
    for p in policies_out:
        for m in p["ministries"]:
            ministry_counts[m] += 1

    announced_lags = [p["days_to_policy_announcement"] for p in policies_out if p["days_to_policy_announcement"] is not None]
    avg_lag_days = round(sum(announced_lags) / len(announced_lags), 1) if announced_lags else 0

    total_directive_paras = sum(1 for p in paras if p["is_directive"])

    return {
        "updated_at": REFERENCE_TODAY,
        "methodology_note": (
            "추적 대상은 편집자가 선정한 정책 과제입니다. 단계는 수기 확인 기록이며 전체 지시의 이행률을 뜻하지 않습니다. "
            "지시를 특정하는 대통령 발언과 부처 조치의 근거 문장을 원문에서 모두 확인한 경우만 확정 연결입니다. "
            "평균은 발표일이 첫 수록 지시일 이후인 과제의 지시일부터 발표일까지 계산합니다."
        ),
        "summary": {
            "total_tracked_policies": len(policies_out),
            "total_directive_paragraphs_in_corpus": total_directive_paras,
            "followup_confirmed_count": sum(1 for p in policies_out if p["confirmed_speech_ids"]),
            "followup_unconfirmed_count": sum(1 for p in policies_out if not p["confirmed_speech_ids"]),
            "avg_days_to_followup_announcement": avg_lag_days,
            "repeat_directive_policies_count": sum(1 for p in policies_out if p["repeat_directive_count"] >= 2),
            "deadline_specified_policies_count": sum(1 for p in policies_out if p["has_explicit_deadline"]),
            "verified_official_links_count": verified_links_total,
            "candidate_links_count": candidate_links_total,
            "stage_distribution": [
                {"stage": st, "count": stage_counts.get(st, 0), "denominator": len(policies_out)}
                for st in ["공개 지시 확인", "검토 확인", "정책 발표 확인", "입법·예산 절차", "시행 확인", "후속 결과 확인", "후속 자료 미확인"]
            ],
            "by_category": [{"category": k, "count": v} for k, v in cat_counts.most_common()],
            "by_ministry": [{"ministry": k, "count": v} for k, v in ministry_counts.most_common(15)],
        },
        "policies": policies_out,
    }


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
            for tp in tracker_data["policies"]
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
    tracker_data = build_policy_tracker(docs, paras, followup_docs)
    (PUBLIC_DATA_DIR / "tracker.json").write_text(json.dumps(tracker_data, ensure_ascii=False, indent=2), encoding="utf-8")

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

    build_frontend_search_and_chunks(docs, paras, taxonomy)

    elapsed = round(time.time() - t0, 1)
    print(f"All production datasets generated in {elapsed}s.")


if __name__ == "__main__":
    main()
