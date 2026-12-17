"""Document coverage must not imply an agency took action or published nothing."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from tracker_followups import usable_body
from tracker_pipeline import followup_coverage


def test_coverage_counts_documents_once_and_dates_only_available_bodies():
    notice = "“이 자료는 교육부의 보도자료를 전재하여 제공함을 알려드립니다.”"
    a = {"ministry": "교육부", "url": "https://www.korea.kr/a", "published_date": "2026-11-04",
         "full_text": notice}
    restored = {**a, "page_text": notice, "full_text": "교육부에서 후속 방안을 검토했다."}
    rows = [
        a, restored, restored,
        {**a, "url": "https://www.korea.kr/b", "published_date": "2026-12-01"},
        {**a, "url": "https://www.korea.kr/c", "ministry": "정부 합동·관계부처", "full_text": ""},
        {**a, "url": "https://www.korea.kr/d", "ministry": "", "full_text": None},
        {**restored, "url": "https://www.korea.kr/future", "published_date": "2026-12-02"},
        {**restored, "url": "https://www.korea.kr/invalid", "published_date": "2026-02-30"},
        {**restored, "url": " "},
    ]
    coverage = followup_coverage(rows, "2026-12-01")
    assert coverage == followup_coverage(reversed(rows), "2026-12-01")
    assert coverage["collected"] == 4 and coverage["usable"] == 1 and coverage["skipped"] == 3
    assert coverage["from"] == coverage["to"] == "2026-11-04"
    assert coverage["by_ministry"] == [
        {"ministry": "교육부", "collected": 2, "usable": 1, "skipped": 1, "last_usable_published": "2026-11-04"},
        {"ministry": "기관 미분류", "collected": 2, "usable": 0, "skipped": 2, "last_usable_published": ""},
    ]
    empty = followup_coverage([a], "2026-11-03")
    assert not empty["by_ministry"] and empty["from"] == empty["to"] == ""


def test_all_ministry_counts_match_collected_body_availability():
    raw = json.loads((ROOT / "data/raw/ministry_followup_docs.json").read_text(encoding="utf-8"))
    day = json.loads((ROOT / "public/data/tracker.json").read_text(encoding="utf-8"))["updated_at"]
    coverage = followup_coverage(raw, day)
    docs = {d["url"]: d for d in raw if d.get("url") and d.get("published_date")
            and d["published_date"] <= day}
    groups = coverage["by_ministry"]
    assert len(groups) == len({r["ministry"] for r in groups})
    assert sum(r["collected"] for r in groups) == len(docs)
    for field in ("collected", "usable", "skipped"):
        assert sum(r[field] for r in groups) == coverage[field]
    for row in groups:
        members = [d for d in docs.values()
                   if (d.get("ministry") or "기관 미분류").replace("정부 합동·관계부처", "기관 미분류") == row["ministry"]]
        dates = [d["published_date"] for d in members if usable_body(d.get("full_text"))]
        assert len(members) == row["collected"] == row["usable"] + row["skipped"]
        assert len(dates) == row["usable"]
        assert max(dates, default="") == row["last_usable_published"]
