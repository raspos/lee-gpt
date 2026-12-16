"""Compare a Git snapshot and the regenerated public data. Run after npm run build.

    python scripts/verify_rebuild.py c98090b
"""
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from build_analytics_and_tracker import reviewed_link

ROOT = Path(__file__).resolve().parents[1]


def read(path, ref=None):
    raw = (subprocess.check_output(["git", "show", f"{ref}:{path}"], cwd=ROOT)
           if ref else (ROOT / path).read_bytes())
    return json.loads(raw)


def inspect(ref=None):
    def data(name):
        return read(f"public/data/{name}.json", ref)

    events = data("events")
    signal = data("signal")
    topics = data("topic_analyses")["topics"]["real-estate"]
    timelines = {d["slug"]: d for d in data("timelines")["domains"]}
    corpus = data("search_corpus")["paragraphs"]
    links = [(p["policy_id"], f) for p in data("tracker")["policies"] for f in p["related_followup_docs"]]
    counts = events["summary"]["counts"]
    print(ref or "rebuilt", counts)
    print("source split in last 30 days", events["summary"]["recent30"])
    for key in ("7d", "30d", "all"):
        p = signal["periods"][key]
        dist = Counter({t["type"]: t["count"] for t in p.get("directive_distribution", signal["directive_distribution"])})
        housing = next(row["count"] for row in p["categories"] if row["category"] == "부동산")
        print(key, p.get("total_segments"), p["total_directives"], dist["정책 시행"], dist["입법 검토"], housing)
    print("topic", topics["stats"]["remarkCount"], topics["stats"]["documentCount"])
    for slug in ("rent", "real-estate"):
        domain = timelines[slug]
        rows = domain["events"]
        print(slug, domain["total_speeches"], len(rows), "전세계", sum("전세계" in r["quote"] for r in rows))
    print("links", len(links), Counter((d["match_status"], d["explicit_citation"]) for _, d in links))
    published = data("docs_meta")["documents"]
    for url in ["mgmPvBz8", "2i27wGQS", "DUDbJ2gY"]:
        # A recovered X post can become the primary copy of a Blue House post.
        matching = {d["doc_id"] for d in published
                    if any(u.endswith(url) for u in [d["url"], *d.get("secondary_urls", [])])}
        paragraphs = [p for p in corpus if p["doc_id"] in matching or p["url"].endswith(url)]
        docs = {p["doc_id"] for p in paragraphs}
        cabinets = [m for m in signal["cabinet_meetings"] if m["doc_id"] in docs]
        archive = [e for e in events["events"] if any(s.get("docId") in matching or s["url"].endswith(url) for s in e["sources"])]
        print(url, "candidates/directives", len(paragraphs), sum(bool(p["dir"]) for p in paragraphs),
              "cabinet", len(cabinets), "event types", [e["type"] for e in archive],
              "archive segments", [(s["dir"], s["text"][:16]) for e in archive for s in e["segments"]][:4])
    return links


def main(ref):
    for name in ("president_speeches", "koreakr_speeches", "president_briefings",
                 "president_sns_board", "official_x_posts", "yonhap_news", "ministry_followup_docs"):
        path = f"data/raw/{name}.json"
        prior, current = read(path, ref), read(path)
        def records(rows):
            return Counter(json.dumps(d, sort_keys=True, ensure_ascii=False) for d in rows)
        assert not (records(prior) - records(current)), f"source lost or replaced in {path}"
        print("raw preserved", name, len(prior), len(current))
    old = inspect(ref)
    new = inspect()
    followups = {f["url"]: f for f in read("data/raw/ministry_followup_docs.json")}
    paragraphs = read("data/processed/paragraphs.json")
    current = {(policy, d["url"]) for policy, d in new if d["explicit_citation"]}
    for group in (old, new):
        checked = [(p, f["url"]) for p, f in group if f["match_status"].startswith("확정 연결")]
        assert all(u in followups for _, u in checked)
        qualified = {(p, u) for p, u in checked if u in followups
                     and reviewed_link(p, followups[u], paragraphs).get("evidence")}
        print("confirmed review", len(checked), "matched", len(qualified), sorted(qualified))
        assert qualified <= current
        if group is new:
            assert qualified == current and len(checked) == len(current)
    for path in (ROOT / "public/data").rglob("*.json"):
        assert path.read_bytes() == (ROOT / "docs/data" / path.relative_to(ROOT / "public/data")).read_bytes(), path
    print("PASS public/data matches docs/data")


if __name__ == "__main__":
    main(sys.argv[1])
