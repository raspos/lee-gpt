"""Discover official documents for outstanding directives. Discovery never confirms attribution."""
from datetime import date, timedelta
import json
from pathlib import Path
import re
import time

from bs4 import BeautifulSoup
import requests


_BASE = "https://www.korea.kr/"
_LISTS = {"briefing/pressRelease": "press_release", "news/policyNews": "policy_news"}
# Use title subjects, not tags taken from an entire multi-topic meeting.
_STOP = set("""
    관련 추진 집행 수립 대응 자료 신속 신속한 확대 방안 보고 검토 처리 확인 지원 개선 보완 협력 점검 이행
    장관 부처 범부처 협의 정부 범정부 인력 행정 업무 상황 조치 실행 조기 별도 발굴 기관 지시 계획 사항
    정책 대상 제도 당부 요청 사건 사례 지역 대응책 재발 방지 도입 기준 대책 추진방안 체계 마련 강화 실태
    종합 필요 공공 일반 국회 정치 절차 단축 국민 관리 장치 법령 지방 이후 현장 수단 의견 운영 현황 안전
    해결 조정 후속 예산 쟁점 강구 문제 논의 비용 관련한 매년 부여 부처별 검증 추가 조직 목적 여건 등급
    국무총리 주문 발표 범위 투입 제출 책임 적극 실질적 협조 전면 토론 개선책 성과 확보 정비 피해 직접
    주요 사업 구축 지연 공무원 이상 적정 회의 사안 장기
    같은 유형 위한 해당 사용 활용 활용한 먼저 대해 내용 과정 기준별 일상 지자체 관련한 줄이기 동시
    여건 결정 가능 여부 따른 장비 재원 현안 추진과 점검과 향후 필요성 논란 신속히 실질적 다할 재검토
""".split())
# Bridge common short forms to names used in agency releases.
_SUBJECTS = (
    ("강릉", "가뭄"), ("대북", "확성기"),
    ("대전", "공장", "화재"), ("광주", "군공항"), ("캄보디아", "송환"),
)
_ALIASES = {
    "국정자원": "국가정보자원관리원",
    "쓰레기봉투": "종량제봉투",
    "민원서류발급수수료": "민원 수수료",
    "소액연체상환자": "신용회복",
    "미군반환공여지": "미군 반환공여지",
    "네팔": "네팔 홍수",
}


def _subject(title):
    compact = "".join(title.split())
    for short, full in _ALIASES.items():
        if short in compact:
            return full
    for parts in _SUBJECTS:
        if all(p in compact for p in parts):
            return " ".join(parts)
    words = []
    for raw in re.findall(r"[가-힣A-Za-z][가-힣A-Za-z0-9]{1,}", title):
        term = re.sub(r"(?<=..)(?:에서|과의|에|과|와|의|을|를)$", "", raw)
        if term not in _STOP and term not in words:
            words.append(term)
        if len(words) == 2:
            break
    return " ".join(words) if words and (len(words[0]) >= 4 or len(words) == 2) else ""


def plan_queries(policies, today, limit):
    """Rotate through distinct subjects independently of input order, once per KST date."""
    start_by_subject = {}
    for task in policies:
        if task.get("task_status") != "confirmed" or task.get("followup_status") != "none":
            continue
        try:
            start = date.fromisoformat(task["first_directive_date"])
        except (KeyError, ValueError, TypeError):
            continue
        subject = _subject(task.get("title") or "")
        if subject and start <= today:
            start_by_subject[subject] = min(start_by_subject.get(subject, start), start)
    entries = sorted(start_by_subject.items())
    if not entries or limit < 1:
        return []
    batch = min(limit, len(entries))
    # Alternate a window immediately following the directive with a search up to today.
    # The portal orders matches newest first, so querying only through today hides early responses.
    cycle, offset = divmod(today.toordinal() * batch, len(entries))
    result = []
    for i in range(batch):
        rollover, index = divmod(offset + i, len(entries))
        subject, start = entries[index]
        end = today if (cycle + rollover) % 2 else min(today, start + timedelta(days=14))
        result.append((subject, start.isoformat(), end.isoformat()))
    return result


def list_candidates(html, path, query, start, end):
    """Ignore featured/navigation links. The portal may match a single syllable of a query."""
    soup = BeautifulSoup(html, "html.parser")
    href = re.compile(rf"^/{re.escape(path)}View\.do\?newsId=([0-9]+)(?:&|$)")
    for link in soup.select("li a[href]"):
        match = href.match(link["href"])
        stamp = link.select_one(".source span")
        title = link.select_one("strong")
        if not match or not title or not stamp:
            continue
        published = stamp.get_text(strip=True)
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", published) or not start <= published <= end:
            continue
        text = "".join(title.get_text().split())
        lead = link.select_one(".lead")
        expanded = text + " " + ("".join(lead.get_text().split()) if lead else "")
        terms = query.split()
        if not terms or not all(t in expanded for t in terms) or not any(t in text for t in terms):
            continue
        nid = match.group(1)
        yield nid, (_BASE + path + "View.do?newsId=" + nid, _LISTS[path])


def discover_candidates(session, tracker, known_urls, as_of, *, limit=6):
    """Collect at most two new URLs per search/list, leaving verification to the tracker."""
    if not 0 <= limit <= 12:
        raise ValueError("limit must be 0..12")
    try:
        policies = json.loads(Path(tracker).read_text(encoding="utf-8"))["policies"]
    except (OSError, KeyError, ValueError):
        return {}  # Bootstrap: the tracker is generated after the first collection.
    known = set(known_urls)
    result = {}
    for subject, start, end in plan_queries(policies, date.fromisoformat(as_of), limit):
        for path in _LISTS:
            try:
                response = session.get(_BASE + path + "List.do", params={
                    "pageIndex": "1", "period": "direct", "startDate": start,
                    "endDate": end, "srchWord": subject,
                }, timeout=12, allow_redirects=False)
                if response.status_code == 429:
                    return result
                if response.status_code != 200:
                    continue
                added = 0
                matches = list(list_candidates(response.text, path, subject, start, end))
                # For old incidents, the response on the directive date can fall
                # below two weeks of later recaps. Prefer early reports in this window.
                if end < as_of:
                    matches.reverse()
                for nid, item in matches:
                    if item[0] in known or nid in result:
                        continue
                    result[nid] = item
                    added += 1
                    if added == 2:
                        break
            except requests.RequestException:
                continue
            finally:
                time.sleep(0.5)
    return result
