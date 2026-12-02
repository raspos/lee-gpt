import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from collect_public_x import discover, verified_record

PID = "2126481199195644370"
URL = "https://x.com/Jaemyung_Lee/status/" + PID

def test_discover_only_president_status():
    html = f'<a href="/Jaemyung_Lee/status/{PID}">a</a><a href="https://x.com/other/status/{PID}">b</a><a href="https://example.com/Jaemyung_Lee/status/{PID}">c</a>'
    assert discover(html, "https://www.instalker.org/Jaemyung_Lee") == {PID}

def test_verified_author_post_and_truncation():
    def payload(text, author="https://x.com/Jaemyung_Lee", link=URL):
        return {"author_url": author, "html": f'<blockquote class="twitter-tweet"><p>{text}</p> &mdash; 대통령 <a href="{link}">November 29, 2026</a></blockquote>'}
    body = "국민의 삶을 위한 정책의 실제 이행 여부를 확인하겠습니다."
    row = verified_record(payload(body), PID, "https://www.instalker.org/Jaemyung_Lee")
    assert row and row["full_text"] == body and row["url"] == URL
    assert verified_record(payload(body + "…"), PID, "index") is None
    assert verified_record(payload(body, author="https://x.com/other"), PID, "index") is None
    assert verified_record(payload(body, link="https://x.com/other/status/" + PID), PID, "index") is None
