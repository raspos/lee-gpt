"""Check extraction without a network connection or writing generated files."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from tracker_directives import build_directive_tasks


def paragraph(key, text, **kwargs):
    return {
        "paragraph_id": f"{key}-P01", "doc_id": key, "text": text, "is_directive": True,
        "speaker": "이재명 대통령", "speech_date": "2026-11-01",
        "url": f"https://www.president.go.kr/briefings/{key}",
        "policy_major": ["부동산"], "keywords": ["공공주택"], **kwargs,
    }


class DirectiveTasksTest(unittest.TestCase):
    def test_deduplicate_same_followup_across_dates_keep_provenance(self):
        first = paragraph("a", "이 대통령은 국토부에 공공주택 공급 방안을 검토하라고 지시했다.")
        later = paragraph("b", "국토교통부에 공공주택 공급 방안을 검토해 달라고 주문했습니다.",
                          speech_date="2026-11-08", secondary_urls=["https://www.korea.kr/news/b"])
        previous, = build_directive_tasks([], [first])
        current, = build_directive_tasks([], [later, first, first])
        self.assertEqual(previous["policy_id"], current["policy_id"])
        self.assertEqual(current["task_status"], "confirmed")
        self.assertEqual(current["ministries"], ["국토교통부"])
        self.assertEqual([d["kind"] for d in current["directives"]], ["검토 지시"] * 2)
        for original, record in zip([first, later], current["directives"]):
            self.assertEqual(record["text"], original["text"])
            self.assertEqual(record["date"], original["speech_date"])
            self.assertEqual(record["url"], original["url"])
            self.assertIn(record["action"], original["text"])
        self.assertEqual(current["directives"][1]["secondary_urls"], later["secondary_urls"])
        self.assertEqual([current], build_directive_tasks([], [first, later]))

    def test_distinct_owners_and_actions(self):
        rows = [paragraph(str(i), f"{target}에 공공주택 공급 방안을 {action}하라고 지시했다.")
                for i, (target, action) in enumerate([("국토부", "검토"), ("국토부", "보고"), ("행안부", "검토")])]
        tasks = build_directive_tasks([], rows)
        self.assertEqual(len({t["policy_id"] for t in tasks}), len(rows))
        self.assertTrue(all(t["task_status"] == "confirmed" for t in tasks))

    def test_no_assignment_from_chair_report_author_or_mentions(self):
        order = "행정안전부에 시설 안전을 점검하라고 지시했습니다."
        flagged = [
            paragraph("x", order, chair="이재명 대통령", speaker="임광현 비서실장"),
            paragraph("y", "임광현 비서실장은 " + order, author="이재명 대통령"),
            paragraph("z", "피해 복구 방안을 검토해 달라고 주문했습니다.", mentioned_orgs=["국토교통부"]),
            paragraph("w", "각 부처에 더욱 최선을 다해 달라고 당부했다."),
            paragraph("u", "현장에서 수고해 주시는 분들께 감사드립니다."),
            paragraph("v", order, url=""),
        ]
        tasks = build_directive_tasks([], flagged + [paragraph("off", order, is_directive=False)])
        self.assertEqual(len(tasks), len(flagged))
        for task in tasks:
            self.assertEqual(task["task_status"], "candidate")
            self.assertTrue(task["directives"][0]["reason"])
        missing = next(t for t in tasks if t["directives"][0]["doc_id"] == "z")
        self.assertEqual(missing["ministries"], [])
        self.assertEqual(missing["directives"][0]["target"], "")

    def test_explicit_deadline_is_request_specific(self):
        first = "교육부에 2027년 2월 10일까지 학교 안전 실태를 조사하라고 지시했습니다."
        second = "국토부에 주택 공급 방안을 신속히 보고하라고 지시했습니다."
        row = paragraph("d", first + " " + second, directive_expressions=[first, second])
        tasks = {task["directives"][0]["target"]: task for task in build_directive_tasks([], [row])}
        self.assertEqual(tasks["교육부"]["target_deadline"], "2027-02-10")
        self.assertEqual(tasks["국토부"]["target_deadline"], "")
        self.assertEqual(tasks["교육부"]["directives"][0]["deadline_text"], "2027년 2월 10일까지")
        self.assertEqual(tasks["국토부"]["directives"][0]["text"], row["text"])

    def test_quoted_and_indirect_requests_do_not_double_count_planned_orders(self):
        press = paragraph("news", '아울러 LH에 "2030년까지 계획한 건설형 공적주택 50만호 발주 계획을 초과 달성하라"고 당부했다.')
        briefing = paragraph("official", '이재명 대통령은 “재정이 부족해서 공급을 못하는 일이 없도록 하라”고 재차 강조하며, '
                             'LH가 2030년까지 계획한 건설형 공적주택 50만 호 발주 계획을 초과 달성하도록 당부했습니다.')
        task, = build_directive_tasks([], [press, briefing])
        self.assertEqual(task["task_status"], "confirmed")
        self.assertEqual(task["ministries"], ["한국토지주택공사"])
        self.assertEqual(len(task["directives"]), 2)
        self.assertEqual(task["target_deadline"], "")  # The plan's horizon alone is not a new deadline.

    def test_separate_requests_in_one_sentence(self):
        text = "이 대통령은 교육부에 학교 안전을 점검하라고 지시했고, 행안부에 화재 대책을 마련하라고 지시했습니다."
        tasks = build_directive_tasks([], [paragraph("two", text)])
        self.assertEqual({t["directives"][0]["target"] for t in tasks}, {"교육부", "행안부"})
        self.assertTrue(all(t["task_status"] == "confirmed" for t in tasks))

    def test_do_not_assume_the_sender_is_a_recipient(self):
        row = paragraph("self", "정부는 모든 수단을 가지고 있으니 다주택을 해소하기 바랍니다.")
        task, = build_directive_tasks([], [row])
        self.assertEqual(task["task_status"], "candidate")
        self.assertEqual(task["directives"][0]["target"], "")

    @unittest.skipUnless((ROOT / "data/processed/paragraphs.json").exists(), "requires processed corpus")
    def test_all_existing_flags_retained_and_repeat_build_stable(self):
        paras = json.loads((ROOT / "data/processed/paragraphs.json").read_text(encoding="utf-8"))
        docs = json.loads((ROOT / "data/processed/documents.json").read_text(encoding="utf-8"))
        tasks = build_directive_tasks(docs, paras)
        self.assertEqual(tasks, build_directive_tasks(docs, reversed(paras)))
        ids = {p["paragraph_id"] for p in paras if p["is_directive"]}
        self.assertEqual(ids, {d["paragraph_id"] for t in tasks for d in t["directives"]})
        for official, news in [
            ("0JFiqCKn", "AKR20260825075751001"), ("0JFiqCKn", "AKR20260825072600001"),
            ("VWs7hWnq", "AKR20261120110200001"), ("DUg9J2gY", "AKR20261130108951001"),
        ]:
            paired = [t for t in tasks if t["directives"][0]["url"].endswith(official)
                      and any(r["url"].endswith(news) for r in t["directives"])]
            self.assertEqual(len(paired), 1, news)
            records = paired[0]["directives"]
            self.assertEqual(len({r["directive_date"] for r in records}), 1)
            if official == "DUg9J2gY":
                self.assertEqual({r["kind"] for r in records}, {"검토 지시"})
        for task in tasks:
            self.assertFalse(task["title"].startswith("…") and task["title"] not in task["directives"][0]["text"])
            for row in task["directives"]:
                if row.get("date_source_url"):
                    self.assertLess(row["directive_date"], row["date"])
                    self.assertIn(row["date_source_url"], {d["url"] for d in task["directives"]})
        for task in tasks:
            self.assertEqual(len({d["paragraph_id"] for d in task["directives"]}), len(task["directives"]))
            for d in task["directives"]:
                if d["status"] == "confirmed":
                    self.assertTrue(d["url"] and d["date"] and d["speaker"])
                    self.assertTrue(d["target"] and d["action"])
                    self.assertIn(d["action"], d["text"])
                    self.assertIn(d["target"], d["text"])

    @unittest.skipUnless((ROOT / "data/processed/paragraphs.json").exists(), "requires processed corpus")
    def test_retrospective_order_requires_both_briefings_and_exact_recipient(self):
        paras = json.loads((ROOT / "data/processed/paragraphs.json").read_text(encoding="utf-8"))
        followups = json.loads((ROOT / "data/raw/ministry_followup_docs.json").read_text(encoding="utf-8"))
        paragraphs = [p for p in paras if p["url"].endswith(("LjQjVdhs", "i0BwdjIg")) and "특단의 대책" in p["text"]]
        docs = [d for d in followups if d["url"].endswith("XvKmtZbh")]
        task, = build_directive_tasks([], paragraphs, docs)
        self.assertEqual(task["task_status"], "confirmed")
        self.assertEqual([d["date"] for d in task["directives"]], ["2026-10-15", "2026-10-23"])
        self.assertEqual({d["directive_date"] for d in task["directives"]}, {"2026-10-15"})
        for d in task["directives"]:
            self.assertEqual(d["target"], "관계부처")
            self.assertIn(d["target_evidence"], docs[0]["full_text"])
        for partial, sources in [(paragraphs[:1], docs), (paragraphs, [{**docs[0], "full_text": "관련 부처 회의"}])]:
            self.assertTrue(all(t["task_status"] == "candidate" for t in build_directive_tasks([], partial, sources)))

    @unittest.skipUnless((ROOT / "data/processed/paragraphs.json").exists(), "requires processed corpus")
    def test_exam_repetition_requires_a_new_official_order(self):
        docs = json.loads((ROOT / "data/processed/documents.json").read_text(encoding="utf-8"))
        paras = json.loads((ROOT / "data/processed/paragraphs.json").read_text(encoding="utf-8"))
        followups = json.loads((ROOT / "data/raw/ministry_followup_docs.json").read_text(encoding="utf-8"))
        inputs = [p for p in paras if p["url"].endswith(("VWs7hWnq", "AKR20261124068151001"))
                  and "의심 사례" in p["text"]]
        release = [d for d in followups if d["url"].endswith("148976388")]
        task, = build_directive_tasks(docs, inputs, release)
        self.assertEqual([(r["directive_date"], r["target"]) for r in task["directives"]],
                         [("2026-11-20", "관계 당국"), ("2026-11-24", "범정부")])
        self.assertIn(task["directives"][1]["target_evidence"], release[0]["full_text"])
        # Production excludes the 20 November continuation, retaining a separately
        # attributed report. The official original must still be available.
        alternate = [p for p in paras if p["url"].endswith(("AKR20261120110200001", "AKR20261124068151001"))
                     and "의심 사례" in p["text"] and p["is_directive"]]
        with_reports, = build_directive_tasks(docs, alternate, release)
        self.assertEqual([r["directive_date"] for r in with_reports["directives"]], ["2026-11-20", "2026-11-24"])
        self.assertTrue(all(r["secondary_urls"] for r in with_reports["directives"]))
        for partial, sources in [(docs, []), ([], release)]:
            tasks = build_directive_tasks(partial, inputs, sources)
            self.assertEqual(sorted(t["task_status"] for t in tasks), ["candidate", "confirmed"])


if __name__ == "__main__":
    unittest.main()
