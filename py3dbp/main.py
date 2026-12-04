from .constants import RotationType, Axis
from .auxiliary_methods import intersect, set2Decimal
from contextvars import ContextVar
from decimal import Decimal, getcontext
from weakref import ref
import numpy as np
import copy
import plotly.graph_objects as go

# Set global context for decimal precision
getcontext().prec = 28  # Adjust as needed

# Global variable for the external logger
external_logger = None

def set_external_logger(logger):
    global external_logger
    external_logger = logger
    if external_logger:
        external_logger.info('Logger correctly configured in the external module.')

DEFAULT_NUMBER_OF_DECIMALS = 0
START_POSITION = [Decimal('0'), Decimal('0'), Decimal('0')]

avg_density_coefficient = Decimal('0.00026')  # kg/cm³

class Item:
    def __init__(self, WHD, weight=None, priority_level=100, updown=False, color="red", loadbear=None, item_id=None, item_name=None, typeof='cube', assigned_bin=None, packer=None):
        self.packer = packer if packer is not None else Packer.get_default_packer()
        if typeof not in ['cube', 'cylinder']:
            raise ValueError(f"Invalid item type: {typeof}. Must be 'cube' or 'cylinder'.")
        self.item_id = self.generate_unique_id(item_id)
        self.item_name = item_name if item_name else self.item_id
        self.typeof = typeof
        self.width = Decimal(str(WHD[0]))
        self.height = Decimal(str(WHD[1]))
        self.depth = Decimal(str(WHD[2]))
        self.number_of_decimals = DEFAULT_NUMBER_OF_DECIMALS
        self.weight = Decimal(str(weight)) if weight is not None else self.getVolume() * avg_density_coefficient
        self.priority_level = priority_level
        self.loadbear = Decimal(str(loadbear)) if loadbear is not None else self.weight
        self.updown = updown if typeof == 'cube' else False
        self.color = color
        self.rotation_type = 0
        self.position = START_POSITION.copy()
        self.assigned_bin = assigned_bin

    def generate_unique_id(self, base_id):
        ''' Generate a unique ID if the base ID already exists '''
        existing_items_ids = self.packer.existing_items_ids
        if base_id and base_id not in existing_items_ids:
            existing_items_ids.add(base_id)
            return base_id

        counter = 1
        new_id = f"{base_id}{counter}"
        while new_id in existing_items_ids:
            counter += 1
            new_id = f"{base_id}{counter}"

        existing_items_ids.add(new_id)
        if external_logger:
            external_logger.warning(f'ID conflict for item {base_id}. Assigned new id: {new_id}')
        return new_id

    def formatNumbers(self, number_of_decimals):
        self.width = set2Decimal(self.width, number_of_decimals)
        self.height = set2Decimal(self.height, number_of_decimals)
        self.depth = set2Decimal(self.depth, number_of_decimals)
        self.weight = set2Decimal(self.weight, number_of_decimals)
        self.loadbear = set2Decimal(self.loadbear, number_of_decimals)
        self.number_of_decimals = number_of_decimals

    def string(self):
        return "%s(%sx%sx%s, weight: %s) pos(%s) rt(%s) vol(%s)" % (
            self.item_id, self.width, self.height, self.depth, self.weight,
            self.position, self.rotation_type, self.getVolume()
        )

    def getVolume(self):
        volume = self.width * self.height * self.depth
        return set2Decimal(volume, self.number_of_decimals)

    def getMaxArea(self):
        dimensions = [self.width, self.height, self.depth]
        if self.updown:
            dimensions.sort(reverse=True)
        area = dimensions[0] * dimensions[1]
        return set2Decimal(area, self.number_of_decimals)

    def getDimension(self):
        ''' Rotation type '''
        rotation_dict = {
            RotationType.RT_WHD: [self.width, self.height, self.depth],
            RotationType.RT_HWD: [self.height, self.width, self.depth],
            RotationType.RT_HDW: [self.height, self.depth, self.width],
            RotationType.RT_DHW: [self.depth, self.height, self.width],
            RotationType.RT_DWH: [self.depth, self.width, self.height],
            RotationType.RT_WDH: [self.width, self.depth, self.height],
        }
        return rotation_dict.get(self.rotation_type, [])

    def _snapshot(self):
        item = copy.copy(self)
        item.position = self.position.copy()
        return item

class Bin:
    def __init__(self, WHD, max_weight=10000000000000, bin_id=None, bin_name=None, corner=0, put_type=1, packer=None):
        self.packer = packer if packer is not None else Packer.get_default_packer()
        self.bin_id = self.generate_unique_id(bin_id)
        self.width = Decimal(str(WHD[0]))
        self.height = Decimal(str(WHD[1]))
        self.depth = Decimal(str(WHD[2]))
        self.max_weight = Decimal(str(max_weight))
        self.corner = Decimal(str(corner))
        self.items = []
        self.fit_items = np.array([[Decimal('0'), self.width, Decimal('0'), self.height, Decimal('0'), Decimal('0')]], dtype=object)
        self.unfitted_items = []
        self.number_of_decimals = DEFAULT_NUMBER_OF_DECIMALS
        self.fix_point = True
        self.check_stable = False
        self.support_surface_ratio = Decimal('0')
        self.put_type = put_type
        # used to put gravity distribution
        self.gravity = []
        self.bin_name = bin_name if bin_name else self.bin_id

    def generate_unique_id(self, base_id):
        ''' Generate a unique id if the base id already exists '''
        existing_bins_ids = self.packer.existing_bins_ids
        if base_id and base_id not in existing_bins_ids:
            existing_bins_ids.add(base_id)
            return base_id

        counter = 1
        new_id = f"{base_id}{counter}"
        while new_id in existing_bins_ids:
            counter += 1
            new_id = f"{base_id}{counter}"

        existing_bins_ids.add(new_id)
        if external_logger:
            external_logger.warning(f'ID conflict for bin {base_id}. Assigned new id: {new_id}')
        return new_id

    def formatNumbers(self, number_of_decimals):
        self.width = set2Decimal(self.width, number_of_decimals)
        self.height = set2Decimal(self.height, number_of_decimals)
        self.depth = set2Decimal(self.depth, number_of_decimals)
        self.max_weight = set2Decimal(self.max_weight, number_of_decimals)
        self.corner = set2Decimal(self.corner, number_of_decimals)
        self.number_of_decimals = number_of_decimals

    def string(self):
        return "%s(%sx%sx%s, max_weight:%s) vol(%s)" % (
            self.bin_id, self.width, self.height, self.depth, self.max_weight,
            self.getVolume()
        )

    def getVolume(self):
        volume = self.width * self.height * self.depth
        return set2Decimal(volume, self.number_of_decimals)

    def getTotalWeight(self):
        total_weight = Decimal('0')

        for item in self.items:
            total_weight += item.weight

        return set2Decimal(total_weight, self.number_of_decimals)

    def putItem(self, item, pivot, axis=None):
        ''' Put item in bin '''
        if self.getTotalWeight() + item.weight > self.max_weight:
            return False

        original_position = item.position
        original_rotation = item.rotation_type
        rotations = RotationType.ALL if item.updown else RotationType.Notupdown
        for rotation in rotations:
            item.rotation_type = rotation
            item.position = pivot.copy()
            w, h, d = item.getDimension()
            if (
                self.width < pivot[0] + w
                or self.height < pivot[1] + h
                or self.depth < pivot[2] + d
                or any(intersect(placed, item) for placed in self.items)
            ):
                continue

            if self.fix_point:
                x, y, z = pivot
                for _ in range(3):
                    y = self.checkHeight([x, x + w, y, y + h, z, z + d])
                    x = self.checkWidth([x, x + w, y, y + h, z, z + d])
                    z = self.checkDepth([x, x + w, y, y + h, z, z + d])

                item.position = [set2Decimal(coord, self.number_of_decimals) for coord in (x, y, z)]
                x, y, z = item.position
                if (
                    self.width < x + w
                    or self.height < y + h
                    or self.depth < z + d
                    or any(intersect(placed, item) for placed in self.items)
                ):
                    continue
                supports = [placed for placed in self.items if self.is_directly_supported_by(item, placed)]
                if self.check_stable and not self._has_stable_support(item, supports):
                    continue
                if not self._supports_can_bear(item, supports):
                    continue
                new_fit_item = np.array([[x, x + w, y, y + h, z, z + d]], dtype=object)
                self.fit_items = np.append(self.fit_items, new_fit_item, axis=0)

            self.items.append(item._snapshot())
            return True

        item.position = original_position
        item.rotation_type = original_rotation
        return False

    def _has_stable_support(self, item, supports):
        x, y, z = item.position
        if y == 0:
            return True

        w, _, d = item.getDimension()
        support_area = Decimal('0')
        footprints = []
        for support in supports:
            sx, _, sz = support.position
            sw, _, sd = support.getDimension()
            support_area += (min(x + w, sx + sw) - max(x, sx)) * (min(z + d, sz + sd) - max(z, sz))
            footprints.append((sx, sx + sw, sz, sz + sd))
        if support_area >= self.support_surface_ratio * w * d:
            return True

        vertices = ((x, z), (x + w, z), (x, z + d), (x + w, z + d))
        return all(
            any(left <= vx <= right and near <= vz <= far for left, right, near, far in footprints)
            for vx, vz in vertices
        )

    def _supports_can_bear(self, item, supports):
        pending = list(supports)
        visited = set(supports)
        while pending:
            support = pending.pop()
            if support.loadbear == 0 or self.get_cumulative_weight_above(support, item) > support.loadbear:
                return False
            for lower in self.items:
                if lower not in visited and self.is_directly_supported_by(support, lower):
                    visited.add(lower)
                    pending.append(lower)
        return True

    def is_directly_supported_by(self, item_above, item_below):
        ''' Check if item_above is directly supported by item_below '''
        tolerance = Decimal('1e-6')
        item_below_top_y = item_below.position[1] + item_below.getDimension()[1]
        item_above_bottom_y = item_above.position[1]

        if abs(item_below_top_y - item_above_bottom_y) < tolerance:
            # Check overlap in x and z axes
            item_above_x_range = (item_above.position[0], item_above.position[0] + item_above.getDimension()[0])
            item_above_z_range = (item_above.position[2], item_above.position[2] + item_above.getDimension()[2])

            item_below_x_range = (item_below.position[0], item_below.position[0] + item_below.getDimension()[0])
            item_below_z_range = (item_below.position[2], item_below.position[2] + item_below.getDimension()[2])

            x_overlap = max(Decimal('0'), min(item_above_x_range[1], item_below_x_range[1]) - max(item_above_x_range[0], item_below_x_range[0]))
            z_overlap = max(Decimal('0'), min(item_above_z_range[1], item_below_z_range[1]) - max(item_above_z_range[0], item_below_z_range[0]))

            if x_overlap > 0 and z_overlap > 0:
                return True
        return False

    def get_cumulative_weight_above(self, supporting_item, current_item):
        ''' Calculate the cumulative weight of all items above supporting_item, including current_item '''
        cumulative_weight = Decimal('0')
        items_to_check = [supporting_item]
        visited = {supporting_item}
        while items_to_check:
            item = items_to_check.pop()
            for item_above in self.items + [current_item]:
                if item_above in visited:
                    continue
                if self.is_directly_supported_by(item_above, item):
                    visited.add(item_above)
                    cumulative_weight += item_above.weight
                    items_to_check.append(item_above)
        return cumulative_weight

    def checkDepth(self, unfix_point):
        ''' Fix item position z '''
        z_intervals = [[Decimal('0'), Decimal('0')], [self.depth, self.depth]]
        for j in self.fit_items:
            # x intervals
            x_bottom = (j[0], j[1])
            x_top = (unfix_point[0], unfix_point[1])
            # y intervals
            y_bottom = (j[2], j[3])
            y_top = (unfix_point[2], unfix_point[3])
            # Check for overlap
            x_overlap = max(Decimal('0'), min(x_bottom[1], x_top[1]) - max(x_bottom[0], x_top[0]))
            y_overlap = max(Decimal('0'), min(y_bottom[1], y_top[1]) - max(y_bottom[0], y_top[0]))
            if x_overlap > 0 and y_overlap > 0:
                z_intervals.append([j[4], j[5]])
        top_depth = unfix_point[5] - unfix_point[4]
        z_intervals = sorted(z_intervals, key=lambda z_: z_[1])
        for j in range(len(z_intervals) - 1):
            if z_intervals[j + 1][0] - z_intervals[j][1] >= top_depth:
                return z_intervals[j][1]
        return unfix_point[4]

    def checkWidth(self, unfix_point):
        ''' Fix item position x '''
        x_intervals = [[Decimal('0'), Decimal('0')], [self.width, self.width]]
        for j in self.fit_items:
            # z intervals
            z_bottom = (j[4], j[5])
            z_top = (unfix_point[4], unfix_point[5])
            # y intervals
            y_bottom = (j[2], j[3])
            y_top = (unfix_point[2], unfix_point[3])
            # Check for overlap
            z_overlap = max(Decimal('0'), min(z_bottom[1], z_top[1]) - max(z_bottom[0], z_top[0]))
            y_overlap = max(Decimal('0'), min(y_bottom[1], y_top[1]) - max(y_bottom[0], y_top[0]))
            if z_overlap > 0 and y_overlap > 0:
                x_intervals.append([j[0], j[1]])
        top_width = unfix_point[1] - unfix_point[0]
        x_intervals = sorted(x_intervals, key=lambda x_: x_[1])
        for j in range(len(x_intervals) - 1):
            if x_intervals[j + 1][0] - x_intervals[j][1] >= top_width:
                return x_intervals[j][1]
        return unfix_point[0]

    def checkHeight(self, unfix_point):
        ''' Fix item position y '''
        y_intervals = [[Decimal('0'), Decimal('0')], [self.height, self.height]]
        for j in self.fit_items:
            # x intervals
            x_bottom = (j[0], j[1])
            x_top = (unfix_point[0], unfix_point[1])
            # z intervals
            z_bottom = (j[4], j[5])
            z_top = (unfix_point[4], unfix_point[5])
            # Check for overlap
            x_overlap = max(Decimal('0'), min(x_bottom[1], x_top[1]) - max(x_bottom[0], x_top[0]))
            z_overlap = max(Decimal('0'), min(z_bottom[1], z_top[1]) - max(z_bottom[0], z_top[0]))
            if x_overlap > 0 and z_overlap > 0:
                y_intervals.append([j[2], j[3]])
        top_height = unfix_point[3] - unfix_point[2]
        y_intervals = sorted(y_intervals, key=lambda y_: y_[1])
        for j in range(len(y_intervals) - 1):
            if y_intervals[j + 1][0] - y_intervals[j][1] >= top_height:
                return y_intervals[j][1]
        return unfix_point[2]

    def addCorner(self):
        ''' Add container corner '''
        if self.corner != 0:
            corner_list = []
            for i in range(8):
                a = Item(
                    item_id='corner{}'.format(i),
                    item_name='corner',
                    typeof='cube',
                    WHD=(self.corner, self.corner, self.corner),
                    weight=0,
                    priority_level=0,
                    loadbear=0,
                    updown=True,
                    color='#000000',
                    packer=self.packer)

                corner_list.append(a)
            return corner_list

    def putCorner(self, info, item):
        ''' Put corner in bin '''
        x = set2Decimal(self.width - self.corner, self.number_of_decimals)
        y = set2Decimal(self.height - self.corner, self.number_of_decimals)
        z = set2Decimal(self.depth - self.corner, self.number_of_decimals)
        pos = [
            [Decimal('0'), Decimal('0'), Decimal('0')],
            [Decimal('0'), Decimal('0'), z],
            [Decimal('0'), y, z],
            [Decimal('0'), y, Decimal('0')],
            [x, y, Decimal('0')],
            [x, Decimal('0'), Decimal('0')],
            [x, Decimal('0'), z],
            [x, y, z]
        ]
        item.position = pos[info]
        self.items.append(item)

        corner = [item.position[0], item.position[0] + self.corner,
                  item.position[1], item.position[1] + self.corner,
                  item.position[2], item.position[2] + self.corner]

        corner = np.array([corner], dtype=object)
        self.fit_items = np.append(self.fit_items, corner, axis=0)

    def clearBin(self):
        ''' Clear items in bin '''
        self.items = []
        self.fit_items = np.array([[Decimal('0'), self.width, Decimal('0'), self.height, Decimal('0'), Decimal('0')]], dtype=object)

class Packer:
    _default_packer = ContextVar("default_packer", default=None)

    def __init__(self, packer_id=None, packer_name=None):
        self.existing_items_ids = set()
        self.existing_bins_ids = set()
        self.existing_packers_ids = set()
        self.bins = []
        self.items = []
        self.unfit_items = []
        self.total_items = 0
        self.binding = []
        self.packer_id = self._generate_unique_id(packer_id)
        self.packer_name = packer_name if packer_name else packer_id
        Packer._default_packer.set(ref(self))
        if external_logger:
            external_logger.info(f'Added packer: {self.packer_id}')

    @staticmethod
    def get_default_packer():
        reference = Packer._default_packer.get()
        packer = reference() if reference is not None else None
        if packer is None:
            raise ValueError("No default packer available. Create an instance of Packer before creating Item or Bin.")
        return packer

    def _generate_unique_id(self, base_id):
        ''' Generate a unique id if the base id already exists '''
        if base_id and base_id not in self.existing_packers_ids:
            self.existing_packers_ids.add(base_id)
            return base_id

        counter = 1
        new_id = f"{base_id}{counter}"
        while new_id in self.existing_packers_ids:
            counter += 1
            new_id = f"{base_id}{counter}"

        self.existing_packers_ids.add(new_id)
        if external_logger:
            external_logger.warning(f'ID conflict for packer {base_id}. Assigned new id: {new_id}')

        return new_id

    def addBin(self, bin):
        if external_logger:
            external_logger.info(f'Bin added: {bin.bin_id} to packer {self.packer_id}')
        self.bins.append(bin)

    def addItem(self, item):
        self.total_items = len(self.items) + 1
        if external_logger:
            external_logger.info(f'Item added: {item.item_id} to packer: {self.packer_id}')
        self.items.append(item)

    def pack2Bin(self, bin, item, fix_point, check_stable, support_surface_ratio):
        ''' Pack item into bin '''
        fitted = False
        bin.fix_point = fix_point
        bin.check_stable = check_stable
        bin.support_surface_ratio = Decimal(str(support_surface_ratio))
        if external_logger:
            external_logger.info(f"Attempting to pack item {item.item_id} into bin {bin.bin_id}")

        if item.assigned_bin and item.assigned_bin.bin_id != bin.bin_id:
            return False  # Skip packing if item is assigned to a different bin

        # First put item at (0, 0, 0), if corner exists, first add corner in box
        if bin.corner != 0 and not bin.items:
            corner_lst = bin.addCorner()
            for i in range(len(corner_lst)):
                bin.putCorner(i, corner_lst[i])

        elif not bin.items:
            response = bin.putItem(item, item.position)

            if not response:
                bin.unfitted_items.append(item._snapshot())
                if external_logger:
                    external_logger.info(f'Item: {item.item_id} does not fit in bin: {bin.bin_id}')
                return False
            else:
                return True

        for axis in range(0, 3):
            items_in_bin = bin.items
            for ib in items_in_bin:
                pivot = [Decimal('0'), Decimal('0'), Decimal('0')]
                w, h, d = ib.getDimension()
                if axis == Axis.WIDTH:
                    pivot = [ib.position[0] + w, ib.position[1], ib.position[2]]
                elif axis == Axis.HEIGHT:
                    pivot = [ib.position[0], ib.position[1] + h, ib.position[2]]
                elif axis == Axis.DEPTH:
                    pivot = [ib.position[0], ib.position[1], ib.position[2] + d]

                if bin.putItem(item, pivot, axis):
                    fitted = True
                    break
            if fitted:
                break
        if not fitted:
            bin.unfitted_items.append(item._snapshot())
            if external_logger:
                external_logger.info(f"Item {item.item_id} does not fit in bin {bin.bin_id}")
        return fitted

    def sortBinding(self):
        ''' Process binding groups according to the new specifications '''
        # Step 1: Merge groups with common items
        merged_bindings = self.mergeBindingGroups()

        # Step 2: For each merged group, check assigned bins and set minimum priority
        for group in merged_bindings:
            assigned_bins = set()
            priorities = []
            for item_id in group:
                item = next((i for i in self.items if i.item_id == item_id), None)
                if item:
                    if item.assigned_bin:
                        assigned_bins.add(item.assigned_bin)
                    priorities.append(item.priority_level)
                else:
                    if external_logger:
                        external_logger.warning(f"Item {item_id} specified in binding but not found in items.")
            # Check for conflicting assigned bins
            if len(assigned_bins) > 1:
                raise ValueError(f"Items in binding group {group} have conflicting assigned bins.")
            # Assign the bin to all items in the group if any
            assigned_bin = assigned_bins.pop() if assigned_bins else None
            for item_id in group:
                item = next((i for i in self.items if i.item_id == item_id), None)
                if item:
                    item.assigned_bin = assigned_bin
            # Set minimum priority to all items in the group
            min_priority = min(priorities) if priorities else None
            for item_id in group:
                item = next((i for i in self.items if i.item_id == item_id), None)
                if item and min_priority is not None:
                    item.priority_level = min_priority

        # Step 3: Reorder items so that binding groups are together
        bound_items = []
        unbound_items = self.items.copy()
        for group in merged_bindings:
            group_items = []
            for item_id in group:
                item = next((i for i in self.items if i.item_id == item_id), None)
                if item:
                    group_items.append(item)
                    if item in unbound_items:
                        unbound_items.remove(item)
            bound_items.append(group_items)

        # Flatten the list of bound items while maintaining groupings
        self.items = []
        for group_items in bound_items:
            self.items.extend(group_items)
        self.items.extend(unbound_items)
        return bound_items

    def mergeBindingGroups(self):
        ''' Merge binding groups that have common items '''
        parent = dict()

        def find(item):
            while parent[item] != item:
                parent[item] = parent[parent[item]]  # Path compression
                item = parent[item]
            return item

        def union(item1, item2):
            root1 = find(item1)
            root2 = find(item2)
            if root1 != root2:
                parent[root2] = root1

        # Initialize parent pointers
        for group in self.binding:
            for item_id in group:
                parent[item_id] = item_id

        # Union items in the same group
        for group in self.binding:
            for i in range(len(group) - 1):
                union(group[i], group[i + 1])

        # Collect merged groups
        groups = dict()
        for item_id in parent:
            root = find(item_id)
            groups.setdefault(root, []).append(item_id)

        return list(groups.values())

    def putOrder(self):
        ''' Arrange the order of items '''
        for i in self.bins:
            # Open top container
            if i.put_type == 2:
                i.items.sort(key=lambda item: item.position[0], reverse=False)
                i.items.sort(key=lambda item: item.position[1], reverse=False)
                i.items.sort(key=lambda item: item.position[2], reverse=False)
            # General container
            elif i.put_type == 1:
                i.items.sort(key=lambda item: item.position[1], reverse=False)
                i.items.sort(key=lambda item: item.position[2], reverse=False)
                i.items.sort(key=lambda item: item.position[0], reverse=False)
            else:
                pass
        return

    def gravityCenter(self, bin):
        '''Deviation Of Cargo gravity distribution'''
        w = bin.width
        h = bin.height

        # Define areas using decimal.Decimal
        half_w = w / 2
        half_h = h / 2

        areas = [
            {'x_range': (Decimal('0'), half_w), 'y_range': (Decimal('0'), half_h), 'weight': Decimal('0')},
            {'x_range': (half_w, w), 'y_range': (Decimal('0'), half_h), 'weight': Decimal('0')},
            {'x_range': (Decimal('0'), half_w), 'y_range': (half_h, h), 'weight': Decimal('0')},
            {'x_range': (half_w, w), 'y_range': (half_h, h), 'weight': Decimal('0')}
        ]

        for item in bin.items:
            x_start = item.position[0]
            y_start = item.position[1]
            dimension = item.getDimension()
            x_end = x_start + dimension[0]
            y_end = y_start + dimension[1]

            item_area = (x_end - x_start) * (y_end - y_start)
            item_weight = item.weight

            for area in areas:
                x_overlap = max(Decimal('0'), min(area['x_range'][1], x_end) - max(area['x_range'][0], x_start))
                y_overlap = max(Decimal('0'), min(area['y_range'][1], y_end) - max(area['y_range'][0], y_start))
                overlap_area = x_overlap * y_overlap

                if overlap_area > 0:
                    weight_contribution = (overlap_area / item_area) * item_weight
                    area['weight'] += weight_contribution

        total_weight = sum(area['weight'] for area in areas)
        if total_weight == 0:
            return [0, 0, 0, 0]  # No items in the bin

        result = [float((area['weight'] / total_weight) * 100) for area in areas]
        return result

    def _pack_group(self, bin, items, fix_point, check_stable, support_surface_ratio):
        '''Place a group atomically, recording each rejection once if it fails.'''
        item_count = len(bin.items)
        fitted = bin.fit_items
        rejected_count = len(bin.unfitted_items)
        for item in items:
            candidate = item._snapshot()
            if not self.pack2Bin(bin, candidate, fix_point, check_stable, support_surface_ratio):
                del bin.items[item_count:]
                bin.fit_items = fitted
                del bin.unfitted_items[rejected_count:]
                bin.unfitted_items.extend(item._snapshot() for item in items)
                return False
        return True

    def pack(self, bigger_first=False, distribute_items=True, fix_point=True, check_stable=True, support_surface_ratio=0.75, binding=None, number_of_decimals=DEFAULT_NUMBER_OF_DECIMALS):
        '''Distribute items across bins, or compare independent layouts.'''
        for bin in self.bins:
            bin.formatNumbers(number_of_decimals)
            bin.unfitted_items.clear()
        for item in self.items:
            item.formatNumbers(number_of_decimals)

        self.binding = binding if binding is not None else []
        groups = self.sortBinding() if self.binding else []
        self.bins.sort(key=lambda bin: bin.getVolume(), reverse=bigger_first)
        self.items.sort(key=lambda item: (
            item.priority_level,
            -item.loadbear,
            -item.getVolume() if bigger_first else item.getVolume(),
        ))

        packed_by_bin = {
            bin: {item.item_id for item in bin.items} for bin in self.bins
        }
        packed_items = set().union(*packed_by_bin.values())
        bound_ids = {item.item_id for group in groups for item in group}

        for group in groups:
            group_ids = {item.item_id for item in group}
            assigned_bin_ids = {item.assigned_bin.bin_id for item in group if item.assigned_bin}
            for bin, fitted_ids in packed_by_bin.items():
                if assigned_bin_ids and bin.bin_id not in assigned_bin_ids:
                    continue
                if distribute_items and (group_ids & packed_items) - fitted_ids:
                    continue
                candidates = [item for item in group if item.item_id not in fitted_ids]
                if self._pack_group(bin, candidates, fix_point, check_stable, support_surface_ratio):
                    fitted_ids.update(group_ids)
                    packed_items.update(group_ids)
                    if distribute_items:
                        break

        unbound_items = [item for item in self.items if item.item_id not in bound_ids]
        for bin, fitted_ids in packed_by_bin.items():
            unavailable = packed_items if distribute_items else fitted_ids
            for item in unbound_items:
                if item.item_id in unavailable:
                    continue
                # In comparison mode, every alternative starts with the same pose.
                candidate = item if distribute_items else item._snapshot()
                if self.pack2Bin(bin, candidate, fix_point, check_stable, support_surface_ratio):
                    fitted_ids.add(item.item_id)
                    packed_items.add(item.item_id)
            bin.gravity = self.gravityCenter(bin)

        self.unfit_items = [item for item in self.items if item.item_id not in packed_items]
        if distribute_items:
            self.items = self.unfit_items.copy()
        self.putOrder()

    @staticmethod
    def packAllPackers(packers, bigger_first=False, distribute_items=True, fix_point=True, check_stable=True,
                       support_surface_ratio=0.75, binding=None, number_of_decimals=DEFAULT_NUMBER_OF_DECIMALS):
        '''Pack all items in all packers provided.'''
        for packer in packers:
            packer.pack(bigger_first=bigger_first,
                        distribute_items=distribute_items,
                        fix_point=fix_point,
                        check_stable=check_stable,
                        support_surface_ratio=support_surface_ratio,
                        binding=binding,
                        number_of_decimals=number_of_decimals)
        if external_logger:
            external_logger.info(f"All packers have been packed.")

class Painter:

    def __init__(self, bin):
        self.items = bin.items
        self.width = float(bin.width)
        self.height = float(bin.height)
        self.depth = float(bin.depth)

    def plotBoxAndItems(self, title="", alpha=0.2, write_name=True, fontsize=10, alpha_proportional=False, top_face_proportional=False, show_edges=True):
        """Plot the Bin and the items it contains."""
        fig = go.Figure()

        # Plot bin as wireframe
        self._plotBinWireframe(fig, 0.0, 0.0, 0.0, self.width, self.height, self.depth, color='black')

        # Find max weight for proportional alpha
        max_weight = max([item.weight for item in self.items]) if len(self.items) > 0 else Decimal('1')

        for item in self.items:
            x, y, z = [float(coord) for coord in item.position]
            w, h, d = [float(dim) for dim in item.getDimension()]
            color = item.color
            text = item.item_id if write_name and 'corner' not in item.item_name else ""

            # Calculate alpha and top_alpha
            if alpha_proportional:
                alpha = float(item.weight / max_weight) if item.weight is not None else alpha
            else:
                alpha = alpha
            if top_face_proportional:
                top_alpha = 1 - float(item.loadbear / max_weight)
                top_alpha = max(0, min(top_alpha, 1))  # Ensure alpha is between 0 and 1
            else:
                top_alpha = alpha

            if item.typeof == 'cube':
                # Plot the cube with optional top face adjustment
                self._plotCube(fig, x, y, z, w, h, d,
                               color=color, opacity=alpha, text=text, fontsize=fontsize,
                               show_edges=show_edges, item_name=item.item_name, top_alpha=top_alpha, top_face_proportional=top_face_proportional)
            elif item.typeof == 'cylinder':
                # Plot cylinder if applicable
                self._plotCylinder(fig, x, y, z, w, h, d,
                                   color=color, opacity=alpha, text=text, fontsize=fontsize,
                                   show_edges=show_edges, item_name=item.item_name, top_alpha=top_alpha, top_face_proportional=top_face_proportional)
            else:
                if external_logger:
                    external_logger.warning(f'Item {item.item_id} has an invalid type: {item.typeof}')
                    external_logger.warning(f'Item {item.item_id} will not be plotted')

        # Configure plot layout
        fig.update_layout(
            title=title,
            scene=dict(
                xaxis_title='X Axis',
                yaxis_title='Y Axis',
                zaxis_title='Z Axis',
                aspectmode='data'
            ),
            autosize=True,  # Ensure it resizes automatically
            template='plotly_white'  # Optional, improves aesthetics
        )

        fig.show(config={"displayModeBar": True, "responsive": True})

        return fig  # Return the generated figure

    @staticmethod
    def plotAllBinsSeparately(bins, title_prefix="", alpha=0.2, write_name=True, fontsize=10,
                              alpha_proportional=False, top_face_proportional=False, show_edges=True):
        """Plot all bins separately."""
        for idx, bin in enumerate(bins):
            title = f"{title_prefix} Bin {idx + 1}: {bin.bin_id}"
            painter = Painter(bin)
            painter.plotBoxAndItems(
                title=title,
                alpha=alpha,
                write_name=write_name,
                fontsize=fontsize,
                alpha_proportional=alpha_proportional,
                top_face_proportional=top_face_proportional,
                show_edges=show_edges
            )
        if external_logger:
            external_logger.info(f"All bins have been plotted separately.")

    def _plotBinWireframe(self, fig, x, y, z, dx, dy, dz, color='black'):
        """ Auxiliary function to plot a wireframe cube for the bin. """
        # Define the vertices of the cube
        vertices = [
            [x, y, z],
            [x+dx, y, z],
            [x+dx, y+dy, z],
            [x, y+dy, z],
            [x, y, z+dz],
            [x+dx, y, z+dz],
            [x+dx, y+dy, z+dz],
            [x, y+dy, z+dz]
        ]

        # Define the 12 lines (edges) of the cube
        edges = [
            [vertices[0], vertices[1], 'Lower north edge'], [vertices[1], vertices[2], 'Lower east edge'], [vertices[2], vertices[3], 'Lower south edge'], [vertices[3], vertices[0], 'Lower west edge'],
            [vertices[4], vertices[5], 'Upper north edge'], [vertices[5], vertices[6], 'Upper east edge'], [vertices[6], vertices[7], 'Upper south edge'], [vertices[7], vertices[4], 'Upper west edge'],
            [vertices[0], vertices[4], 'North vertical edge'], [vertices[1], vertices[5], 'East vertical edge'], [vertices[2], vertices[6], 'South vertical edge'], [vertices[3], vertices[7], 'West vertical edge']
        ]

        # Add the edges to the plot
        for edge in edges:
            fig.add_trace(go.Scatter3d(
                x=[edge[0][0], edge[1][0]],
                y=[edge[0][1], edge[1][1]],
                z=[edge[0][2], edge[1][2]],
                mode='lines',
                line=dict(color=color, width=2),
                name=f'Bin - {edge[2]}',
                legendgroup='bin',
                showlegend=False
            ))

    def _plotCube(self, fig, x, y, z, dx, dy, dz, color='red', opacity=0.5, text="", fontsize=10, show_edges=True, item_name="", top_alpha=None, top_face_proportional=False):
        """ Auxiliary function to plot a cube with optional top face transparency adjustment. """
        if top_alpha is None:
            top_alpha = opacity  # Default to opacity if not provided

        # Define the vertices of the cube
        vertices = [
            [x, y, z],           # 0
            [x+dx, y, z],        # 1
            [x+dx, y+dy, z],     # 2
            [x, y+dy, z],        # 3
            [x, y, z+dz],        # 4
            [x+dx, y, z+dz],     # 5
            [x+dx, y+dy, z+dz],  # 6
            [x, y+dy, z+dz]      # 7
        ]

        # Prepare the faces of the cube
        if top_face_proportional:
            # Exclude the top face
            faces = []
            # Bottom face
            faces.extend([
                (0, 1, 2), (0, 2, 3)
            ])
            # Front face
            faces.extend([
                (3, 2, 6), (3, 6, 7)
            ])
            # Back face
            faces.extend([
                (0, 1, 5), (0, 5, 4)
            ])
            # Left face
            faces.extend([
                (0, 3, 7), (0, 7, 4)
            ])
            # Right face
            faces.extend([
                (1, 2, 6), (1, 6, 5)
            ])
        else:
            # Include all faces
            faces = []
            faces.extend([
                (0, 1, 2), (0, 2, 3),  # Bottom face
                (4, 5, 6), (4, 6, 7),  # Top face
                (3, 2, 6), (3, 6, 7),  # Front face
                (0, 1, 5), (0, 5, 4),  # Back face
                (0, 3, 7), (0, 7, 4),  # Left face
                (1, 2, 6), (1, 6, 5)   # Right face
            ])

        # Create indices for the faces
        i = [face[0] for face in faces]
        j = [face[1] for face in faces]
        k = [face[2] for face in faces]

        # Create a 3D mesh for the cube without the top face if top_face_proportional is True
        fig.add_trace(go.Mesh3d(
            x=[v[0] for v in vertices],
            y=[v[1] for v in vertices],
            z=[v[2] for v in vertices],
            i=i,
            j=j,
            k=k,
            color=color,
            opacity=opacity,
            hovertext=text,
            hoverinfo='text',
            name=item_name,
            legendgroup=item_name,
            showlegend=True
        ))

        # Optionally add the edges of the cube
        if show_edges:
            edges = [
                [vertices[0], vertices[1]], [vertices[1], vertices[2]], [vertices[2], vertices[3]], [vertices[3], vertices[0]],
                [vertices[4], vertices[5]], [vertices[5], vertices[6]], [vertices[6], vertices[7]], [vertices[7], vertices[4]],
                [vertices[0], vertices[4]], [vertices[1], vertices[5]], [vertices[2], vertices[6]], [vertices[3], vertices[7]]
            ]
            for edge in edges:
                fig.add_trace(go.Scatter3d(
                    x=[edge[0][0], edge[1][0]],
                    y=[edge[0][1], edge[1][1]],
                    z=[edge[0][2], edge[1][2]],
                    mode='lines',
                    line=dict(color='black', width=1),
                    name=f'{item_name} edge',
                    legendgroup=item_name,
                    showlegend=False
                ))

        # Add the top face separately if top_face_proportional is True
        if top_face_proportional:
            fig.add_trace(go.Surface(
                x=[[x, x+dx], [x, x+dx]],
                y=[[y, y], [y+dy, y+dy]],
                z=[[z+dz, z+dz], [z+dz, z+dz]],
                opacity=top_alpha,
                colorscale=[[0, color], [1, color]],  # Single color
                showscale=False,  # No color scale
                hoverinfo='skip',  # No hover info for the face
                name=f'{item_name} top face',
                legendgroup=item_name,
                showlegend=False
            ))
        elif top_alpha != opacity:
            # Add the top face with adjusted opacity if needed
            fig.add_trace(go.Surface(
                x=[[x, x+dx], [x, x+dx]],
                y=[[y, y], [y+dy, y+dy]],
                z=[[z+dz, z+dz], [z+dz, z+dz]],
                opacity=top_alpha,
                colorscale=[[0, color], [1, color]],  # Single color
                showscale=False,  # No color scale
                hoverinfo='skip',  # No hover info for the face
                name=f'{item_name} top face',
                legendgroup=item_name,
                showlegend=False
            ))

        # Add optional text label
        if text:
            # Calculate the center position of the cube
            x_center = x + dx / 2
            y_center = y + dy / 2
            z_center = z + dz / 2

            fig.add_trace(go.Scatter3d(
                x=[x_center],
                y=[y_center],
                z=[z_center],
                mode='text',
                text=[text],
                textfont=dict(size=fontsize, color="Black"),
                hoverinfo='skip',
                showlegend=False
            ))

    def _plotCylinder(self, fig, x, y, z, dx, dy, dz, color='red', opacity=0.5, text="", fontsize=10, show_edges=True, item_name="", top_alpha=None, top_face_proportional=False):
        """ Auxiliary function to plot a cylinder using parametric representation. """

        if top_alpha is None:
            top_alpha = opacity  # Default to opacity if not provided

        # Radius and height for the cylinder
        radius = min(dx, dy) / 2
        height = dz

        # Center of the cylinder
        x_center = x + dx / 2
        y_center = y + dy / 2

        # Parametrize the cylinder surface (without top face if needed)
        x_surface, y_surface, z_surface = self.cylinder(radius, height, a=z, include_top=not top_face_proportional)
        x_surface += x_center
        y_surface += y_center

        # Add cylinder surface
        fig.add_trace(go.Surface(
            x=x_surface,
            y=y_surface,
            z=z_surface,
            colorscale=[[0, color], [1, color]],
            opacity=opacity,
            showscale=False,
            hoverinfo='skip',
            name=item_name,
            legendgroup=item_name,
            showlegend=True
        ))

        # Plot bottom face
        xb_low, yb_low, zb_low = self.disk(radius, z)
        xb_low += x_center
        yb_low += y_center

        fig.add_trace(go.Surface(
            x=xb_low,
            y=yb_low,
            z=zb_low,
            colorscale=[[0, color], [1, color]],
            opacity=opacity,
            showscale=False,
            hoverinfo='skip',
            name=f'{item_name} bottom face',
            legendgroup=item_name,
            showlegend=False
        ))

        # Add the top face separately if needed
        if top_face_proportional:
            # Plot top face with adjusted opacity
            xb_up, yb_up, zb_up = self.disk(radius, z + dz)
            xb_up += x_center
            yb_up += y_center

            fig.add_trace(go.Surface(
                x=xb_up,
                y=yb_up,
                z=zb_up,
                colorscale=[[0, color], [1, color]],
                opacity=top_alpha,
                showscale=False,
                hoverinfo='skip',
                name=f'{item_name} top face',
                legendgroup=item_name,
                showlegend=False
            ))
        elif top_alpha != opacity:
            # Plot top face with specified top_alpha
            xb_up, yb_up, zb_up = self.disk(radius, z + dz)
            xb_up += x_center
            yb_up += y_center

            fig.add_trace(go.Surface(
                x=xb_up,
                y=yb_up,
                z=zb_up,
                colorscale=[[0, color], [1, color]],
                opacity=top_alpha,
                showscale=False,
                hoverinfo='skip',
                name=f'{item_name} top face',
                legendgroup=item_name,
                showlegend=False
            ))
        else:
            # Plot top face as part of the cylinder surface (already plotted)
            pass  # No action needed

        # Plot edges if requested
        if show_edges:
            # Boundary circles at top and bottom
            xb_low_edge, yb_low_edge, zb_low_edge = self.boundary_circle(radius, z)
            xb_up_edge, yb_up_edge, zb_up_edge = self.boundary_circle(radius, z + dz)
            xb_low_edge += x_center
            yb_low_edge += y_center
            xb_up_edge += x_center
            yb_up_edge += y_center

            # Bottom edge
            fig.add_trace(go.Scatter3d(
                x=xb_low_edge,
                y=yb_low_edge,
                z=zb_low_edge,
                mode='lines',
                line=dict(color="black", width=1),
                opacity=1,
                hoverinfo='skip',
                name=f'{item_name} bottom edge',
                legendgroup=item_name,
                showlegend=False
            ))

            # Top edge
            fig.add_trace(go.Scatter3d(
                x=xb_up_edge,
                y=yb_up_edge,
                z=zb_up_edge,
                mode='lines',
                line=dict(color="black", width=1),
                opacity=1,
                hoverinfo='skip',
                name=f'{item_name} top edge',
                legendgroup=item_name,
                showlegend=False
            ))

        # Add optional text label
        if text:
            fig.add_trace(go.Scatter3d(
                x=[x_center],
                y=[y_center],
                z=[z + dz / 2],
                mode='text',
                text=[text],
                textfont=dict(size=fontsize, color="Black"),
                hoverinfo='skip',
                showlegend=False
            ))

    # Modifica della funzione di parametrizzazione del cilindro
    @staticmethod
    def cylinder(r, h, a=0, nt=100, nv=50, include_top=True):
        """
        Parametrize the cylinder of radius r, height h, base at z=a.
        If include_top is False, the top surface is not included.
        """
        theta = np.linspace(0, 2 * np.pi, nt)
        v = np.linspace(a, a + h, nv)
        theta_grid, v_grid = np.meshgrid(theta, v)
        x = r * np.cos(theta_grid)
        y = r * np.sin(theta_grid)
        z = v_grid

        if not include_top:
            # Exclude the top layer of z values
            mask = z < (a + h)
            x = np.where(mask, x, np.nan)
            y = np.where(mask, y, np.nan)
            z = np.where(mask, z, np.nan)

        return x, y, z

    @staticmethod
    def boundary_circle(r, h, nt=100):
        """
        Parametrize the circle at height h with radius r.
        """
        theta = np.linspace(0, 2 * np.pi, nt)
        x = r * np.cos(theta)
        y = r * np.sin(theta)
        z = h * np.ones(theta.shape)
        return x, y, z
    
    @staticmethod
    def disk(r, h, nr=50, nt=100):
        """
        Generate x, y, z coordinates for a filled disk (circle) at height h.
        """
        theta = np.linspace(0, 2*np.pi, nt)
        radius = np.linspace(0, r, nr)
        radius_grid, theta_grid = np.meshgrid(radius, theta)
        x = radius_grid * np.cos(theta_grid)
        y = radius_grid * np.sin(theta_grid)
        z = h * np.ones_like(x)
        return x, y, z
