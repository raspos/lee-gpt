#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Official Statistics Collector (13 Priority Indicators)
Fetches official series from Bank of Korea ECOS API (and KOSIS / official government statistics)
with explicit reference period, unit, population, and seasonal adjustment metadata.
"""

import json
import os
import math
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

import requests
from raw_store import KST, record_run

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)


def load_api_keys() -> Dict[str, str]:
    # Never inspect other projects' development secrets or copy them into Actions.
    return {"BOK_API_KEY": (os.environ.get("BOK_API_KEY") or os.environ.get("ECOS_API_KEY") or "").strip()}


# Verified against ECOS metadata and complete monthly responses. Other indicators
# include hand-curated benchmarks and must not be overwritten by a different series.
MONTHLY = {
    "stat_base_rate": ("722Y001", "0101000", "한국은행 기준금리", "연%"),
    "stat_cpi": ("901Y009", "0", "총지수", "2020=100"),
    "stat_exports": ("901Y092", "E100", "수출금액 합계", "천달러"),
}


def period(month_number):
    year, index = divmod(month_number, 12)
    return f"{year:04d}{index + 1:02d}"


def validated_monthly(item, response, first, last):
    stat, code, name, unit = MONTHLY[item["stat_id"]]
    if (item["stat_code"], item["item1"], item["cycle"]) != (stat, code, "M"):
        return []
    ordered = sorted(response, key=lambda row: str(row.get("period")))
    if len(ordered) < 12:
        return []
    previous = None
    for row in ordered:
        key = str(row.get("period"))
        if not (len(key)==6 and key.isdigit() and first <= key <= last and 1 <= int(key[4:]) <= 12):
            return []
        position = int(key[:4])*12 + int(key[4:])
        if previous is not None and position != previous+1:
            return []
        previous = position
        if row.get("item_name") != name or row.get("unit") != unit:
            return []
        try:
            if not math.isfinite(float(row["value"])):
                return []
        except (KeyError, ValueError, TypeError):
            return []
    return ordered[-12:]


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
        r = requests.get(url, timeout=15, allow_redirects=False)
        if r.status_code in (401, 403, 429):
            raise PermissionError(r.status_code)
        if r.status_code != 200:
            return []
        data = r.json()
        code = (data.get("RESULT") or {}).get("CODE")
        if code in {"INFO-100", "ERROR-100"}:
            raise PermissionError(code)
        result = data.get("StatisticSearch") or {}
        rows = result.get("row") or []
        if int(result.get("list_total_count", -1)) != len(rows):
            return []
        if any(row.get("STAT_CODE") != stat_code or row.get("ITEM_CODE1") != item1 or
               any(row.get(f"ITEM_CODE{k}") for k in (2, 3, 4)) for row in rows):
            return []
        return [{"period": row["TIME"], "value": row["DATA_VALUE"], "unit": row["UNIT_NAME"],
                 "item_name": row["ITEM_NAME1"]} for row in rows]
    except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError):
        # ECOS URLs include the key. No exception text or URL may reach the public log.
        print(f"ECOS request failed ({stat_code}/{item1})")
        return []


def collect_official_statistics() -> List[Dict[str, Any]]:
    keys = load_api_keys()
    bok_key = keys["BOK_API_KEY"]
    print(f"[Stats] Fetching official statistics from ECOS (key available: {bool(bok_key)})...")
    existing_path = RAW_DIR / "official_statistics.json"
    existing = json.loads(existing_path.read_text(encoding="utf-8")) if existing_path.exists() else []
    if not bok_key:
        record_run("공식 통계 (ECOS)", 0, "unavailable",
                   "ECOS API 키 부재로 갱신하지 못함. 기존 통계 원본 보존. KOSIS 직접 수집은 구현되지 않았습니다.",
                   total=len(existing))
        return existing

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

    previous = {item["stat_id"]: item for item in existing}
    if len(previous) != len(existing):
        raise ValueError("duplicate statistic ID")
    now = datetime.now(KST)
    current = now.year * 12 + now.month - 1
    first, last = period(current - 15), period(current - 1)
    refreshed = []
    blocked = None
    for item in ecos_queries:
        item["official_series"] = []
        if item["stat_id"] not in MONTHLY:
            continue
        try:
            response = fetch_ecos_series(bok_key, item["stat_code"], "M", first, last, item["item1"])
        except PermissionError as exc:
            # Only fixed labels are public. ECOS includes the credential in its request URL.
            blocked = {401: "인증 거부 (HTTP 401)", 403: "접근 거부 (HTTP 403)",
                       429: "호출 제한 (HTTP 429)", "INFO-100": "요청 거부 (INFO-100)",
                       "ERROR-100": "요청 거부 (ERROR-100)"}.get(exc.args[0] if exc.args else None, "접근 불가")
            print(f"ECOS {blocked}. 추가 요청 중단.")
            break
        values = validated_monthly(item, response, first, last)
        prior = previous.get(item["stat_id"], item)
        old = prior.get("official_series", [])
        if not values or (old and values[-1]["period"] < max(str(r["period"]) for r in old)):
            continue
        if old and any(r.get("unit") != MONTHLY[item["stat_id"]][3] for r in old):
            continue
        prior.update(official_series=values, start=values[0]["period"], end=values[-1]["period"],
                     unit=values[-1]["unit"], retrieved_at=now.isoformat(timespec="seconds"),
                     collection_method="ECOS StatisticSearch", observation_status="upstream_response_only")
        previous[item["stat_id"]] = prior
        refreshed.append(item["stat_id"])
    out = [previous.get(i["stat_id"], i) for i in ecos_queries]
    out += [i for i in existing if i["stat_id"] not in {v["stat_id"] for v in out}]
    if refreshed:
        target = existing_path.with_suffix(".json.tmp")
        target.write_text(json.dumps(out, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
        target.replace(existing_path)
    # Even three ECOS series do not establish collection of the other indicators.
    status = "unavailable" if blocked and not refreshed else "partial"
    note = f"월별 계열 {len(refreshed)}/{len(MONTHLY)} 검증. 전체 지표 {len(out)}개 중 나머지는 보존. "
    if blocked:
        note += f"ECOS {blocked}. 추가 요청 중단. "
    record_run("공식 통계 (ECOS)", len(refreshed)*12, status,
               note + "KOSIS 별도 수집 미연결. " + ", ".join(refreshed), total=len(out))
    return out


if __name__ == "__main__":
    collect_official_statistics()
