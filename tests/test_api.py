import json
from concurrent.futures import ThreadPoolExecutor
import unittest
from pathlib import Path

from api import EXAMPLE_DATA, MAX_ITEMS, app

ITEM_KEYS = {"partNumber", "name", "type", "color", "position", "rotationType", "WHD", "weight"}
DEMO_PAYLOAD = Path(__file__).resolve().parents[1] / "demo" / "synthetic_load.json"


def example_request():
    return {
        "box": [{"name": "Demo container", "WHD": [10, 10, 10], "weight": 10}],
        "item": [{"name": "Demo carton", "WHD": [3, 3, 3], "weight": 1}],
        "binding": [],
    }


class PackingApiTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def post_packing(self, payload):
        return self.client.post("/calPacking", json=payload)

    def test_single_container_preserves_response_contract_and_exact_centres(self):
        payload = example_request()
        payload["item"].append(
            {"name": "Oversized", "WHD": [12, 12, 12], "weight": 1, "loadbear": 0}
        )
        response = self.post_packing(payload)
        self.assertEqual(response.status_code, 200)
        result = response.get_json()
        self.assertEqual(set(result), {"Success", "data"})
        self.assertTrue(result["Success"])
        self.assertEqual(set(result["data"]), {"box", "fitItem", "unfitItem"})
        self.assertEqual(result["data"]["box"][0]["position"], [5, 5, 5])
        fitted, = result["data"]["fitItem"]
        self.assertEqual(set(fitted), ITEM_KEYS)
        self.assertEqual(fitted["partNumber"], "Demo carton-1")
        self.assertEqual(fitted["position"], [1.5, 1.5, 1.5])
        rejected, = result["data"]["unfitItem"]
        self.assertEqual(set(rejected), ITEM_KEYS)
        self.assertEqual(rejected["partNumber"], "Oversized-1")

    def test_empty_and_all_unfit_requests_return_valid_json(self):
        for cases in ([], [{"name": "Oversized", "WHD": [20, 20, 20], "weight": 1}]):
            with self.subTest(items=cases):
                payload = example_request()
                payload["item"] = cases
                response = self.post_packing(payload)
                self.assertEqual(response.status_code, 200)
                result = response.get_json()
                self.assertTrue(result["Success"])
                self.assertEqual(result["data"]["fitItem"], [])
                self.assertEqual(len(result["data"]["unfitItem"]), len(cases))
                self.assertEqual(result["data"]["box"][0]["gravity"], [0, 0, 0, 0])

    def test_box_gravity_reports_floor_quadrants_in_api_order(self):
        payload = {
            "box": [{"name": "Bin", "WHD": [8, 6, 10], "weight": 20}],
            "item": [
                {"name": "Front", "WHD": [8, 5, 5], "weight": 12},
                {"name": "Back", "WHD": [8, 5, 5], "weight": 4},
            ],
        }
        response = self.post_packing(payload)
        self.assertEqual(response.status_code, 200)
        plan = response.get_json()["data"]
        self.assertEqual(plan["unfitItem"], [])
        self.assertEqual([item["position"][2] for item in plan["fitItem"]], [2.5, 7.5])
        self.assertEqual(plan["box"][0]["gravity"], [37.5, 37.5, 12.5, 12.5])

    def test_multiple_containers_include_bin_for_each_fitted_item(self):
        payload = example_request()
        payload["box"][0]["weight"] = 1
        payload["box"].append({"name": "Second container", "WHD": [9, 9, 9], "weight": 1})
        payload["item"][0]["count"] = 2
        response = self.post_packing(payload)
        self.assertEqual(response.status_code, 200)
        result = response.get_json()["data"]
        self.assertEqual({box["partNumber"] for box in result["box"]}, {
            "Demo container", "Second container",
        })
        self.assertEqual(result["unfitItem"], [])
        self.assertEqual({item["binPartNumber"] for item in result["fitItem"]}, {
            "Demo container", "Second container",
        })
        self.assertEqual({item["partNumber"] for item in result["fitItem"]}, {
            "Demo carton-1", "Demo carton-2",
        })

    def test_public_demo_payload_can_be_used_directly(self):
        with DEMO_PAYLOAD.open(encoding="utf-8") as file:
            payload = json.load(file)
        response = self.post_packing(payload)
        self.assertEqual(response.status_code, 200, response.get_json())
        result = response.get_json()["data"]
        self.assertEqual(len(result["box"]), len(payload["box"]))
        placed = [item for item in result["fitItem"] if item["name"] != "corner"]
        item_ids = [item["partNumber"] for item in placed + result["unfitItem"]]
        expected_ids = {
            f"{item['name']}-{index}"
            for item in payload["item"]
            for index in range(1, item.get("count", 1) + 1)
        }
        self.assertCountEqual(item_ids, expected_ids)
        self.assertEqual(len({item["binPartNumber"] for item in placed}), 2)

    def test_bindings_group_selected_families_like_legacy_requests(self):
        payload = example_request()
        payload["box"][0]["weight"] = 2
        payload["item"][0]["count"] = 2
        payload["item"].append({"name": "Crate", "WHD": [3, 3, 3], "weight": 1})
        payload["binding"] = [["Demo carton", "Crate"]]
        response = self.post_packing(payload)
        self.assertEqual(response.status_code, 200)
        result = response.get_json()["data"]
        self.assertEqual(result["fitItem"], [])
        self.assertCountEqual(
            [item["partNumber"] for item in result["unfitItem"]],
            ["Demo carton-1", "Demo carton-2", "Crate-1"],
        )

    def test_request_ids_stay_stable_across_independent_clients(self):
        def pack():
            response = app.test_client().post("/calPacking", json=example_request())
            return response.get_json()["data"]["fitItem"][0]["partNumber"]

        with ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(list(pool.map(lambda _run: pack(), range(8))), ["Demo carton-1"] * 8)

    def test_invalid_json_and_media_type_return_structured_errors(self):
        for body, content_type, status in (
            ('{"box": }', "application/json", 400),
            ("[]", "application/json", 400),
            ("{}", "text/plain", 415),
            (" " * (64 * 1024 + 1), "application/json", 413),
        ):
            with self.subTest(status=status):
                response = self.client.post("/calPacking", data=body, content_type=content_type)
                self.assertEqual(response.status_code, status)
                self.assertFalse(response.get_json()["Success"])
                self.assertIsInstance(response.get_json()["Reason"], str)

    def test_validation_rejects_bad_dimensions_workload_and_binding(self):
        for item_updates, binding in (
            ({"WHD": [1, 2]}, []),
            ({"WHD": [1, -2, 3]}, []),
            ({"weight": float("inf")}, []),
            ({"count": True}, []),
            ({"count": MAX_ITEMS + 1}, []),
            ({"loadbear": -1}, []),
            ({}, [["Demo carton", "Unknown"]]),
        ):
            with self.subTest(item_updates=item_updates, binding=binding):
                payload = example_request()
                payload["item"][0].update(item_updates)
                payload["binding"] = binding
                response = self.post_packing(payload)
                self.assertEqual(response.status_code, 400, response.get_json())
                self.assertFalse(response.get_json()["Success"])

        payload = example_request()
        payload["item"][0]["count"] = MAX_ITEMS
        payload["item"].append({**payload["item"][0], "name": "Extra", "count": 1})
        self.assertEqual(self.post_packing(payload).status_code, 400)

    def test_fixture_route_is_module_relative_and_cors_is_not_enabled(self):
        with EXAMPLE_DATA.open(encoding="utf-8") as file:
            expected = json.load(file)
        response = self.client.post("/getAllData", headers={"Origin": "https://example.test"})
        self.assertEqual(response.get_json(), {"Success": True, **expected})
        self.assertNotIn("Access-Control-Allow-Origin", response.headers)
        self.assertEqual(self.client.get("/getAllData").get_json(), {
            "Success": False,
            "Reason": "can't use GET",
        })


if __name__ == "__main__":
    unittest.main()
