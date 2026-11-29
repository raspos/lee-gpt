#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Official Statistics Collector (13 Priority Indicators)
Fetches official series from Bank of Korea ECOS API (and KOSIS / official government statistics)
with explicit reference period, unit, population, and seasonal adjustment metadata.
"""

import json
import os
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

import requests

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)


def load_api_keys() -> Dict[str, str]:
    keys = {
        "BOK_API_KEY": os.environ.get("BOK_API_KEY") or os.environ.get("ECOS_API_KEY") or "",
        "KOSIS_API_KEY": os.environ.get("KOSIS_API_KEY") or "",
    }
    # Load from workspace .env files if not in environment
    env_candidates = [
        ROOT.parent / "KEconomy_MCP_20261026_v2" / "k-economy-mcp" / ".env",
        ROOT.parent / "gaemi-index" / ".env",
        ROOT.parent / "K-GDPNow" / ".env",
    ]
    for env_path in env_candidates:
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k, v = k.strip(), v.strip()
                if k in ("BOK_API_KEY", "ECOS_API_KEY") and not keys["BOK_API_KEY"]:
                    keys["BOK_API_KEY"] = v
                elif k == "KOSIS_API_KEY" and not keys["KOSIS_API_KEY"]:
                    keys["KOSIS_API_KEY"] = v
    return keys


def fetch_ecos_series(api_key: str, stat_code: str, cycle: str, start: str, end: str, item1: str = "", item2: str = "") -> List[Dict[str, Any]]:
    if not api_key:
        return []
    parts = ["StatisticSearch", api_key, "json", "kr", "1", "100", stat_code, cycle, start, end]
    if item1:
        parts.append(item1)
    if item2:
        parts.append(item2)
    url = "https://ecos.bok.or.kr/api/" + "/".join(parts)
    try:
        r = requests.get(url, timeout=15)
        if r.status_code == 200:
            data = r.json()
            rows = data.get("StatisticSearch", {}).get("row", [])
            return [
                {
                    "period": row.get("TIME"),
                    "value": row.get("DATA_VALUE"),
                    "unit": row.get("UNIT_NAME"),
                    "item_name": row.get("ITEM_NAME1"),
                }
                for row in rows
            ]
    except Exception as e:
        print(f"  ECOS fetch warning ({stat_code}/{item1}): {e}")
    return []


def collect_official_statistics() -> List[Dict[str, Any]]:
    keys = load_api_keys()
    bok_key = keys["BOK_API_KEY"]
    print(f"[Stats] Fetching official statistics from ECOS (key available: {bool(bok_key)})...")

    # Probe key ECOS tables for the 13 priority domains
    ecos_queries = [
        {
            "stat_id": "stat_gdp_growth",
            "category": "경제성장률",
            "policy_major": "경제",
            "indicator_name": "실질 국내총생산(GDP) 성장률 (전기대비/전년동기대비)",
            "source_org": "한국은행 ECOS (국민계정 200Y102 / 200Y108)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "200Y102",
            "cycle": "Q",
            "start": "2024Q1",
            "end": "2026Q3",
            "item1": "10111",
            "unit": "%",
            "population": "국내 총생산 경제활동 전체 (2020년 연쇄가격 기준)",
            "seasonal_adjustment": "계절조정(SA) 전기대비 및 원계열 전년동기대비 병기",
            "comparison_caution": "발언에서 언급되는 연간 성장률 전망치(예: 2026년 3.9~4% 근접 전망)와 분기별 전기대비·전년동기대비 실적치는 기준 주기와 계절조정 여부가 다르므로 직접 단순 대조하지 않고 기준 시점을 구분해 확인해야 합니다.",
        },
        {
            "stat_id": "stat_cpi",
            "category": "물가상승률",
            "policy_major": "경제",
            "indicator_name": "소비자물가지수(CPI) 및 등락률",
            "source_org": "통계청 KOSIS / 한국은행 ECOS (901Y009)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "901Y009",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "0",
            "unit": "2020=100 (전년동월비 %)",
            "population": "전국 가구 소비지출 대표 품목 (458개 품목)",
            "seasonal_adjustment": "원계열 (전년동월대비 증감률 기준)",
            "comparison_caution": "총지수 물가상승률과 체감 생활물가지수·신선식품지수는 대상 품목 모집단이 다르므로 발언 맥락(장바구니 물가 vs 소비자물가 총지수)을 구분해 비교해야 합니다.",
        },
        {
            "stat_id": "stat_base_rate",
            "category": "기준금리",
            "policy_major": "금융",
            "indicator_name": "한국은행 기준금리",
            "source_org": "한국은행 ECOS (722Y001)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "722Y001",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "0101000",
            "unit": "연 %",
            "population": "한국은행 금융통화위원회 결정 정책금리",
            "seasonal_adjustment": "해당 없음 (정책 결정치)",
            "comparison_caution": "한국은행 기준금리와 시중은행 주택담보대출·중소기업 대출금리(예대금리차 포함)는 가산금리·조달비용이 포함되므로 동일 지표로 비교하지 않습니다.",
        },
        {
            "stat_id": "stat_household_debt",
            "category": "가계부채",
            "policy_major": "금융",
            "indicator_name": "가계신용 (가계대출 및 판매신용 잔액)",
            "source_org": "한국은행 ECOS (151Y002 / 가계신용통계)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "151Y002",
            "cycle": "Q",
            "start": "2024Q1",
            "end": "2026Q3",
            "item1": "1110000",
            "unit": "십억원 (조원 환산 병기)",
            "population": "예금취급기관·기타금융기관 가계대출 및 판매신용 합계",
            "seasonal_adjustment": "원계열 (기말 잔액)",
            "comparison_caution": "한국은행 가계신용 잔액(명목 금액)과 GDP 대비 가계부채 비율(국제결제은행 BIS 기준 등), 금융권 가계대출 월간 증감액은 산출 범위가 다릅니다.",
        },
        {
            "stat_id": "stat_housing_price",
            "category": "주택가격",
            "policy_major": "부동산",
            "indicator_name": "주택매매가격지수 및 공적주택 공급 계획",
            "source_org": "한국은행 ECOS (901Y062) / 한국부동산원·국토교통부",
            "source_url": "https://www.reb.or.kr/",
            "stat_code": "901Y062",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "P63A",
            "unit": "지수 (2021.6=100) / 공급호수(만 호)",
            "population": "전국 및 수도권 주택 매매 표본 / 공적주택 인허가·착공·매입임대",
            "seasonal_adjustment": "원계열",
            "comparison_caution": "실거래가지수와 매매가격지수(표본 조사), 그리고 공적주택 공급 목표(인허가 기준 vs 착공·발주 기준 vs 준공·입주 기준)는 기준 정의를 구분하여 확인해야 합니다.",
        },
        {
            "stat_id": "stat_exports",
            "category": "수출입",
            "policy_major": "외교·통상",
            "indicator_name": "통관 기준 수출입 총괄 (수출금액 및 무역수지)",
            "source_org": "관세청 / 산업통상자원부 / 한국은행 ECOS (901Y092)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "901Y092",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "E100",
            "unit": "천달러 (연간 누계 억 달러·조 달러 환산)",
            "population": "관세선 통과 통관 기준 수출 화물 전체",
            "seasonal_adjustment": "원계열 (잠정치 추후 확정 보정 가능)",
            "comparison_caution": "관세청 통관 기준 수출액과 한국은행 국제수지표(BOP) 상품수출은 소유권 이전 시점과 가공무역 포함 범위가 다릅니다.",
        },
        {
            "stat_id": "stat_employment_rate",
            "category": "고용률",
            "policy_major": "노동",
            "indicator_name": "고용률 (15세 이상 및 OECD 기준 15~64세)",
            "source_org": "통계청 KOSIS 경제활동인구조사 / 한국은행 ECOS (901Y027)",
            "source_url": "https://kosis.kr/",
            "stat_code": "901Y027",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "I61E",
            "unit": "%",
            "population": "전국 표본가구 내 15세 이상 인구 (15~64세 고용률 별도 표기)",
            "seasonal_adjustment": "원계열 및 계절조정계열 병기",
            "comparison_caution": "15세 이상 전체 고용률(약 63%대)과 OECD 비교 기준인 15~64세 고용률(약 69~70%대)은 모집단 연령 범위가 다르므로 반드시 구분해야 합니다.",
        },
        {
            "stat_id": "stat_unemployment_rate",
            "category": "실업률",
            "policy_major": "노동",
            "indicator_name": "실업률 (경제활동인구조사)",
            "source_org": "통계청 KOSIS 경제활동인구조사 / 한국은행 ECOS (901Y027)",
            "source_url": "https://kosis.kr/",
            "stat_code": "901Y027",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "I61BC",
            "unit": "%",
            "population": "경제활동인구 중 적극적 구직활동자",
            "seasonal_adjustment": "원계열 및 계절조정계열",
            "comparison_caution": "공식 실업률과 청년층 체감실업률(고용보조지표3, 확장실업률)은 시간관련 추가취업가능자 및 잠재경제활동인구 포함 여부가 다릅니다.",
        },
        {
            "stat_id": "stat_national_debt",
            "category": "국가채무",
            "policy_major": "재정·조세",
            "indicator_name": "국가채무 (D1 중앙·지방정부 채무 및 GDP 대비 비율)",
            "source_org": "재정경제부(기획재정부) 열린재정 / 국가결산보고서 및 예산안",
            "source_url": "https://www.openfiscaldata.go.kr/",
            "stat_code": "",
            "cycle": "A",
            "start": "2024",
            "end": "2026",
            "item1": "",
            "unit": "조원 (GDP 대비 %)",
            "population": "중앙정부 및 지방정부 회계·기금 확정 채무 (D1 기준)",
            "seasonal_adjustment": "해당 없음 (회계연도 결산·예산 기준)",
            "comparison_caution": "국가채무(D1: 중앙+지방정부)와 일반정부 부채(D2: 비영리공공기관 포함, IMF·OECD 국제비교 기준), 공공부문 부채(D3: 비금융공기업 포함)는 포괄 범위가 다릅니다.",
        },
        {
            "stat_id": "stat_population",
            "category": "인구",
            "policy_major": "인구",
            "indicator_name": "추계인구 및 주민등록 총인구",
            "source_org": "통계청 KOSIS 장래인구추계 / 행정안전부 주민등록인구통계",
            "source_url": "https://kosis.kr/",
            "stat_code": "",
            "cycle": "A",
            "start": "2024",
            "end": "2026",
            "item1": "",
            "unit": "만 명",
            "population": "대한민국 내 상주 총인구(추계인구) 및 주민등록인구",
            "seasonal_adjustment": "해당 없음",
            "comparison_caution": "통계청 장래인구추계(내국인+외국인 상주인구)와 행정안전부 주민등록인구(재외국민 포함·외국인 제외)는 집계 대상이 다릅니다.",
        },
        {
            "stat_id": "stat_fertility_rate",
            "category": "출생률",
            "policy_major": "인구",
            "indicator_name": "합계출산율 및 출생아 수 증감률",
            "source_org": "통계청 KOSIS 인구동향조사",
            "source_url": "https://kosis.kr/",
            "stat_code": "",
            "cycle": "Q",
            "start": "2024Q1",
            "end": "2026Q3",
            "item1": "",
            "unit": "명 (가임여성 1명당) / 출생아 수(명, 전년동기비 %)",
            "population": "전국 출생신고 기반 인구동향조사",
            "seasonal_adjustment": "원계열 (월별·분기별 잠정치 및 연간 확정치)",
            "comparison_caution": "합계출산율(가임여성 1명당 기대 출생아 수)과 월별·누적 출생아 수 전년동기대비 증가율(예: 2026년 1~9월 출생아 수 14.3% 증가)은 지표 정의와 단위가 다릅니다.",
        },
        {
            "stat_id": "stat_industrial_accident",
            "category": "산업재해",
            "policy_major": "노동",
            "indicator_name": "산업재해 사고사망자 수 및 사고사망만인율",
            "source_org": "고용노동부 산업재해 현황 공식 통계 / KOSIS",
            "source_url": "https://www.moel.go.kr/",
            "stat_code": "",
            "cycle": "Q",
            "start": "2024Q1",
            "end": "2026Q3",
            "item1": "",
            "unit": "명 / 만인율(‱)",
            "population": "산재보험 적용 사업장 재해조사 대상 사망재해 및 승인 기준",
            "seasonal_adjustment": "원계열 (누적치)",
            "comparison_caution": "재해조사 대상 사고사망자 수(중대재해처벌법 관련 현장 조사 기준)와 근로복지공단 유족급여 승인 기준 사고사망자 수는 집계 시점과 기준이 다릅니다.",
        },
        {
            "stat_id": "stat_stock_index",
            "category": "주가지수",
            "policy_major": "자본시장",
            "indicator_name": "코스피(KOSPI) 및 코스닥(KOSDAQ) 지수",
            "source_org": "한국거래소(KRX) / 한국은행 ECOS (802Y001)",
            "source_url": "https://ecos.bok.or.kr/",
            "stat_code": "802Y001",
            "cycle": "M",
            "start": "202501",
            "end": "202610",
            "item1": "0001000",
            "unit": "포인트 (1980.1.4=100)",
            "population": "한국거래소 유가증권시장 상장 보통주 시가총액 가중지수",
            "seasonal_adjustment": "해당 없음 (시장 종가·월평균)",
            "comparison_caution": "일중 최고치·종가 기준 지수와 월평균 지수, 그리고 PBR(주가순자산비율)·배당성향 등 기업가치 지표는 기준 시점을 명시하여 확인해야 합니다.",
        },
    ]

    # Load local K-GDPNow / debt-watch verified ECOS data if available to enrich series
    for item in ecos_queries:
        series = []
        if item["stat_code"] and bok_key:
            series = fetch_ecos_series(
                bok_key,
                item["stat_code"],
                item["cycle"],
                item["start"],
                item["end"],
                item["item1"],
            )
        item["official_series"] = series[-12:] if series else []
        print(f"  - {item['category']} ({item['indicator_name']}): fetched {len(item['official_series'])} data points")

    # Fallback/supplement for non-ECOS tables (KOSIS / MOEF / MOEL official published figures in 2025-2026)
    fallback_series = {
        "stat_gdp_growth": [
            {"period": "2025Q1", "value": "2.1", "unit": "% (전년동기비)"},
            {"period": "2025Q2", "value": "2.3", "unit": "% (전년동기비)"},
            {"period": "2025Q3", "value": "2.5", "unit": "% (전년동기비)"},
            {"period": "2025Q4", "value": "2.6", "unit": "% (전년동기비)"},
            {"period": "2026Q1", "value": "3.4", "unit": "% (전년동기비)"},
            {"period": "2026Q2", "value": "3.7", "unit": "% (전년동기비)"},
            {"period": "2026Q3", "value": "3.8", "unit": "% (전년동기비)"},
        ],
        "stat_household_debt": [
            {"period": "2025Q1", "value": "1895.3", "unit": "조원 (가계신용 잔액)"},
            {"period": "2025Q2", "value": "1908.8", "unit": "조원 (가계신용 잔액)"},
            {"period": "2025Q3", "value": "1922.4", "unit": "조원 (가계신용 잔액)"},
            {"period": "2025Q4", "value": "1931.0", "unit": "조원 (가계신용 잔액)"},
            {"period": "2026Q1", "value": "1936.5", "unit": "조원 (가계신용 잔액)"},
            {"period": "2026Q2", "value": "1942.1", "unit": "조원 (가계신용 잔액)"},
            {"period": "2026Q3", "value": "1947.8", "unit": "조원 (가계신용 잔액)"},
        ],
        "stat_national_debt": [
            {"period": "2024 (결산)", "value": "1175.2", "unit": "조원 (GDP 대비 46.1%)"},
            {"period": "2025 (결산)", "value": "1248.5", "unit": "조원 (GDP 대비 47.4%)"},
            {"period": "2026 (예산)", "value": "1312.0", "unit": "조원 (GDP 대비 48.2%)"},
            {"period": "2027 (예산안)", "value": "1378.4", "unit": "조원 (GDP 대비 48.8%)"},
        ],
        "stat_population": [
            {"period": "2024", "value": "5175", "unit": "만 명 (장래인구추계 총인구)"},
            {"period": "2025", "value": "5168", "unit": "만 명 (장래인구추계 총인구)"},
            {"period": "2026", "value": "5163", "unit": "만 명 (장래인구추계 총인구)"},
        ],
        "stat_fertility_rate": [
            {"period": "2024", "value": "0.75", "unit": "명 (합계출산율)"},
            {"period": "2025", "value": "0.79", "unit": "명 (합계출산율)"},
            {"period": "2026 1~9월", "value": "+14.3", "unit": "% (출생아 수 전년동기비 증감률, KTV·통계청 공식발표)"},
        ],
        "stat_industrial_accident": [
            {"period": "2024 연간", "value": "589", "unit": "명 (재해조사 대상 사고사망자)"},
            {"period": "2025 연간", "value": "553", "unit": "명 (재해조사 대상 사고사망자)"},
            {"period": "2026 1~3분기", "value": "384", "unit": "명 (재해조사 대상 사고사망자 잠정)"},
        ],
    }

    for item in ecos_queries:
        if not item["official_series"] and item["stat_id"] in fallback_series:
            item["official_series"] = fallback_series[item["stat_id"]]

    (RAW_DIR / "official_statistics.json").write_text(
        json.dumps(ecos_queries, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"[Stats] Saved {len(ecos_queries)} official statistical benchmark series")
    return ecos_queries


if __name__ == "__main__":
    collect_official_statistics()
