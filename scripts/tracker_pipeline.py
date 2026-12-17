"""Build a dated, source-backed ledger of presidential requests from the search corpus."""
from collections import Counter
from datetime import date
import json
from pathlib import Path
import re
import subprocess

from tracker_directives import build_directive_tasks
from tracker_followups import _date, match_followups, usable_body
from tracker_review import apply_reviews
from tracker_actions import action_index, independent_events

HERE = Path(__file__).resolve().parent
LEGACY = json.loads((HERE / "legacy_tracker_ids.json").read_text(encoding="utf-8"))
REASONS = {
    "other_speaker": "다른 화자의 발언",
    "unverified_quote": "대통령 인용 확인 불가",
    "shared_headline": "공유 제목·본문 구분 필요",
    "not_presidential": "대통령 발언으로 확인되지 않음",
    "too_short": "발언 내용 부족",
}


def load_attribution(root):
    """Regenerate after the search corpus, with identical speaker carry and paragraph IDs."""
    result = subprocess.run(["node", "node_modules/vite-node/vite-node.mjs", "scripts/tracker_sources.ts"],
                            cwd=root, check=True, stdout=subprocess.PIPE)
    return json.loads(result.stdout.decode("utf-8"))


# The old URLs are bookmarks. A bookmark is never a source for a new directive,
# stage, ministry, deadline, or event. Match an unambiguous narrow action only.
ANCHORS = {
    "TRK-2025-001": ("건설형공적주택", "발주계획", "초과달성"),
    "TRK-2025-002": ("주주", "상법", "개정"),
    "TRK-2025-003": ("채무상담", "자살", "연계"),
    "TRK-2025-004": ("데이터센터", "전력", "메가프로젝트"),
    "TRK-2026-005": ("수능시험", "이미지", "전수조사"),
    "TRK-2025-006": ("포인트의활용방법", "각부처", "검토"),
    "TRK-2025-007": ("노동부", "현장안전설비", "점검"),
    "TRK-2026-008": ("담합", "입찰", "제한"),
    "TRK-2026-009": ("국민주권의날", "기념일"),
    "TRK-2026-010": ("도로살얼음", "점검"),
    "TRK-2026-011": ("종교단체", "해산", "검토"),
    "TRK-2026-012": ("가정폭력", "반의사불벌"),
    "TRK-2025-013": ("국민추천", "공직"),
    "TRK-2025-014": ("균형발전", "특구", "지원"),
    "TRK-2026-015": ("수출", "1조달러", "다변화"),
    "TRK-2026-016": ("청소년", "모두의카드"),
    "TRK-2025-017": ("응급실", "폭행", "의료진"),
    "TRK-2026-018": ("동서울변환소", "갈등"),
    "TRK-2026-019": ("국가시험", "전문기구"),
    "TRK-2025-020": ("저출생", "육아휴직", "신혼부부"),
}


def restore_bookmarks(tasks):
    """Retain retired records for inbound links without counting them as tracked tasks."""
    for old in LEGACY:
        key = old["policy_id"]
        terms = ANCHORS[key]
        matches = [t for t in tasks if t["task_status"] != "archived" and any(
            all(k in re.sub(r"\s+", "", d["text"]) for k in terms) for d in t["directives"])]
        confirmed = [t for t in matches if t["task_status"] == "confirmed"]
        exact = confirmed or matches
        if len(exact) == 1:
            t = exact[0]
            t["aliases"].append(t["policy_id"] if t["policy_id"].startswith("DIR-") else key)
            if t["policy_id"].startswith("DIR-"):
                t["policy_id"] = key
            t["legacy_title"] = old["title"]
            if key == "TRK-2025-001":
                t["title"] = "LH 건설형 공적주택 발주 계획 초과 달성 요청"
                t["keywords"] = sorted(set(t["keywords"]) | {"공적주택", "건설형", "발주 계획"})
            elif key == "TRK-2025-006":
                t["title"] = "미사용 카드포인트 활용 방안 검토와 지역사랑상품권 전환"
                t["keywords"] = sorted(set(t["keywords"]) | {"포인트", "카드포인트", "지역사랑상품권"})
        else:
            tasks.append({**old, "task_status": "archived", "aliases": [], "directives": [],
                          "target_deadline": "", "ministries": [], "keywords": [],
                          "archive_reason": ("서로 다른 지시가 섞여 기존 항목을 한 과제로 연결할 수 없습니다."
                                             if matches else "기존 과제명과 같은 대상·행동을 특정하는 지시를 찾지 못했습니다.")})


def elapsed(start, end):
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def source_record(d, p):
    return {"paragraph_id": d["paragraph_id"], "doc_id": d["doc_id"], "speech_date": d["date"],
            "title": d["title"], "event_name": p.get("event_name", ""), "speech_type": p.get("speech_type", ""),
            "url": d["url"], "quote": d["text"], "source_org": d.get("source_org", ""),
            "mentioned_orgs": p.get("mentioned_orgs", []), "mentioned_numbers": p.get("mentioned_numbers", []),
            "deadlines": [d["deadline"]] if d["deadline"] else []}


def enrich(task, raw, followups, as_of, briefings, reviewed_actions=None):
    confirmed = task["task_status"] == "confirmed"
    rows = task["directives"]
    dates = sorted({d.get("directive_date") or d["date"] for d in rows})
    first, last = (dates[0], dates[-1]) if dates else ("", "")
    task.update(first_directive_date=first, latest_directive_date=last)
    review = match_followups(task, followups, raw.values(), as_of, docs=briefings) if confirmed else {
        "documents": [], "events": [], "checked_at": as_of}
    docs, events = review["documents"], review["events"]
    direct = [d for d in docs if d.get("explicit_citation")]
    independent = independent_events(task, reviewed_actions or {}, {d["url"] for d in direct}) if confirmed else []
    if independent:
        reviewed_urls = {e["url"] for e in independent}
        docs = [d for d in docs if d["url"] not in reviewed_urls]
        events = sorted(events + independent, key=lambda e: e["date"])
    status = "direct" if direct else "action" if independent else "candidate" if any(not d.get("other_basis") for d in docs) else "none"
    if confirmed:
        task["followup_status"] = status
    # Context such as a pre-existing supply target or a site visit does not
    # establish that a particular request has been followed up.
    actions = [e for e in events if e.get("explicit_citation") and first <= e["date"] <= as_of]
    def first_date(stage):
        return next((e["date"] for e in actions if e["stage"] == stage), "")
    announced, enforced = first_date("정책 발표"), first_date("시행")
    unverified = confirmed and status in ("candidate", "none")
    pending = [r for r in rows if confirmed and r["deadline"] and r["deadline"] < as_of and
               not any(e["completed"] and (r.get("directive_date") or r["date"]) <= e["date"] <= r["deadline"] for e in actions)]
    stage = "후속 자료 미확인"
    reason = task.get("archive_reason") or (rows[0]["reason"] if rows else "")
    if confirmed:
        reason = ("원문에서 지시와 부처 조치를 연결하는 근거 문장을 확인했습니다." if direct
                  else "공개 자료에서 후속 조치 미확인")
        if independent and not direct:
            stage = "별도 근거 · " + independent[-1]["stage"]
            reason = "같은 조치에 관한 공식 자료가 있지만 이 지시로 이뤄졌는지는 확인되지 않았습니다."
        elif status == "candidate":
            reason += ". 검색된 문서는 연관성을 추가 검토할 후보입니다."
        elif status == "none":
            reason += ". 수집한 자료에서 대조할 문서 후보를 찾지 못했습니다."
        if any(e["stage"] == "공급 목표 발표" for e in events):
            reason += ". 전국 실적과 목표 달성률은 집계 자료 미확인 상태입니다."
            stage = "정책 발표 확인"
        if direct:
            stage = "공개 지시 확인"
            for step, label in [("부처 검토", "검토 확인"), ("정책 발표", "정책 발표 확인"),
                                ("입법·예산", "입법·예산 절차"), ("시행", "시행 확인"), ("성과", "후속 결과 확인")]:
                if first_date(step):
                    stage = label
    # Short compatibility projection for topic pages and search. The tracker
    # itself displays every distinct directive and every dated event.
    stages = [{"stage": e["stage"], "date": e["date"],
               "detail": e["detail"] + (" (문서 공개일 기준 · 지시와의 직접 연결 미확인)" if e.get("independently_verified") else ""),
               "source_url": e["url"], "status": "completed"} for e in events]
    if confirmed:
        stages.append({"stage": rows[0]["kind"], "date": first, "detail": rows[0]["action"],
                       "status": "completed", "source_url": rows[0]["url"]})
        stages.sort(key=lambda s: s["date"])
        if task["policy_id"] == "TRK-2025-001":
            for step in ("예산 반영", "발주 실적", "착공 실적"):
                if not first_date(step):
                    stages.append({"stage": step, "date": "", "detail": step + " 근거 미확인", "status": "pending"})
        elif independent and not direct:
            stages.append({"stage": "지시와의 직접 연결", "date": "", "detail": reason, "status": "pending"})
        elif not enforced:
            stages.append({"stage": "시행" if announced else "부처 후속 조치", "date": "",
                           "detail": "공개 자료에서 확인되지 않았습니다.", "status": "pending"})
    task.update(
        related_followup_docs=docs, events=events, direct_link=bool(direct), unverified=unverified,
        confirmed_speech_ids=sorted({d["speech_id"] for d in direct}),
        announced_not_implemented=bool(announced and not enforced),
        recent_followup=(any(0 <= elapsed(d["published_date"], as_of) < 30 for d in direct)
                         or any(0 <= elapsed(e["date"], as_of) < 30 for e in independent)),
        last_verified_date=review["checked_at"], overdue=bool(pending),
        overdue_deadlines=sorted({d["deadline"] for d in pending}),
        elapsed_days_since_first_directive=elapsed(first, as_of) if first else 0,
        days_to_policy_announcement=elapsed(first, announced) if announced else None,
        repeat_directive_count=len(dates) if confirmed else 0,
        policy_announced_date=announced, enforcement_date=enforced,
        budget_status="", legislation_bill="", has_explicit_deadline=confirmed and bool(task["target_deadline"]),
        verification_reason=reason, current_stage=stage, stages=stages,
        verification_level="verified_official" if direct else ("independent" if independent else "plan_only" if events else "unverified"),
        related_speeches=[source_record(d, raw[d["paragraph_id"]]) for d in rows] if confirmed else [],
    )


def followup_coverage(followups, as_of):
    """Count source documents by URL, independently of the tasks they might match."""
    collected = {}
    for doc in followups:
        url = (doc.get("url") or "").strip()
        published = _date(doc.get("published_date"))
        if not url or not published or published > as_of:
            continue
        ministry = (doc.get("ministry") or "").strip()
        if ministry == "정부 합동·관계부처":
            ministry = ""  # Collector fallback, not an identified joint release.
        # A later reprint notice must not displace a recovered body for the same URL.
        record = (bool(usable_body(doc.get("full_text"))), published, ministry)
        if url not in collected or record > collected[url]:
            collected[url] = record

    groups = {}
    available = []
    for has_body, published, ministry in collected.values():
        name = ministry or "기관 미분류"
        group = groups.setdefault(name, {"ministry": name, "collected": 0, "usable": 0,
                                         "skipped": 0, "last_usable_published": ""})
        group["collected"] += 1
        if has_body:
            available.append(published)
            group["usable"] += 1
            group["last_usable_published"] = max(published, group["last_usable_published"])
        else:
            group["skipped"] += 1

    skipped = len(collected) - len(available)
    description = (f"수집 문서 {len(collected):,}건 중 {len(available):,}건의 본문을 확보했습니다. "
                   f"본문이 없거나 전재 안내만 있는 {skipped:,}건은 대조에서 제외했습니다.")
    return {
        "from": min(available, default=""), "to": max(available, default=""),
        "collected": len(collected), "usable": len(available), "skipped": skipped,
        "description": description,
        "by_ministry": sorted(groups.values(), key=lambda r: (r["ministry"] == "기관 미분류",
                                                            -r["skipped"], -r["collected"], r["ministry"])),
    }


def make_tracker(docs, paragraphs, followups, as_of, attribution, briefings=None):
    eligible = set(attribution["accepted"])
    rejected = attribution["rejected"]
    flagged = {p["paragraph_id"]: p for p in paragraphs if p.get("is_directive")}
    if eligible.intersection(rejected) or (eligible | set(rejected)) != set(flagged):
        raise ValueError("지시 문단과 화자 검증 입력이 다릅니다. 검색 코퍼스를 다시 만드세요.")
    raw = {i: flagged[i] for i in sorted(eligible)}
    tasks = build_directive_tasks(docs, list(raw.values()), followup_docs=followups)
    for task in tasks:
        task["aliases"] = []
    if {r["paragraph_id"] for t in tasks for r in t["directives"]} != eligible:
        raise ValueError("누락된 지시 문단이 있습니다.")
    restore_bookmarks(tasks)
    outcomes = apply_reviews(tasks, docs, briefings)
    reviewed_actions = action_index(followups, as_of)
    for task in tasks:
        enrich(task, raw, followups, as_of, briefings, reviewed_actions)
    tasks.sort(key=lambda t: (t["latest_directive_date"], t["policy_id"]), reverse=True)
    verified = [t for t in tasks if t["task_status"] == "confirmed"]
    related = [d for t in verified for d in t["related_followup_docs"]]
    lags = [t["days_to_policy_announcement"] for t in verified if t["days_to_policy_announcement"] is not None]
    reasons = Counter(REASONS.get(r, "대통령 발언 확인 불가") for r in rejected.values())
    total = len(verified)
    summaries = lambda name, labels: [{name: label, "count": count, "denominator": total}
                                      for label, count in Counter(labels).most_common()]
    summary = {
        "total_tracked_policies": total,
        "reviewed_count": sum(outcomes.values()), "review_outcomes": outcomes,
        "candidate_count": sum(t["task_status"] == "candidate" for t in tasks),
        "archived_count": sum(t["task_status"] == "archived" for t in tasks),
        "raw_directive_paragraphs": len(flagged), "excluded_directive_paragraphs": len(rejected),
        "total_directive_paragraphs_in_corpus": len(eligible),
        "followup_status_counts": {k: sum(t["followup_status"] == k for t in verified)
                                   for k in ("direct", "action", "candidate", "none")},
        "independent_event_count": sum(e.get("independently_verified", False) for t in verified for e in t["events"]),
        "followup_confirmed_count": sum(t["direct_link"] for t in verified),
        "followup_unconfirmed_count": sum(t["unverified"] for t in verified),
        "verified_official_links_count": sum(bool(d["explicit_citation"]) for d in related),
        "candidate_links_count": sum(not d["explicit_citation"] and not d.get("other_basis") for d in related),
        "repeat_directive_policies_count": sum(t["repeat_directive_count"] > 1 for t in verified),
        "deadline_specified_policies_count": sum(t["has_explicit_deadline"] for t in verified),
        "avg_days_to_followup_announcement": round(sum(lags) / len(lags), 1) if lags else 0,
        "stage_distribution": summaries("stage", (t["current_stage"] for t in verified)),
        "by_category": summaries("category", (t["policy_major"] for t in verified)),
        "by_ministry": summaries("ministry", (m for t in verified for m in t["ministries"])),
    }
    return {
        "updated_at": as_of, "summary": summary,
        "exclusion_reasons": [{"reason": k, "count": v} for k, v in sorted(reasons.items())],
        "coverage": followup_coverage(followups, as_of),
        "methodology_note": "검토 결과는 판정 당시의 발언, 화자와 출처가 일치할 때만 적용합니다. "
                            "대통령 발언에서 요청한 행동과 대상이 확인되는 경우를 과제로 묶습니다. "
                            "같은 날 복수 출처는 반복 지시로 세지 않습니다. 한 문단에 다른 요청이 있으면 과제를 나눕니다. "
                            "공식 문서에 해당 지시를 명시한 근거가 있어야 직접 연결합니다. "
                            "같은 조치를 별도로 확인한 경우에는 근거 문서 공개일을 표시합니다. 지시의 완료 여부는 따로 판단합니다. "
                            "자료에서 후속 조치를 확인하지 못한 경우에도 실제 미이행 여부는 알 수 없습니다.",
        "policies": tasks,
    }
