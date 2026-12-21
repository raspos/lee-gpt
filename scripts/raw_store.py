#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
원본 수집 자료 안전 저장소

- 수집 결과를 기존 원본과 병합한다 (같은 키는 새 자료로 갱신, 이번에 못 가져온 과거 자료는 보존).
  → 한 번의 수집 실패·부분 수집이 기존 자료 삭제로 이어지지 않는다.
- 출처별 마지막 수집 시각·가져온 건수·신규 건수·실패 여부를 data/raw/_collection_log.json 에 기록한다.
- 날짜 정규화(일(日) 두 자리 보존)와 실행일 기준 종료일(KST)을 제공한다.
"""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
LOG_PATH = RAW_DIR / "_collection_log.json"
KST = timezone(timedelta(hours=9))


def today_kst() -> str:
    """실행일(KST) YYYY-MM-DD"""
    return datetime.now(KST).strftime("%Y-%m-%d")


def normalize_date(dt_str: str) -> str:
    """여러 날짜 표기를 YYYY-MM-DD 로. 일(日)은 두 자리를 우선 매칭한다 (예: 2026.11.23 → 2026-11-23)."""
    if not dt_str:
        return ""
    s = str(dt_str).strip()
    m = re.search(r"(202[5-9])[-./년\s]*(1[0-2]|0?[1-9])[-./월\s]*(3[01]|[12]\d|0?[1-9])(?!\d)", s)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return ""


def _load_log() -> Dict[str, Any]:
    if LOG_PATH.exists():
        try:
            return json.loads(LOG_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def record_run(source: str, fetched: int, status: str = "ok", note: str = "", new: Optional[int] = None, total: Optional[int] = None) -> None:
    log = _load_log()
    entry = log.get(source, {})
    entry.update({
        "last_run": datetime.now(KST).isoformat(timespec="seconds"),
        "fetched": fetched,
        "status": status,
        "note": note,
    })
    # A skipped or unavailable source must not inherit the previous insertion count.
    entry.pop("new", None)
    if new is not None:
        entry["new"] = new
    if total is not None:
        entry["total"] = total
    if status == "ok" and type(fetched) is int and fetched > 0:
        entry["last_success"] = entry["last_run"]
    log[source] = entry
    LOG_PATH.write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")


def safe_write_raw(filename: str, items: List[Dict[str, Any]], key: str = "source_id", sort_key: str = "speech_date", source_label: Optional[str] = None, *, partial_note: str = "") -> int:
    """기존 원본과 병합 저장. 반환값: 저장 후 전체 건수"""
    path = RAW_DIR / filename
    existing: List[Dict[str, Any]] = []
    if path.exists():
        try:
            existing = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            if partial_note:
                raise  # Never replace an unreadable archive with a partial result.
            existing = []
    merged: Dict[str, Dict[str, Any]] = {}
    for it in existing:
        k = it.get(key)
        if k:
            merged[k] = it
    new_count = 0
    for it in items:
        k = it.get(key)
        if not k:
            continue
        if partial_note and k in merged:
            continue  # Incomplete batches may add verified rows but never replace existing originals.
        if k not in merged:
            new_count += 1
        merged[k] = it
    out = list(merged.values())
    out.sort(key=lambda x: (x.get(sort_key) or "", x.get(key) or ""), reverse=True)
    status = "partial" if partial_note else ("ok" if items else "empty")
    if (new_count if partial_note else items) or not path.exists():
        path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    record_run(source_label or filename, fetched=len(items), status=status, new=new_count, total=len(out),
               note=partial_note or ("" if items else "이번 실행에서 가져온 자료가 없어 기존 원본을 그대로 보존"))
    return len(out)
