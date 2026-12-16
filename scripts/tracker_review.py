"""Apply editorial decisions to the exact candidate, never to a topic or a row number."""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
LEDGER = HERE / "tracker_reviews.jsonl"


def fingerprint(row):
    # Upstream collectors may renumber documents and paragraphs on every run.
    fields = ("url", "date", "speaker", "attribution", "text", "action")
    return sha256("\n".join(row.get(k, "") for k in fields).encode()).hexdigest()


def load_reviews():
    entries = [json.loads(line) for line in LEDGER.read_text(encoding="utf-8").splitlines() if line]
    lookup = {entry["source"]: entry for entry in entries}
    if len(lookup) != len(entries) or len({e["id"] for e in entries}) != len(entries):
        raise ValueError("후보 검토 기록 중복")
    return lookup


def _supported(row, decision, texts):
    target, action = decision["target"], decision["action"]
    quote = decision.get("context", "")
    return (row["speaker"] in ("이재명 대통령", "대통령", "이 대통령")
            and action and action in row["text"] and target
            and (target in row["text"] or target in quote)
            and (not quote or any(quote in text for text in texts))
            and (not decision.get("deadline") or decision["deadline"] >= row["date"]))


def _promote(policy, decision):
    row, = policy["directives"]
    row.update(target=decision["target"], action=decision["action"], kind=decision["kind"],
               status="confirmed", reason="", deadline=decision.get("deadline", ""),
               deadline_text=decision.get("deadline_text", ""))
    if decision.get("context"):
        row.update(target_evidence=decision["context"], target_source_url=row["url"])
    policy.update(task_status="confirmed", title=decision["note"], target_deadline=row["deadline"],
                  ministries=sorted(set(decision.get("ministries", []))))


def apply_reviews(tasks, docs, briefings=None, ledger=None):
    ledger = load_reviews() if ledger is None else ledger
    by_doc = {d["doc_id"]: d.get("full_text", "") for d in docs}
    if briefings is None:
        path = HERE.parent / "data/raw/president_briefings.json"
        briefings = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    raw = {d["url"]: d.get("full_text", "") for d in briefings}
    seen = set()
    for task in tasks[:]:
        if task["task_status"] != "candidate" or len(task["directives"]) != 1:
            continue
        row, = task["directives"]
        key = fingerprint(row)
        entry = ledger.get(key)
        if not entry or key in seen:
            continue
        outcome = entry["outcome"]
        if outcome == "confirmed":
            texts = (by_doc.get(row["doc_id"], ""), raw.get(row["url"], ""))
            if "speaker_evidence" in entry:
                prior = entry["speaker_evidence"]
                if ("이 대통령은" not in prior or prior + "\n\n" + row["text"] not in texts[1]
                        or row["attribution"] != "reported_quote"):
                    continue
                row.update(speaker="이재명 대통령", speaker_evidence=prior)
            actions = [entry] + ([entry["extra"]] if "extra" in entry else [])
            if not all(_supported(row, a, texts) for a in actions):
                continue  # Context changed. Send the record back to the open queue.
            if "extra" in entry:
                split = deepcopy(task)
                split.update(policy_id="DIR-" + sha256((key + "/2").encode()).hexdigest()[:16].upper(),
                             aliases=[], split_from=task["policy_id"])
                _promote(split, entry["extra"])
                tasks.append(split)
            _promote(task, entry)
        elif outcome in {"excluded", "held", "duplicate"}:
            task.update(task_status=outcome, title=entry["note"], ministries=[], target_deadline="")
            row.update(status=outcome, reason=entry["note"], deadline="", deadline_text="",
                       target="", action="", kind="검토 문단")
        else:
            raise ValueError("잘못된 후보 판정 " + outcome)
        seen.add(key)
        task["review"] = {"outcome": outcome, "note": entry["note"], "source": key}
        if entry.get("link"):
            task["review"]["link"] = entry["link"]
        if task["policy_id"] != entry["id"] and entry["id"] not in task["aliases"]:
            task["aliases"].append(entry["id"])

    index = {k: p for p in tasks for k in [p["policy_id"], *p["aliases"]]}
    for p in tasks:
        review = p.get("review")
        if not review or not review.get("link"):
            continue
        linked = index.get(review["link"])
        visited = {p["policy_id"]}
        while linked and linked["task_status"] == "duplicate" and linked["policy_id"] not in visited:
            visited.add(linked["policy_id"])
            linked = index.get(linked.get("review", {}).get("link"))
        if not linked or linked["policy_id"] in visited:
            review.pop("link")
        else:
            review["link"] = linked["policy_id"]
        if review["outcome"] == "confirmed" and "link" in review:
            # A separately dated renewal has its own review and address. Its
            # evidence belongs to the parent, which is counted just once.
            if linked["task_status"] != "confirmed":
                review.pop("link")
                continue
            parent = linked["directives"]
            for row in p["directives"]:
                if not any(d["paragraph_id"] == row["paragraph_id"] for d in parent):
                    parent.append(row)
            parent.sort(key=lambda d: (d["directive_date"], d["date"], d["paragraph_id"]))
            linked["ministries"] = sorted(set(linked["ministries"] + p["ministries"]))
            linked["target_deadline"] = next((d["deadline"] for d in reversed(parent) if d["deadline"]), "")
            p["task_status"] = "additional"
    return dict(Counter(t["review"]["outcome"] for t in tasks if "review" in t))
