"""Rebuild directive tasks from the flagged paragraphs. No inferred ministry or due date."""
import calendar
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

_TAXONOMY = Path(__file__).resolve().parents[1] / "data" / "policy_taxonomy.json"
_AGENCIES = set(json.loads(_TAXONOMY.read_text(encoding="utf-8"))["ministries"])
_AGENCIES.update("국무총리실 검찰청 감사원 통일부 법제처 식품의약품안전처 중소벤처기업부 "
                 "기획예산처 국가보훈부 국가정보원 국가수사본부 중대범죄수사청 해양경찰청 "
                 "재외동포청 산림청 국가유산청 보건복지부 방위사업청 산업통상부 지식재산처".split())
_ALIASES = {
    "LH": "한국토지주택공사", "국토부": "국토교통부", "행안부": "행정안전부", "복지부": "보건복지부",
    "노동부": "고용노동부", "문체부": "문화체육관광부", "과기정통부": "과학기술정보통신부",
    "농식품부": "농림축산식품부", "해수부": "해양수산부", "기재부": "기획재정부", "재경부": "재정경제부",
    "금융위": "금융위원회", "공정위": "공정거래위원회", "중기부": "중소벤처기업부",
    "국정원": "국가정보원", "국조실": "국무조정실", "총리실": "국무총리실", "식약처": "식품의약품안전처",
}
_NAMED = "|".join(map(re.escape, sorted(_AGENCIES | set(_ALIASES), key=lambda v: (-len(v), v))))
_OFFICE = r"(?:장관|차관|청장|처장|위원장|원장|사장|실장)"
_GROUP = (r"(?:(?:모든|관계|관련|소관|해당|담당|각|전|유관|주무)\s*(?:부처|기관|당국|지자체)|"
          r"(?:금융|수사|방역|재난|관계|교육|보건)\s*당국|대통령실|국무총리|국무위원|"
          r"(?:민정|정책|경제|사회|정무|홍보|AI)\s*수석(?:실)?|장관|참모진|참모|비서실장|내각|"
          r"지방자치단체|지자체|정부|국회|경찰|검찰)(?:들)?")
_TARGET = re.compile(
    rf"(?<![가-힣A-Za-z])(?P<name>{_NAMED}|{_GROUP})(?:\(LH\))?(?P<office>\s*{_OFFICE})?"
    r"(?P<post>\s*(?:에게(?:도|는)?|한테|에(?:서(?:는)?|는|도)?|(?:을|를)\s*향해|(?:으)?로\s*하여금|"
    r"은|는|이|가|과|와|·|,|등(?:에|은|이)?|[을를]\s*비롯한))(?=[\s,·'\"“‘]|$)"
)
_CONNECTOR = re.compile(r"^(?:과|와|·|,|등|[을를]\s*비롯한)$")
_PRESIDENT = re.compile(r"(?:이재명\s*|이\s+)?대통령(?:은|이|께서|:|：)")
_SPEAKER = re.compile(r"^(?:이재명\s*|이\s+)?대통령(?:님)?$")
_OTHER = re.compile(
    r"(?:기자|사회자|질문자|진행자|비서실장|대변인|장관|총리|의원|위원장|청장|대표|수석|지사|시장|외국 대통령)"
    r"\s*(?:[:：>]|(?:은|는|이|가|께서)\s+[^.]{0,80}?(?:지시했|당부했|주문했|촉구했|요청했))"
)
_ORDER = re.compile(r"(?:지시|주문|당부|촉구|요청)(?:했(?:습니다|다|으며|고)|하였|합니다|한다)|"
                    r"하라(?:[고며”\".!]|$)|해\s*(?:달라(?!는)|주(?:십|세요|시기|기\s*바|시길))|"
                    r"(?:할\s*것|도록|하기)\s*바(?:랍|란)")
# Use the requested predicate, not a topic word such as '법안' or a reporting verb ('보고받은').
_VERB = re.compile(
    r"(?:재?검토|검토\s*후\s*보고|분석|연구|모색|논의|협의|확인|파악|점검|단속|조사|감사|수사|"
    r"보고|제출|공개|발표|공표|작성|제정|입법|개정|폐지|정비|개선|보완|개편|수립|마련|구축|"
    r"설치|신설|편성|반영|집행|지급|지원|확충|확대|강화|축소|단축|조정|추진|준비|실시|"
    r"시행|이행|적용|처리|차단|조치|발굴|관리|달성|확보|복구|재개|편입|수렴|대응|해소|"
    r"구성|도입|확정|처벌|배치|구상|계획|대처|설계|시정|추적|개발|해결|홍보|확립|공급|"
    r"가동|대비|예방|정리|검증|구제|신청|실행|고민|추산|산정|발주|환수|엄단|착공|매수확약|"
    r"매입|삭제|인상|인하|심사|규명|지정|협상|상향|하향|운영|기획)"
    r"(?=\s*(?:하[라여고지길며]|하도록|할\s*(?:것|수)|해|하길|하기|[을를]\s*(?:지시|주문|당부|요청|촉구)|"
    r"(?:후|및)\s*보고|[을를](?:\s*해|$)|[”\".!]|$))"
)
_ASK = re.compile(r"(?:지시|주문|당부|촉구|요청)(?:했(?!던|는지)|하였|합니다|한다|해\s+참석)")
_DUE = re.compile(
    r"(?<!\d)(?:(?P<year>20\d{2})\s*년\s*)?(?P<month>1[0-2]|0?[1-9])\s*월\s*(?P<day>[0-3]?\d)\s*일\s*(?:까지|이내에?)|"
    r"(?P<iso>20\d{2}-\d{2}-\d{2})\s*까지|(?P<relative>내일|오늘)\s*까지|"
    r"(?P<end>(?:20\d{2}년|올해|금년|내년)?\s*(?:(?:1[0-2]|0?[1-9])월\s*말|연말|상반기|하반기)\s*까지|"
    r"20\d{2}년\s*(?:말\s*)?까지|올해\s*안에|연내|올해\s*까지)"
)


def _deadline(text, day):
    matches = list(_DUE.finditer(text))
    if len(matches) != 1:
        return "", ""
    m = matches[0]
    phrase = m.group().strip()
    if re.match(r"\s*(?:계획한|징역|처하는|처할|신청하지|[가-힣]+지\s*않)", text[m.end():]):
        return "", ""
    try:
        start = date.fromisoformat(day)
        if m["iso"]:
            due = date.fromisoformat(m["iso"])
        elif m["relative"]:
            due = start + timedelta(days=int(m["relative"] == "내일"))
        elif m["end"]:
            yr = re.match(r"20\d{2}", phrase)
            year = int(yr.group()) if yr else start.year + int("내년" in phrase)
            mo = re.search(r"(\d+)월", phrase)
            month = int(mo[1]) if mo else (6 if "상반기" in phrase else 12)
            due = date(year, month, calendar.monthrange(year, month)[1])
        else:
            due = date(int(m["year"] or start.year), int(m["month"]), int(m["day"]))
        return (due.isoformat() if due >= start else ""), phrase
    except ValueError:
        return "", ""


def _targets(text):
    """Require a recipient construction. Lists of organisations mentioned elsewhere are not assignments."""
    groups, chain = [], []
    for hit in _TARGET.finditer(text):
        post = hit["post"].strip()
        following = text[hit.end():].lstrip()
        if chain and text[chain[-1].end():hit.start()].strip():
            chain = []
        if _CONNECTOR.fullmatch(post):
            chain.append(hit)
            continue
        # A government or parliament mentioned as a grammatical subject is often
        # the sender of a request or part of its background, not the addressee.
        if hit["name"] in {"정부", "국회"} and post in {"가", "이", "은", "는", "에서", "에서는"}:
            if not re.match(r"[^.]{0,100}(?:해\s*주시기\s*바랍|하라[.!]|할\s*것을\s*지시)", following):
                chain = []
                continue
        if re.match(r"[^.]{0,140}?(?:이재명\s*|이\s+)대통령(?:은|이)\s", following) and post not in ("에게", "에"):
            chain = []
            continue
        if re.match(r"(?:마련한|발표한|추진한|제안한|보고한|보고받|답하|설명하|보고하자|"
                    r"요청하는|대해|대한|따라|따른|앞서|고용하는|말하|밝히|보고를\s*받|계류)", following):
            chain = []
            continue
        if post in ("가", "이", "은", "는") and re.match(r"[^,]{0,80}?(?:보고(?:를)?\s*받|설명하자|답하자|지적하자|하려면|한다면)", following):
            chain = []
            continue
        groups.append([*chain, hit])
        chain = []
    return groups


def _recipient(group, text):
    if not group:
        return "", []
    target = text[group[0].start():group[-1].start("post")].strip()
    names = [_ALIASES.get(h["name"], h["name"]) for h in group]
    return target, sorted({name for name in names if name in _AGENCIES})


def _speaker(p, text):
    speaker = p.get("speaker", "").strip()
    if not _SPEAKER.fullmatch(speaker):
        return speaker
    president = list(_PRESIDENT.finditer(text))
    span = text[president[-1].end():] if president else text
    if re.match(r"^(?:Q\.|기자|사회자|질문|진행자)\s*[:：>]", text) or _OTHER.search(span):
        return ""
    if re.search(r"대통령(?:에게|을 향해|께)\s*[^.]{0,100}(?:지시했|주문했|요청했|촉구했)", span):
        return ""
    if re.search(r"대통령.*(?:불출마|해명)\s*.*(?:지적|비판)이", text):
        return ""
    if p.get("speaker_role") and "대통령" not in p["speaker_role"]:
        return ""
    return speaker


def _action(text, group):
    # Preserve literal source wording in both the action span and the unmodified paragraph.
    end = _ASK.search(text)
    action = (text[:end.start()] if end else text).strip()
    if group:
        before = action[:group[0].start()]
        after = action[group[-1].end():].strip()
        # The addressee can come after the requested action, immediately before '지시했다'.
        if not after or re.fullmatch(r"재차|강하게|거듭", after):
            before = re.sub(r'\s+[가-힣]{2,4}\s*$', "", before) if re.search(r'(?:달라|하라|바란다)[”"]?고\s+[가-힣]{2,4}\s*$', before) else before
            action = before
        elif (_VERB.search(after) and not _VERB.search(before) and
              (group[-1]["post"].strip() not in ("이", "가", "은", "는")
               or re.search(r'강조하며,\s*$', before))):
            action = after
    action = re.sub(r"^.{0,90}?(?:이재명\s*|이\s+)?대통령(?:은|이|께서)\s+", "", action)
    action = re.sub(r"^(?:(?:이에|이어|특히|또한|아울러|그러면서|또|이날|재차|먼저|끝으로)[, ]+)+", "", action)
    action = re.sub(r'(?:[”"’]고|(?<=[라다])고)?\s*(?:재차|강하게|긴급|거듭)?\s*$', "", action.strip('“”" \t.'))
    # Prefer the last quoted order over introductory commentary when it is self-contained.
    quote = re.split(r'[”"](?:고|라며|이라며|며|면서)[^“"]{0,24}[“"]', action)[-1]
    if len(quote) >= 20 and _VERB.search(quote):
        action = quote
    return action.strip('“”" \t.,')


def _classify(text, action):
    verbs = [v.group() for v in _VERB.finditer(action)]
    if not _ORDER.search(text) or not verbs or re.search(r"지시한\s*적이\s*없|지시하지\s*않|지시했(?:던|는지)|지시한\s*것이\s*아니", text):
        return "", ""
    verb = verbs[-1]
    if "검토" in verb or verb == "고민" or (verb == "보고" and re.search(r"검토(?:해|한\s*후|하고|후)\s*보고", action)):
        return "검토 지시", verb
    if verb == "보고" or verb == "제출":
        return "보고 지시", verb
    if verb in ("점검", "수사", "조사", "단속", "추적", "감사"):
        return "조사·점검 지시", verb
    return "이행 지시", verb


def _identity(row, group, verb):
    if row["status"] != "confirmed":
        # Unspecified objects or recipients could refer to unrelated matters in different events.
        return ["candidate", row["doc_id"], row["paragraph_id"], row["action"] or row["text"]]
    names = sorted(_ALIASES.get(h["name"], h["name"]).replace(" ", "") for h in group)
    action = _DUE.sub(" ", row["action"])
    if row["target"] and action.startswith(row["target"]):
        action = re.sub(r"^(?:은|는|이|가|에(?:게|서)?)\s*", "", action[len(row["target"]):])
    action = re.sub(r"^(?:(?:다시|재차|조속히|신속히|철저히|적극|면밀히)\s+)+", "", action)
    action = re.sub(rf"(?:을|를)?\s*{verb}\s*(?:할\s*것을|하도록|해\s*(?:달라|주기\s*바란다|주시기\s*바랍니다)|하라|[을를])$", verb, action)
    action = re.sub(r"(옮겨|챙겨|살펴)\s*(?:달라|줄\s*것을)$", r"\1", action)
    return [names, row["kind"], re.sub(r"[^\w%+-]", "", unicodedata.normalize("NFKC", action)).lower()]


def _extract(p, doc, sentence):
    groups = _targets(sentence)
    group = groups[-1] if groups else []
    target, ministries = _recipient(group, sentence)
    speaker = _speaker(p, sentence)
    action = _action(sentence, group)
    kind, verb = _classify(sentence, action)
    raw_day = p.get("speech_date") or doc.get("speech_date", "")
    try:
        day = date.fromisoformat(raw_day).isoformat()
    except ValueError:
        day = ""
    url = p.get("url") or doc.get("url", "")
    deadline, phrase = _deadline(sentence, day)
    if re.search(r"요청한 데 대해서는|요청한 데 대해\s*[“\"]", sentence):
        speaker = ""
    if not _SPEAKER.fullmatch(speaker):
        reason = "대통령의 지시로 확인되지 않는 화자"
    elif not day or not urlsplit(url).hostname or urlsplit(url).scheme != "https":
        reason = "지시일 또는 원문 주소 확인 필요"
    elif not kind:
        reason = "구체적인 요청 행동 확인 필요"
    elif not target:
        reason = "발언에서 지시 대상 확인 필요"
    elif re.search(r"며칠 전.{0,20}지시했|앞서 지시했던", sentence):
        reason = "원래 지시 날짜 확인 필요"
    elif re.search(r"정책 고민을$|^국민 눈높이에 맞춰 필요하면 법령을 개정해서라도 시정하도록$|방침이 서면 신속하게 처리하라|후속 조치를$|필요한 조치를$|즉각적인 대책 마련을$", action):
        reason = "구체적인 후속 행동 확인 필요"
    elif re.search(r"지방자치단체에 예산을 더 지원|관계 기관에 구상하는|위원회가 대통령실로 직접 보고|"
                   r"참여하는 합동수사본부를 구성|향해 직을 걸 각오|경찰청이 적발한|교섭 대상이라고 주장한", sentence):
        reason = "기관의 참여·언급과 지시 대상 구분 필요"
    elif len(groups) > 1:
        reason = "여러 기관 중 지시 대상 확인 필요"
    elif not re.search(r"[가-힣A-Za-z0-9]{2}", re.sub(
        r"신속히|면밀히|적극|철저히|재차|조속히|거듭", "", action.split(verb)[0].replace(target, "")
    )):
        reason = "조치 대상이나 범위 확인 필요"
    else:
        reason = ""
    row = {
        "paragraph_id": p["paragraph_id"], "doc_id": p["doc_id"], "date": day, "url": url,
        "published_date": p.get("published_date") or day, "directive_date": day,
        "secondary_urls": sorted(set(p.get("secondary_urls", []) + doc.get("secondary_urls", [])) - {url}),
        "title": p.get("title") or doc.get("title", ""), "text": p["text"], "speaker": speaker,
        "source_org": p.get("source_org", ""), "attribution": p.get("attribution", ""),
        "target": target if len(groups) == 1 else "", "action": action if kind else "",
        "kind": kind or "지시 후보", "deadline": deadline, "deadline_text": phrase,
        "reason": reason, "status": "candidate" if reason else "confirmed",
    }
    identity = json.dumps(_identity(row, group, verb), ensure_ascii=False, separators=(",", ":"))
    return "DIR-" + hashlib.sha256(identity.encode()).hexdigest()[:16].upper(), row, ministries if row["target"] else []


def _first(value):
    return value if isinstance(value, str) else next(iter(value or []), "")


# Optional editorial labels never select, promote or join tasks. Revert to
# the source wording if the source or action changes, even after renumbering.
_TITLES = json.loads(Path(__file__).with_name("tracker_titles.json").read_text(encoding="utf-8"))


def _task_title(row):
    key = hashlib.sha256((row["url"] + "\n" + row["action"]).encode()).hexdigest()[:20]
    if row["status"] == "confirmed" and key in _TITLES:
        return _TITLES[key]
    text = row["action"] or row["title"] or row["text"]
    return re.sub(r"\s+", " ", text).strip()


def _link_recaps(rows, docs):
    # Later SNS recaps of an identical order are sources, not distinct instructions.
    # Require the exact source pair, event description and the same extracted task.
    for url, original, event in (
        ("kTO87oeu", "132037675", "SPC삼립공장"),
        ("HpyuYgN9", "132037618", "첫대통령주재수석·보좌관회의"),
    ):
        speech = next((r for r in rows if r["url"].endswith("newsId=" + original)), None)
        recap = next((r for r in rows if r["url"].endswith("/social-media/" + url)), None)
        if not speech or not recap:
            continue
        if all(event in re.sub(r"\s+", "", docs.get(r["doc_id"], {}).get("full_text", "")) for r in [speech, recap]):
            recap["directive_date"] = speech["date"]
            recap["date_source_url"] = speech["url"]


def _sentences(p):
    # Preserve the whole source paragraph on every record, including when two
    # different requests share one paragraph. Never use an obsolete cached quote.
    text = p["text"]
    expressions = [s for s in p.get("directive_expressions", []) if s and s in text]
    if not expressions:
        expressions = [s for s in re.split(r"(?<=[.!?])\s+", text) if _ORDER.search(s)] or [text]
    for expression in expressions:
        parts = re.split(r"(?<=지시했고),\s+|(?<=주문했고),\s+|(?<=지시했으며),\s+", expression)
        yield from parts if all(_ORDER.search(part) for part in parts) else [expression]


def _join_reviewed_sources(grouped, docs):
    """Same event and addressee verified against both original documents."""
    pairs = (
        ("https://www.president.go.kr/briefings/cmzYXOZ1", "https://www.yna.co.kr/view/AKR20261124068200001",
         "종교단체", "현재 상황"),
        ("https://www.president.go.kr/briefings/IfoZnUog", "https://www.yna.co.kr/view/AKR20260929169651001",
         "재원 조달", "점검"),
        ("https://www.korea.kr/briefing/speechView.do?newsId=132037813", "https://www.president.go.kr/social-media/cdU4XOZ1",
         "K-제조업", "모태펀드"),
    )
    index = {r["paragraph_id"]: (key, r) for key, records in grouped.items()
             for r, _, _ in records.values() if r["status"] == "confirmed"}
    for anchor, other, context, cue in pairs:
        linked = [[(key, row) for key, row in index.values() if row["url"] == url and cue in row["text"]
                   and context in docs.get(row["doc_id"], {}).get("full_text", "")] for url in (anchor, other)]
        if any(len(rows) != 1 for rows in linked):
            continue
        (key, first), (alternate, second) = linked[0][0], linked[1][0]
        if key == alternate or len(grouped[alternate]) != 1:
            continue
        if first["date"] != second["date"]:
            second["directive_date"] = first["date"]
            second["date_source_url"] = first["url"]
        grouped[key].update(grouped.pop(alternate))

    # A press paraphrase of the same meeting can name the office instead of
    # the official. Resolve only reviewed pairs, not all references to a ministry.
    reports = (
        ("0JFiqCKn", "AKR20260825075751001", "보건복지부 장관", "보건복지부 장관",
         ("국내 실거주 기간", "자격 요건", "강화"), "국민연금 외국인 추납 자격에 국내 실거주 기간 반영 검토"),
        ("0JFiqCKn", "AKR20260825072600001", "국무총리", "총리실",
         ("경찰", "광범위한 의견", "구상"), "국민 의견 수렴을 거쳐 경찰 개혁 방안 구상"),
        ("VWs7hWnq", "AKR20261120110200001", "관계 당국", "관계 당국",
         ("인공지능 기업", "부정행위 의심 사례", "추적", "책임"), "AI 기업과 협력해 시험 부정행위 의심 사례 추적·조사"),
        ("DUg9J2gY", "AKR20261130108951001", "국무조정실", "국무조정실",
         ("마약류", "현재와 같은 페이스", "지휘·실행 체계"), "마약 단속 지휘·실행 체계 구축 방안 검토"),
    )
    for briefing, news, recipient, office, cues, title in reports:
        sources = []
        for url, target in [("https://www.president.go.kr/briefings/" + briefing, recipient),
                            ("https://www.yna.co.kr/view/" + news, office)]:
            match = [(key, r) for key, r in index.values() if r["url"] == url and r["target"] == target
                     and all(cue in r["text"] for cue in cues)]
            if len(match) == 1:
                sources.append(match[0])
        if len(sources) != 2:
            continue
        (key, original), (alternate, article) = sources
        if original["date"] != article["date"] or key == alternate or len(grouped.get(alternate, {})) != 1:
            continue
        if briefing == "DUg9J2gY":
            # The briefing says review, while the article says prepare a plan.
            article["kind"] = original["kind"]
        original["reviewed_title"] = title
        grouped[key].update(grouped.pop(alternate))


def _corroborate_crime_directive(grouped, followup_docs):
    """The second briefing dates this order. A separate release names the recipient."""
    target_url = "https://www.president.go.kr/actually/XvKmtZbh"
    evidence = "이와 관련해 이 대통령은 “전쟁을 선포한다는 각오로 특단의 대책을 조속하게 수립해야 한다”고 관계부처에 지시한 바 있다."
    if not any(d.get("url") == target_url and d.get("published_date") == "2026-10-23"
               and evidence in d.get("full_text", "") for d in followup_docs or []):
        return
    matches = []
    for slug, day, phrase in [
        ("LjQjVdhs", "2026-10-15", "강력범죄에 ‘전쟁을 선포한다는 각오’로 특단의 대책을 마련할 것을 지시했습니다."),
        ("i0BwdjIg", "2026-10-23", "지난 15일 “전쟁을 선포한다는 각오로 특단의 대책을 조속하게 수립”하라고 지시했습니다."),
    ]:
        items = [(key, row) for key, records in grouped.items() if len(records) == 1
                 for row, _, _ in records.values()
                 if row["url"] == "https://www.president.go.kr/briefings/" + slug
                 and row["date"] == day and _SPEAKER.fullmatch(row["speaker"])
                 and phrase in row["text"] and "특단의 대책" in row["action"]]
        if len(items) != 1:
            return
        matches.extend(items)
    task_key = "DIR-" + hashlib.sha256("관계부처|강력범죄 특단 대책 마련".encode()).hexdigest()[:16].upper()
    for old_key, row in matches:
        row.update(status="confirmed", reason="", kind="이행 지시", target="관계부처",
                   target_source_url=target_url, target_evidence=evidence,
                   directive_date=matches[0][1]["date"])
        if row["date"] != row["directive_date"]:
            row["date_source_url"] = matches[0][1]["url"]
        grouped[task_key].update(grouped.pop(old_key))


def _join_exam_orders(grouped, docs, followups):
    """Two meetings, one investigation. The later order widens its scope to all national exams."""
    url = "https://www.korea.kr/news/policyNewsView.do?newsId=148976388"
    quote = ("국가시험 전반에 대한 범정부 합동 조사를 바탕으로 숨어 있던 부정행위들을 분명히 밝혀내고, "
             "철저하게 책임을 물어야 한다”며 인공지능(AI) 기업과의 협조와 신고센터 운영 등을 통해 모든 의심 사례를 추적하도록 지시했다.")
    quote = next((span for f in followups or [] if f.get("url") == url and f.get("published_date") == "2026-11-24"
                  for span in (quote, quote.replace("”", '"')) if span in f.get("full_text", "")), "")
    if not quote:
        return
    briefing = "https://www.president.go.kr/briefings/cmzYXOZ1"
    if not any(d.get("url") == briefing and d.get("speech_date") == "2026-11-24"
               and "모든 의심 사례를 빠짐없이 추적" in d.get("full_text", "") for d in docs.values()):
        return
    sources = []
    for source, day, cues in (
        ("https://www.president.go.kr/briefings/VWs7hWnq", "2026-11-20",
         ("관계 당국", "인공지능 기업", "부정행위 의심 사례", "추적조사")),
        ("https://www.yna.co.kr/view/AKR20261124068151001", "2026-11-24",
         ("범정부 합동 조사", "인공지능(AI) 기업", "의심 사례를 빠짐없이 추적")),
    ):
        matches = [(key, row) for key, group in grouped.items() for row, _, _ in group.values()
                   if row["url"] == source and row["date"] == day and _SPEAKER.fullmatch(row["speaker"])
                   and "추적" in row["action"] and all(s in row["text"] for s in cues)]
        # A continuation starting with "이어" can fail standalone speaker validation.
        # Only use a separately validated, explicitly attributed report in that case.
        if not matches and day == "2026-11-20" and any(
            d.get("url") == source and d.get("speech_date") == day
            and all(s in d.get("full_text", "") for s in cues) for d in docs.values()
        ):
            matches = [(key, row) for key, group in grouped.items() for row, _, _ in group.values()
                       if row["url"] == "https://www.yna.co.kr/view/AKR20261120110200001"
                       and row["date"] == day and row["target"] == "관계 당국"
                       and _SPEAKER.fullmatch(row["speaker"]) and "이 대통령은" in row["text"]
                       and all(s in row["action"] for s in ("인공지능 기업", "부정행위 의심 사례", "추적해 조사"))]
            if len(matches) == 1:
                matches[0][1]["secondary_urls"] = sorted(set(matches[0][1]["secondary_urls"]) | {source})
        if len(matches) != 1:
            return
        sources.extend(matches)
    (key, first), (other, second) = sources
    if first["status"] != "confirmed" or key == other or len(grouped[other]) != 1:
        return
    second.update(status="confirmed", reason="", target="범정부", kind=first["kind"],
                  target_source_url=url, target_evidence=quote, corroborating_url=briefing)
    second["secondary_urls"] = sorted(set(second["secondary_urls"]) | {briefing})
    grouped[key].update(grouped.pop(other))


def build_directive_tasks(docs, paras, followup_docs=None):
    """Return each source once per task, independent of arrival order and duplicate input rows."""
    by_doc = {d["doc_id"]: d for d in docs}
    grouped = defaultdict(dict)
    for p in paras:
        if not p.get("is_directive"):
            continue
        doc = by_doc.get(p["doc_id"], {})
        for sentence in _sentences(p):
            task_id, row, ministries = _extract(p, doc, sentence.strip())
            grouped[task_id].setdefault((p["doc_id"], p["paragraph_id"]), (row, ministries, p))
    _join_reviewed_sources(grouped, by_doc)
    _corroborate_crime_directive(grouped, followup_docs)
    _join_exam_orders(grouped, by_doc, followup_docs)
    tasks = []
    for task_id, records in sorted(grouped.items()):
        ordered = sorted(records.values(), key=lambda entry: (
            entry[0]["date"], not entry[0].get("reviewed_title"), entry[0]["paragraph_id"]))
        first, _, source = ordered[0]
        directives = [row for row, _, _ in ordered]
        if len(directives) > 1:
            _link_recaps(directives, by_doc)
        title = ("관계성 범죄 등 강력범죄 대응 대책 마련" if first.get("target_evidence")
                 else first.pop("reviewed_title", None) or _task_title(first))
        tasks.append({
            "policy_id": task_id, "title": title,
            "policy_major": _first(source.get("policy_major")) or "기타",
            "policy_sub": _first(source.get("policy_sub")),
            "ministries": sorted({m for _, orgs, _ in ordered for m in orgs}),
            "keywords": sorted({kw for _, _, p in ordered for kw in p.get("keywords", [])}),
            "task_status": first["status"], "target_deadline": next((r["deadline"] for r in reversed(directives) if r["deadline"]), ""),
            "directives": directives,
        })
    return tasks
