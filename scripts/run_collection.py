"""Run the existing collectors once and record actual completion/provenance."""
import json
import os
import subprocess
import sys
from datetime import datetime

from collection_metadata import source_summary
from raw_store import KST, RAW_DIR, ROOT

COLLECTORS = ("collect_speeches.py", "collect_public_x.py", "collect_yonhap_news.py",
              "collect_policy_and_stats.py", "collect_official_stats.py")


def main():
    stamp = lambda: datetime.now(KST).isoformat(timespec="seconds")
    run_id = os.environ.get("GITHUB_RUN_ID")
    repo = os.environ.get("GITHUB_REPOSITORY")
    run = {"started_at": stamp(), "completed_at": None, "status": "running",
           "event": os.environ.get("GITHUB_EVENT_NAME", "local"),
           "schedule": os.environ.get("COLLECTION_SCHEDULE") or None,
           "commit": os.environ.get("GITHUB_SHA"),
           "url": f"https://github.com/{repo}/actions/runs/{run_id}" if repo and run_id else None,
           "mode": "incremental" if os.environ.get("LEEGPT_INCREMENTAL") else "scheduled",
           "collectors": []}
    target = RAW_DIR / "_collection_run.json"
    target.write_text(json.dumps(run, ensure_ascii=False, indent=2), encoding="utf-8")
    for script in COLLECTORS:
        env = os.environ.copy()
        if script != "collect_official_stats.py":
            for name in ("BOK_API_KEY", "ECOS_API_KEY", "KOSIS_API_KEY"):
                env.pop(name, None)
        result = subprocess.run([sys.executable, str(ROOT / "scripts" / script)], check=False, env=env)
        run["collectors"].append({"script": script, "exit_code": result.returncode})
    logs = json.loads((RAW_DIR / "_collection_log.json").read_text(encoding="utf-8"))
    # A zero process exit does not mean all sources were collected successfully.
    run["completed_at"] = stamp()
    coverage = source_summary(logs, run)
    partial = (coverage["observed"] != coverage["expected"] or
               any(c["exit_code"] != 0 for c in run["collectors"]))
    run["status"] = "partial" if partial else "ok"
    print(f"Source coverage {coverage['observed']}/{coverage['expected']} ({run['status']})")
    target.write_text(json.dumps(run, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
