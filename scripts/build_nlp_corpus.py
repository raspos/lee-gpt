#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT NLP Analysis, Policy Classification, Directive Extraction,
Policy Implementation Tracker & Search Index Builder.

Strict Compliance:
- Zero external Generative AI APIs (no OpenAI, Gemini, Claude, etc.)
- Uses Kiwi (kiwipiepy) Korean morphological analyzer + deterministic rule/BM25/TF-IDF engine
- Physically separates raw text corpus (data/raw/) from analyzed output (data/processed/ & public/data/)
- Strictly enforces inauguration date filter (>= 2025-06-04)
- Separates President's direct quotes/remarks from spokesperson narrative, minister reports, and reporter questions
- Links directives to follow-up ministry actions with explicit confidence status (verified official citation vs candidate match)
"""

import hashlib
import json
import math
import re
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from kiwipiepy import Kiwi
from x_text import current_x_posts, excluded_x_reason

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PROC_DIR = ROOT / "data" / "processed"
PUBLIC_DATA_DIR = ROOT / "public" / "data"
PROC_DIR.mkdir(parents=True, exist_ok=True)
PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)

INAUGURATION_DATE = "2025-06-04"
from raw_store import today_kst  # noqa: E402

# 실행일(KST) 기준. 정책 이행 추적의 수기 검증일은 별도 상수로 둔다
REFERENCE_TODAY = today_kst()
TRACKER_VERIFIED_DATE = "2026-11-29"


def load_taxonomy() -> Dict[str, Any]:
    return json.loads((ROOT / "data" / "policy_taxonomy.json").read_text(encoding="utf-8"))


STAFF_MEETING = re.compile(r"수석[\s·ㆍ‧・·-]*보좌관\s*회의|수보회의|대수보")
PRESIDENT = r"(?:이재명|이|李|李)\s*대통령"
PERSON_ROLE = r"(?:[가-힣]{1,4}\s*(?:대통령비서실장|비서실장|실장|국무총리|총리|부총리|장관|차관|위원장|대표|수석|청장|의원|대변인|부대변인|주석|대통령))"
SUBJECT = re.compile(rf"(?<![가-힣])({PRESIDENT}|{PERSON_ROLE}|대통령|장관|총리|국민의힘|더불어민주당|민주당|조국혁신당|개혁신당|진보당|여당|야당|(?:참석자|이용자|사용자|누리꾼|네티즌|기자|관계자|시민|주민|학생|참가자|당사자)들?)(?:은|는|께서|이|가|도)(?=[\s,])")
QUOTE = re.compile(r'[“"]([^”"]+)[”"]')


def policy_text(text: str) -> str:
    # Mask only the offending span; the same sentence can also discuss rent.
    return re.sub(r"전\s*세(?=\s*계(?!약)|대(?!출)|기(?!금))", "□□", text).replace("전셋값", "전세값")


def meeting_metadata(title: str, paragraphs: List[str], source: str) -> dict:
    meeting = "수석보좌관회의" if STAFF_MEETING.search(title) else "국무회의" if "국무회의" in title else ""
    author = ""
    chair = ""
    if source == "president_briefings":
        for line in reversed(paragraphs[-3:]):
            m = re.fullmatch(r"(?:청와대|대통령실)\s*([가-힣]+)\s+([가-힣]{2,4})", line.strip())
            if m:
                author = f"{m[2]} {m[1]}"
                break
        if not author:
            m = re.search(r"([가-힣]{2,4}\s+[가-힣]*(?:대변인|수석|실장))\s*(?:서면\s*)?브리핑$", title)
            author = m[1] if m else ""
    if meeting:
        for line in [title, *paragraphs[:2]]:
            m = re.search(rf"({PRESIDENT}|{PERSON_ROLE}|대통령)(?:\s+주재|(?:은|이|께서|는)\s+[^.!?]{{0,65}}?주재)", line)
            if m:
                chair = "이재명 대통령" if re.fullmatch(PRESIDENT, m[1]) else m[1]
                break
    return {"meeting_type": meeting, "chair": chair, "author": author, "source_type": source}


def reported_subject(text: str) -> str:
    # A name inside a quotation is not its speaker. Prefer explicit subjects.
    subjects = list(SUBJECT.finditer(QUOTE.sub(" ", text)))
    if not subjects:
        return ""
    name = subjects[0][1]
    if re.fullmatch(PRESIDENT, name) or name == "대통령" or re.fullmatch(r"(?:또한|특히|이날|이어|아울러|한편|그러면서|오늘|이에)\s+대통령", name):
        return "이재명 대통령"
    return name


def infer_speech_type(title: str, source_type: str, full_text: str) -> str:
    """Classify into the 10 required speech types in Section 3-2."""
    t = title or ""
    if source_type in ("official_x", "president_sns_board"):
        return "공식 SNS 메시지"
    if "취임사" in t or "시정연설" in t or "신년사" in t or "기념사" in t or "기조연설" in t or "특별연설" in t:
        return "취임사 및 주요 연설"
    if STAFF_MEETING.search(t):
        return "수석보좌관회의 모두발언" if "모두" in t else "수석보좌관회의 토론 및 지시"
    if "국무회의" in t:
        if "모두" in t:
            return "국무회의 모두발언"
        return "국무회의 토론 및 지시"
    if "업무보고" in t or "부처 보고" in full_text[:300]:
        return "부처 업무보고"
    if "기자회견" in t:
        if any(w in t for w in ["정상", "한미", "한일", "한중", "공동"]):
            return "외교 정상회담 및 공동 기자회견"
        return "기자회견"
    if any(w in t for w in ["정상회담", "APEC", "아세안", "ASEAN", "G7", "G20", "순방", "국빈", "양자회담", "정상 통화"]):
        return "외교 정상회담 및 공동 기자회견"
    if any(w in t for w in ["경제", "민생", "비상경제", "자본시장", "메가프로젝트", "금융", "통상", "수출", "투자"]):
        return "경제 관련 회의"
    if any(w in t for w in ["담화", "대국민"]):
        return "공식 담화문"
    if any(w in t for w in ["현장", "간담회", "방문", "타운홀", "소통", "시장", "점검"]):
        return "현장 방문 및 간담회"
    if source_type == "yonhap_news":
        return "언론 보도"
    if source_type == "president_briefings":
        return "공식 브리핑"
    return "취임사 및 주요 연설"


def extract_location_and_event(title: str, paragraphs: List[str], speech_type: str) -> Tuple[str, str]:
    """Extract location and official event name from title and opening paragraph."""
    clean_t = re.sub(r"^\d{1,2}/\d{1,2}\([월화수목금토일]\)\s*", "", title).strip()
    clean_t = re.sub(r"\s*관련\s*[가-힣]+\s*(수석)?(부)?대변인\s*(서면)?\s*브리핑$", "", clean_t).strip()
    event_name = clean_t or speech_type

    location = "장소 미확인"
    first_p = paragraphs[0] if paragraphs else ""
    m_loc = re.search(r"\((?:장소\s*:\s*)?([가-힣A-Za-z0-9\s·]{2,25}(?:청사|대강당|컨벤션|센터|회의실|현장|시장|구청|공관|호텔|국회|계룡대|현충원))\)", first_p)
    if m_loc:
        location = m_loc.group(1).strip()
    elif "국회" in clean_t:
        location = "대한민국 국회"
    elif "청와대에서" in first_p:
        location = "청와대"
    elif "은평구" in first_p or "은평구" in clean_t:
        location = "서울 은평구 현장"
    elif "선전" in first_p or "APEC" in clean_t:
        location = "정상회의 현장 (중국 선전 등)"
    return location, event_name


def is_external_news_headline_or_excerpt(p: str) -> bool:
    """Detect shared news link preview titles or quoted newspaper body excerpts in SNS posts."""
    s = p.strip()
    if not s:
        return True
    # E.g. "코스피 불장에 국민연금 고갈 24년 늦춰졌다 | 다음 - 조선일보" or "... - 한겨레"
    if re.search(r"(\|\s*다음|\|\s*네이버|\s-\s*(조선일보|중앙일보|동아일보|한겨레|경향신문|매일경제|한국경제|머니투데이|서울신문|문화일보|세계일보|국민일보|파이낸셜뉴스|헤럴드경제|아시아경제|뉴시스|뉴스1|연합뉴스|SBS|KBS|MBC|JTBC|YTN|MBN|채널A|TV조선))\s*$", s):
        return True
    # E.g. "정치테마가 된 코스피, 오를까 떨어질까[김유성의 통캐스트]"
    if re.search(r"\[[^\]]*(칼럼|통캐스트|시론|사설|데스크|기자|특파원|단독|초점|기획|르포|인터뷰)[^\]]*\]\s*$", s):
        return True
    # E.g. '"(기사 본문중)...'
    if s.startswith('"(기사') or s.startswith("'(기사") or s.startswith("(기사 본문"):
        return True
    # E.g. Single short headline line with ellipsis and quotation marks typical of portal news cards
    if len(s) < 60 and "…" in s and not s.endswith(("다.", "요.", "까?", "다>", "요>", "까?>")):
        return True
    return False


def clean_sns_paragraphs(paragraphs: List[str], title: str) -> Tuple[str, List[str]]:
    """
    In President Lee's X posts, he often writes his own commentary inside <...>
    and attaches a news link whose headline or excerpt appears at the bottom.
    Strip the attached news headline/excerpt and clean the < > brackets so only
    the President's actual remarks remain.
    """
    full_joined = "\n\n".join(paragraphs).strip()
    # If the post has <...> spanning multiple paragraphs followed by a news headline/excerpt outside <...>
    m_angle_block = re.match(r"^<([\s\S]+?)>\s*(?:\n\n([\s\S]+))?$", full_joined)
    if m_angle_block:
        inside = m_angle_block.group(1).strip()
        outside = (m_angle_block.group(2) or "").strip()
        inside_paras = [p.strip() for p in inside.split("\n\n") if p.strip()]
        # Check if inside is just a short title (<대한민국, 북극항로 시대를 맞이합니다>) and outside is the President's speech body
        # In many X posts a complete comment in <...> precedes a news card.
        # Do not replace the comment with the card just because it is short.
        preview = outside.split("\n\n", 1)[0]
        short_card = (
            outside == preview and "\n" not in preview and len(preview) < 140
            and re.search(r"(?:습니다|입니다|합니다|됩니다|하세요|니다|까요|십시오)[.!?]?$", inside)
            and re.search(r"\.{3}|·{3}|…|\s[|｜]\s", preview)
            and not re.search(r"[.?!。！？]$", preview)
        )
        # An attributed article can span several paragraphs and end with a source/link
        # credit. Only the comment in angle brackets belongs to the account holder.
        cited_article = re.search(r"(?m)^\s*\[(?:출처|원본\s*링크)\]\s*[-:：]", outside)
        if (len(inside) < 65 and outside and not short_card and not cited_article
                and not is_external_news_headline_or_excerpt(preview)):
            clean_title = inside
            body_paras = [
                p.strip().lstrip("<").rstrip(">").strip()
                for p in outside.split("\n\n")
                if p.strip() and not is_external_news_headline_or_excerpt(p)
            ]
            return clean_title, (body_paras if body_paras else [inside])
        else:
            # Inside <...> IS the President's full commentary, and outside is the shared news article headline/excerpt!
            first_line = inside_paras[0].split("\n")[0].strip()
            clean_title = first_line[:60] + ("…" if len(first_line) > 60 else "")
            return clean_title, inside_paras

    cleaned_paras = []
    for p in paragraphs:
        if is_external_news_headline_or_excerpt(p):
            continue
        cp = p.strip()
        if cp.startswith("<") and cp.endswith(">") and len(cp) > 2:
            cp = cp[1:-1].strip()
        elif cp.startswith("<"):
            cp = cp[1:].strip()
        elif cp.endswith(">"):
            cp = cp[:-1].strip()
        if cp:
            cleaned_paras.append(cp)

    clean_t = title.strip().lstrip("<").rstrip(">").strip()
    if is_external_news_headline_or_excerpt(clean_t) and cleaned_paras:
        clean_t = cleaned_paras[0][:60]
    return clean_t, cleaned_paras


def merge_short_speech_lines(paragraphs: List[str]) -> List[str]:
    """
    Speeches on president.go.kr/speeches are often formatted with line breaks after every clause
    (e.g. '주식시장은 코스피 4,000을 돌파했고' / '수출은 연간 7,000억 달러의 새로운 기록을 세웠습니다.').
    Merge consecutive short lines into complete sentences/paragraphs.
    """
    merged = []
    buf = ""
    for p in paragraphs:
        s = p.strip()
        if not s:
            continue
        if not buf:
            buf = s
        else:
            # If buffer doesn't end with sentence-ending punctuation or is shorter than 95 chars, merge with next clause
            if len(buf) < 95 or not buf.endswith(("다.", "요.", "까?", "다!", "십시오.", "니다.", "시다.", "?”", ".”")):
                buf = f"{buf} {s}"
            else:
                merged.append(buf)
                buf = s
    if buf:
        merged.append(buf)
    return merged


def verified_x_comment(doc: Dict[str, Any], paragraphs: List[str]) -> bool:
    """A verified standalone comment can be short. Do not promote fragments of longer posts."""
    return (
        doc["source_type"] == "official_x"
        and doc.get("text_verification") in (
            "crosschecked", "crosschecked_with_embed", "official_embed_text_no_visible_truncation"
        )
        and len(paragraphs) == 1
        and not excluded_x_reason(doc)
        and any(c.isalpha() for c in re.sub(r"(?:^|\s)[@#]\S+", "", paragraphs[0]))
    )


def is_presidential_paragraph(para: str, source_type: str, previous: str = "", *,
                              verified_comment: bool = False) -> Tuple[bool, str, List[str]]:
    """
    Strictly separate President's remarks from spokesperson metadata, reporter questions,
    or other speakers' statements (Section 3-4 & 16).
    Returns: (is_included, speaker_role, direct_quotes)
    """
    p = para.strip()
    if not p or (len(p) < 12 and not (source_type == "official_x" and verified_comment)):
        return False, "excluded", []

    # Exclude signature lines at end of briefings
    if re.match(r"^202[5-9]년\s*\d{1,2}월\s*\d{1,2}일", p):
        return False, "excluded", []
    if re.match(r"^(청와대|대통령실)\s*(수석|부)?대변인\s*[가-힣]{2,4}$", p):
        return False, "excluded", []

    # For direct presidential speeches or official X posts, the speaker is the President directly
    if source_type in ("president_speeches", "koreakr_speeches", "official_x", "president_sns_board"):
        if is_external_news_headline_or_excerpt(p):
            return False, "external_news_link", []
        # Check if a Q&A transcript has reporter questions
        if re.match(r"^(질문|기자|사회자|진행자|Q\.|\[질문\])\s*[:：>]", p):
            return False, "reporter_question", []
        return True, "대통령 직접 발언", [p]

    # For briefings (president_briefings) and Yonhap News (yonhap_news), separate presidential remarks/directives from other speakers
    # Extract direct quotes enclosed in “...” or "..."
    # Occasionally a briefing adds an unmatched opening mark around a topic
    # heading before the real quotation. Keep the raw paragraph unchanged.
    quoted = re.sub(r'^[“"]([^“”"]{1,45}(?:에서는|해서는)\s*)[“"]', r'\1"', p)
    quotes = re.findall(r"[“\"]([^”\"]{8,})[”\"]", quoted)

    subject = reported_subject(quoted)
    if (not subject and previous == "이재명 대통령" and source_type == "president_briefings"
            and p.startswith(('"', '“')) and quotes
            and re.search(r"(?:강조|당부|주문|설명|말|지시|언급)했습니다[.!]?$", p)):
        subject = previous
    if not subject and re.match(r"^(?:이어|또|아울러|그러면서|특히|이에|끝으로|마지막으로|덧붙여|이와 함께|그는|다만|그러자|한편)(?:서|한)?[\s,]", p):
        subject = previous
    if subject != "이재명 대통령":
        return False, "other_speaker" if subject else "unverified_quote", []
    has_pres_action = any(k in p for k in [
        "강조했", "말했", "지시했", "주문했", "당부했",
        "밝혔", "언급했", "제안했", "물었", "점검했",
        "평가했", "덧붙였", "촉구했", "설명했", "답했",
        "진단했", "지적했", "내비쳤", "거론했", "소개했"
    ])
    # Exclude pure spokesperson commentary / portfolio evaluation paragraphs that don't report a speech or directive
    if not quotes and not has_pres_action:
        return False, "spokesperson_background", []

    if has_pres_action or quotes:
        if source_type == "yonhap_news":
            role = "대통령 직접 인용 보도(연합뉴스)" if quotes else "대통령 발언·지시 보도(연합뉴스)"
        else:
            role = "대통령 직접 인용 브리핑" if quotes else "대통령 발언·지시 브리핑"
        return True, role, quotes

    return False, "excluded", []


def extract_numbers_and_units(text: str) -> List[Dict[str, str]]:
    """Extract numerical figures and units mentioned in presidential remarks."""
    pattern = r"(\d[\d,.]*\s*(?:조|억|만|천)?\s*(?:원|달러|호|세대|명|건|개|곳|%|%p|퍼센트|배|년|개월|일|시간|포인트|GW|MW))"
    matches = re.findall(pattern, text)
    results = []
    seen = set()
    for m in matches:
        val = " ".join(m.split())
        # Filter out dates like 2026년, 11월, 25일 unless it's a duration like 3년간, 10년
        if re.match(r"^202[0-9]년$", val) or re.match(r"^\d{1,2}일$", val):
            continue
        if val not in seen:
            seen.add(val)
            results.append({"raw": val})
    return results[:12]


def extract_deadlines(text: str) -> List[str]:
    """Extract policy target deadlines mentioned in text."""
    patterns = [
        r"20[23]\d년까지",
        r"20[23]\d년\s*(?:상반기|하반기|[1-4]분기)까지",
        r"올해\s*(?:안으로|안에|말까지|내로)",
        r"연내(?:에)?",
        r"내년\s*(?:상반기|하반기|초|까지)",
        r"조속한\s*시일\s*내",
        r"최대한\s*신속히",
        r"\d+개월\s*(?:이내|안에)",
        r"이번\s*(?:달|주|국회)\s*(?:내|안에|까지)",
    ]
    found = []
    for pat in patterns:
        for m in re.findall(pat, text):
            s = " ".join(m.split())
            if s not in found:
                found.append(s)
    return found


def extract_persons(text: str) -> List[str]:
    """Extract notable public figures/leaders mentioned."""
    known_persons = [
        "시진핑", "트럼프", "이시바 시게루", "이시바", "한성숙", "임광현", "위성락", "하준경",
        "강유정", "김성완", "안귀령", "이성훈", "조현", "이소영", "양정열"
    ]
    found = [p for p in known_persons if p in text]
    # Also match "[이름] [직함]" patterns
    for m in re.findall(r"([가-힣]{2,4})\s+(?:국무총리|부총리|장관|위원장|비서실장|정책실장|국가안보실장|주석|총리|대통령)", text):
        if m not in ["이재명", "대한민국", "우리나라", "일자리"] and m not in found:
            found.append(m)
    return found[:8]


def classify_policy(text: str, title: str, taxonomy: Dict[str, Any]) -> Tuple[List[str], List[str], List[str]]:
    """
    Multi-label policy classification across the 19 major categories and subcategories.
    Returns: (major_categories, subcategories, matched_keywords)
    """
    combined = policy_text(f"{title} {title} {text}")
    # A news item may link an X comment to a post on privatisation.
    # Limit this exception to the film keyword so other matches remain intact.
    def occurrences(keyword):
        if keyword == "영화":
            return len(re.findall(r"(?<!민)영화", combined))
        return combined.count(keyword)
    cat_scores: List[Tuple[int, str]] = []
    matched_subs: List[str] = []
    matched_kws: List[str] = []

    for cat in taxonomy["categories"]:
        score = 0
        for kw in cat["keywords"]:
            cnt = occurrences(kw)
            if cnt > 0:
                score += cnt * (2 if len(kw) >= 3 else 1)
                if kw not in matched_kws:
                    matched_kws.append(kw)
        for sub_name, sub_kws in cat.get("sub_rules", {}).items():
            sub_hit = False
            for skw in sub_kws:
                # Product names also occur as everyday metaphors ("동포의 버팀목").
                if skw in {"버팀목", "디딤돌"} and not re.search(r"대출|주거|주택|전세|월세|금리|융자", combined):
                    continue
                if occurrences(skw):
                    score += 2
                    sub_hit = True
                    if skw not in matched_kws:
                        matched_kws.append(skw)
            if sub_hit and sub_name not in matched_subs:
                matched_subs.append(sub_name)
        if score > 0:
            cat_scores.append((score, cat["major"]))

    cat_scores.sort(key=lambda x: x[0], reverse=True)
    majors = [m for sc, m in cat_scores[:3] if sc >= 2]
    if not majors and cat_scores:
        majors = [cat_scores[0][1]]
    # Keep unmatched remarks in the denominator without inventing a field or subtopic.

    return majors, matched_subs[:4], matched_kws[:12]


def detect_directives(text: str, taxonomy: Dict[str, Any]) -> Tuple[bool, List[str], List[str]]:
    """
    Detect policy directives (Section 8-1) with context verification.
    Returns: (is_directive, directive_types, directive_sentences)
    """
    # A reference to a law, date, budget or implementation alone is not an instruction.
    orders = r"지시했|지시하였|주문했|당부했|촉구했|지시한다|지시합니다|하도록\s*하라|해\s*달라(?!는|던|며\s*[^,.]{0,16}(?:요청|부탁|건의))|해\s*주시|해\s*주십|해\s*주기\s*바|하기\s*바랍니다|하라(?:[”\".!]|$)"
    sentences = re.split(r"(?<=[.!?])\s+", text)
    directions = [s.strip() for s in sentences if re.search(orders, s)]
    if not directions:
        return False, [], []
    text = " ".join(directions)
    directive_types = []
    for pat in taxonomy["directive_patterns"]:
        if re.search(pat["regex"], text):
            directive_types.append(pat["type"])

    if not directive_types:
        directive_types.append("기타 지시")

    return True, list(dict.fromkeys(directive_types)), directions[:3]


def normalize_title_for_dedup(title: str) -> str:
    t = re.sub(r"^\d{1,2}/\d{1,2}\([월화수목금토일]\)\s*", "", title or "")
    t = re.sub(r"[^가-힣A-Za-z0-9]", "", t)
    return t.lower()


def assign_document_ids(documents, previous_documents):
    """Keep published references stable when new or backfilled sources arrive."""
    previous_by_url = {
        (url, doc["speech_date"]): doc["doc_id"]
        for doc in previous_documents
        for url in [doc["url"], *doc.get("secondary_urls", [])]
    }
    used = {doc["doc_id"] for doc in previous_documents}
    next_number = max((int(doc_id.rsplit("-", 1)[1]) for doc_id in used), default=0) + 1
    assigned = set()
    result = []
    for doc in documents:
        doc_id = next((previous_by_url[(url, doc["speech_date"])]
                       for url in [doc["url"], *doc.get("secondary_urls", [])]
                       if (url, doc["speech_date"]) in previous_by_url), None)
        if doc_id is None or doc_id in assigned:
            doc_id = f"DOC-{doc['speech_date'].replace('-', '')}-{next_number:04d}"
            next_number += 1
        assigned.add(doc_id)
        result.append(doc_id)
    return result


def main():
    t0 = time.time()
    print("=== LEE GPT NLP Analysis & Index Builder ===")
    taxonomy = load_taxonomy()
    kiwi = Kiwi()

    # Load all raw sources
    pres_speeches = json.loads((RAW_DIR / "president_speeches.json").read_text(encoding="utf-8")) if (RAW_DIR / "president_speeches.json").exists() else []
    koreakr_speeches = json.loads((RAW_DIR / "koreakr_speeches.json").read_text(encoding="utf-8")) if (RAW_DIR / "koreakr_speeches.json").exists() else []
    pres_briefings = json.loads((RAW_DIR / "president_briefings.json").read_text(encoding="utf-8")) if (RAW_DIR / "president_briefings.json").exists() else []
    pres_sns_board = json.loads((RAW_DIR / "president_sns_board.json").read_text(encoding="utf-8")) if (RAW_DIR / "president_sns_board.json").exists() else []
    official_x = json.loads((RAW_DIR / "official_x_posts.json").read_text(encoding="utf-8")) if (RAW_DIR / "official_x_posts.json").exists() else []
    yonhap_news = json.loads((RAW_DIR / "yonhap_news.json").read_text(encoding="utf-8")) if (RAW_DIR / "yonhap_news.json").exists() else []
    followup_docs = json.loads((RAW_DIR / "ministry_followup_docs.json").read_text(encoding="utf-8")) if (RAW_DIR / "ministry_followup_docs.json").exists() else []
    official_stats = json.loads((RAW_DIR / "official_statistics.json").read_text(encoding="utf-8")) if (RAW_DIR / "official_statistics.json").exists() else []

    print(f"Loaded raw counts: pres_speeches={len(pres_speeches)}, koreakr_speeches={len(koreakr_speeches)}, "
          f"pres_briefings={len(pres_briefings)}, pres_sns={len(pres_sns_board)}, official_x={len(official_x)}, "
          f"yonhap_news={len(yonhap_news)}, followup_docs={len(followup_docs)}, official_stats={len(official_stats)}")

    # Step 1: Deduplicate across president.go.kr and korea.kr / X / Yonhap News
    # When the same speech is on both president.go.kr and korea.kr, designate president.go.kr as primary and link korea.kr as secondary_url
    documents: List[Dict[str, Any]] = []
    dedup_map: Dict[str, Dict[str, Any]] = {}
    duplicates_merged = 0
    pre_inauguration_filtered = 0

    # Incomplete embeds must not take precedence over complete SNS board records.
    edits = RAW_DIR / "_x_edits.json"
    if edits.exists():
        official_x = list(current_x_posts(official_x, json.loads(edits.read_text(encoding="utf-8"))))
    print("X review", dict(Counter(excluded_x_reason(row) for row in official_x)))
    official_x = [row for row in official_x if not excluded_x_reason(row)]
    all_raw = (
        pres_speeches
        + koreakr_speeches
        + pres_briefings
        + official_x
        + pres_sns_board
        + yonhap_news
    )

    for raw in all_raw:
        s_date = raw.get("speech_date", "")
        if not s_date or s_date < INAUGURATION_DATE:
            pre_inauguration_filtered += 1
            continue

        norm_t = normalize_title_for_dedup(raw.get("title", ""))
        text_prefix = re.sub(r"[^가-힣A-Za-z0-9]", "", raw.get("full_text", "")[:120])
        dedup_key_title = f"{s_date}_{norm_t}" if len(norm_t) >= 8 else f"{s_date}_{text_prefix[:40]}"
        dedup_key_body = f"{s_date}_{text_prefix[:45]}"

        existing = dedup_map.get(dedup_key_title) or (dedup_map.get(dedup_key_body) if len(text_prefix) >= 25 else None)
        if existing:
            duplicates_merged += 1
            existing["is_duplicate_merged"] = True
            if raw["url"] not in existing["secondary_urls"] and raw["url"] != existing["url"]:
                existing["secondary_urls"].append(raw["url"])
            if raw["source_org"] not in existing["secondary_sources"] and raw["source_org"] != existing["source_org"]:
                existing["secondary_sources"].append(raw["source_org"])
            continue

        doc_obj = {
            **raw,
            "secondary_urls": [],
            "secondary_sources": [],
            "is_duplicate_merged": False,
        }
        dedup_map[dedup_key_title] = doc_obj
        if len(text_prefix) >= 25:
            dedup_map[dedup_key_body] = doc_obj
        documents.append(doc_obj)

    print(f"After deduplication: {len(documents)} unique documents ({duplicates_merged} cross-agency duplicates linked as secondary sources).")

    # Step 2: Process documents & paragraphs with Kiwi morphological analysis & 27 required fields (Section 3-3)
    processed_docs: List[Dict[str, Any]] = []
    processed_paragraphs: List[Dict[str, Any]] = []
    exclusions = []
    ministries_list = taxonomy["ministries"]

    documents.sort(key=lambda x: (x["speech_date"], x["source_id"]), reverse=True)

    previous_path = PROC_DIR / "documents.json"
    previous_documents = json.loads(previous_path.read_text(encoding="utf-8")) if previous_path.exists() else []
    # Reuse only tokenization of byte-for-byte identical text; all policy,
    # attribution and directive decisions are recalculated on each run.
    previous_paras = PROC_DIR / "paragraphs.json"
    cached_terms = {}
    if previous_paras.exists():
        cached_terms = {p["text"]: p["morph_terms"]
                        for p in json.loads(previous_paras.read_text(encoding="utf-8"))
                        if p.get("source_type") and "morph_terms" in p}
    document_ids = assign_document_ids(documents, previous_documents)
    for doc, doc_id in zip(documents, document_ids):
        raw_title = doc["title"]
        raw_paras = doc["paragraphs"]
        if doc["source_type"] in ("official_x", "president_sns_board"):
            raw_title, raw_paras = clean_sns_paragraphs(raw_paras, raw_title)
        elif doc["source_type"] in ("president_speeches", "koreakr_speeches"):
            raw_paras = merge_short_speech_lines(raw_paras)

        s_type = infer_speech_type(raw_title, doc["source_type"], doc["full_text"])
        metadata = meeting_metadata(raw_title, raw_paras, doc["source_type"])
        status = "reported_news" if doc["source_type"] == "yonhap_news" else "verified_official"
        location, event_name = extract_location_and_event(raw_title, raw_paras, s_type)

        doc_paras_out = []
        doc_direct_quotes = []
        doc_directives = []
        doc_numbers = []
        doc_deadlines = []
        doc_orgs = []
        doc_persons = []

        verified_comment = verified_x_comment(doc, raw_paras)
        previous = ""
        for p_idx, raw_p in enumerate(raw_paras, 1):
            para_id = f"{doc_id}-P{p_idx:02d}"
            included, speaker_role, quotes = is_presidential_paragraph(
                raw_p, doc["source_type"], previous, verified_comment=verified_comment)
            previous = "이재명 대통령" if included else reported_subject(raw_p)
            if not included:
                exclusions.append({**metadata, "paragraph_id": para_id, "url": doc["url"],
                                   "speaker": previous, "reason": speaker_role, "is_directive": False})
                continue
            if doc["source_type"] in ("official_x", "president_sns_board"):
                attribution = "sns_own"
            elif doc["source_type"] in ("president_speeches", "koreakr_speeches"):
                attribution = "direct"
            else:
                attribution = "reported_quote" if quotes else "reported_indirect"
            p_majors, p_subs, p_kws = classify_policy(raw_p, "", taxonomy)
            is_dir, dir_types, dir_sents = detect_directives(raw_p, taxonomy)
            p_nums = extract_numbers_and_units(raw_p)
            p_deadlines = extract_deadlines(raw_p)
            p_orgs = [m for m in ministries_list if m in raw_p]
            p_persons = extract_persons(raw_p)

            # Extract morphological nouns/verbs via Kiwi for search indexing
            if raw_p not in cached_terms:
                cached_terms[raw_p] = list(dict.fromkeys(
                    tk.form for tk in kiwi.tokenize(raw_p)
                    if tk.tag in ("NNG", "NNP", "SL", "SN") and len(tk.form) >= 2
                ))
            morph_terms = [term for term in cached_terms[raw_p]
                           if term != "전세" or "전세" in policy_text(raw_p)]

            para_record = {
                "doc_id": doc_id,
                "paragraph_id": para_id,
                "speech_date": doc["speech_date"],
                "published_date": doc["published_date"],
                **metadata,
                "speaker": "이재명 대통령",
                "attribution": attribution,
                **({"verified_x_comment": True} if verified_comment else {}),
                "speaker_role": speaker_role,
                "location": location,
                "event_name": event_name,
                "speech_type": s_type,
                "title": raw_title,
                "text": raw_p,
                "direct_quotes": quotes,
                "policy_major": p_majors,
                "policy_sub": p_subs,
                "keywords": p_kws[:8],
                "morph_terms": morph_terms[:25],
                "is_directive": is_dir,
                "directive_types": dir_types,
                "directive_expressions": dir_sents,
                "mentioned_orgs": p_orgs,
                "mentioned_persons": p_persons,
                "mentioned_numbers": [n["raw"] for n in p_nums],
                "deadlines": p_deadlines,
                "url": doc["url"],
                "secondary_urls": doc["secondary_urls"],
                "video_url": f"https://www.ktv.go.kr/totalSearch?baseKeyword={doc['speech_date']}+대통령" if s_type in ("국무회의 모두발언", "국무회의 토론 및 지시", "부처 업무보고") else "",
                "video_timestamp": "00:00 (전체 발언록 제공)" if s_type in ("국무회의 모두발언", "국무회의 토론 및 지시") else "",
                "source_org": doc["source_org"],
                "collected_at": REFERENCE_TODAY,
                "updated_at": REFERENCE_TODAY,
                "verification_status": status,
                "is_duplicate": doc["is_duplicate_merged"],
            }
            doc_paras_out.append(para_record)
            processed_paragraphs.append(para_record)

            doc_direct_quotes.extend(quotes)
            if is_dir:
                doc_directives.extend(dir_types)
            for n in p_nums:
                if n["raw"] not in doc_numbers:
                    doc_numbers.append(n["raw"])
            for dl in p_deadlines:
                if dl not in doc_deadlines:
                    doc_deadlines.append(dl)
            for og in p_orgs:
                if og not in doc_orgs:
                    doc_orgs.append(og)
            for pe in p_persons:
                if pe not in doc_persons:
                    doc_persons.append(pe)

        if not doc_paras_out:
            continue

        d_majors, d_subs, d_kws = classify_policy("\n".join(p["text"] for p in doc_paras_out), raw_title, taxonomy)
        attributions = {p["attribution"] for p in doc_paras_out}
        specificity_score = (1 if doc_numbers else 0) + (1 if doc_deadlines else 0) + (1 if doc_orgs else 0)

        doc_record = {
            **metadata,
            "attribution": next(iter(attributions)) if len(attributions) == 1 else "mixed",
            "doc_id": doc_id,
            "source_id": doc["source_id"],
            "speech_date": doc["speech_date"],
            "published_date": doc["published_date"],
            "speaker": "이재명 대통령",
            "location": location,
            "event_name": event_name,
            "speech_type": s_type,
            "title": raw_title,
            "full_text": "\n\n".join(p["text"] for p in doc_paras_out),
            "paragraph_count": len(doc_paras_out),
            "paragraph_ids": [p["paragraph_id"] for p in doc_paras_out],
            "key_quotes": doc_direct_quotes[:5],
            "policy_major": d_majors,
            "policy_sub": d_subs,
            "keywords": d_kws,
            "is_directive": len(doc_directives) > 0,
            "directive_types": list(dict.fromkeys(doc_directives)),
            "mentioned_orgs": doc_orgs,
            "mentioned_persons": doc_persons,
            "mentioned_numbers": doc_numbers[:12],
            "deadlines": doc_deadlines,
            "specificity_score": specificity_score,
            "url": doc["url"],
            "secondary_urls": doc["secondary_urls"],
            "secondary_sources": doc["secondary_sources"],
            "video_url": doc_paras_out[0]["video_url"],
            "video_timestamp": doc_paras_out[0]["video_timestamp"],
            "source_org": doc["source_org"],
            "collected_at": REFERENCE_TODAY,
            "updated_at": REFERENCE_TODAY,
            "verification_status": status,
            "is_duplicate_merged": doc["is_duplicate_merged"],
        }
        processed_docs.append(doc_record)

    print(f"Processed {len(processed_docs)} verified documents and {len(processed_paragraphs)} presidential paragraphs.")

    # Save full processed corpus
    (PROC_DIR / "speaker_exclusions.json").write_text(json.dumps(exclusions, ensure_ascii=False, indent=2), encoding="utf-8")
    (PROC_DIR / "documents.json").write_text(json.dumps(processed_docs, ensure_ascii=False, indent=2), encoding="utf-8")
    (PROC_DIR / "paragraphs.json").write_text(json.dumps(processed_paragraphs, ensure_ascii=False, indent=2), encoding="utf-8")

    elapsed = round(time.time() - t0, 1)
    print(f"Core NLP processing completed in {elapsed}s.")


if __name__ == "__main__":
    main()
