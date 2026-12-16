"""Refresh only the audit metadata; preserve corpus, quotes and analysis caches."""
import json

from collection_metadata import check_documents, collection_metadata
from raw_store import ROOT


def main():
    public = ROOT / "public" / "data"
    path = public / "data_transparency.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    docs = json.loads((public / "docs_meta.json").read_text(encoding="utf-8"))["documents"]
    audit = check_documents(docs)
    if data["counts"]["total_documents"] != audit["documents"]:
        raise ValueError("published document count mismatch")
    metadata = collection_metadata(docs)
    # A metadata-only push cannot become a new corpus generation or collection.
    for field in ("generated_at", "updated_at", "generation_commit"):
        metadata.pop(field)
    data.update(metadata, document_integrity=audit)
    feed_path = public / "x_posts.json"
    if feed_path.exists():
        feed = json.loads(feed_path.read_text(encoding="utf-8"))
        data["x_sync"] = {k: feed[k] for k in ("checked_at", "added", "pending", "status", "warnings")}
        data["x_sync"]["published"] = len(feed["posts"])
    data["collection_period"]["end_date"] = data["source_reference_date"]
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
