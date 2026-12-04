"""Local JSON API for the 3D packing engine."""

import json
from decimal import Decimal
from pathlib import Path
from random import Random

from flask import Flask, request
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge, UnsupportedMediaType

from py3dbp import Bin, Item, Packer

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024

MAX_BOXES = 4
MAX_ITEMS = 128
MAX_BINDING_GROUPS = 32
MAX_NAME_LENGTH = 100
MAX_MEASUREMENT = 1_000_000
MEASUREMENT_PRECISION = 3
EXAMPLE_DATA = Path(__file__).with_name("widadvance.json")


class PayloadError(ValueError):
    """The request does not meet the API's packing contract."""


@app.errorhandler(PayloadError)
def invalid_payload(error):
    return {"Success": False, "Reason": str(error)}, 400


@app.errorhandler(BadRequest)
def invalid_json(_error):
    return {"Success": False, "Reason": "Invalid JSON request body."}, 400


@app.errorhandler(UnsupportedMediaType)
def invalid_content_type(_error):
    return {"Success": False, "Reason": "Use Content-Type: application/json."}, 415


@app.errorhandler(RequestEntityTooLarge)
def request_too_large(_error):
    return {"Success": False, "Reason": "Request body exceeds 64 KiB."}, 413


def _object(value, field):
    if not isinstance(value, dict):
        raise PayloadError(f"{field} must be an object.")
    return value


def _array(value, field, minimum, maximum):
    if not isinstance(value, list) or not minimum <= len(value) <= maximum:
        raise PayloadError(f"{field} must be an array with {minimum} to {maximum} entries.")
    return value


def _name(value, field, maximum=MAX_NAME_LENGTH):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise PayloadError(f"{field} must be a non-empty string of at most {maximum} characters.")
    return value


def _integer(value, field, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise PayloadError(f"{field} must be an integer from {minimum} to {maximum}.")
    return value


def _flag(value, field):
    if isinstance(value, bool):
        return value
    return bool(_integer(value, field, 0, 1))


def _measurement(value, field, *, positive=False):
    minimum = Decimal("0.001") if positive else Decimal("0")
    if type(value) not in (int, float):
        raise PayloadError(f"{field} must be a number.")
    number = Decimal(str(value))
    if (
        not number.is_finite()
        or not minimum <= number <= MAX_MEASUREMENT
        or number.as_tuple().exponent < -MEASUREMENT_PRECISION
    ):
        raise PayloadError(
            f"{field} must be between {minimum} and {MAX_MEASUREMENT}, "
            f"with at most {MEASUREMENT_PRECISION} decimal places."
        )
    return number


def _dimensions(value, field):
    return [
        _measurement(length, f"{field}[{index}]", positive=True)
        for index, length in enumerate(_array(value, field, 3, 3))
    ]


def _add_boxes(packer, payload):
    names = set()
    for index, entry in enumerate(_array(payload.get("box"), "box", 1, MAX_BOXES)):
        field = f"box[{index}]"
        spec = _object(entry, field)
        name = _name(spec.get("name"), f"{field}.name")
        if name in names:
            raise PayloadError("Box names must be unique.")
        names.add(name)
        dimensions = _dimensions(spec.get("WHD"), f"{field}.WHD")
        corner = _measurement(spec.get("coner", 0), f"{field}.coner")
        if corner * 2 > min(dimensions):
            raise PayloadError(f"{field}.coner is too large for the box.")
        openings = _array(spec.get("openTop", [1]), f"{field}.openTop", 1, 2)
        openings = [
            _integer(value, f"{field}.openTop[{opening}]", 1, 2)
            for opening, value in enumerate(openings)
        ]
        box = Bin(
            WHD=dimensions,
            max_weight=_measurement(spec.get("weight"), f"{field}.weight", positive=True),
            bin_id=name,
            bin_name=name,
            corner=corner,
            put_type=openings[0],
            packer=packer,
        )
        packer.addBin(box)


def _add_items(packer, payload):
    by_name = {}
    expanded_count = 0
    for index, entry in enumerate(_array(payload.get("item"), "item", 0, MAX_ITEMS)):
        field = f"item[{index}]"
        spec = _object(entry, field)
        name = _name(spec.get("name"), f"{field}.name")
        if name in by_name:
            raise PayloadError("Item names must be unique.")
        count = _integer(spec.get("count", 1), f"{field}.count", 0, MAX_ITEMS)
        expanded_count += count
        if expanded_count > MAX_ITEMS:
            raise PayloadError(f"A request may contain at most {MAX_ITEMS} expanded items.")

        dimensions = _dimensions(spec.get("WHD"), f"{field}.WHD")
        shape = _integer(spec.get("type", 1), f"{field}.type", 1, 2)
        priority = _flag(spec.get("level", 0), f"{field}.level")
        rotate = _flag(spec.get("updown", 0), f"{field}.updown")
        weight = _measurement(spec.get("weight"), f"{field}.weight")
        load_bearing = weight
        if "loadbear" in spec:
            load_bearing = _measurement(spec["loadbear"], f"{field}.loadbear")
        color_seed = _integer(spec.get("color", 1), f"{field}.color", 1, 7)
        random = Random(color_seed)
        color = "#" + "".join(random.choice("0123456789ABCDEF") for _ in range(6))

        item_ids = []
        for sequence in range(1, count + 1):
            item = Item(
                WHD=dimensions,
                weight=weight,
                priority_level=1 if priority else 2,
                updown=rotate,
                color=color,
                loadbear=load_bearing,
                item_id=f"{name}-{sequence}",
                item_name=name,
                typeof="cylinder" if shape == 2 else "cube",
                packer=packer,
            )
            packer.addItem(item)
            item_ids.append(item.item_id)
        by_name[name] = item_ids
    return by_name


def _expand_binding(payload, by_name):
    binding = []
    used_names = set()
    groups = _array(payload.get("binding", []), "binding", 0, MAX_BINDING_GROUPS)
    for index, entry in enumerate(groups):
        field = f"binding[{index}]"
        group = []
        for name in _array(entry, field, 2, MAX_ITEMS):
            name = _name(name, f"{field} item name")
            if name in used_names:
                raise PayloadError("An item name may appear in at most one binding group.")
            if not by_name.get(name):
                raise PayloadError(f"{field} must only reference selected item names.")
            group.extend(by_name[name])
            used_names.add(name)
        binding.append(group)
    return binding


def _json_number(number):
    return int(number) if number == int(number) else float(number)


def _box_json(box):
    dimensions = (box.width, box.height, box.depth)
    return {
        "partNumber": box.bin_id,
        "position": [_json_number(length / 2) for length in dimensions],
        "WHD": [_json_number(length) for length in dimensions],
        "weight": _json_number(box.max_weight),
        "gravity": box.gravity,
    }


def _item_json(item):
    dimensions = item.getDimension()
    return {
        "partNumber": item.item_id,
        "name": item.item_name,
        "type": item.typeof,
        "color": item.color,
        "position": [
            _json_number(coordinate + length / 2)
            for coordinate, length in zip(item.position, dimensions, strict=True)
        ],
        "rotationType": item.rotation_type,
        "WHD": [_json_number(length) for length in dimensions],
        "weight": _json_number(item.weight),
    }


@app.get("/")
def index():
    return {"service": "3D bin packing", "routes": ["POST /getAllData", "POST /calPacking"]}


@app.route("/getAllData", methods=["POST", "GET"])
def get_example_data():
    if request.method != "POST":
        return {"Success": False, "Reason": "can't use GET"}
    with EXAMPLE_DATA.open(encoding="utf-8") as file:
        data = json.load(file)
    return {"Success": True, "box": data["box"], "item": data["item"]}


@app.post("/calPacking")
def calculate_packing():
    try:
        payload = _object(request.get_json(), "Request body")
    except RecursionError as error:
        raise BadRequest() from error

    packer = Packer()
    _add_boxes(packer, payload)
    ids_by_name = _add_items(packer, payload)
    binding = _expand_binding(payload, ids_by_name)
    packer.pack(
        bigger_first=True,
        distribute_items=True,
        fix_point=True,
        check_stable=True,
        binding=binding,
        number_of_decimals=MEASUREMENT_PRECISION,
    )

    fitted = []
    multi_bin = len(packer.bins) > 1
    for box in packer.bins:
        for item in box.items:
            result = _item_json(item)
            if multi_bin:
                result["binPartNumber"] = box.bin_id
            fitted.append(result)

    return {
        "Success": True,
        "data": {
            "box": [_box_json(box) for box in packer.bins],
            "fitItem": fitted,
            "unfitItem": [_item_json(item) for item in packer.unfit_items],
        },
    }


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5050, debug=False)
