"""Run the existing collectors once and record actual completion/provenance."""
import json
import os
import subprocess
import sys
from datetime import datetime

from raw_store import KST, RAW_DIR, ROOT

COLLECTORS = ("collect_speeches.py", "collect_public_x.py", "collect_yonhap_news.py",
              "collect_policy_and_stats.py", "collect_official_stats.py")
EXPECTED_SOURCES = {"대통령실 연설문", "대통령실 브리핑", "대통령실 공식 SNS 게시판", "정책브리핑 연설문",
                    "대통령 공식 X", "대통령 공식 X (공개 링크·원문 확인)", "연합뉴스 (2차 출처)",
                    "관계 부처 후속 자료", "공식 통계 (ECOS)"}


def main():
    stamp = lambda: datetime.now(KST).isoformat(timespec="seconds")
    run_id = os.environ.get("GITHUB_RUN_ID")
    repo = os.environ.get("GITHUB_REPOSITORY")
    run = {"started_at": stamp(), "completed_at": None, "status": "running",
           "event": os.environ.get("GITHUB_EVENT_NAME", "local"),
           "schedule": os.environ.get("COLLECTION_SCHEDULE") or None,
           "commit": os.environ.get("GITHUB_SHA"),
           "url": f"https://github.com/{repo}/actions/runs/{run_id}" if repo and run_id else None,
           "collectors": []}
    target = RAW_DIR / "_collection_run.json"
    target.write_text(json.dumps(run, ensure_ascii=False, indent=2), encoding="utf-8")
    for script in COLLECTORS:
        result = subprocess.run([sys.executable, str(ROOT / "scripts" / script)], check=False)
        run["collectors"].append({"script": script, "exit_code": result.returncode})
    logs = json.loads((RAW_DIR / "_collection_log.json").read_text(encoding="utf-8"))
    # A zero process exit does not mean all sources were collected successfully.
    partial = not EXPECTED_SOURCES.issubset(logs) or any(c["exit_code"] != 0 for c in run["collectors"]) or any(
        e.get("status") != "ok" or e.get("last_run", "") < run["started_at"] for e in logs.values())
    run.update(completed_at=stamp(), status="partial" if partial else "ok")
    target.write_text(json.dumps(run, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
