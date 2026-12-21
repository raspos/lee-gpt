"""Public collection provenance. Build time never stands in for collection time."""
import json
import os
from datetime import datetime

from raw_store import KST, RAW_DIR


EXPECTED_SOURCES = ("대통령실 연설문", "대통령실 브리핑", "대통령실 공식 SNS 게시판", "정책브리핑 연설문",
                    "대통령 공식 X", "대통령 공식 X (공개 링크·원문 확인)", "연합뉴스 (2차 출처)",
                    "관계 부처 후속 자료", "공식 통계 (ECOS)")


def timestamp(value):
    try:
        dt = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    return dt if dt.tzinfo is not None else None


def source_evidence(entry, run):
    """Counts are scoped to one attempt. Historical successes stay separate."""
    start, end = timestamp(run.get("started_at")), timestamp(run.get("completed_at"))
    attempt = timestamp(entry.get("last_run"))
    if not start or not end or not attempt or not start <= attempt <= end:
        return "unverified", None, None
    n = entry.get("fetched")
    if type(n) is not int or n < 0:
        return "unverified", None, None
    status = entry.get("status")
    if status in ("unavailable", "error", "partial"):
        return status, n, None
    if status == "unchanged" and n == 0:
        return "unchanged", 0, 0
    if status == "empty" and n == 0:
        return "empty", 0, None
    if status != "ok" or n == 0 or timestamp(entry.get("last_success")) != attempt:
        return "unverified", n, None
    new = entry.get("new")
    if new is not None and (type(new) is not int or not 0 <= new <= n):
        return "unverified", n, None
    return "observed", n, new


def source_summary(logs, run):
    observed = sum(source_evidence(logs.get(name, {}), run)[0] == "observed"
                   for name in EXPECTED_SOURCES)
    return {"observed": observed, "expected": len(EXPECTED_SOURCES)}


def check_documents(docs):
    """Validate the existing publishable corpus independently of the raw files."""
    if not docs:
        raise ValueError("empty document corpus")
    for key in ("doc_id", "url"):
        keys = [doc.get(key) for doc in docs]
        if any(not isinstance(k, str) or not k.strip() for k in keys):
            raise ValueError(f"missing {key}")
        if len(set(k.strip() for k in keys)) != len(keys):
            raise ValueError(f"duplicate {key}")
    return {"documents": len(docs), "unique_ids": len(docs), "unique_primary_urls": len(docs)}


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def collection_metadata(docs, raw_dir=RAW_DIR, now=None):
    generated = (now or datetime.now(KST)).astimezone(KST)
    logs = read_json(raw_dir / "_collection_log.json", {})
    run = read_json(raw_dir / "_collection_run.json", None)
    # Ignore malformed/future log timestamps rather than publishing them as facts.
    def valid(value):
        try:
            dt = datetime.fromisoformat(value)
            return dt.tzinfo is not None and dt <= generated
        except (TypeError, ValueError):
            return False

    attempts = [e["last_run"] for e in logs.values() if valid(e.get("last_run"))]
    last_attempt = max(attempts, key=datetime.fromisoformat) if attempts else None
    completed = run.get("completed_at") if run else None
    if not valid(completed):
        completed = None
    rows = []
    statuses = {"unchanged": "대조 완료 · 신규 본문 없음", "ok": "수집 기록 있음", "empty": "가져온 자료 없음 · 기존 자료 보존",
                "unavailable": "수집 불가 · 기존 자료 보존", "partial": "부분 수집 · 기존 자료 보존",
                "error": "수집 실패 · 기존 자료 보존"}
    checked_run = run if completed else {}
    coverage = source_summary(logs, checked_run)
    overall = checked_run.get("status", "unknown")
    if overall == "ok" and coverage["observed"] != coverage["expected"]:
        overall = "partial"
    current = dict(logs)
    for source in EXPECTED_SOURCES:
        current.setdefault(source, {})
    for source, entry in current.items():
        state, fetched, new = source_evidence(entry, checked_run)
        label = statuses.get(entry.get("status"), "수집 성공 기록 없음")
        if state == "observed":
            label = "이번 실행 수집 확인"
        elif (completed and valid(entry.get("last_run")) and timestamp(entry["last_run"]) > timestamp(completed)
              and entry.get("status") == "ok"):
            attempt = entry["last_run"]
            later, n, added = source_evidence(entry, {"started_at": attempt, "completed_at": attempt})
            if later == "observed":
                state, fetched, new = "supplemental", n, added
                label = "전체 수집 이후 별도 갱신 확인"
            else:
                label = "별도 수집 결과 미확인"
        elif entry.get("status") == "ok":
            label = "이번 실행 수집 미확인"
        rows.append({"source": source, "status": label, "observation": state, "added": new,
                     "last_run": entry.get("last_run") if valid(entry.get("last_run")) else None,
                     "last_success": entry.get("last_success") if valid(entry.get("last_success")) else None,
                     "note": entry.get("note", ""), "fetched": fetched})
    latest = max((d.get("speech_date", "") for d in docs), default="") or None
    return {
        "updated_at": generated.isoformat(timespec="seconds"),
        "generated_at": generated.isoformat(timespec="seconds"),
        "generation_commit": os.environ.get("GITHUB_SHA"),
        "source_reference_date": latest,
        "collection_last_attempt_at": last_attempt,
        "collection_completed_at": completed,
        "collection_status": overall,
        "source_coverage": coverage,
        "collection_run": run,
        "collection_logs": rows,
    }
