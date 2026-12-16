"""CI check after the scheduled job. Old archive data is never purged on failure."""
import json
from datetime import datetime, timedelta
from raw_store import KST, ROOT, RAW_DIR


def check(feed, run, now):
    stamp = datetime.fromisoformat(feed["checked_at"])
    start = datetime.fromisoformat(run["started_at"])
    if (not feed["posts"] or stamp < start or stamp > now + timedelta(minutes=5)
            or now - stamp > timedelta(hours=48) or feed["status"] == "failed"):
        raise ValueError("X 수집 실패 또는 갱신 지연. 기존 검증 자료 유지")
    if not any(r["script"] == "collect_public_x.py" and r["exit_code"] == 0 for r in run["collectors"]):
        raise ValueError("공개 X 수집기 실행 실패")
    if feed["status"] == "partial":
        print("::warning::X 수집 일부 제한. 검증 보류", feed["pending"])


if __name__ == "__main__":
    check(json.loads((ROOT / "public/data/x_posts.json").read_text(encoding="utf-8")),
          json.loads((RAW_DIR / "_collection_run.json").read_text(encoding="utf-8")), datetime.now(KST))
