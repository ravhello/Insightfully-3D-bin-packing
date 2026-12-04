# Insightfully 3D Bin Packing

[![CI](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml/badge.svg)](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml)

A Python solver that turns a list of boxes into a loading plan for one or more containers. It returns each item's position and orientation, the container it fits in, and items left outside the plan. The demo below uses entirely synthetic data.

![Two isometric containers showing the solver's box placements for the synthetic load](docs/assets/demo.png)

**Demo result** · 10 of 11 items placed across two containers, using 34.3% of their volume and 153 of 155 kg of payload capacity. The oversized box is reported separately.

Download the [standalone HTML demo](docs/assets/demo.html) using GitHub’s download button and open it in a browser to see the isometric views and the placement manifest.

## Try the demo

Use Python 3.11 or 3.12. The demo runs locally with the same packing engine as the API.

```bash
git clone https://github.com/ravhello/Insightfully-3D-bin-packing.git
cd Insightfully-3D-bin-packing
python -m pip install -r requirements.txt
python -m demo
```

Open `docs/assets/demo.html` in a browser to inspect the generated plan, container utilization and items left out. The input is [a small synthetic load](demo/synthetic_load.json), with two containers and explicit item dimensions and weights.

## Inside the solver

- **Placement and constraints**. The engine considers candidate positions and allowed rotations, checks collision and container weight, and applies the configured stacking and support rules.
- **Packing alternatives**. The Python interface can distribute a load across multiple containers or evaluate each container separately. Binding groups can keep selected items together in a container.
- **Inspectable output**. The plan includes positions, rotated dimensions, fitted and rejected items, and container-level statistics. The SVG and HTML are generated from the solver output.

The engine uses a placement heuristic. Item order, container order and constraints influence the result. Demo utilization is the volume occupied by fitted items divided by the container volume.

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

[CI](https://github.com/ravhello/Insightfully-3D-bin-packing/actions/workflows/ci.yml) runs the suite and checks that the committed demo matches the solver output on Linux and Windows.

To refresh the README image after changing the demo, generate the SVG first with `python -m demo`. With Node.js available, run `npm install --no-save --no-package-lock sharp` and `node demo/render-preview.cjs` to export the PNG.

## Credits

This project builds on [Hsu Ruei-Chang's 3D Bin Packing](https://github.com/jerry800416/3D-bin-packing). The Insightfully fork extends the placement engine, multi-container handling, and visualization, with a Flask adapter for consuming packing plans. See the [MIT license](LICENSE) and [contributors](https://github.com/ravhello/Insightfully-3D-bin-packing/graphs/contributors).
