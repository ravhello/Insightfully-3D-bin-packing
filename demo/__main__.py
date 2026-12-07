"""Run with python -m demo from the repository root."""

import argparse
import json
from html import escape
from pathlib import Path
from string import Template

from py3dbp import Bin, Item, Packer


DEMO_DIR = Path(__file__).resolve().parent
DEFAULT_OUTPUT = DEMO_DIR.parent / "docs" / "assets"
PALETTE = (
    "#43c8bf", "#7c9bfb", "#f7b76b", "#da89dc", "#76c98b",
    "#f18188", "#a8d7f0", "#7897df", "#e8d37a", "#d6a4fb",
)
MIN_SUPPORT = 0.75
CARD_WIDTH, CARD_HEIGHT = 510, 325
FLOOR_SLOPE = 0.33
HEIGHT_SCALE = 0.86


def solve(fixture):
    packer = Packer(packer_id="synthetic-demo")
    for record in fixture["box"]:
        packer.addBin(
            Bin(
                WHD=record["WHD"],
                max_weight=record["weight"],
                bin_id=record["name"],
                packer=packer,
            )
        )
    for record in fixture["item"]:
        packer.addItem(
            Item(
                WHD=record["WHD"],
                weight=record["weight"],
                loadbear=record["loadbear"],
                item_id=record["name"] + "-1",
                item_name=record["name"],
                packer=packer,
            )
        )
    packer.pack(
        bigger_first=True,
        distribute_items=True,
        fix_point=True,
        check_stable=True,
        support_surface_ratio=MIN_SUPPORT,
        binding=fixture["binding"],
        number_of_decimals=3,
    )
    return packer


def decimal_text(value):
    return f"{value:.3f}".rstrip("0").rstrip(".")


def triple(values):
    return " × ".join(decimal_text(value) for value in values)


def volume_used(bin_):
    return sum(item.getVolume() for item in bin_.items)


def svg_text(x, y, value, *, size=14, color="#e5eef7", weight=500, anchor="start"):
    return (
        f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="system-ui,Segoe UI,sans-serif" '
        f'font-size="{size}" fill="{color}" font-weight="{weight}">{escape(str(value))}</text>'
    )


def polygon(points, *, fill="none", stroke="#416283", width=1, opacity=1):
    points_text = " ".join(f"{x:.2f},{y:.2f}" for x, y in points)
    return (
        f'<polygon points="{points_text}" fill="{fill}" stroke="{stroke}" '
        f'stroke-width="{width}" opacity="{opacity}" stroke-linejoin="round"/>'
    )


def corners(position, dimensions, project):
    x, y, z = position
    w, h, d = dimensions
    return tuple(
        project(x + dx, y + dy, z + dz)
        for dx, dy, dz in (
            (0, 0, 0), (w, 0, 0), (w, h, 0), (0, h, 0),
            (0, 0, d), (w, 0, d), (w, h, d), (0, h, d),
        )
    )


def box_svg(item, project, color):
    point = tuple(map(float, item.position))
    dimensions = tuple(map(float, item.getDimension()))
    corner = corners(point, dimensions, project)
    faces = ((1, 2, 6, 5), (4, 5, 6, 7), (2, 3, 7, 6))
    title = f"{item.item_name}, {triple(dimensions)} cm, {decimal_text(item.weight)} kg"
    parts = [f'<g><title>{escape(title)}</title>']
    for indices in faces:
        parts.append(
            polygon(
                (corner[index] for index in indices),
                fill=color,
                stroke="#101c2f",
                width=1.5,
            )
        )
    for indices, opacity in zip(faces[:2], (0.32, 0.16)):
        parts.append(
            polygon(
                (corner[index] for index in indices),
                fill="#0b1628",
                stroke="none",
                opacity=opacity,
            )
        )
    x, y, z = point
    w, h, d = dimensions
    screen_x, screen_y = project(x + w / 2, y + h, z + d / 2)
    parts.append(
        svg_text(
            f"{screen_x:.2f}", f"{screen_y + 4:.2f}", item.item_name,
            size=12, color="#101c2f", weight=750, anchor="middle",
        )
    )
    parts.append("</g>")
    return "".join(parts)


def bin_svg(bin_, colors, *, offset_x=0, offset_y=0):
    dimensions = tuple(map(float, (bin_.width, bin_.height, bin_.depth)))
    w, h, d = dimensions
    scale = min(390 / (w + d), 210 / (FLOOR_SLOPE * (w + d) + HEIGHT_SCALE * h))
    chart_left = (CARD_WIDTH - scale * (w + d)) / 2 + d * scale
    chart_top = 82 + HEIGHT_SCALE * h * scale

    def project(x, y, z):
        return chart_left + scale * (x - z), chart_top + scale * (FLOOR_SLOPE * (x + z) - HEIGHT_SCALE * y)

    outer = corners((0, 0, 0), dimensions, project)
    parts = [
        f'<g transform="translate({offset_x} {offset_y})">',
        '<rect width="510" height="325" rx="19" fill="#16263b" stroke="#30455e"/>',
        svg_text(25, 34, bin_.bin_name, size=21, weight=720),
        svg_text(25, 58, f"{triple(dimensions)} cm · {decimal_text(bin_.getTotalWeight())} / {decimal_text(bin_.max_weight)} kg", color="#a8bfd3"),
        svg_text(485, 34, f"{volume_used(bin_) / bin_.getVolume():.1%}", color="#70e0ce", size=22, weight=720, anchor="end"),
        svg_text(485, 57, f"{len(bin_.items)} placed", color="#a8bfd3", anchor="end"),
        polygon((outer[index] for index in (0, 1, 5, 4)), fill="#263951"),
    ]
    for fraction in (0.25, 0.5, 0.75):
        parts.append(polygon((project(w * fraction, 0, 0), project(w * fraction, 0, d))))
        parts.append(polygon((project(0, 0, d * fraction), project(w, 0, d * fraction))))
    parts.append(
        polygon((outer[index] for index in (1, 0, 3, 2)), stroke="#577594", opacity=0.76)
    )
    parts.append(
        polygon((outer[index] for index in (4, 0, 3, 7)), stroke="#577594", opacity=0.76)
    )

    def depth_order(item):
        x, y, z = (float(point + size / 2) for point, size in zip(item.position, item.getDimension()))
        # Draw from the back toward the camera along the projection's viewing direction.
        return x + 2 * FLOOR_SLOPE / HEIGHT_SCALE * y + z, item.item_name

    for item in sorted(bin_.items, key=depth_order):
        parts.append(box_svg(item, project, colors[item.item_name]))
    parts.append("</g>")
    return "".join(parts)


def svg_shell(body, width, height, *, title, description):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" aria-label="{escape(title)}">'
        f'<title>{escape(title)}</title><desc>{escape(description)}</desc>{body}</svg>'
    )


def summary(packer):
    placed = sum(len(bin_.items) for bin_ in packer.bins)
    unplaced = len(packer.unfit_items)
    used = sum(volume_used(bin_) for bin_ in packer.bins)
    available = sum(bin_.getVolume() for bin_ in packer.bins)
    return (
        (str(placed), "Items placed"),
        (str(unplaced), "Items unplaced"),
        (str(sum(bool(bin_.items) for bin_ in packer.bins)), "Bins used"),
        (f"{used / available:.1%}", "Volume occupied"),
    )


def preview(packer, colors, metrics):
    parts = [
        '<rect width="1120" height="580" rx="24" fill="#0e1a2c"/>',
        svg_text(34, 45, "SYNTHETIC SCENARIO", color="#70e0ce", size=14, weight=750),
        svg_text(34, 96, "3D load planning", size=45, weight=750),
        svg_text(35, 126, "Packing result with payload and stacking constraints", color="#a8bfd3", size=17),
    ]
    for index, (value, label) in enumerate(metrics):
        x = 35 + index * 257
        parts.append(svg_text(x, 178, value, size=34, weight=750))
        parts.append(svg_text(x + 1, 203, label, size=14, color="#a8bfd3"))
    for index, bin_ in enumerate(packer.bins):
        parts.append(bin_svg(bin_, colors, offset_x=34 + index * 542, offset_y=225))
    return svg_shell(
        "".join(parts), 1120, 580,
        title="3D load planning with two bins",
        description=". ".join(f"{value} {label.lower()}" for value, label in metrics) + ".",
    )


def manifest_rows(packer):
    rows = []
    for bin_ in packer.bins:
        for item in sorted(bin_.items, key=lambda packed: packed.item_name):
            rows.append(
                f"<tr><th scope=\"row\">{escape(item.item_name)}</th><td>{escape(bin_.bin_name)}</td>"
                f"<td>{triple(item.position)}</td><td>{triple(item.getDimension())}</td>"
                f"<td>{decimal_text(item.weight)}</td></tr>"
            )
    for item in packer.unfit_items:
        dimensions = (item.width, item.height, item.depth)
        rows.append(
            f"<tr><th scope=\"row\">{escape(item.item_name)}</th><td class=\"unplaced\">Unplaced</td>"
            f"<td>—</td><td>{triple(dimensions)}</td><td>{decimal_text(item.weight)}</td></tr>"
        )
    return "".join(rows)


def html_report(packer, colors, metrics):
    cards = []
    for bin_ in packer.bins:
        items = ", ".join(sorted(item.item_name for item in bin_.items))
        cards.append(
            svg_shell(
                bin_svg(bin_, colors), CARD_WIDTH, CARD_HEIGHT,
                title=f"{bin_.bin_name}, {len(bin_.items)} placed", description=f"Items: {items}.",
            )
        )
    return render_report(packer, metrics, "".join(cards), view_label="Isometric view of both bins")


def render_report(packer, metrics, views, *, view_label, interactive=False, scripts=""):
    overview_url = "https://ravhello.github.io/Insightfully-3D-bin-packing/"
    related_file = "demo.html" if interactive else "demo-3d.html"
    related_label = "Open the static placement report" if interactive else "Open the interactive 3D viewer"
    viewer_status = (
        '    <p id="viewer-status" role="status">The static report and placement manifest are ready to use.</p>\n'
        if interactive else ""
    )
    metric_cards = "".join(f"<div><dt>{label}</dt><dd>{value}</dd></div>" for value, label in metrics)
    template = Template((DEMO_DIR / "layout.html").read_text(encoding="utf-8"))
    return template.substitute(
        metrics=metric_cards,
        views=views,
        view_label=escape(view_label, quote=True),
        overview_url=overview_url,
        related_url=f"{overview_url}assets/{related_file}",
        related_label=related_label,
        viewer_status=viewer_status,
        scripts=f"\n  {scripts}" if scripts else "",
        rows=manifest_rows(packer),
        support=f"{MIN_SUPPORT:.0%}",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--check", action="store_true", help="Verify existing output without rewriting files.")
    args = parser.parse_args()
    fixture = json.loads((DEMO_DIR / "synthetic_load.json").read_text(encoding="utf-8"))
    packer = solve(fixture)
    colors = {item["name"]: PALETTE[index % len(PALETTE)] for index, item in enumerate(fixture["item"])}
    metrics = summary(packer)
    outputs = {"demo.html": html_report(packer, colors, metrics), "demo.svg": preview(packer, colors, metrics)}
    if not args.check:
        args.output_dir.mkdir(parents=True, exist_ok=True)
    for name, body in outputs.items():
        path = args.output_dir / name
        expected = (body.rstrip() + "\n").encode("utf-8")
        if args.check:
            if not path.is_file() or path.read_bytes() != expected:
                parser.error(f"{path} differs from the generated demo. Run python -m demo.")
        else:
            path.write_bytes(expected)

    print(", ".join(f"{label}: {value}" for value, label in metrics))
    print(f"{'Verified' if args.check else 'Wrote'} {args.output_dir / 'demo.html'} and {args.output_dir / 'demo.svg'}")


if __name__ == "__main__":
    main()
