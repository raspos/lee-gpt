from contextlib import nullcontext
from pathlib import Path
import sys
from types import SimpleNamespace
from urllib.parse import urljoin

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import x_discovery as xd

PID = "2132980780930650527"
OTHER = "2132977485231071706"
PROFILE = f'<a class="tweet-link" href="/Jaemyung_Lee/status/{PID}#m">링크</a>'
FEED = f'<div data-post="batbat_field/12"><a href="https://x.com/Jaemyung_Lee/status/{OTHER}?s=20">링크</a></div>'


class Session:
    headers = {"User-Agent": "DataBrew-LeeGPT/1.0"}

    def __init__(self):
        self.calls = []
        self.pages = {
            urljoin(xd.PROFILE, "/robots.txt"): "User-agent: *\nDisallow: /search",
            urljoin(xd.FEED, "/robots.txt"): 404,
            xd.PROFILE: PROFILE,
            xd.FEED: FEED,
        }

    def get(self, url, **kwargs):
        assert not kwargs["allow_redirects"] and kwargs["stream"]
        self.calls.append(url)
        page = self.pages[url]
        if isinstance(page, Exception):
            raise page
        return nullcontext(SimpleNamespace(
            status_code=page if isinstance(page, int) else 200,
            iter_content=lambda size: iter([str(page).encode()]),
        ))


def test_exact_account_links_only_and_first_source_wins():
    session = Session()
    session.pages[xd.PROFILE] += (
        PROFILE.replace("Jaemyung_Lee", "another_user").replace(PID, OTHER)
        + PROFILE.replace('href="/', 'href="https://example.org/').replace(PID, OTHER)
        + PROFILE.replace("tweet-link", "quote-link").replace(PID, OTHER)
        + '<a href="https://example.org/Jaemyung_Lee?cursor=A">bad</a>'
    )
    session.pages[xd.FEED] += (
        FEED.replace(OTHER, PID)
        + FEED.replace("x.com", "x.com.evil.org").replace(OTHER, "2" * 19)
        + FEED.replace("Jaemyung_Lee", "another_user").replace(OTHER, "3" * 19)
        + FEED.replace("batbat_field", "foreign").replace(OTHER, "4" * 19)
        + '<a href="/s/another_channel?before=15">bad</a>'
    )
    counts = {}
    links, errors = xd.discover_additional(session, counts=counts)
    assert counts == {"Nitter": 1, "Telegram": 2}
    assert not errors
    assert links == {PID: xd.PROFILE + "/status/" + PID, OTHER: "https://t.me/batbat_field/12"}


def test_bounds_and_cycle_protection(monkeypatch):
    monkeypatch.setattr(xd.time, "sleep", lambda _: None)
    monkeypatch.delenv("LEEGPT_X_BACKFILL", raising=False)
    session = Session()
    session.pages[xd.PROFILE] += '<a href="/Jaemyung_Lee?cursor=DAAHCgAB%5F%2D8">older</a>'
    session.pages[xd.PROFILE + "?cursor=DAAHCgAB%5F%2D8"] = (
        PROFILE.replace(PID, "5" * 19) + '<a href="/Jaemyung_Lee?cursor=next">older</a>'
    )
    session.pages[xd.FEED] += '<a href="/s/batbat_field?before=12">older</a>'
    session.pages[xd.FEED + "?before=12"] = session.pages[xd.FEED].replace(OTHER, "6" * 19)
    links, errors = xd.discover_additional(session)
    assert not errors and set(links) == {PID, OTHER, "5" * 19, "6" * 19}
    assert len(session.calls) == 6
    monkeypatch.setenv("LEEGPT_X_BACKFILL", "1")
    session.pages[xd.PROFILE + "?cursor=next"] = PROFILE.replace(PID, "7" * 19)
    assert "7" * 19 in xd.discover_additional(session)[0]


@pytest.mark.parametrize("robots", [403, 302, "User-agent: *\nDisallow: /Jaemyung_Lee"])
def test_robots_blocks_access_without_disabling_other_origin(robots):
    session = Session()
    session.pages[urljoin(xd.PROFILE, "/robots.txt")] = robots
    counts = {}
    links, errors = xd.discover_additional(session, counts=counts)
    assert counts == {"Telegram": 1}
    assert xd.PROFILE not in session.calls and set(links) == {OTHER}
    assert len(errors) == 1 and "Nitter" in errors[0]


@pytest.mark.parametrize("page", [302, 429, requests.Timeout(), "login", "b" * 2_000_001])
def test_feed_failure_keeps_profile_candidates(page):
    session = Session()
    session.pages[xd.FEED] = page
    links, errors = xd.discover_additional(session)
    assert set(links) == {PID}
    assert len(errors) == 1 and "Telegram" in errors[0]
