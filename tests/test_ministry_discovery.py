"""A search hit is a lead, never a confirmed policy action."""
from datetime import date, timedelta
import json
from pathlib import Path
import sys
from types import SimpleNamespace

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from ministry_discovery import discover_candidates, list_candidates, plan_queries

TODAY = date(2026, 12, 16)
START = "2025-08-30"


def task(title="강릉 가뭄 주민 불편 해소를 위한 정부 자원 동원", **kwargs):
    return {"title": title, "first_directive_date": START, "task_status": "confirmed",
            "followup_status": "none", **kwargs}


def test_queries_prioritize_unmatched_concrete_tasks_and_group_same_subject():
    rows = [task(), task("강릉시 가뭄 재난사태 선포"), task("전 부처 추진 계획 점검"),
            task("강릉 가뭄 대책", first_directive_date="2026-11-10"),
            task("초안전사회", followup_status="direct"),
            task("초안전사회", task_status="candidate"),
            task("초안전사회", followup_status="action"),
            task("초안전사회", first_directive_date="2027-01-05"),
            task("초안전사회", first_directive_date="")]
    planned = plan_queries(rows, TODAY, 6)
    assert len(planned) == 1 and planned[0][:2] == ("강릉 가뭄", START)
    assert plan_queries(rows[::-1], TODAY, 6) == planned
    assert {plan_queries(rows, TODAY + timedelta(days=i), 6)[0][2] for i in range(2)} & {"2025-09-13"}


def test_rotation_covers_all_subjects_and_uses_both_date_ranges():
    titles = ["강릉 가뭄", "민원 서류 수수료", "국정자원 화재", "대전 공장 화재", "쓰레기봉투"]
    rows = [task(title) for title in titles]
    seen = set()
    for offset in range(5):
        day = TODAY + timedelta(days=offset)
        queries = plan_queries(rows, day, 2)
        assert len(queries) == 2
        seen.update((term, end == day.isoformat()) for term, start, end in queries)
    assert len(seen) == 10
    assert ("종량제봉투", True) in seen
    assert ("국가정보자원관리원", False) in seen


def article(nid, title="강릉시 가뭄 대책", day="2025-09-01", path="news/policyNews"):
    return (f'<li><a href="/{path}View.do?newsId={nid}&amp;pageIndex=1">'
            f'<strong>{title}</strong><span class="source"><span>{day}</span></span></a></li>')


def test_only_canonical_in_range_relevant_results():
    html = (article(1).replace("<li>", "<div>").replace("</li>", "</div>") +
            article(2, "강릉 교통") + article(3, "우박 피해") +
            article(4, day="2025-08-29") + article(5, day="2026-12-17") +
            article(6, path="briefing/pressRelease") + article(7).replace('href="/', 'href="https://elsewhere/') +
            article(8, "<span>강</span>릉 가뭄 대응") + article("123x"))
    hits = list(list_candidates(html, "news/policyNews", "강릉 가뭄", START, TODAY.isoformat()))
    assert hits == [("8", ("https://www.korea.kr/news/policyNewsView.do?newsId=8", "policy_news"))]


def test_no_overwrite_and_requests_are_bounded(monkeypatch, tmp_path):
    monkeypatch.setattr("ministry_discovery.time.sleep", lambda _: None)
    tracker = tmp_path / "tracker.json"
    tracker.write_text(json.dumps({"policies": [task()]}), encoding="utf-8")
    url = "https://www.korea.kr/news/policyNewsView.do?newsId="
    calls = []

    def get(endpoint, **kwargs):
        calls.append((endpoint, kwargs["params"]["endDate"]))
        assert kwargs["params"]["srchWord"] == "강릉 가뭄"
        assert kwargs["params"]["startDate"] == START
        if "pressRelease" in endpoint:
            raise requests.Timeout
        return SimpleNamespace(status_code=200, text="".join(article(n) for n in [1, 2, 2, 3, 4]))

    res = discover_candidates(SimpleNamespace(get=get), tracker, [url + "1"], TODAY.isoformat())
    ids = ("4", "3") if calls[0][1] < TODAY.isoformat() else ("2", "3")
    assert res == {nid: (url + nid, "policy_news") for nid in ids}
    assert len(calls) == 2
    assert discover_candidates(None, tmp_path / "absent.json", [], TODAY.isoformat()) == {}


def test_rate_limit_stops_listing(tmp_path, monkeypatch):
    monkeypatch.setattr("ministry_discovery.time.sleep", lambda _: None)
    tracker = tmp_path / "tracker.json"
    tracker.write_text(json.dumps({"policies": [task(), task("무더위쉼터")]}), encoding="utf-8")
    calls = []

    def get(endpoint, **kwargs):
        calls.append(endpoint)
        return SimpleNamespace(status_code=429)

    assert discover_candidates(SimpleNamespace(get=get), tracker, [], TODAY.isoformat()) == {}
    assert len(calls) == 1
