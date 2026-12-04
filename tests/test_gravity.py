import unittest

from py3dbp import Bin, Item, Packer


class GravityDistributionTests(unittest.TestCase):
    def test_depth_rather_than_height_determines_the_floor_quadrant(self):
        packer = Packer()
        container = Bin((8, 6, 10), packer=packer)
        container.fix_point = False
        low = Item((2, 1, 2), weight=4, packer=packer)
        high = Item((2, 1, 2), weight=4, packer=packer)
        self.assertTrue(container.putItem(low, [0, 0, 6]))
        self.assertTrue(container.putItem(high, [0, 5, 6]))

        self.assertEqual(packer.gravityCenter(container), [0.0, 0.0, 100.0, 0.0])

    def test_weight_is_split_by_overlap_with_the_four_quadrants(self):
        packer = Packer()
        container = Bin((8, 6, 10), packer=packer)
        container.fix_point = False
        spanning = Item((4, 1, 4), weight=8, packer=packer)
        self.assertTrue(container.putItem(spanning, [2, 1, 4]))

        # The footprint divides into areas 2, 2, 6 and 6 on the X/Z plane.
        self.assertEqual(packer.gravityCenter(container), [12.5, 12.5, 37.5, 37.5])

        one_quadrant = Item((1, 1, 1), weight=8, packer=packer)
        self.assertTrue(container.putItem(one_quadrant, [7, 0, 0]))
        self.assertEqual(packer.gravityCenter(container), [6.25, 56.25, 18.75, 18.75])

    def test_footprint_uses_the_placed_rotation(self):
        packer = Packer()
        container = Bin((4, 8, 8), packer=packer)
        container.fix_point = False
        cargo = Item((5, 4, 2), weight=4, packer=packer)
        self.assertTrue(container.putItem(cargo, [0, 0, 4]))

        self.assertEqual(container.items[0].getDimension(), [4, 5, 2])
        self.assertEqual(packer.gravityCenter(container), [0.0, 0.0, 50.0, 50.0])

    def test_empty_and_weightless_corner_artifacts(self):
        packer = Packer()
        container = Bin((8, 6, 10), corner=1, packer=packer)
        container.fix_point = False
        self.assertEqual(packer.gravityCenter(container), [0.0] * 4)

        for index, corner in enumerate(container.addCorner()):
            container.putCorner(index, corner)
        self.assertEqual(len(container.items), 8)
        self.assertEqual(packer.gravityCenter(container), [0.0] * 4)

        # A regular article with a similar name still contributes its weight.
        cargo = Item((1, 1, 1), weight=5, item_id="corner-cargo", packer=packer)
        self.assertTrue(container.putItem(cargo, [5, 0, 6]))
        self.assertEqual(packer.gravityCenter(container), [0.0, 0.0, 0.0, 100.0])

    def test_pack_reports_each_containers_own_distribution(self):
        packer = Packer()
        front = Bin((8, 6, 10), bin_id="front", packer=packer)
        rear = Bin((8, 6, 10), bin_id="rear", packer=packer)
        front_cargo = Item((1, 1, 1), weight=5, assigned_bin=front, packer=packer)
        rear_cargo = Item((1, 1, 1), weight=3, assigned_bin=rear, packer=packer)
        rear_cargo.position = [6, 0, 6]
        for container in (front, rear):
            packer.addBin(container)
        for cargo in (front_cargo, rear_cargo):
            packer.addItem(cargo)

        packer.pack(fix_point=False)

        self.assertEqual(front.gravity, [100.0, 0.0, 0.0, 0.0])
        self.assertEqual(rear.gravity, [0.0, 0.0, 0.0, 100.0])
        self.assertEqual(packer.unfit_items, [])
