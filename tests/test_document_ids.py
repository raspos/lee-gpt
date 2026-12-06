import importlib.util
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent / 'scripts'
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location('build_nlp_corpus', SCRIPTS / 'build_nlp_corpus.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_published_ids_survive_new_backfilled_and_reordered_sources():
    old = {'url': 'https://example.com/old', 'speech_date': '2026-11-29', 'doc_id': 'DOC-20261129-0004'}
    new = {'url': 'https://example.com/new', 'speech_date': '2026-12-07'}
    backfill = {'url': 'https://example.com/backfill', 'speech_date': '2025-07-01'}
    ids = module.assign_document_ids([new, old, backfill], [old])
    assert ids[1] == old['doc_id']
    assert len(set(ids)) == 3
    saved = [dict(doc, doc_id=doc_id) for doc, doc_id in zip([new, old, backfill], ids)]
    assert module.assign_document_ids([backfill, old, new], saved) == list(reversed(ids))


def test_secondary_source_retains_id_when_primary_source_changes():
    old = {'url': 'https://example.com/a', 'secondary_urls': ['https://example.com/b'],
           'speech_date': '2026-11-29', 'doc_id': 'DOC-20261129-0004'}
    replacement = {'url': 'https://example.com/b', 'speech_date': '2026-11-29'}
    assert module.assign_document_ids([replacement], [old]) == [old['doc_id']]
