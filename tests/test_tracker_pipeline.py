"""Replay arrivals from the real corpus without changing any generated files."""
from datetime import date, timedelta
import json
from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from tracker_pipeline import make_tracker  # noqa: E402
from tracker_followups import (  # noqa: E402
    POINTS, POINTS_MOU, POINTS_PLAN, POINTS_SPEECH,
    REVIEW_MEETINGS, REVIEW_ORDER, REVIEW_RECAP,
)


def read(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def replay():
    articles = {d["url"]: d for d in read("raw/ministry_followup_docs.json")
                if d["url"] in (POINTS_PLAN, POINTS_MOU, REVIEW_MEETINGS)}
    sources = {
        "points": (POINTS_SPEECH, "포인트의 활용 방법"),
        "supply": ("https://www.yna.co.kr/view/AKR20261020149251001", "2030년까지 3기 신도시"),
        "order": (REVIEW_ORDER, "전쟁을 선포"),
        "recap": (REVIEW_RECAP, "전쟁을 선포"),
    }
    rows = {key: p for p in read("processed/paragraphs.json") if p["is_directive"]
            for key, (url, text) in sources.items() if p["url"] == url and text in p["text"]}
    assert rows.keys() == sources.keys()
    doc_ids = {p["doc_id"] for p in rows.values()}
    docs = [d for d in read("processed/documents.json") if d["doc_id"] in doc_ids]

    def build(day, included, actions=()):
        paragraphs = [rows[key] for key in included]
        selected = {p["doc_id"] for p in paragraphs}
        # Isolate replay from unrelated corpus updates. Use the real source IDs
        # already accepted by speaker validation, never an edited directive.
        attribution = {"accepted": sorted({p["paragraph_id"] for p in paragraphs}), "rejected": {}}
        return make_tracker([d for d in docs if d["doc_id"] in selected], paragraphs,
                            [articles[url] for url in actions], day, attribution, briefings=[])
    return build


def tracked(result):
    return {t["policy_id"]: t for t in result["policies"] if t["task_status"] == "confirmed"}


def test_new_task_then_two_followups_and_duplicate_delivery(replay):
    first = replay("2026-06-30", ["points"])
    assert set(tracked(first)) == {POINTS}
    assert tracked(first)[POINTS]["unverified"]
    both = ["points", "supply"]
    added = replay("2026-10-20", both)
    assert added["summary"]["total_tracked_policies"] == len(tracked(added)) == 2
    assert added["summary"]["followup_unconfirmed_count"] == 2
    assert tracked(added)[POINTS]["directives"] == tracked(first)[POINTS]["directives"]

    announced = replay("2026-11-13", both, [POINTS_PLAN])
    card = tracked(announced)[POINTS]
    assert card["direct_link"] and card["announced_not_implemented"]
    assert card["policy_announced_date"] == "2026-11-13"
    assert announced["summary"]["followup_confirmed_count"] == 1
    assert announced["summary"]["verified_official_links_count"] == 1

    signed = replay("2026-11-30", both, [POINTS_PLAN, POINTS_MOU])
    after = tracked(signed)[POINTS]
    assert after["events"][:-1] == card["events"]
    assert (after["events"][-1]["stage"], after["events"][-1]["date"]) == ("업무협약", "2026-11-30")
    assert after["announced_not_implemented"] and not after["enforcement_date"]
    assert signed["summary"]["verified_official_links_count"] == 2
    assert signed["summary"]["followup_confirmed_count"] == 1
    assert signed["summary"]["followup_unconfirmed_count"] == 1
    assert tracked(signed).keys() == tracked(added).keys()
    again = replay("2026-11-30", both[::-1] * 2, [POINTS_MOU, POINTS_PLAN] * 2)
    assert again["policies"] == signed["policies"]
    assert again["summary"] == signed["summary"]
    assert again["coverage"] == signed["coverage"]


def test_deadline_and_recent_followup_are_inclusive_calendar_days(replay):
    initial = replay("2026-10-20", ["supply"])
    [task] = tracked(initial).values()
    due = date.fromisoformat(task["target_deadline"])
    assert due == date(2030, 12, 31)
    assert not tracked(replay(due.isoformat(), ["supply"]))[task["policy_id"]]["overdue"]
    late = tracked(replay((due + timedelta(days=1)).isoformat(), ["supply"]))[task["policy_id"]]
    assert late["overdue"] and late["overdue_deadlines"] == [due.isoformat()]
    assert tracked(replay("2026-12-29", ["points"], [POINTS_MOU]))[POINTS]["recent_followup"]
    assert not tracked(replay("2026-12-30", ["points"], [POINTS_MOU]))[POINTS]["recent_followup"]


def test_recap_does_not_count_as_a_second_directive(replay):
    result = replay("2026-10-23", ["order", "recap"], [REVIEW_MEETINGS])
    [task] = tracked(result).values()
    assert task["first_directive_date"] == task["latest_directive_date"] == "2026-10-15"
    assert len(task["directives"]) == 2 and task["repeat_directive_count"] == 1
    assert result["summary"]["repeat_directive_policies_count"] == 0
    assert [e["date"] for e in task["events"]] == ["2026-10-15", "2026-10-19"]
    assert task["direct_link"] and task["current_stage"] == "검토 확인"
