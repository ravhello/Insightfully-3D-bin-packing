"""Compare identical synthetic packing requests using two volume orderings."""

import argparse
import json
import platform
from pathlib import Path
from statistics import median
from time import perf_counter_ns

from py3dbp import Bin, Item, Packer

FIXTURES = Path(__file__).with_name("synthetic_cases.json")
POLICIES = (("volume-ascending", False), ("volume-descending", True))
PACKING_OPTIONS = {
    "distribute_items": True,
    "fix_point": True,
    "check_stable": True,
    "support_surface_ratio": 0.75,
    "number_of_decimals": 3,
}


def load_cases():
    with FIXTURES.open(encoding="utf-8") as file:
        return json.load(file)


def build_case(case):
    packer = Packer(packer_id=case["id"])
    for box in case["box"]:
        packer.addBin(Bin(
            WHD=box["WHD"], max_weight=box["weight"], bin_id=box["name"], packer=packer,
        ))
    for item in case["item"]:
        packer.addItem(Item(
            WHD=item["WHD"],
            weight=item["weight"],
            loadbear=item["loadbear"],
            item_id=item["name"],
            item_name=item["name"],
            packer=packer,
        ))
    return packer


def pack_once(case, bigger_first):
    packer = build_case(case)
    started = perf_counter_ns()
    packer.pack(bigger_first=bigger_first, **PACKING_OPTIONS)
    elapsed = perf_counter_ns() - started
    return packer, elapsed


def packing_metrics(packer):
    placed = [item for box in packer.bins for item in box.items]
    occupied = sum(item.getVolume() for item in placed)
    capacity = sum(box.getVolume() for box in packer.bins)
    payload = sum(item.weight for item in placed)
    return {
        "placed": len(placed),
        "rejected": len(packer.unfit_items),
        "bins_used": sum(bool(box.items) for box in packer.bins),
        "bins_available": len(packer.bins),
        "occupied_volume_cm3": float(occupied),
        "available_volume_cm3": float(capacity),
        "volume_utilization_pct": round(float(100 * occupied / capacity), 3),
        "payload_kg": float(payload),
        "placed_ids": sorted(item.item_id for item in placed),
        "rejected_ids": sorted(item.item_id for item in packer.unfit_items),
    }


def run_benchmark(repeats):
    if repeats < 1:
        raise ValueError("repeats must be at least one")

    results = []
    for case in load_cases():
        expected = {}
        timings = {}
        for label, bigger_first in POLICIES:
            packer, _ = pack_once(case, bigger_first)
            expected[label] = packing_metrics(packer)
            timings[label] = []

        for iteration in range(repeats):
            # Alternate the first policy to reduce ordering effects on timings.
            policies = POLICIES if iteration % 2 == 0 else reversed(POLICIES)
            for label, bigger_first in policies:
                packer, elapsed = pack_once(case, bigger_first)
                if packing_metrics(packer) != expected[label]:
                    raise RuntimeError(f"Different reported results across repeats for {case['id']}/{label}.")
                timings[label].append(elapsed)

        results.append({
            "case": case["id"],
            "label": case["label"],
            "policies": {
                policy: {
                    **metrics,
                    "median_runtime_ms": round(median(timings[policy]) / 1e6, 3),
                }
                for policy, metrics in expected.items()
            },
        })

    return {
        "repeats_per_policy": repeats,
        "warmup_per_policy": 1,
        "runtime": {"python": platform.python_version(), "system": platform.system()},
        "packing_options": PACKING_OPTIONS.copy(),
        "cases": results,
    }


def print_report(report):
    runtime = report["runtime"]
    repeats = report["repeats_per_policy"]
    print(f"Synthetic packing benchmark, {repeats} timed runs per case and policy.")
    print(f"Median solver wall time in ms on Python {runtime['python']} ({runtime['system']}).")
    print()
    print("| Case | Policy | Placed | Rejected | Bins used | Occupied (cm^3) | Fill | Payload (kg) | Median (ms) |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for case in report["cases"]:
        for policy, row in case["policies"].items():
            print(
                f"| {case['label']} | {policy} | {row['placed']} | {row['rejected']} | "
                f"{row['bins_used']}/{row['bins_available']} | {row['occupied_volume_cm3']:,.0f} | "
                f"{row['volume_utilization_pct']:.1f}% | {row['payload_kg']:g} | "
                f"{row['median_runtime_ms']:.3f} |"
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repeats", type=int, default=25, help="timed runs per case and policy")
    parser.add_argument("--json", action="store_true", help="emit a JSON report")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be at least one")

    report = run_benchmark(args.repeats)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print_report(report)


if __name__ == "__main__":
    main()
