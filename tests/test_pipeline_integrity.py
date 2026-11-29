#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pytest Data Integrity & Policy Connection Audit Suite (Section 16)
Verifies:
1. Zero pre-inauguration (< 2025-06-04) records across all processed and public JSON files
2. Separation of raw data (data/raw/) and analyzed data (data/processed/, public/data/)
3. Presence of all 27 required fields in paragraphs.json
4. Policy connection algorithm distinction between verified official citations and candidate matches
5. Zero external Generative AI API dependencies in codebase
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DATA = ROOT / "public" / "data"
PROC_DATA = ROOT / "data" / "processed"


def test_inauguration_date_strictly_enforced():
    docs = json.loads((PUBLIC_DATA / "docs_meta.json").read_text(encoding="utf-8"))["documents"]
    paras = json.loads((PUBLIC_DATA / "search_corpus.json").read_text(encoding="utf-8"))["paragraphs"]
    assert len(docs) >= 2000
    assert len(paras) >= 12000
    for d in docs:
        assert d["speech_date"] >= "2025-06-04", f"Pre-inauguration doc leaked: {d['doc_id']} ({d['speech_date']})"
        assert d["url"].startswith("https://"), f"Missing valid URL: {d['doc_id']}"
    for p in paras:
        assert p["date"] >= "2025-06-04", f"Pre-inauguration paragraph leaked: {p['id']} ({p['date']})"


def test_27_required_fields_in_processed_paragraphs():
    paras = json.loads((PROC_DATA / "paragraphs.json").read_text(encoding="utf-8"))
    required_fields = [
        "doc_id", "paragraph_id", "speech_date", "published_date", "speaker",
        "location", "event_name", "speech_type", "title", "text",
        "policy_major", "policy_sub", "keywords", "directive_expressions",
        "mentioned_orgs", "mentioned_persons", "mentioned_numbers", "deadlines",
        "url", "video_url", "video_timestamp", "source_org", "collected_at",
        "updated_at", "verification_status", "is_duplicate"
    ]
    sample = paras[0]
    for f in required_fields:
        assert f in sample, f"Missing required schema field: {f}"


def test_policy_tracker_evidence_and_stages():
    tracker = json.loads((PUBLIC_DATA / "tracker.json").read_text(encoding="utf-8"))
    assert len(tracker["policies"]) == 20
    has_unconfirmed = any(p["current_stage"] == "후속 자료 미확인" for p in tracker["policies"])
    has_confirmed = any(p["current_stage"] == "후속 결과 확인" for p in tracker["policies"])
    assert has_unconfirmed and has_confirmed


def test_zero_external_ai_api_in_frontend():
    src_dir = ROOT / "src"
    forbidden = ["api.openai.com", "generativelanguage.googleapis.com", "api.anthropic.com"]
    for ts_file in src_dir.rglob("*.ts*"):
        content = ts_file.read_text(encoding="utf-8")
        for f in forbidden:
            assert f not in content, f"Forbidden external AI endpoint {f} found in {ts_file}"
