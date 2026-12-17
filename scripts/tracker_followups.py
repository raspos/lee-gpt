"""Match public follow-ups to source directives. Topic overlap never proves a link."""
from datetime import date
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urlsplit


HOUSING = "TRK-2025-001"
POINTS = "TRK-2025-006"
NEWS = "https://www.korea.kr/news/policyNewsView.do?newsId="
TAX = NEWS + "148972735"
PLAN = NEWS + "148972316"
VISIT = NEWS + "148976503"
SITE = "https://www.president.go.kr/briefings/SexC8dhP"
POINTS_SPEECH = "https://www.president.go.kr/briefings/GEnsQ1U9"
POINTS_DIRECTIVE = (
    "이어 카드 결제 등을 통해 적립되었지만 사용되지 않고 있는 포인트가 수십조 원 규모에 이른다며, "
    "각 부처에 숨어있는 포인트의 활용 방법을 적극적으로 검토할 것을 지시했습니다."
)
POINTS_PLAN = NEWS + "148975668"
POINTS_MOU = NEWS + "148976775"
REVIEW_MEETINGS = "https://www.president.go.kr/actually/XvKmtZbh"
REVIEW_ORDER = "https://www.president.go.kr/briefings/LjQjVdhs"
REVIEW_RECAP = "https://www.president.go.kr/briefings/i0BwdjIg"
ORDER_TEXT = (
    "또한 이 대통령은 최근 발생한 관계성 범죄와 무차별 흉악범죄에 대해 깊은 우려를 표하고, "
    "국민의 생명과 안전을 위협하는 강력범죄에 ‘전쟁을 선포한다는 각오’로 특단의 대책을 마련할 것을 지시했습니다."
)
RECAP_TEXT = (
    "최근 관계성 범죄가 잇따르고 국민 불안이 커지면서 이재명 대통령은 지난 15일 "
    "“전쟁을 선포한다는 각오로 특단의 대책을 조속하게 수립”하라고 지시했습니다."
)
REVIEW_TARGET = "이와 관련해 이 대통령은 “전쟁을 선포한다는 각오로 특단의 대책을 조속하게 수립해야 한다”고 관계부처에 지시한 바 있다."
REVIEW_EVIDENCE = (
    "이 대통령의 지시로 지난 10월 15일(목)에는 하준경 정책실장 주재 청와대 회의가, "
    "10월 19일(월)에는 한성숙 국무총리 주재 관계부처 회의가 진행됐다."
)
# Reviewed cases are assertions about the source text, not overrides of missing documents.
REVIEWED_LINKS = {
    (POINTS, POINTS_PLAN): (
        "2026-11-13",
        "지난 6월 30일 국무회의에서 나온 대통령 지시에 따라 국무조정실을 중심으로 행정안전부, 금융위원회, 금융결제원 등이 공동으로 마련했다.",
        "이번 방안은 사용하지 않은 각종 포인트를 지역화폐로 전환해 소비를 촉진하고 전통시장과 골목상권을 활성화하기 위한 것이다.",
    ),
    (POINTS, POINTS_MOU): (
        "2026-11-30",
        "이번 사업은 지난 6월 30일 국무회의에서 사용하지 않고 남아 있는 각종 포인트의 활용 방안을 검토하도록 대통령이 지시한 데 따른 후속 조치다.",
        "이번 협약은 국민이 보유한 카드포인트를 지역사랑상품권으로 전환해 편리하게 사용할 수 있게 관계기관 간 협력체계를 구축하기 위해 마련했다.",
    ),
    (HOUSING, TAX): (
        "2026-09-29",
        "이번 시행령 개정안은 지난 8월 3일 발표한 올해 세제개편안의 후속 조치로 10월 1일부터 공포·시행될 예정이다.",
        "",
    ),
}


def _date(value):
    try:
        return date.fromisoformat(value).isoformat() if len(value) == 10 else ""
    except (TypeError, ValueError):
        return ""


def _official(url):
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        return (parsed.scheme == "https" and not parsed.username and parsed.path not in ("", "/")
                and (host in {"korea.kr", "www.korea.kr"} or host.endswith(".go.kr")))
    except (TypeError, ValueError):
        return False


def _source(p):
    return (p.get("is_directive") is True and p.get("speaker") == "이재명 대통령"
            and _official(p.get("url", "")) and _date(p.get("speech_date"))
            and p.get("text") and p.get("doc_id") and p.get("paragraph_id"))


def _link(p, excerpt):
    return {"evidence": excerpt, "speech_url": p["url"], "speech_excerpt": p["text"],
            "speech_id": p["doc_id"], "speech_paragraph_id": p["paragraph_id"]}


_HERE = Path(__file__).resolve().parent
DIRECT_REVIEWS = {r["url"]: r for r in json.loads(
    (_HERE / "tracker_direct_reviews.json").read_text(encoding="utf-8"))}
UNRELATED = {(r["policy_id"], r["directive_hash"], r["url"]) for r in json.loads(
    (_HERE / "tracker_unrelated.json").read_text(encoding="utf-8")) if r["reason"].strip()}


def directive_hash(d):
    fields = ("date", "url", "speaker", "text", "action", "target")
    return sha256("\n".join(d.get(k, "") for k in fields).encode()).hexdigest()


def _checked_response(task, doc, originals):
    row = DIRECT_REVIEWS[doc["url"]]
    if (row["policy_id"] not in [task["policy_id"], *task.get("aliases", [])]
            or row["published_date"] != doc.get("published_date")
            or not row["speech_date"] <= _date(row["date"]) <= row["published_date"]
            or not all(row[k] and row[k] in (doc.get("full_text") or "") for k in ("evidence", "evidence_context"))):
        return {}
    for p in originals:
        if (p["url"] == row["speech_url"] and p["speech_date"] == row["speech_date"]
                and sha256(p["text"].encode()).hexdigest() == row["speech_sha256"]):
            return {**_link(p, row["evidence"]), "evidence_context": row["evidence_context"]}
    return {}


def _meeting_link(doc, originals, paragraphs):
    """The later briefing identifies which of several nearby orders these meetings followed."""
    if doc.get("url") != REVIEW_MEETINGS or doc.get("published_date") != "2026-10-23":
        return {}
    original = next((p for p in originals if p.get("url") == REVIEW_ORDER
                     and p.get("speech_date") == "2026-10-15" and p.get("text") == ORDER_TEXT and _source(p)), None)
    if not original:
        return {}
    recap = next((p for p in paragraphs if p.get("url") == REVIEW_RECAP
                  and p.get("speech_date") == "2026-10-23" and p.get("text") == RECAP_TEXT and _source(p)), None)
    lines = _SPLIT.split(doc.get("full_text") or "")
    if not recap or REVIEW_TARGET not in lines or REVIEW_EVIDENCE not in lines or lines.index(REVIEW_TARGET) >= lines.index(REVIEW_EVIDENCE):
        return {}
    return {**_link(original, REVIEW_EVIDENCE), "evidence_context": REVIEW_TARGET,
            "corroboration_url": recap["url"], "corroboration_excerpt": recap["text"]}


def reviewed_link(policy_id, document, paragraphs):
    """Recheck both originals; never promote altered excerpts via keyword matching."""
    review = REVIEWED_LINKS.get((policy_id, document.get("url")))
    if not review:
        return {}
    published, excerpt, context = review
    lines = [s.strip() for s in (document.get("full_text") or "").splitlines() if s.strip()]
    if document.get("published_date") != published or excerpt not in lines:
        return {}
    if policy_id == HOUSING:
        return {"other_basis": excerpt}
    if context not in lines or lines.index(context) >= lines.index(excerpt):
        return {}
    speech = next((p for p in paragraphs if p.get("url") == POINTS_SPEECH
                   and p.get("speech_date") == "2026-06-30" and p.get("text") == POINTS_DIRECTIVE
                   and _source(p)), None)
    return {**_link(speech, excerpt), "evidence_context": context} if speech else {}


_CAUSE = re.compile(r"대통령(?:의|이|은|께서)?.{0,230}?지시(?:한\s*데\s*따른|에\s*따라|의\s*후속|에\s*따른|로\s*마련)")
_DAY = re.compile(r"(?:(\d{4})년\s*|(지난해|작년)\s*)?(\d{1,2})월\s*(\d{1,2})일")
_QUOTE = re.compile(r'[“"]([^”"\n]{12,220})[”"]')
_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+")
_GENERIC = set("정부 대통령 국무회의 국가 국민 지원 정책 방안 마련 사업 검토 추진 대책 관리 관련 확대 강화 조치 예산 시행 발표"
               " 종합대책 수립 점검 대응 개선 지역 활성화 지시 당부 요청 관계부처 제도 운영 확인 지원방안".split())


@lru_cache(maxsize=128)
def _response_sentences(body):
    # A long joint press release is compared with hundreds of tasks in the same run.
    return tuple(s for s in _SPLIT.split(body) if _CAUSE.search(s))


def _explicit_link(doc, originals):
    """New articles must identify one directive by date, attributed quotation and causal language."""
    found = {}
    for sentence in _response_sentences(doc["full_text"]):
        if re.search(r"아니|부인|사실과\s*다|무관|정정", sentence):
            continue
        dates = _DAY.findall(sentence)
        if len(dates) != 1:
            continue
        year, last_year, month, day = dates[0]
        year = int(year or doc["published_date"][:4]) - int(bool(last_year))
        ref = _date(f"{year:04d}-{int(month):02d}-{int(day):02d}")
        if not ref or ref > doc["published_date"]:
            continue
        for p in originals:
            if p["speech_date"] != ref:
                continue
            if any(q in p["text"] for q in _QUOTE.findall(sentence)):
                found[p["paragraph_id"]] = _link(p, sentence.strip())
    return next(iter(found.values())) if len(found) == 1 else {}


_REPRINT = re.compile(r"^[\W_]*이자료는.{1,60}의보도자료를전재하여제공함을알려드립니다[\W_]*$")


def usable_body(body):
    return _REPRINT.sub("", "".join((body or "").split()))


@lru_cache(maxsize=1)
def _index(records):
    """Index the shared collection once. Use content keys so updates invalidate it."""
    titles, bodies, pairs, causal = [], [], {}, set()
    for i, (title, body, url) in enumerate(records):
        title = "".join(title.split())
        text = usable_body(body)
        titles.append(title)
        bodies.append(text)
        if url in DIRECT_REVIEWS or url in {TAX, POINTS_PLAN, POINTS_MOU, REVIEW_MEETINGS} or ("지시" in body and _CAUSE.search(body)):
            causal.add(i)
        # Only headlines can nominate a related document. Causal documents
        # bypass this shortlist and still receive the independent source check.
        for pair in {title[j:j + 2] for j in range(len(title) - 1)}:
            pairs.setdefault(pair, set()).add(i)
    return titles, bodies, pairs, causal


def _originals(task, paragraphs):
    if "directives" not in task:
        return paragraphs if task["policy_id"] == POINTS else []
    refs = {d["paragraph_id"]: d for d in task["directives"] if d.get("paragraph_id")
            and d.get("status") != "candidate"}
    if not refs:
        return []
    out = []
    for p in (paragraphs.values() if isinstance(paragraphs, dict) else paragraphs):
        d = refs.get(p.get("paragraph_id"))
        if (d and _source(p) and d.get("date") == p["speech_date"]
                and all(d.get(k) == p[k] for k in ("text", "url", "doc_id", "speaker"))):
            out.append(p)
    return out


# A paragraph's tags can describe another agenda item or just the institution
# that was speaking. Only the subject of this particular task is relevant here.
_RELATED_NOISE = _GENERIC | set("""
    부처 부처별 범부처 기관 관계기관 관계당국 지방정부 지자체 국무총리 대통령실 범정부 합동 공동
    대한 관련한 등에 위한 따라 통한 관련해 함께 적극 신속 조속 철저 체계 사례 발언 언급 업무
    조사 보고 심의 검토 결과 조정 보완 필요성 현장 실태 과정 내용 상황 방지 향후 현황 계획 활동
    시행령 제도화 조치 대안 기준 범위 정비 발굴 협의 추진방안 종합계획 개정 정책수단 시스템
    안전 행정 고용 교육 복지 보건 노동 문화 체육 관광 환경 기후 국방 외교 경제 산업 지역 경찰 검찰
    범죄 수사 사건 대응 범죄자 재난 수출 통상 금융 의료 주택 일자리 디지털 예산안 국민생활
    일벌백계 데이터 재정 서비스 투자 개발 인력 확보 확충 전담 대상 공정성 경제성장
    업무보고 유가족 애로사항 영업 홍보 행사 대국민 실종자 전수조사 합동조사 설명회 보완책 추진전략
    총동원 대응체계 최소화 정례 브리핑 피해자 가능성 정상화 사각지대 피해 위기 업체 기업 협력
    중소기업 안전조치 사업장 지시사항 정부부처 전면 국민이 체감하는 자료 공공 처리 별도
    추가 재점검 회복 활용 해결 기존 설립 보호 판단 신속한 등급 의견 확정 정례브리핑
    피해지역 대책반 사유 기간 임시 소관 준비 도입 구축 조성 중심 협력해
    실효성 특별 적정 행정력 특례 문제 국민적 주민 절차 장관 간부 관계자 개선책 반복되는 정보
    수도권 취약계층 공공기관 정보통신 과학기술 에너지 인공지능 플랫폼 AI LH SNS
""".split())
_ORGANIZATION = re.compile(r"(?:위원회|특별수사본부|수사본부|정부부처|[가-힣]+(?:부처|장관|청장|처장|본부장))$")
_PROMOTION = re.compile(r"홍보대사|공모전|시상식|우수사례|우수공무원|기념행사|경진대회")


def _related_terms(task):
    title = task.get("title") or ""
    scope = "".join(title.split())
    words = set()
    for token in re.findall(r"[가-힣A-Za-z0-9]{2,}", title):
        word = re.sub(r"(?:에서는|에서|까지|으로|에게|은|는|을|를|의|와|과|에)$", "", token)
        words.add(word)
    for kw in task.get("keywords", []):
        if isinstance(kw, str):
            word = "".join(kw.split())
            if not title or word in scope:
                words.add(word)
    agencies = {"".join(name.split()) for name in task.get("ministries", [])}
    return {t for t in words - _RELATED_NOISE - agencies if len(t) >= 2
            and not re.fullmatch(r"\d+(?:년|월|일|차|개|호|대|기)?", t) and not _ORGANIZATION.search(t)}


def _related_match(title_terms, body_terms, task_title, terms):
    # No body-only match across unrelated sections of a ministry round-up.
    # Do not count a substring and its parent (주택/공적주택) as two subjects.
    if not title_terms:
        return False
    independent = {t for t in title_terms if not any(t != other and t in other for other in title_terms)}
    if not task_title:
        return any(len(t) >= 4 for t in independent)
    # Two independent names in the headline (e.g. 카드포인트, 지역사랑상품권).
    if sum(len(t) >= 4 for t in independent) >= 2:
        return True
    compact = "".join(task_title.split())
    subject = min(terms, key=lambda word: (compact.find(word), -len(word)))
    if subject not in title_terms:
        return False
    if len(independent) >= 2 and any(len(t) >= 3 for t in independent):
        return True
    # A distinctive name can stand alone if the article discusses it and
    # the task is not distinguishing two similarly named programs.
    return (len(subject) >= 4 and subject in body_terms and
            not any(len(t) >= 4 and t not in subject for t in terms))


def _matches(docs, task, paragraphs, as_of, limit):
    if task.get("task_status", "confirmed") != "confirmed" or not docs:
        return []
    titles, bodies, pairs, causal = _index(tuple(
        (d.get("title") or "", d.get("full_text") or "", d.get("url")) for d in docs))
    terms = _related_terms(task)
    candidates = set(causal)
    for kw in terms:
        candidates.update(pairs.get(kw[:2], ()))
    if isinstance(paragraphs, dict):
        paragraphs = paragraphs.values()
    if iter(paragraphs) is paragraphs:
        paragraphs = list(paragraphs)
    originals = _originals(task, paragraphs)
    first = _date(task.get("first_directive_date")) or min(
        (day for d in task.get("directives", []) if d.get("status") != "candidate"
         and (day := _date(d.get("directive_date") or d.get("date")))), default="")
    stamps = [(key, directive_hash(d)) for key in [task["policy_id"], *task.get("aliases", [])]
              for d in task.get("directives", [])]
    scored = {}
    for i in candidates:
        doc = docs[i]
        url = doc.get("url")
        published = _date(doc.get("published_date"))
        if not published or published > as_of or not bodies[i]:
            continue
        link = {}
        if i in causal:
            if url in DIRECT_REVIEWS:
                link = _checked_response(task, doc, originals)
            elif url == REVIEW_MEETINGS:
                link = _meeting_link(doc, originals, paragraphs)
            elif url in {TAX, POINTS_PLAN, POINTS_MOU}:
                link = reviewed_link(task["policy_id"], doc, originals)
            elif originals and "directives" in task and _official(url):
                link = _explicit_link(doc, originals)
        if not link and (not first or published < first or _PROMOTION.search(titles[i])):
            continue
        if not link and any((key, stamp, url) in UNRELATED for key, stamp in stamps):
            continue
        ministry = "".join((doc.get("ministry") or "").split())
        title_terms = {t for t in terms if t != ministry and t in titles[i]}
        body_terms = {t for t in terms if t != ministry and t in bodies[i]}
        # A privacy conference or data portability rule cannot establish a sanctions proposal.
        if (not link and "제재" in (task.get("title") or "")
                and not re.search("제재|과징금|과태료|처벌|처분|벌칙|벌금|형량", titles[i] + bodies[i])):
            continue
        if not link and not _related_match(title_terms, body_terms, task.get("title"), terms):
            continue
        if not _official(url):
            continue
        verified = bool(link.get("evidence"))
        rank = (verified, bool(link), len(title_terms) * 3 + len(body_terms), published, url)
        if url not in scored or scored[url][0] < rank:
            scored[url] = (rank, doc, link)
    out = []
    related = 0
    for rank, doc, link in sorted(scored.values(), key=lambda row: row[0], reverse=True):
        # An explicit limit is only for callers asking for a smaller preview.
        # In the public record never displace an older verified action.
        if limit is not None and len(out) >= limit:
            break
        if not rank[0]:
            if related >= 4:
                break
            related += 1
        summary = doc.get("summary") or ""
        out.append({
            **{k: doc.get(k, "") for k in ("doc_id", "title", "ministry", "published_date", "url")},
            "summary": summary[:280] + ("…" if len(summary) > 280 else ""),
            "explicit_citation": rank[0],
            "match_status": "직접 연결 확인 · 지시와 후속 조치 대조" if rank[0] else "관련 자료 · 직접 연결 미확인",
            **link,
        })
    return sorted(out, key=lambda r: (r["published_date"], r["url"]), reverse=True)


def find_matching_followups(followup_docs, policy, paragraphs, limit=None):
    return _matches(followup_docs, policy, paragraphs, "9999-12-31", limit)


def _event(doc, stage, detail, evidence, scope, link=None, completed=False, when=None):
    event = {"date": when or doc["published_date"], "stage": stage, "detail": detail,
             "url": doc["url"], "evidence": evidence, "scope": scope,
             "completed": bool(link and completed), "explicit_citation": bool(link)}
    if link:
        event.update(speech_paragraph_id=link["speech_paragraph_id"], speech_url=link["speech_url"])
    return event


def _housing_events(articles, docs, as_of):
    # The site description is official background, deliberately absent from the
    # speech-only paragraph index. Never quote it as a presidential directive.
    if docs is None:
        path = Path(__file__).resolve().parents[1] / "data/raw/president_briefings.json"
        docs = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    sources = {d["url"]: d for d in docs if d.get("url") == SITE}
    sources.update({url: articles[url] for url in (PLAN, VISIT) if url in articles})
    checks = [
        (PLAN, "2026-09-21", "공급 목표 발표", "2030년까지 공적주택 연평균 24만 호 공급 목표",
         "전국 목표 · 공급 실적 미확인", ("2030년까지 공적주택을 연평균 24만호씩", "119만호를 공급")),
        (SITE, "2026-11-25", "발주 계획", "LH 건설형 공적주택 50만 호 발주 계획 초과 달성 당부",
         "전국 계획 · 발주·착공 실적 미확인", ("LH가 2030년까지 계획한 건설형 공적주택 50만 호 발주 계획을 초과 달성하도록 당부했습니다.",)),
        (SITE, "2026-11-25", "준공·입주 사례", "서울 은평구 응암동 72세대 신축 매입임대주택 준공 사례",
         "개별 단지 · 현장 확인일 기준, 입주 세대 수 미확인", ("은평구 응암동", "총 72세대 규모입니다.", "착공부터 준공까지 약 2년이 소요됐습니다.")),
        (VISIT, "2026-11-25", "현장 방문", "은평구 응암동 공적주택 현장 방문과 입주자 간담회",
         "개별 현장 · 전국 공급 실적과 별개", ("서울 은평구 응암동 공적주택 현장을 방문", "입주자", "간담회를 가졌다고")),
    ]
    events = []
    for url, when, stage, detail, scope, fragments in checks:
        doc = sources.get(url)
        if not doc or when > as_of or doc.get("published_date") != when or doc.get("speech_date", when) != when:
            continue
        evidence = next((s.strip() for s in (doc.get("full_text") or "").splitlines()
                         if all(f in s for f in fragments)), None)
        if evidence:
            events.append(_event(doc, stage, detail, evidence, scope))
    return events


def _points_events(doc, link):
    events = []
    if doc["url"] == POINTS_PLAN:
        report = "정부는 13일 국무총리 주재로 열린 제17회 국가정책조정회의에서 이 같은 내용의 '미사용 포인트 지역화폐 전환 추진방안'을 보고했다."
        if report in doc["full_text"]:
            events.append(_event(doc, "부처 검토", "관계기관이 미사용 포인트 활용 방안을 공동으로 마련",
                                 link["evidence"], "활용 방안 검토 결과 · 서비스 개통과 별개", link, completed=True))
            events.append(_event(doc, "정책 발표", "미사용 포인트 지역화폐 전환 추진방안 보고",
                                 report, "카드포인트 전환 계획 · 시행 미확인", link))
    elif doc["url"] == POINTS_MOU:
        agreement = ("행정안전부와 금융위원회는 30일 금융결제원, 카드사, 지역사랑상품권 운영 대행사 등 관계 기관과 함께 "
                     "'카드포인트의 지역사랑상품권 전환 서비스 구축과 활성화를 위한 업무협약'을 체결했다고 밝혔다.")
        if agreement in doc["full_text"]:
            events.append(_event(doc, "업무협약", "카드포인트 지역사랑상품권 전환 서비스 구축 협약 체결",
                                 agreement, "서비스 도입 준비 · 개통 미확인", link))
    return events


# Require a reported action, not "시행할 계획", a bill title, or a forecast.
_STAGES = (
    ("부처 검토", r"(?:검토|논의|협의)(?:를)?\s*(?:완료|마쳤|끝냈|했|하였)", r"검토"),
    ("정책 발표", r"(?:방안|대책|계획|정책)(?:을|를)?\s*(?:발표|공개|확정)(?:했|하였|했다)", r"발표|공개"),
    ("입법·예산", r"(?:법률안|개정안|예산안|법안)(?:이|을|은)?\s*(?:국회\s*)?(?:본회의를?\s*)?(?:통과|의결|확정)(?:했|됐|하였|되었)|예산에\s*반영(?:했|됐)", r"법안\s*통과|예산\s*반영"),
    ("시행", r"(?:시행|개통|도입|지급)(?:(?:을)?\s*시작)?(?:했|됐|하였|되었)|시행에\s*옮겼", r"시행|개통|지급"),
    ("성과", r"\d[\d,.]*\s*(?:%|건|명|가구|개소|호)\s*(?:를|이|가|씩)?\s*(?:달성|감소|증가|완료)(?:했|됐|하였|되었)", r"목표\s*달성"),
)


def _event_subjects(text):
    # Generic nouns with a particle (e.g. 대책을) cannot establish which program acted.
    terms = set()
    for token in re.findall(r"[가-힣A-Za-z0-9]{3,}", text):
        term = re.sub(r"(?:에서는|에서|까지|으로|에게|은|는|이|가|을|를|의|와|과|에)$", "", token)
        if len(term) < 3 or term in _GENERIC or term in {"조속히", "신속히", "적극적", "조속", "이번에", "관련해"}:
            continue
        if re.match(r"\d+(?:년|월|일)?$|(?:검토|논의|시행|발표|지급|개통|도입|확정|추진|마련|실시|시작)", term):
            continue
        terms.add(term)
    return terms


def _dated_events(doc, link):
    published = _date(doc.get("published_date"))
    quotes = [q for q in _QUOTE.findall(link["evidence"]) if q in link["speech_excerpt"]]
    if not published or len(quotes) != 1:
        return []
    quote = quotes[0]
    subjects = _event_subjects(quote)
    events = []
    for line in _SPLIT.split(doc["full_text"]):
        line = line.strip()
        if not line or len(line) > 400 or re.search(r"지시|예정|계획이다|예상|전망|목표로|않았|아니|못했|미확인", line):
            continue
        days = _DAY.findall(line)
        if len(days) > 1:
            continue
        if days:
            y, previous, m, d = days[0]
            year = int(y or published[:4]) - int(bool(previous))
            when = _date(f"{year:04d}-{int(m):02d}-{int(d):02d}")
        # 이날 can refer to an earlier date in the release, not its publication date.
        elif "오늘" in line and not re.search(r"\d+\s*(?:년|월|일)|지난|이날", line):
            when = published
        else:
            continue
        if not when or when > published:
            continue
        # Avoid attaching unrelated dated items elsewhere in a multi-topic release.
        if not subjects.intersection(_event_subjects(line)):
            continue
        for stage, action, requested in _STAGES:
            if not re.search(action, line):
                continue
            done = bool(re.search(requested, quote)) and not re.search(r"검토|협의", quote)
            if stage == "부처 검토":
                done = "검토" in quote and bool(re.search(r"검토(?:를)?\s*(완료|마쳤|끝냈)", line))
            events.append(_event(doc, stage, line, line, "공식 문서에 명시된 조치", link, done, when))
    return events


def match_followups(task, followup_docs, paragraphs, as_of, docs=None):
    """Build independently dated, auditable events. Only linked actions can complete a directive."""
    if not _date(as_of):
        raise ValueError("as_of must be an ISO date")
    if task.get("task_status", "confirmed") != "confirmed":
        return {"documents": [], "events": [], "checked_at": as_of}
    matched = _matches(followup_docs, task, paragraphs, as_of, None)
    urls = {r["url"] for r in matched if r["explicit_citation"]}
    housing = task["policy_id"] == HOUSING
    articles = {d["url"]: d for d in followup_docs if d.get("url") in urls | {PLAN, VISIT}} if housing or urls else {}
    events = _housing_events(articles, docs, as_of) if housing else []
    recorded = set()
    for link in sorted(matched, key=lambda d: d["published_date"]):
        if not link["explicit_citation"]:
            continue
        doc = articles[link["url"]]
        if doc["url"] in DIRECT_REVIEWS:
            row = DIRECT_REVIEWS[doc["url"]]
            key = (row["date"], row["stage"], row["detail"])
            if key not in recorded:
                events.append(_event(doc, row["stage"], row["detail"], row["evidence_context"],
                                     row["scope"], link, completed=row["completed"], when=row["date"]))
                recorded.add(key)
        elif doc["url"] in (POINTS_PLAN, POINTS_MOU):
            events.extend(_points_events(doc, link))
        elif doc["url"] == REVIEW_MEETINGS:
            for when, detail in (("2026-10-15", "하준경 정책실장 주재 청와대 회의"),
                                 ("2026-10-19", "한성숙 국무총리 주재 관계부처 회의")):
                events.append(_event(doc, "부처 검토", detail, link["evidence"],
                                     "강력범죄 대책 논의 · 대책 수립·시행 여부 미확인", link, when=when))
        else:
            speech = next(d for d in task["directives"] if d["paragraph_id"] == link["speech_paragraph_id"])
            events.extend(e for e in _dated_events(doc, link) if e["date"] >= speech["date"])
    events.sort(key=lambda e: e["date"])
    return {"documents": matched, "events": events, "checked_at": as_of}
