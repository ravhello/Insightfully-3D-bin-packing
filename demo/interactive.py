"""Generate an interactive Plotly view of the synthetic load."""

import argparse
import json
from html import escape
from pathlib import Path

from plotly.io import to_html

from py3dbp import Painter

from .__main__ import DEFAULT_OUTPUT, DEMO_DIR, PALETTE, decimal_text, render_report, solve, summary


def viewer_html(fixture, *, include_plotlyjs="cdn"):
    packer = solve(fixture)
    colors = {spec["name"]: PALETTE[index % len(PALETTE)] for index, spec in enumerate(fixture["item"])}
    cards = []
    for index, container in enumerate(packer.bins):
        for item in container.items:
            item.color = colors[item.item_name]
        figure = Painter(container).plotBoxAndItems(alpha=0.78, show=False)
        figure.update_traces(selector={"legendgroup": "bin"}, line=dict(color="#8fa9c2"))
        figure.update_layout(
            template="plotly_dark",
            paper_bgcolor="#16263b",
            height=390,
            margin=dict(l=0, r=0, t=2, b=8),
            scene=dict(
                bgcolor="#16263b",
                camera=dict(eye=dict(x=1.6, y=1.65, z=1.2)),
            ),
            legend=dict(orientation="h", x=0, y=1, yanchor="bottom"),
        )
        plot = to_html(
            figure,
            full_html=False,
            include_plotlyjs=include_plotlyjs if index == 0 else False,
            div_id=f"packing-bin-{index + 1}",
            config={"displaylogo": False, "responsive": True},
        )
        weight = decimal_text(container.getTotalWeight())
        capacity = decimal_text(container.max_weight)
        cards.append(
            f'<article class="viewer"><h2>{escape(container.bin_name)}</h2>'
            f'<p>{weight} / {capacity} kg. Drag to rotate and use the legend to isolate cartons.</p>'
            f'{plot}</article>'
        )
    return render_report(packer, summary(packer), "".join(cards), view_label="Interactive 3D packing views")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT / "demo-3d.html")
    parser.add_argument("--offline", action="store_true", help="Embed Plotly for use without a connection.")
    args = parser.parse_args()
    fixture = json.loads((DEMO_DIR / "synthetic_load.json").read_text(encoding="utf-8"))
    html = viewer_html(fixture, include_plotlyjs=True if args.offline else "cdn")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes((html.rstrip() + "\n").encode("utf-8"))
    print(f"Wrote {args.output}")


if __name__ == "__main__":
    main()
