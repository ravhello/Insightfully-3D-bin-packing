"""Generate an interactive Plotly view of the synthetic load."""

import argparse
import json
from html import escape
from pathlib import Path

from plotly.offline import get_plotlyjs
from plotly.offline.offline import get_plotlyjs_version

from py3dbp import Painter

from .__main__ import DEFAULT_OUTPUT, DEMO_DIR, PALETTE, decimal_text, render_report, solve, summary


VIEWER_SCRIPT = """<script>
  document.addEventListener("DOMContentLoaded", async () => {
    const status = document.getElementById("viewer-status");
    if (!window.Plotly) {
      status.textContent = "The 3D plots could not load. The static report and placement manifest are still available.";
      document.querySelectorAll(".packing-plot").forEach(plot => { plot.hidden = true; });
      return;
    }
    const views = JSON.parse(document.getElementById("packing-views").textContent);
    try {
      await Promise.all(views.map(({id, figure}) => window.Plotly.newPlot(
        id, figure.data, figure.layout, {displaylogo: false, responsive: true}
      )));
      status.hidden = true;
    } catch {
      status.textContent = "A 3D plot could not render. The static report and placement manifest are still available.";
      document.querySelectorAll(".packing-plot:empty").forEach(plot => { plot.hidden = true; });
    }
  });
  </script>"""


def viewer_scripts(views, include_plotlyjs):
    data = json.dumps(views, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    if include_plotlyjs is True:
        plotly = f"<script>{get_plotlyjs()}</script>"
    else:
        source = "plotly.min.js" if include_plotlyjs == "directory" else include_plotlyjs
        if source == "cdn":
            source = f"https://cdn.plot.ly/plotly-gl3d-{get_plotlyjs_version()}.min.js"
        plotly = ""
        if isinstance(source, str) and source.endswith(".js"):
            plotly = f'<script defer src="{escape(source, quote=True)}"></script>'
    return f'{plotly}\n  <script type="application/json" id="packing-views">{data}</script>\n  {VIEWER_SCRIPT}'


def viewer_html(fixture, *, include_plotlyjs="cdn"):
    packer = solve(fixture)
    colors = {spec["name"]: PALETTE[index % len(PALETTE)] for index, spec in enumerate(fixture["item"])}
    cards = []
    views = []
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
        plot_id = f"packing-bin-{index + 1}"
        views.append({"id": plot_id, "figure": json.loads(figure.to_json())})
        weight = decimal_text(container.getTotalWeight())
        capacity = decimal_text(container.max_weight)
        cards.append(
            f'<article class="viewer"><h2>{escape(container.bin_name)}</h2>'
            f'<p>{weight} / {capacity} kg. Drag to rotate and use the legend to isolate cartons.</p>'
            f'<div class="packing-plot" id="{plot_id}"></div></article>'
        )
    return render_report(
        packer,
        summary(packer),
        "".join(cards),
        view_label="Interactive 3D packing views",
        interactive=True,
        scripts=viewer_scripts(views, include_plotlyjs),
    )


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
