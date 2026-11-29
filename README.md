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
  2. 기본 무료 검색은 외부 생성형 AI API를 사용하지 않습니다. 선택형 AI 분석 베타는 명시적 동의 후 OpenAI API를 사용합니다.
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

---

## 4. 응답 엔진과 발언 기록 구조 (2026-11-30 개편)

- **화면**: ChatGPT형 대화 화면(롤링 예상 질문 56개, 접이식 사이드바, 질문 기록 localStorage, 문장·문단 단위 스트리밍, 정지·전체 보기, 출처 접기, 후속 질문)
- **응답 엔진** `src/engine/`: 질문 의도(10개 유형) → 개념 사전 → 발언자 검증 → 관련성·신뢰도 분리 재평가 → 같은 발언 병합(공식 원문 대표) → 문장 템플릿(163개) 조합 → 응답 블록. 기본 검색은 외부 생성형 AI 미사용. 대통령 발언 문장은 원문 그대로만 인용
- **발언자 검증** `speakerValidator.ts`: SNS에 공유된 기사 제목·발췌 제거, 브리핑·보도의 따옴표 인용은 대통령 주어가 확인된 경우만 직접 인용, 나머지는 간접 인용 또는 제외
- **발언 사건 구조** `scripts/build_events.ts` → `public/data/events.json`: 발언 사건 → 개별 발언 → 출처. 정책 신호·타임라인 건수는 중복 제거된 대통령 발언 기준으로 재계산(이전 문서 기준 값은 `legacy_document_based`로 보존)
- **수집 안전장치** `scripts/raw_store.py`: 기존 원본과 병합 저장(수집 실패가 자료 삭제로 이어지지 않음), 출처별 수집 기록 `data/raw/_collection_log.json`, 실행일 기준 종료일
- **테스트**: `npm test` (회귀·근거 없는 질문·예상 질문 전체·100개 질문 불변 조건 등 190개)


## AI 분석 모드 (선택형 베타)

기본 무료 검색·정확한 통계 집계는 기존 엔진을 유지한다. AI 모드를 직접 켠 경우에만 자연어 질문과 필요한 이전 질문 조건을 OpenAI로 보내 검색 명령을 재작성한다. 검증된 발언의 AI 요약은 별도 표시하고 원문·출처·표는 교체하지 않는다. 추천 질문과 국가 비교는 무료 경로 우선이다. AI 오류·한도 초과·키 미설정 시 무료 엔진으로 복귀한다.

### 서버 배포

- Render Node web service: `npm ci` (또는 의존성 없는 서버이므로 `node --check server/ai.mjs`), start `node server/ai.mjs`. 기존 `docs/` 정적 사이트도 같은 서버에서 제공한다.
- 환경 변수 `OPENAI_API_KEY`는 Render Dashboard에서 직접 입력한다. GitHub 저장소, 브라우저, 채팅에 API 키를 넣지 않는다.
- 기본 모델 `gpt-6-luna`, reasoning none. 기본 서버 한도: IP당 하루 30회, 전체 하루 2000회, 월 30000회(API 호출 단위). 입력 6000자 및 출력 350토큰 제한, 동시 8회, 6초 타임아웃. 한도는 단일 서버에서 적용되며 기본 무료 인스턴스의 디스크/메모리는 재시작 시 초기화될 수 있다. 상용화 전 영속 저장소, 인증, 운영 비용 계측이 필요하다.
- GitHub Pages에 연결하려면 실제 배포 주소를 검증한 후 `public/ai-config.json`의 `endpoint`에 `https://<검증된 서비스>.onrender.com/api/ai`를 입력한다. 기본은 null이며 임의 호스트로 전송하지 않는다.
- `GET /api/ai/health`는 키 설정 여부만 반환한다. 실제 모델 접근 및 응답 품질은 API 키 설정 이후 확인한다.
