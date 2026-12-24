import json
import sys
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_speeches as speeches
import raw_store


@pytest.mark.parametrize("fault, expected_calls", [("ConnectTimeout", 2), (429, 1), (403, 1), ("partial", 1), ("missing", 1), ("recover", 2)])
def test_stop_and_keep_last_archive(tmp_path, monkeypatch, fault, expected_calls):
    archive = tmp_path / "koreakr_speeches.json"
    archive.write_bytes(b'[{"source_id":"old"}]')
    log = tmp_path / "log.json"
    monkeypatch.setattr(raw_store, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", log)
    monkeypatch.setattr(speeches.time, "sleep", lambda _: None)
    monkeypatch.delenv("LEEGPT_INCREMENTAL", raising=False)
    calls = []

    def request(session, url, **kwargs):
        response = requests.Response()
        response.status_code = 200
        response.encoding = "utf-8"
        if "List" in url:
            if "pageIndex=1&" in url:
                calls.append(url)
                if fault == "ConnectTimeout" or (fault == "recover" and len(calls) == 1):
                    raise requests.ConnectTimeout()
                if isinstance(fault, int):
                    response.status_code = fault
                body = "".join(f'<tr><td>대통령</td><td><a href="?newsId={i}">제목</a></td><td>2026.11.02</td></tr>' for i in (1, 2))
            else:
                assert fault in ("partial", "missing", "recover") and "pageIndex=2&" in url
                body = ""
            html = f'<table class="table_list"><tbody>{body}</tbody></table>'
        else:
            html = '<div class="view_cont">검증용 본문 문단입니다.</div>'
            if fault == "partial" and url.endswith("=2"):
                response.status_code = 403
            if fault == "missing" and url.endswith("=2"):
                html = "no body"
        response._content = html.encode()
        return response

    monkeypatch.setattr(requests.Session, "get", request)
    monkeypatch.setattr(requests, "get", lambda *a, **k: request(None, *a, **k))
    assert speeches.collect_koreakr_speeches() == {"recover": 2, "missing": 1}.get(fault, 0)
    assert len(calls) == expected_calls
    state = json.loads(log.read_text(encoding="utf-8"))["정책브리핑 연설문"]
    if fault == "recover":
        assert state["status"] == "ok" and len(json.loads(archive.read_text(encoding="utf-8"))) == 3
    elif fault == "missing":
        assert state["status"] == "partial" and "last_success" not in state
        assert {r["source_id"] for r in json.loads(archive.read_text(encoding="utf-8"))} == {"old", "koreakr_speech_1"}
    else:
        assert archive.read_bytes() == b'[{"source_id":"old"}]'
        assert state["status"] == ("partial" if fault == "partial" else "error")
        assert state["fetched"] == int(fault == "partial")
        assert ("403" if fault == "partial" else str(fault)) in state["note"]


def test_policy_speech_incremental_plan_checks_all_new_and_rotates_saved():
    items = [("2026.12.15", "제목", f"?newsId={i}") for i in range(1, 416)]
    archive = {}
    for i in range(1, 414):
        key = f"koreakr_speech_{i}"
        archive[key] = dict(source_id=key, news_id=str(i), source_type="koreakr_speeches",
                            title="제목", published_date="2026-12-15", speech_date="2026-12-15",
                            url=f"https://www.korea.kr/briefing/speechView.do?newsId={i}",
                            paragraphs=["이전 검증 본문"], full_text="이전 검증 본문")
    archive["koreakr_speech_10"]["title"] = "수정 전"
    archive["koreakr_speech_11"]["full_text"] = ""
    archive["koreakr_speech_12"]["speech_date"] = "2026-12-14"
    seen = set()
    for d in range(1, 29):
        planned = speeches._speech_plan(items, archive, f"2026-12-{d:02}")
        ids = {int(speeches._speech_id(meta[2])) for meta in planned}
        assert {1, 2, 3, 4, 5, 6, 10, 11, 12, 414, 415} <= ids
        assert len(ids) <= 26
        seen.update(ids)
    assert seen == set(range(1, 416))


@pytest.mark.parametrize("blocked", [True, False])
def test_serial_requests_count_only_real_bodies(tmp_path, monkeypatch, blocked):
    archive = tmp_path / "koreakr_speeches.json"
    log = tmp_path / "log.json"
    monkeypatch.setattr(raw_store, "RAW_DIR", tmp_path)
    monkeypatch.setattr(raw_store, "LOG_PATH", log)
    monkeypatch.setattr(speeches.time, "sleep", lambda _: None)
    monkeypatch.setattr(speeches, "today_kst", lambda: "2026-12-24")
    queried = []

    def request(session, url, **kwargs):
        response = requests.Response()
        response.status_code = 200
        response.encoding = "utf-8"
        if "List" in url:
            body = ""
            if "pageIndex=1&" in url:
                body = "".join(f'<tr><td>대통령</td><td><a href="?newsId={i}">제목</a></td>'
                               '<td>2026.12.15</td></tr>' for i in range(1, 51))
            html = f'<table class="table_list"><tbody>{body}</tbody></table>'
        else:
            queried.append(url)
            html = '<div class="view_cont">검증용 본문 문단입니다.</div>'
            if blocked and len(queried) == 2:
                response.status_code = 429
        response._content = html.encode()
        return response

    monkeypatch.setattr(requests.Session, "get", request)
    if blocked:
        archive.write_bytes(b'[{"source_id":"existing"}]')
        assert speeches.collect_koreakr_speeches() == 0
        assert len(queried) == 2 and archive.read_bytes() == b'[{"source_id":"existing"}]'
        assert "429" in json.loads(log.read_text(encoding="utf-8"))["정책브리핑 연설문"]["note"]
    else:
        assert speeches.collect_koreakr_speeches() == 50
        queried.clear()
        count = speeches.collect_koreakr_speeches()
        assert count == len(queried) < 10
        state = json.loads(log.read_text(encoding="utf-8"))["정책브리핑 연설문"]
        assert state["fetched"] == count and state["total"] == 50 and state["new"] == 0
