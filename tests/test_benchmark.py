from copy import deepcopy
from math import isfinite
import unittest

from benchmark.__main__ import load_cases, pack_once, packing_metrics, run_benchmark
from py3dbp.auxiliary_methods import intersect


class BenchmarkTest(unittest.TestCase):
    def setUp(self):
        self.cases = {case["id"]: case for case in load_cases()}

    def result(self, name, descending):
        return packing_metrics(pack_once(self.cases[name], descending)[0])

    def test_geometry_policies_place_same_count_with_different_fill(self):
        baseline = self.result("geometry", False)
        descending = self.result("geometry", True)
        self.assertEqual((baseline["placed"], baseline["rejected"]), (2, 1))
        self.assertEqual((descending["placed"], descending["rejected"]), (2, 1))
        self.assertEqual(baseline["occupied_volume_cm3"], 144_000)
        self.assertEqual(baseline["volume_utilization_pct"], 90)
        self.assertEqual(descending["occupied_volume_cm3"], 160_000)
        self.assertEqual(descending["volume_utilization_pct"], 100)
        self.assertEqual(baseline["payload_kg"], descending["payload_kg"])

    def test_weight_case_exposes_the_count_volume_tradeoff(self):
        baseline = self.result("weight", False)
        descending = self.result("weight", True)
        self.assertEqual((baseline["placed"], baseline["rejected"]), (2, 1))
        self.assertEqual((descending["placed"], descending["rejected"]), (1, 2))
        self.assertEqual(baseline["occupied_volume_cm3"], 54_000)
        self.assertEqual(descending["occupied_volume_cm3"], 216_000)
        self.assertEqual(baseline["payload_kg"], 10)
        self.assertEqual(descending["payload_kg"], 10)

    def test_stacking_case_is_limited_by_load_bearing_rather_than_geometry(self):
        load_limited = self.cases["stacking"]
        baseline = self.result("stacking", False)
        descending = self.result("stacking", True)
        self.assertEqual(baseline, descending)
        self.assertEqual((baseline["placed"], baseline["rejected"]), (1, 1))
        self.assertEqual(baseline["occupied_volume_cm3"], 64_000)
        self.assertEqual(baseline["payload_kg"], 5)

        stackable = deepcopy(load_limited)
        for item in stackable["item"]:
            item["loadbear"] = item["weight"]
        packer, _ = pack_once(stackable, bigger_first=True)
        self.assertEqual(packing_metrics(packer)["placed"], 2)

    def test_both_policies_respect_fixture_geometry_weight_and_item_counts(self):
        for name, case in self.cases.items():
            items = [item["name"] for item in case["item"]]
            for descending in (False, True):
                with self.subTest(case=name, descending=descending):
                    packer, _ = pack_once(case, descending)
                    metrics = packing_metrics(packer)
                    self.assertCountEqual(metrics["placed_ids"] + metrics["rejected_ids"], items)
                    self.assertEqual(metrics["bins_used"], 1)
                    for box in packer.bins:
                        self.assertLessEqual(box.getTotalWeight(), box.max_weight)
                        for index, item in enumerate(box.items):
                            for position, length, limit in zip(
                                item.position, item.getDimension(), (box.width, box.height, box.depth),
                                strict=True,
                            ):
                                self.assertGreaterEqual(position, 0)
                                self.assertLessEqual(position + length, limit)
                            for other in box.items[index + 1:]:
                                self.assertFalse(intersect(item, other))

    def test_report_contains_both_policies_and_nonnegative_timings(self):
        report = run_benchmark(repeats=2)
        self.assertEqual(report["repeats_per_policy"], 2)
        self.assertCountEqual([case["case"] for case in report["cases"]], self.cases)
        for case in report["cases"]:
            self.assertCountEqual(case["policies"], ["volume-ascending", "volume-descending"])
            for metrics in case["policies"].values():
                self.assertTrue(isfinite(metrics["median_runtime_ms"]))
                self.assertGreaterEqual(metrics["median_runtime_ms"], 0)


if __name__ == "__main__":
    unittest.main()
