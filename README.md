# 이재명GPT | LEE GPT

**대통령의 말에서 국정의 방향을 읽다.**  
*대통령을 흉내 내는 GPT가 아니라, 대통령의 말을 데이터로 읽는 GPT.*

---

## 1. 프로젝트 개요

- **서비스명**: 이재명GPT (`LEE GPT`)
- **소속 프로젝트 허브**: `databrew` (독립 데이터저널리즘 플랫폼)
- **분석 대상 기간**: `2025-06-04` (제21대 대통령 취임일) ~ 현재
- **핵심 원칙**:
  1. 2025년 6월 4일 대통령 취임 이후의 공식 공개 발언만 수집·분석하며, 성남시장·경기도지사·국회의원·당대표·대선 후보 시절 자료는 100% 배제합니다.
  2. OpenAI, Gemini, Claude 등 외부 생성형 AI API를 일절 사용하지 않습니다.
  3. 한국어 형태소 분석(`Kiwi`)과 `BM25`·`TF-IDF`·정책 동의어 사전 확장 엔진을 통해 모든 답변과 지표에 실제 발언 원문과 출처 URL을 연결합니다.
  4. 대통령실 공식 서비스가 아니며, 대통령 본인이 답변하는 1인칭 화법이나 개인에 대한 정치적 평가 점수를 사용하지 않습니다.

---

## 2. 데이터 현황 (2025.06.04 ~ 2026.11.25 기준)

- **전체 수집 문서(중복 병합 후)**: `2,129`건 (원천 수집 `2,322`건 중 교차 출처 동일 연설문 `178`건 대표/보조 출처 병합)
- **대통령 발언·지시 문단**: `22,752`문단
- **관계 부처 후속 보도자료·정책뉴스**: `1,179`건 (`korea.kr` 및 대통령실 공식 발표)
- **집중 추적 정책 이행 과제 (TRACKER)**: `20`대 핵심 정책 과제 (7단계 이행 추적)
- **공식 통계 연계 (STATS)**: 한국은행 `ECOS` 및 통계청 `KOSIS` 13대 핵심 경제·사회 지표

---

## 3. 로컬 실행 및 빌드 방법

### 프런트엔드 실행 및 프로덕션 빌드

```bash
npm install
npm run dev      # 로컬 개발 서버 실행
npm run test     # Vitest 105개 자연어 질문 및 데이터 무결성 검증
npm run build    # dist/ 정적 프로덕션 번들 생성
```

### 데이터 수집 및 NLP 분석 파이프라인 실행

```bash
pip install requests beautifulsoup4 kiwipiepy pillow pytest

python scripts/collect_speeches.py             # 대통령실·정책브리핑·공식 SNS 수집
python scripts/collect_policy_and_stats.py     # 관계 부처 후속 보도자료·정책뉴스 수집
python scripts/collect_official_stats.py       # 한국은행 ECOS·통계청 KOSIS 13대 통계 수집
python scripts/build_nlp_corpus.py             # Kiwi 형태소 분석, 화자 분리, 19대 정책 분류
python scripts/build_analytics_and_tracker.py  # TRACKER, SIGNAL, TIMELINE, 검색 인덱스 생성
pytest tests/ -q                               # 파이프라인 데이터 무결성 테스트
```
