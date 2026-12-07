"""Refresh only the audit metadata; preserve corpus, quotes and analysis caches."""
import json

from collection_metadata import collection_metadata
from raw_store import ROOT


def main():
    public = ROOT / "public" / "data"
    path = public / "data_transparency.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    docs = json.loads((public / "docs_meta.json").read_text(encoding="utf-8"))["documents"]
    data.update(collection_metadata(docs))
    data["collection_period"]["end_date"] = data["source_reference_date"]
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
