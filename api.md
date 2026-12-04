# Local packing API

Install the repository dependencies and run `python api.py` from the repository root. The development server listens on `127.0.0.1:5050` with debug disabled.

## Calculate a packing plan

Send `POST /calPacking` with `Content-Type: application/json`. Lengths use the same unit throughout a request. Weights also use a consistent unit.

```json
{
  "box": [
    {"name": "Demo container", "WHD": [10, 10, 10], "weight": 10}
  ],
  "item": [
    {"name": "Demo carton", "WHD": [3, 3, 3], "weight": 1, "count": 2}
  ],
  "binding": []
}
```

| Field | Meaning |
| --- | --- |
| `box` | One to four containers. Each has a unique `name`, positive `WHD` (width, height, depth), and a positive `weight` capacity. Optional `coner` (legacy spelling) reserves space at the corners and defaults to `0`. Optional `openTop` lists opening modes, with `1` for side opening and `2` for top opening. The first entry is used. |
| `item` | Item specifications with a unique `name`, positive `WHD`, and non-negative `weight`. Optional `count` defaults to `1`. Use `0` to omit that item from the plan. `updown` permits additional cube rotations, `type` is `1` for a box or `2` for a cylinder, and `level` of `1` places the item group ahead of the default `0`. Optional `loadbear` is the maximum supported load and defaults to the item weight. Optional `color` takes integers `1` through `7` and yields a stable hexadecimal colour. |
| `binding` | Optional groups of two or more selected item names. All copies of each name are in that group. A name appears in at most one group. The solver tries to place every member in the same container. |

Measurements accept up to three decimal places and a magnitude of at most `1000000`. A request can contain up to 128 items after expanding `count`, up to 32 binding groups and a body of at most 64 KiB.

The response uses `Success` and `data`, with `data.box`, `data.fitItem` and `data.unfitItem`. The engine tries larger containers first, and each cargo item is placed at most once. `position` is the centre of the object in the rotated packing coordinate system. With multiple containers, each fitted record includes `binPartNumber`. An `unfitItem` retains its item geometry for display and represents no placement. A valid plan can succeed with unfit items.

Each container's `gravity` array reports the percentage of placed item weight in four equal quadrants of its X–Z floor. The engine splits each item's weight in proportion to the overlap of its rotated footprint with each quadrant. Y is the height axis.

| Array index | Floor quadrant |
| --- | --- |
| 0 | Lower X, lower Z |
| 1 | Upper X, lower Z |
| 2 | Lower X, upper Z |
| 3 | Upper X, upper Z |

A container with zero placed weight returns `[0, 0, 0, 0]`.

Malformed or out-of-range data returns HTTP 400, an oversized request returns HTTP 413, and a non-JSON request returns HTTP 415. These responses include `Success: false` and a `Reason` string.

## Legacy examples

`POST /getAllData` returns the bundled example containers and items. Pick one to four containers and select the item quantities before sending the calculation request. `GET /getAllData` keeps the legacy unsuccessful response.

`GET /` lists the API routes.
