"""Animate the solver's finished layout in physical load order.

Run: python -m demo.animate
Optional export dependencies: Pillow, Node.js, and sharp.
"""

import argparse
import json
import subprocess
from copy import copy
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from .__main__ import (
    DEFAULT_OUTPUT,
    DEMO_DIR,
    PALETTE,
    bin_svg,
    solve,
    svg_shell,
    svg_text,
    volume_used,
)


# Rasterize with the same SVG engine as the optional static PNG export.
SHARP_SCRIPT = """
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const [directory, width] = process.argv.slice(1);
(async () => {
  for (const name of fs.readdirSync(directory).filter(name => name.endsWith(".svg"))) {
    const source = path.join(directory, name);
    await sharp(source).resize({width: Number(width)})
      .flatten({background: "#0e1a2c"}).png().toFile(source.slice(0, -4) + ".png");
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
"""


def load_order(packer):
    """Display floor cartons before the cartons they support, within each bin."""
    def floor_first(carton):
        x, y, z = carton.position
        return y, z, x, carton.item_id

    return [
        (bin_.bin_id, item)
        for bin_ in packer.bins
        for item in sorted(bin_.items, key=floor_first)
    ]


def animation_states(packer, fixture, colors):
    placements = load_order(packer)
    placed_ids = set()
    count = len(fixture["item"])
    available_volume = sum(bin_.getVolume() for bin_ in packer.bins)
    unplaced = len(packer.unfit_items)
    yield animation_frame(packer, colors, placed_ids, count, "Bins ready", available_volume), 800
    for bin_id, item in placements:
        placed_ids.add(item.item_id)
        label = f"Placed {item.item_name} in {bin_id}"
        yield animation_frame(packer, colors, placed_ids, count, label, available_volume), 440

    # This fixture has exactly one deliberate oversize carton.
    largest_side = max(max(row["WHD"]) for row in fixture["box"])
    if unplaced == 1 and max(packer.unfit_items[0].getDimension()) > largest_side:
        name = packer.unfit_items[0].item_name
        label = f"{name} unplaced · one side exceeds both bins"
    else:
        label = f"Finished · {unplaced} unplaced"
    yield animation_frame(
        packer, colors, placed_ids, count, label, available_volume, completed=True
    ), 2900


def animation_frame(packer, colors, placed_ids, requested, label, available_volume, *, completed=False):
    width, height = 1120, 575
    bars = [
        '<rect width="1120" height="575" fill="#0e1a2c"/>',
        svg_text(35, 40, "SYNTHETIC SCENARIO", color="#70e0ce", size=14, weight=750),
        svg_text(34, 88, "3D load planning", size=42, weight=750),
        svg_text(35, 123, "Floor-first reconstruction of the solver result", color="#a8bfd3", size=16),
        svg_text(1085, 85, f"{len(placed_ids)} / {requested}", size=37, weight=750, anchor="end"),
        svg_text(1085, 112, "cartons placed", color="#a8bfd3", anchor="end"),
        '<rect x="35" y="146" width="1049" height="5" rx="2.5" fill="#2b405b"/>',
    ]
    if placed_ids:
        progress = 1049 * len(placed_ids) / requested
        bars.append(f'<rect x="35" y="146" width="{progress:.2f}" height="5" rx="2.5" fill="#70e0ce"/>')
    bars.append(svg_text(35, 179, label, color="#f7b76b" if completed else "#70e0ce", size=20, weight=680))
    occupied_volume = 0
    for index, bin_ in enumerate(packer.bins):
        visible = copy(bin_)
        visible.items = [item for item in bin_.items if item.item_id in placed_ids]
        occupied_volume += volume_used(visible)
        bars.append(bin_svg(visible, colors, offset_x=34 + index * 542, offset_y=200))
    bars.append(
        svg_text(
            35, 555, f"{occupied_volume / available_volume:.1%} of combined bin volume occupied",
            color="#a8bfd3", size=16,
        )
    )
    return svg_shell("".join(bars), width, height, title="3D load planning", description=label)


def quantize_frames(paths):
    with Image.open(paths[-1]) as last:
        palette = last.convert("RGB").quantize(colors=144, method=Image.Quantize.MEDIANCUT)
    frames = []
    for path in paths:
        with Image.open(path) as frame:
            rgb = frame.convert("RGB")
            frames.append(rgb.quantize(palette=palette, dither=Image.Dither.NONE))
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--node", default="node", help="Node executable with access to the sharp module.")
    args = parser.parse_args()
    fixture = json.loads((DEMO_DIR / "synthetic_load.json").read_text(encoding="utf-8"))
    packer = solve(fixture)
    colors = {item["name"]: PALETTE[index % len(PALETTE)] for index, item in enumerate(fixture["item"])}
    frames = list(animation_states(packer, fixture, colors))
    with TemporaryDirectory(prefix="packing-motion-") as raw_dir:
        directory = Path(raw_dir)
        for index, (svg, _) in enumerate(frames):
            (directory / f"frame-{index:02}.svg").write_text(svg, encoding="utf-8")
        try:
            subprocess.run(
                [args.node, "-e", SHARP_SCRIPT, str(directory), "900"], check=True
            )
        except (FileNotFoundError, subprocess.CalledProcessError) as error:
            parser.error(f"Install Node.js and make the sharp package available to it ({error}).")
        images = quantize_frames(sorted(directory.glob("frame-*.png")))
        args.output_dir.mkdir(parents=True, exist_ok=True)
        output = args.output_dir / "demo.gif"
        images[0].save(
            output,
            save_all=True,
            append_images=images[1:],
            duration=[duration for _, duration in frames],
            loop=0,
            optimize=True,
        )
    print(f"Wrote {output} ({len(frames)} frames, {output.stat().st_size:,} bytes).")


if __name__ == "__main__":
    main()
