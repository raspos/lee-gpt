# 부처 후속 조치 원문 수집과 검증 결과

2026년 12월 17일 작업. 기준 커밋은 [cbcdce3](https://github.com/raspos/lee-gpt/commit/cbcdce3)이다. [정책 이행 추적](https://leegpt.databrew.co.kr/#tracker)의 과제 293개와 지시 문단 1,324개를 고정해 비교했다. 이번 대조에 쓴 후속 문서의 게시일은 2025년 7월 10일부터 2026년 12월 16일까지다.

| 집계 단위 | 변경 전 | 변경 후 |
| --- | ---: | ---: |
| 수집 문서 URL | 2,028 | 2,057 |
| 본문 대조 가능 | 1,057 | 2,046 |
| 본문 미확보·대조 제외 | 971 | 11 |
| 지시와 후속 조치의 직접 연결을 확인한 과제 | 4 | 9 |
| 같은 조치의 별도 근거를 확인한 과제 | 38 | 66 |
| 문서 후보만 있는 과제 | 15 | 4 |
| 일치하는 자료가 없는 과제 | 236 | 214 |
| 후속 조치 미확인 합계 | 251 | 218 |
| 미확인 중 최초 지시 후 30일 이상 | 231 | 198 |
| 60일 이상 | 201 | 171 |
| 90일 이상 | 178 | 150 |

과제는 직접 연결, 별도 근거, 문서 후보, 일치 자료 없음 순으로 한 번만 센다. 미확인은 마지막 두 분류의 합이다. 경과일 필터는 서로 겹치며 명시 기한 경과와 구분한다. 문서에서 확인되는 단계까지 표시한다. 확인된 과제 75개에는 일부 기관의 조치나 검토 착수도 포함된다. 이 수치로 정책 완료율을 산출할 수 없다.

## 수집과 출처

- 전재 안내 등만 있던 문서 961건에서 첨부 본문을 복구했다. 새 문서 29건을 추가했다. [다른 보도자료 내용이 섞인 첨부](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156791969) 1건은 기존 내용을 별도 보관하고 대조에서 제외했다. 본문 대조 가능 건수는 1,057 + 961 + 29 − 1 = 2,046건이다.
- 본문 확보율 99.5%의 분모는 수집한 URL 2,057개다. 정부가 발표한 모든 문서의 총수는 알 수 없다. 첨부 용량 제한, 원문 접근 실패, 대표 파일이나 제목을 확인할 수 없는 경우 등을 포함해 11건을 제외했다.
- 기존 문서의 작성기관 631건과 게시일 88건을 교정했다. 일자의 두 번째 숫자가 잘린 기존 날짜는 원문 표시일과 게시일 메타데이터를 대조하고 종전 값을 보존했다. 기관별 표에서 작성기관을 특정할 수 없는 32건은 미분류로 집계했다. 표의 최근 날짜는 확보한 본문의 게시일이다.
- 정기 수집에서 미확인 과제를 순환 조회한다. 일반 수집은 검색어 12개와 미확보 문서 최대 40건, 증분 수집은 검색어 6개와 최대 10건을 재조회한다. HWPX, HWP 5, 텍스트 PDF에서 제목과 본문을 대조한다. 스캔 이미지의 문자는 인식하지 않는다. 기존 기록은 URL로 합친다.
- 재시도는 `python scripts/collect_policy_and_stats.py --recover-press --limit 40`으로 미리 보고, 검증한 자료를 저장하려면 `--apply-recovered`를 붙인다. 의존성은 `requirements-press.txt`에 있다.

## 새로 확인한 직접 연결 5개

| 지시 원문 | 후속 조치 원문 | 확인한 범위 |
| --- | --- | --- |
| [공공서비스 집행 점검](https://www.president.go.kr/briefings/LjE3Vdhs) | [재외동포청 국민제안창구](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156793980) | 한 기관에서 제안 접수 시작 |
| [자원 총동원](https://www.president.go.kr/briefings/ykz0uPlW) | [강릉 가뭄 재난사태 선포](https://www.korea.kr/news/policyNewsView.do?newsId=148948459) | 자원 동원 절차 착수. 주민 불편 해소 여부는 추가 확인 필요 |
| [재난사태 선포](https://www.president.go.kr/briefings/tvEjidHE) | [가뭄 대응 회의](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156730064) | 위와 동일한 8월 30일 선포 한 건. 선포 지시에 한해 이행 확인 |
| [관계부처 공동 대응](https://www.president.go.kr/briefings/u7d61oOc) | [초국가범죄 대응](https://www.korea.kr/news/policyNewsView.do?newsId=148974031) | 범정부 차원의 대응 체계 |
| [산불 조기 대응 포상](https://www.president.go.kr/briefings/zXrYA2D7) | [산불 대응 유공자 포상](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156782714) | 총 488점 규모의 포상 전수식 개최 |

[소비쿠폰 신청·지급 자료](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156730564)는 신청과 지급 사실을 뒷받침한다. 해당 지시로 혼선이 해결됐다고 판단할 근거는 부족하다. 지시와 조치를 잇는 문장과 출처는 `scripts/tracker_direct_reviews.json`에, 조치 자체의 근거는 `scripts/tracker_action_reviews.json`에 기록했다.

## 검증

같은 원문으로 `scripts/build_analytics_and_tracker.py`를 두 번 실행했다. 추적 데이터의 SHA-256이 두 번 모두 `1fd6340cc831dbe4872696f5a363fd042f13daffd51d04d6ca1fcb571823a65d`였다. 이후 이벤트와 타임라인을 생성하고 운영 번들을 빌드했다. 미리보기에서 화면 폭 360·390·1,280px로 기관별 합계와 표 너비를 확인했다. 네 분류의 목록, 경과일 필터, 과제별 근거 링크, 공적주택과 세제 조치의 분리, 자연어 검색을 점검했다. 프런트엔드 484개와 파이썬 214개 테스트가 통과했다. 이번 원문 판정에는 외부 AI API를 사용하지 않았다.

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
