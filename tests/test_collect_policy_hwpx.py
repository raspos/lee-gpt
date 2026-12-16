"""Offline tests. The collector must not rewrite notice-only records on failure."""
import io
from pathlib import Path
import sys
import zipfile

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_policy_and_stats as collector  # noqa: E402


NOTICE = "“이 자료는 교육부의 보도자료를 전재하여 제공함을 알려드립니다.”"
URL = "https://www.korea.kr/briefing/pressReleaseView.do?newsId=156790669"
FILE = "/common/download.do?fileId=198595885&tblKey=GMN"
ROW = {"url": URL, "doc_type": "press_release", "news_id": "156790669",
       "doc_id": "koreakr_press_release_156790669", "published_date": "2026-11-25",
       "title": "교육부, 수능 시험지 보관기간 연장", "full_text": NOTICE, "summary": NOTICE}
XML = '<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="urn:hwp">' + (
    "<hp:p><hp:run><hp:t>시험지 </hp:t><hp:t>보관기간</hp:t></hp:run></hp:p>" * 18) + "</hs:sec>"


def archive(xml=XML):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as doc:
        doc.writestr("Contents/section0.xml", xml)
    return buf.getvalue()


class Response:
    status_code = 200
    headers = {}

    def __init__(self, text):
        self.text = text

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def iter_content(self, _):
        yield self.text


def mock_source(monkeypatch, href=FILE, content=None, status=200):
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        assert kwargs["allow_redirects"] is False
        if url == URL:
            return Response(f'<h1>{ROW["title"]}</h1><span class="date">2026.11.25</span>'
                            f'<a href="{href}">교육부 보도자료.hwpx</a><div class="view_cont">{NOTICE}</div>')
        assert url == "https://www.korea.kr" + FILE
        response = Response(archive() if content is None else content)
        response.status_code = status
        return response

    monkeypatch.setattr(collector.requests, "get", get)
    return calls


def test_recover_verified_hwpx_preserves_page_and_all_paragraphs(monkeypatch):
    calls = mock_source(monkeypatch)
    result = collector.recover_press_release(ROW)
    assert len(calls) == 2
    assert ROW["full_text"] == result["page_text"] == NOTICE
    assert result["full_text"].count("시험지 보관기간") == 18
    assert result["attachment_url"] == "https://www.korea.kr" + FILE
    assert collector.recover_press_release(result) is None
    assert len(calls) == 2


@pytest.mark.parametrize("href", ["//example.org/file.hwpx", "https://example.org" + FILE,
                                  FILE + "&url=https://example.org", "/other/download.do"])
def test_no_external_or_unexpected_download(monkeypatch, href):
    calls = mock_source(monkeypatch, href=href)
    assert collector.recover_press_release(ROW) is None
    assert calls == [URL]


@pytest.mark.parametrize("content", [
    b"not a zip", b"PK\x01", b"x" * 6_000_001,
    archive("x" * 8_000_001), archive("<not valid>"), archive(XML.encode("utf-16")),
    archive('<!DOCTYPE foo [<!ENTITY foo SYSTEM "file:///local">]>' + XML),
    archive('<!DOCTYPE foo [<!ENTITY foo "string">]>' + XML),
])
def test_refuse_corrupt_oversized_or_unsafe_attachments(monkeypatch, content):
    mock_source(monkeypatch, content=content)
    assert collector.recover_press_release(ROW) is None


def test_no_redirect_or_source_mismatch(monkeypatch):
    mock_source(monkeypatch, status=302)
    assert collector.recover_press_release(ROW) is None
    mock_source(monkeypatch)
    for key, wrong in (("title", "다른 보도자료"), ("published_date", "2026-11-24"),
                       ("url", "https://example.org"), ("doc_id", "invalid-id")):
        assert collector.recover_press_release({**ROW, key: wrong}) is None


def test_batch_skips_completed_and_advances_past_failures(monkeypatch):
    docs = [{**ROW, "news_id": str(i), "url": URL + str(i)} for i in (3, 1, 2)]
    seen = []
    monkeypatch.setattr(collector, "recover_press_release", lambda d: seen.append(d["news_id"]))
    initial = collector.recover_press_releases(docs, limit=1)
    assert initial == {"last_attempted_id": 1, "attempted": 1, "documents": []}
    collector.recover_press_releases(docs, limit=2, after_id=1, urls=[URL + "3"])
    assert seen == ["1", "3"]
    with pytest.raises(ValueError):
        collector.recover_press_releases(docs, limit=1000)
