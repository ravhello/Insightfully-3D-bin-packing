from decimal import Decimal
import unittest
from unittest.mock import patch

import plotly.graph_objects as go

from py3dbp import Bin, Item, Packer, Painter
from py3dbp.constants import RotationType


def fixture():
    packer = Packer()
    bin_ = Bin(WHD=(10, 11, 12), bin_id="demo", packer=packer)
    return packer, bin_


def span(values):
    return min(values), max(values)


class PainterTest(unittest.TestCase):
    def test_headless_projects_bounds_rotations_and_hover_with_height_vertical(self):
        packer, bin_ = fixture()
        item = Item(WHD=(2, 3, 4), weight=1, item_id="carton-1", item_name="carton", packer=packer)
        item.position = [Decimal(1), Decimal(2), Decimal(3)]
        item.rotation_type = RotationType.RT_DHW
        bin_.items.append(item)

        with patch.object(go.Figure, "show") as display:
            figure = Painter(bin_).plotBoxAndItems(show=False, show_edges=False)
            display.assert_not_called()

        mesh = next(trace for trace in figure.data if trace.type == "mesh3d")
        self.assertEqual(span(mesh.x), (1, 5))
        self.assertEqual(span(mesh.y), (3, 5))
        self.assertEqual(span(mesh.z), (2, 5))
        self.assertEqual(mesh.legendgroup, "carton")
        self.assertEqual(mesh.hovertext, "carton-1")

        wireframe = [trace for trace in figure.data if trace.type == "scatter3d" and trace.mode == "lines"]
        self.assertEqual(span([point for line in wireframe for point in line.x]), (0, 10))
        self.assertEqual(span([point for line in wireframe for point in line.y]), (0, 12))
        self.assertEqual(span([point for line in wireframe for point in line.z]), (0, 11))
        self.assertEqual(figure.layout.scene.xaxis.title.text, "Width (X)")
        self.assertEqual(figure.layout.scene.yaxis.title.text, "Depth (Z)")
        self.assertEqual(figure.layout.scene.zaxis.title.text, "Height (Y)")
        self.assertEqual(figure.layout.scene.camera.up.z, 1)
        self.assertEqual(figure.layout.scene.aspectmode, "data")

    def test_cylinder_length_uses_the_physical_height(self):
        packer, bin_ = fixture()
        item = Item(WHD=(4, 8, 2), weight=1, item_id="drum", typeof="cylinder", packer=packer)
        item.position = [Decimal(1), Decimal(2), Decimal(3)]
        bin_.items.append(item)

        main_surface = next(
            trace
            for trace in Painter(bin_).plotBoxAndItems(show=False, show_edges=False).data
            if trace.type == "surface"
        )
        self.assertEqual(span(main_surface.z.flatten()), (2, 10))

    def test_proportional_opacity_with_all_zero_weights_stays_visible(self):
        packer, bin_ = fixture()
        bin_.items.append(Item(WHD=(1, 2, 3), weight=0, item_id="light", packer=packer))

        figure = Painter(bin_).plotBoxAndItems(
            alpha=0.3, alpha_proportional=True, top_face_proportional=True, show=False,
        )
        surfaces = [trace for trace in figure.data if trace.type in ("mesh3d", "surface")]
        self.assertEqual([trace.opacity for trace in surfaces], [0.3, 0.3])

    def test_positional_options_and_display_default_are_preserved(self):
        _, bin_ = fixture()
        with patch.object(go.Figure, "show") as display:
            figure = Painter(bin_).plotBoxAndItems("Example", 0.3, False, 8, False, False, False)
            display.assert_called_once_with(config={"displayModeBar": True, "responsive": True})
        self.assertEqual(figure.layout.title.text, "Example")


if __name__ == "__main__":
    unittest.main()
