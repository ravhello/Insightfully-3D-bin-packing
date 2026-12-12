# Insightfully 3D Bin Packing

[![CI](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml/badge.svg)](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml)

A Python solver that turns a list of boxes into a loading plan for one or more containers. It returns each item's position and orientation, the container it fits in, and items left outside the plan.

**[Run the trailer replay](https://ravhello.github.io/Insightfully-3D-bin-packing/#replay)** · [Inspect the load order](https://ravhello.github.io/Insightfully-3D-bin-packing/#plan) · [Open the Plotly solver demo](https://ravhello.github.io/Insightfully-3D-bin-packing/assets/demo-3d.html) · [Benchmark](#benchmark)

[![Palletways replay preview: 42 pallets placed over two levels in a simulated trailer](docs/assets/palletways-42-featured.webp)](https://ravhello.github.io/Insightfully-3D-bin-packing/#replay)

## Palletways trailer showcase

The same **42-pallet synthetic batch** is loaded twice into a simulated 13.63 × 2.48 × 2.66 m trailer. The floor-only baseline carries 33. The two-level plan carries all 42, placing 26 on the floor and 16 above other pallets. It occupies **10.80 m** of length compared with 13.50 m in the floor-only baseline. The loaded payload is **18,243 kg** against the fixture’s 24,000 kg limit.

The replay updates the decision, coordinates, support check and seated payload as it runs. Select the stacked load to inspect a pallet. The [in-page fixture selector](https://ravhello.github.io/Insightfully-3D-bin-packing/#plan) displays the loading step, coordinates, rotated size, supporting pallet, contact percentage, cumulative payload and lateral centre offset. The [fixture JSON](docs/assets/palletways/project-packing-fixture-b4c92a657265d584.json) includes the alternative plan and the initial staging positions.

The axes run across the trailer (X), up (Y) and from the front bulkhead towards the rear doors (Z). Weights and dimensions use kilograms and centimetres in the fixture. The simulation shows this batch and these constraints. Its replay timing describes the animation. Vehicle-specific axle loads, securing and handling safety require their own checks. [Insightfully case study](https://insightfully.it/en/projects/palletways/)

## Try the solver

**Reproducible result** · The synthetic fixture places 10 of 11 items across two containers, using 34.3% of their volume and 153 of 155 kg of payload capacity. The oversized box is reported separately. [Watch the fixture animation](docs/assets/demo.gif).

Drag to rotate a container, zoom, and use the legend to isolate individual cartons in the live viewer. The viewer loads only the 3D Plotly bundle. The [placement report](docs/assets/demo.html) is available immediately, opens offline when downloaded, and includes the full manifest.

Use Python 3.11 or 3.12. The demo runs locally with the same packing engine as the API.

```bash
git clone https://github.com/ravhello/Insightfully-3D-bin-packing.git
cd Insightfully-3D-bin-packing
python -m pip install -r requirements.txt
python -m demo
```

Open `docs/assets/demo.html` in a browser to inspect the generated plan, container utilization and items left out. The input is [a small synthetic load](demo/synthetic_load.json), with two containers and explicit item dimensions and weights. To generate a self-contained Plotly viewer that runs without a network connection:

```bash
python -m demo.interactive --offline --output build/demo-3d.html
```

## Original Plotly walkthrough

![Original Insightfully pitch recording showing a rotating Plotly container and its item legend](docs/assets/plotly-pitch.gif)

This walkthrough came from slide 4 of the Insightfully pitch deck. It shows the historical [`example0` load](example0.py), with the camera orbit and the legend visible throughout. The [six-carton walkthrough](docs/assets/insightfully-load-demo.gif) is also available.

## Inside the solver

- **Placement and constraints**. The engine considers candidate positions and allowed rotations, checks collision and container weight, and applies the configured stacking and support rules.
- **Packing alternatives**. The Python interface can distribute a load across multiple containers or evaluate each container separately. Binding groups can keep selected items together in a container.
- **Inspectable output**. The plan includes positions, rotated dimensions, fitted and rejected items, and weight distribution across the four floor quadrants. The reports and 3D viewer come from the same solver output. The animated walkthrough reconstructs the final placements from the floor up.

The engine uses a placement heuristic. Item order, container order and constraints influence the result. Demo utilization is the volume occupied by fitted items divided by the container volume.

## Benchmark

Run the three synthetic scenarios with the same container and stacking constraints under both item ordering policies.

```bash
python -m benchmark --repeats 25
python -m benchmark --repeats 25 --json
```

| Scenario | Ascending volume | Descending volume |
| --- | --- | --- |
| Tight geometry | 2 of 3 placed · 90% volume | 2 of 3 placed · 100% volume |
| Weight limit | 2 of 3 placed · 12.5% volume | 1 of 3 placed · 50% volume |
| Stacking load | 1 of 2 placed · 50% volume | 1 of 2 placed · 50% volume |

Both weight-limit runs reach the same 10 kg payload. In that case, choosing a larger carton first fills more volume and leaves more cartons out. The benchmark reports placed and rejected items, container usage, volume, payload, and median solver time on the machine that runs it.

## Local API

Start the Flask service from the repository root.

```bash
python api.py
```

Send the synthetic request from another terminal. Use `curl.exe` in Windows PowerShell.

```bash
curl --json @demo/synthetic_load.json http://127.0.0.1:5050/calPacking
```

The response contains the containers, fitted items with coordinates and orientation, and items that could not be placed. See the [API reference](api.md) for request fields, units and response examples.

## Run the tests

```bash
python -m unittest discover -s tests -v
```

[CI](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml) runs the suite, checks the placement report against the solver output, and generates the interactive viewer on Linux and Windows.

To refresh the GIF after changing the demo, run `npm install --no-save --no-package-lock sharp` with Node.js available, then `python -m demo.animate`.

## Credits

This project builds on [Hsu Ruei-Chang's 3D Bin Packing](https://github.com/jerry800416/3D-bin-packing). The Insightfully fork extends the placement engine, multi-container handling, and visualization, with a Flask adapter for consuming packing plans. See the [MIT license](LICENSE) and [contributors](https://github.com/ravhello/Insightfully-3D-bin-packing/graphs/contributors).
