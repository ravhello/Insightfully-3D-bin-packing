from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
import unittest

from py3dbp import Bin, Item, Packer


def item_ids(items):
    return [item.item_id for item in items]


class PackingTests(unittest.TestCase):
    def test_records_one_rejection_per_attempted_item_on_repeated_pack(self):
        packer = Packer()
        container = Bin((1, 1, 1), bin_id="container")
        packer.addBin(container)
        packer.addItem(Item((1, 1, 1), weight=1, item_id="fits"))
        packer.addItem(Item((2, 2, 2), weight=1, item_id="too-wide"))

        for _ in range(2):
            packer.pack()
            self.assertEqual(item_ids(container.items), ["fits"])
            self.assertEqual(item_ids(container.unfitted_items), ["too-wide"])
            self.assertEqual(item_ids(packer.unfit_items), ["too-wide"])

    def test_each_packer_can_use_the_same_base_ids(self):
        for _ in range(2):
            packer = Packer()
            container = Bin((2, 1, 1), bin_id="container")
            first = Item((1, 1, 1), weight=1, item_id="box")
            second = Item((1, 1, 1), weight=1, item_id="box")
            packer.addBin(container)
            packer.addItem(first)
            packer.addItem(second)
            packer.pack(check_stable=False)

            self.assertEqual(container.bin_id, "container")
            self.assertEqual(item_ids(container.items), ["box", "box1"])
            self.assertEqual(packer.existing_items_ids, {"box", "box1"})
            self.assertIs(container.items[0].packer, packer)
            self.assertEqual(packer.unfit_items, [])

    def test_implicit_packers_in_parallel_have_separate_id_registries(self):
        barrier = Barrier(2, timeout=5)

        def create_problem():
            packer = Packer()
            barrier.wait()
            container = Bin((1, 1, 1), bin_id="container")
            item = Item((1, 1, 1), item_id="box")
            return container.bin_id, item.item_id, container.packer is packer, item.packer is packer

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda _: create_problem(), range(2)))
        self.assertEqual(results, [("container", "box", True, True)] * 2)

    def test_comparison_packs_each_bin_independently(self):
        packer = Packer()
        bins = [Bin((2, 1, 1), bin_id=name) for name in ("first", "second")]
        for container in bins:
            packer.addBin(container)
        for name in ("first-box", "second-box"):
            packer.addItem(Item((1, 1, 1), item_id=name, weight=1))
        packer.addItem(Item((3, 1, 1), item_id="oversize", weight=1))

        for _ in range(2):
            packer.pack(distribute_items=False, check_stable=False)
            for container in bins:
                self.assertEqual(item_ids(container.items), ["first-box", "second-box"])
                self.assertEqual(item_ids(container.unfitted_items), ["oversize"])
            self.assertEqual(item_ids(packer.unfit_items), ["oversize"])
            self.assertEqual(len(packer.items), 3)

    def test_overlapping_groups_are_atomic_and_retry_the_next_bin(self):
        packer = Packer()
        small = Bin((2, 1, 1), bin_id="small")
        large = Bin((3, 1, 1), bin_id="large")
        packer.addBin(small)
        packer.addBin(large)
        inputs = [Item((1, 1, 1), weight=1, item_id=name) for name in ("a", "b", "c")]
        for item in inputs:
            packer.addItem(item)

        packer.pack(binding=[("a", "b"), ("b", "c")], check_stable=False)

        self.assertEqual(small.items, [])
        self.assertEqual(item_ids(small.unfitted_items), ["a", "b", "c"])
        self.assertEqual(item_ids(large.items), ["a", "b", "c"])
        self.assertEqual(packer.unfit_items, [])
        self.assertTrue(all(item.assigned_bin is None for item in inputs))

    def test_failed_bound_items_are_reported_without_releasing_members(self):
        packer = Packer()
        container = Bin((1, 1, 1), bin_id="container")
        packer.addBin(container)
        for name in ("a", "b"):
            packer.addItem(Item((1, 1, 1), weight=1, item_id=name))

        packer.pack(binding=[("a", "b")], check_stable=False)

        self.assertEqual(container.items, [])
        self.assertEqual(item_ids(container.unfitted_items), ["a", "b"])
        self.assertEqual(item_ids(packer.unfit_items), ["a", "b"])

    def test_explicit_zero_weight_and_load_capacity_are_preserved(self):
        packer = Packer()
        container = Bin((20, 20, 20), max_weight=0, bin_id="container")
        item = Item((10, 10, 10), weight=0, loadbear=0, item_id="box")
        default_weight = Item((10, 10, 10), item_id="estimated")
        packer.addBin(container)
        packer.addItem(item)
        packer.pack(check_stable=False)

        self.assertGreater(default_weight.weight, Decimal("0"))
        self.assertEqual(item.weight, Decimal("0"))
        self.assertEqual(item.loadbear, Decimal("0"))
        self.assertEqual(item_ids(container.items), ["box"])

    def test_intersection_does_not_skip_the_next_rotation(self):
        packer = Packer()
        container = Bin((3, 3, 1), packer=packer)
        container.fix_point = False
        blocker = Item((1, 1, 1), weight=1, packer=packer)
        candidate = Item((2, 1, 1), weight=1, packer=packer)
        self.assertTrue(container.putItem(blocker, [1, 0, 0]))

        self.assertTrue(container.putItem(candidate, [0, 0, 0]))

        self.assertEqual(candidate.getDimension(), [1, 2, 1])

    def test_stability_uses_the_horizontal_footprint_at_the_item_height(self):
        packer = Packer()
        container = Bin((2, 2, 2), packer=packer)
        container.check_stable = True
        container.support_surface_ratio = Decimal("0.75")
        base = Item((1, 1, 2), weight=1, loadbear=10, packer=packer)
        wide = Item((2, 1, 2), weight=1, packer=packer)
        self.assertTrue(container.putItem(base, [0, 0, 0]))

        self.assertFalse(container.putItem(wide, [0, 1, 0]))

        self.assertEqual(len(container.items), 1)
        self.assertEqual(wide.position, [0, 0, 0])
        self.assertEqual(wide.rotation_type, 0)

    def test_load_is_checked_on_the_whole_support_chain(self):
        packer = Packer()
        container = Bin((1, 3, 1), packer=packer)
        packer.addBin(container)
        specs = [
            ("base", 1, 3),
            ("middle", 2, 10),
            ("too-heavy", 2, 0),
            ("within-limit", 1, 0),
        ]
        for priority, (name, weight, capacity) in enumerate(specs):
            packer.addItem(Item(
                (1, 1, 1), weight=weight, loadbear=capacity, item_id=name,
                priority_level=priority, packer=packer,
            ))

        packer.pack()

        self.assertEqual(item_ids(container.items), ["base", "middle", "within-limit"])
        self.assertEqual(item_ids(packer.unfit_items), ["too-heavy"])

    def test_later_fit_does_not_change_the_first_bins_rejected_pose(self):
        for distribute in (False, True):
            with self.subTest(distribute=distribute):
                packer = Packer()
                narrow_support = Bin((3, 2, 3), bin_id="narrow-support", packer=packer)
                full_support = Bin((3, 2, 3), bin_id="full-support", packer=packer)
                for container, width in ((narrow_support, 1), (full_support, 3)):
                    base = Item(
                        (width, 1, 3), weight=1, loadbear=10,
                        item_id=f"base-{width}", packer=packer,
                    )
                    self.assertTrue(container.putItem(base, [0, 0, 0]))
                    packer.addBin(container)
                cargo = Item((3, 1, 3), weight=3, item_id="cargo", packer=packer)
                packer.addItem(cargo)

                packer.pack(distribute_items=distribute)

                self.assertEqual(item_ids(narrow_support.unfitted_items), ["cargo"])
                rejected = narrow_support.unfitted_items[0]
                self.assertEqual(rejected.position, [0, 0, 0])
                self.assertEqual(rejected.rotation_type, 0)
                self.assertEqual(item_ids(full_support.items), ["base-3", "cargo"])
                self.assertEqual(full_support.items[-1].position, [0, 1, 0])
                self.assertEqual(packer.unfit_items, [])

                packer.pack(distribute_items=distribute)

                self.assertEqual(rejected.position, [0, 0, 0])
                self.assertEqual(item_ids(full_support.items), ["base-3", "cargo"])


if __name__ == "__main__":
    unittest.main()
