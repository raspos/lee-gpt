"""Public collection provenance. Build time never stands in for collection time."""
import json
import os
from datetime import datetime

from raw_store import KST, RAW_DIR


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
    statuses = {"ok": "수집 기록 있음", "empty": "가져온 자료 없음 · 기존 자료 보존",
                "unavailable": "수집 불가 · 기존 자료 보존", "partial": "부분 수집 · 기존 자료 보존",
                "error": "수집 실패 · 기존 자료 보존"}
    for source, entry in logs.items():
        rows.append({"source": source, "status": statuses.get(entry.get("status"), "상태 확인 필요"),
                     "last_run": entry.get("last_run") if valid(entry.get("last_run")) else None,
                     "last_success": entry.get("last_success") if valid(entry.get("last_success")) else None,
                     "note": entry.get("note", ""), "fetched": entry.get("fetched", 0)})
    if "공식 통계 (ECOS)" not in logs:
        rows.append({"source": "공식 통계 (ECOS / KOSIS)", "status": "수집 성공 기록 없음",
                     "last_run": None, "last_success": None, "fetched": 0,
                     "note": "기존 통계 자료 보존. ECOS 키와 API 수집 성공 여부를 확인해야 하며 KOSIS 직접 수집은 구현되지 않았습니다."})
    latest = max((d.get("speech_date", "") for d in docs), default="") or None
    return {
        "updated_at": generated.isoformat(timespec="seconds"),
        "generated_at": generated.isoformat(timespec="seconds"),
        "generation_commit": os.environ.get("GITHUB_SHA"),
        "source_reference_date": latest,
        "collection_last_attempt_at": last_attempt,
        "collection_completed_at": completed,
        "collection_status": run.get("status", "unknown") if completed else "unknown",
        "collection_run": run,
        "collection_logs": rows,
    }
