"""Backgammon's case, built with zizi3d: `npm run pieces -- backgammon`.

An open walnut case: the walls round the field, the two leaves' edges meeting in
the bar with a brass hinge at either end, and a gutter along one side with a tray
for each player's checkers that are home and a well between them for the dice
that aren't in play. It has no floor: that's a board under it (`board.svg`), and
the bar's top another (`bar.svg`). Its measures are the zones' in `game.ts`.

Drawn in centimetres and built in metres, Z up, White's side at the front, the
middle of the bar at the origin.
"""

import math

from zizi3d import Model, Point
from zizi3d import geometry as g
from zizi3d import materials as m

CM = 0.01

# The field, from the middle of the bar to its sides, and to its front and back:
# half a centimetre more than the points, for the near wall not to hide what's on them.
FIELD = (26.0, 20.5)
# The gutter on the right: the wall between it and the field, and its own width.
WALL = 1.0
GUTTER = 4.6
# The outer walls' width and height.
RIM = 1.4
HIGH = 1.75
# The well's half depth, and the walls between it and the trays.
WELL = 3.0
STEP = 0.6
# The rails along the bar: how far from its middle, how wide and how high.
RAIL = (1.88, 0.24, 1.25)
# The hinges: how far from the middle, their leaves' width and depth.
HINGE = (13.9, 4.0, 1.9)

WOOD = m.custom("oiled_walnut", "#5E3A22", roughness=0.42)
BRASS = m.custom("brass", "#B98F3E", roughness=0.35)


def loop(left: float, right: float, depth: float, radius: float, steps: int = 10) -> list[Point]:
    """A rounded rectangle from `left` to `right`, in cm, as a closed path in metres."""
    out: list[Point] = []
    for i, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        cx = (right - radius) if sx > 0 else (left + radius)
        cy = sy * (depth / 2 - radius)
        for k in range(steps + 1):
            a = math.radians(90 * i + 90 * k / steps)
            out.append(((cx + radius * math.cos(a)) * CM, (cy + radius * math.sin(a)) * CM))
    return out


def build() -> Model:
    case = Model("case")
    left, right = -FIELD[0] - RIM / 2, FIELD[0] + WALL + GUTTER + RIM / 2
    depth = 2 * FIELD[1] + RIM
    # The walls' section: their top edges rounded over.
    half, over = RIM / 2, 0.42
    section = [(-half, 0.0), (half, 0.0)]
    for cx, start in ((half - over, 0), (-half + over, 90)):
        for k in range(7):
            a = math.radians(start + 15 * k)
            section.append((cx + over * math.cos(a), HIGH - over + over * math.sin(a)))
    frame = case.add(
        g.extrude_profile(
            [(u * CM, v * CM) for u, v in section],
            loop(left, right, depth, 1.2),
            closed=True,
            bevel=0,
            material=WOOD,
            name="frame",
        )
    )
    # Swept standing up, so it's laid down, its middle back where it was drawn.
    _, tall, reach = frame.declared
    frame.rotate("x", -90)
    frame.move_to((left + right) / 2 * CM, -reach / 2, tall / 2)

    def bar(size: tuple[float, float, float], x: float, y: float, name: str, bevel: float = 0.12, z: float = 0.0, material=WOOD):
        """A block with its middle at (x, y) cm. Its ends go a little into what's beside it."""
        part = case.add(g.rounded_box((size[0] * CM, size[1] * CM, size[2] * CM), bevel=bevel * CM, material=material, name=name))
        part.move_to(x * CM, y * CM, z * CM)
        part.embed_in(frame)
        return part

    long = 2 * FIELD[1] + 0.6
    wall = bar((WALL, long, HIGH - 0.25), FIELD[0] + WALL / 2, 0, "wall", 0.25)
    gutter = FIELD[0] + WALL + GUTTER / 2
    for side, name in ((-1, "near"), (1, "far")):
        bar((GUTTER + 0.6, STEP, HIGH - 0.6), gutter, side * (WELL + STEP / 2), f"step_{name}", 0.2).embed_in(wall)
    rails = [bar((RAIL[1], long, RAIL[2]), side * RAIL[0], 0, f"rail_{name}", 0.08) for side, name in ((-1, "left"), (1, "right"))]
    for side, end in ((-1, "near"), (1, "far")):
        y = side * HINGE[0]
        for leaf, name in ((-1, "left"), (1, "right")):
            part = bar((HINGE[1] / 2 - 0.12, HINGE[2], 0.2), leaf * (HINGE[1] / 4 + 0.03), y, f"leaf_{end}_{name}", 0.05, RAIL[2] - 0.12, BRASS)
            for rail in rails:
                part.embed_in(rail)
            pin = case.add(g.cylinder(0.16 * CM, 0.12 * CM, bevel=0.04 * CM, material=BRASS, name=f"pin_{end}_{name}"))
            pin.move_to(leaf * 1.2 * CM, y * CM, (RAIL[2] + 0.04) * CM)
            pin.embed_in(part)
            if leaf < 0:
                first = part
        barrel = case.add(g.cylinder(0.2 * CM, HINGE[2] * CM, bevel=0.05 * CM, material=BRASS, name=f"barrel_{end}"))
        barrel.rotate("x", -90)
        barrel.move_to(0, (y - HINGE[2] / 2) * CM, RAIL[2] * CM)
        barrel.embed_in(first)
        barrel.embed_in(part)
    return case
