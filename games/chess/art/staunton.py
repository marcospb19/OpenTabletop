"""Chess's twelve pieces, Staunton style, built with zizi3d.

Each `white_*.py` / `black_*.py` next to this file is one piece for
`zizi3d render`; `npm run pieces` renders them all and copies the models
into games/chess/assets/. Shapes are drawn here in centimetres and built in
metres, as zizi3d (and glTF) want: Z up, the front toward -Y, which the
export turns into Y up and the front toward +Z. White is turned round to
face -Z, the far side from White's seat; black faces +Z, toward White.
"""

import math
from typing import Literal

from zizi3d import Model, Point
from zizi3d import geometry as g
from zizi3d import materials as m
from zizi3d import sculpt as s
from zizi3d.sculpt import Solid

Colour = Literal["white", "black"]
Kind = Literal["pawn", "rook", "knight", "bishop", "queen", "king"]

CM = 0.01

# Ivory and ebony: a warm cream and a near-black brown, a little glossy.
FINISH = {
    "white": m.custom("ivory", "#EDE2C8", roughness=0.42),
    "black": m.custom("ebony", "#2E2420", roughness=0.36),
}

# A rounding for the profiles' crisp corners (the plinth's edge, a collar's
# rims), so they catch a highlight rather than a hard line.
EDGE = 0.04 * CM

Span = list[Point]


def _catmull(a: float, b: float, c: float, d: float, t: float) -> float:
    return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t**3)


def _smooth(points: Span, steps: int = 8) -> Span:
    """A Catmull-Rom curve through ``points``, ends held."""
    if len(points) == 2:
        return list(points)
    padded = [points[0], *points, points[-1]]
    out: Span = []
    for i in range(1, len(padded) - 2):
        p0, p1, p2, p3 = padded[i - 1], padded[i], padded[i + 1], padded[i + 2]
        for k in range(steps):
            t = k / steps
            out.append((_catmull(p0[0], p1[0], p2[0], p3[0], t), _catmull(p0[1], p1[1], p2[1], p3[1], t)))
    out.append(points[-1])
    return out


def profile(*spans: Span) -> list[Point]:
    """Spans of (radius, height) in cm, each a smooth curve through its
    points and sharing its ends with its neighbours (a corner there), as one
    lathe profile in metres."""
    out: Span = []
    for span in spans:
        pts = _smooth(span)
        if out and math.dist(out[-1], pts[0]) < 1e-9:
            pts = pts[1:]
        out += pts
    return [(max(0.0, r) * CM, z * CM) for r, z in out]


def arc(cx: float, cz: float, r: float, start: float, end: float, steps: int = 10) -> Span:
    """Points on a circle round (cx, cz), from ``start`` to ``end`` degrees
    (0 is outward, 90 is up)."""
    return [
        (cx + r * math.cos(math.radians(start + (end - start) * i / steps)), cz + r * math.sin(math.radians(start + (end - start) * i / steps)))
        for i in range(steps + 1)
    ]


def base(radius: float) -> tuple[list[Span], Point]:
    """The foot every piece shares: a plinth, a round bead, a cove and a
    fillet. Returns its spans and the point where the stem starts."""
    r = radius
    top = (r * 0.56, 1.0)
    return [
        [(0, 0), (r, 0)],
        [(r, 0), (r, 0.2)],
        [(r, 0.2), (r - 0.1, 0.24)],
        [(r - 0.1, 0.24), (r - 0.04, 0.36), (r - 0.08, 0.5), (r - 0.22, 0.56)],
        [(r - 0.22, 0.56), (r - 0.36, 0.58)],
        [(r - 0.36, 0.58), (r * 0.66, 0.66), (r * 0.6, 0.8)],
        [(r * 0.6, 0.8), (r * 0.66, 0.86), (r * 0.65, 0.94), top],
    ], top


def collar(at: Point, radius: float, height: float = 0.24) -> tuple[list[Span], Point]:
    """A disc round the stem at ``at``, the stem going on above it. Returns
    its spans and the point above it."""
    r0, z = at
    after = (r0 * 0.92, z + height + 0.08)
    return [
        [at, (radius - 0.06, z + 0.04)],
        [(radius - 0.06, z + 0.04), (radius, z + height / 2), (radius - 0.06, z + height)],
        [(radius - 0.06, z + height), after],
    ], after


def stem(start: Point, end: Point, waist: float = 0.08) -> Span:
    """A turned stem from ``start`` to ``end``, drawn in a little (concave)."""
    (r0, z0), (r1, z1) = start, end
    mid = ((r0 + r1) / 2 - waist, (z0 + z1) / 2)
    return [start, mid, end]


def lathe(model: Model, colour: Colour, spans: list[Span], name: str = "body") -> None:
    model.add(g.lathe(profile(*spans), bevel=0, material=FINISH[colour], name=name))


def pawn(model: Model, colour: Colour) -> None:
    foot, at = base(1.55)
    neck = (0.46, 2.05)
    ring, above = collar(neck, 0.98, 0.22)
    head = 0.82
    centre = above[1] + head * 0.86
    ball = arc(0, centre, head, -math.degrees(math.acos(above[0] / head)), 90, 16)
    ball[0] = above
    lathe(model, colour, [*foot, stem(at, neck, 0.1), *ring, ball])


def rook(model: Model, colour: Colour) -> None:
    foot, at = base(1.65)
    waist = (0.9, 2.5)
    rim = 1.24
    floor = 3.25
    lathe(
        model,
        colour,
        [
            *foot,
            stem(at, waist, 0.06),
            [waist, (1.0, 2.75), (rim + 0.02, 2.95)],
            [(rim + 0.02, 2.95), (rim + 0.08, 3.05), (rim + 0.02, 3.15)],
            [(rim + 0.02, 3.15), (rim - 0.1, 3.2)],
            [(rim - 0.1, 3.2), (rim - 0.1, floor)],
            [(rim - 0.1, floor), (0, floor)],
        ],
    )
    # The turret: a round wall round a hollow, cut by six notches.
    top, height = 4.4, 4.4 - (floor - 0.1)
    solids: list[Solid] = [
        s.capsule((0, 0, 1.0), (0, 0, 7.0), rim),
        s.box((0, 0, top - height / 2), (3 * rim, 3 * rim, height), op="intersect", blend=0.06),
        s.capsule((0, 0, top - 0.5 + 0.84), (0, 0, 9.0), 0.84, op="carve", blend=0.05),
        *[
            s.box(
                (math.cos(math.radians(a)) * rim, math.sin(math.radians(a)) * rim, top),
                (1.2, 0.42, 0.76),
                turn=(0, 0, a),
                op="carve",
                blend=0.04,
            )
            for a in range(0, 360, 60)
        ],
    ]
    turret = model.add(g.sculpt(s.scaled(solids, CM), cell=0.02 * CM, triangles=3000, material=FINISH[colour], name="turret"))
    turret.embed_in(model.part("body"))


def bishop(model: Model, colour: Colour) -> None:
    foot, at = base(1.68)
    neck = (0.5, 3.0)
    ring, above = collar(neck, 1.02, 0.22)
    ring2, above2 = collar(above, 0.82, 0.16)
    lathe(model, colour, [*foot, stem(at, neck, 0.16), *ring, *ring2, [above2, (0, above2[1])]])
    z = above2[1]
    solids: list[Solid] = [
        s.ellipsoid((0, 0, z + 0.85), (0.74, 0.74, 0.95)),
        s.cone((0, 0, z + 1.2), (0, 0, z + 1.85), 0.5, 0.08, blend=0.25),
        s.capsule((0, 0, z - 0.05), (0, 0, z + 0.2), 0.42, blend=0.12),
        # The mitre's slit, cut down across its front.
        s.box((0, -0.45, z + 1.25), (1.8, 1.0, 0.2), turn=(0, -35, 0), rounding=0.06, op="carve", blend=0.02),
        s.sphere((0, 0, z + 2.0), 0.24, blend=0.06),
    ]
    mitre = model.add(g.sculpt(s.scaled(solids, CM), cell=0.02 * CM, triangles=2500, material=FINISH[colour], name="mitre"))
    mitre.embed_in(model.part("body"))


def queen(model: Model, colour: Colour) -> None:
    foot, at = base(1.78)
    neck = (0.56, 3.3)
    ring, above = collar(neck, 1.12, 0.24)
    ring2, above2 = collar(above, 0.9, 0.16)
    z = above2[1]
    lathe(
        model,
        colour,
        [
            *foot,
            stem(at, neck, 0.18),
            *ring,
            *ring2,
            # A cup flaring out to the coronet's rim, a bowl inside it and a dome.
            [above2, (0.62, z + 0.45), (1.06, z + 1.0)],
            [(1.06, z + 1.0), (1.12, z + 1.1), (1.04, z + 1.2)],
            [(1.04, z + 1.2), (0.9, z + 1.2)],
            [(0.9, z + 1.2), (0.72, z + 1.12), (0.48, z + 1.25), (0.22, z + 1.55), (0, z + 1.6)],
        ],
    )
    points = 10
    solids: list[Solid] = [
        s.sphere((0, 0, z + 1.88), 0.3),
        *[
            s.sphere((math.cos(2 * math.pi * i / points) * 0.98, math.sin(2 * math.pi * i / points) * 0.98, z + 1.3), 0.15)
            for i in range(points)
        ],
    ]
    crown = model.add(g.sculpt(s.scaled(solids, CM), cell=0.015 * CM, triangles=3000, material=FINISH[colour], name="coronet"))
    crown.embed_in(model.part("body"))


def king(model: Model, colour: Colour) -> None:
    foot, at = base(1.8)
    neck = (0.58, 3.55)
    ring, above = collar(neck, 1.15, 0.24)
    ring2, above2 = collar(above, 0.95, 0.16)
    z = above2[1]
    lathe(
        model,
        colour,
        [
            *foot,
            stem(at, neck, 0.18),
            *ring,
            *ring2,
            # The crown: a cup flaring out, a rim, and a low dome.
            [above2, (0.68, z + 0.5), (1.02, z + 1.0)],
            [(1.02, z + 1.0), (1.08, z + 1.08), (1.0, z + 1.16)],
            [(1.0, z + 1.16), (0.7, z + 1.35), (0.3, z + 1.45)],
            [(0.3, z + 1.45), (0.24, z + 1.6)],
            [(0.24, z + 1.6), (0, z + 1.6)],
        ],
    )
    top = z + 1.55
    solids: list[Solid] = [
        s.box((0, 0, top + 0.65), (0.36, 0.32, 1.3), rounding=0.08),
        s.box((0, 0, top + 0.85), (1.0, 0.32, 0.34), rounding=0.08, blend=0.06),
    ]
    cross = model.add(g.sculpt(s.scaled(solids, CM), cell=0.02 * CM, triangles=800, material=FINISH[colour], name="cross"))
    cross.embed_in(model.part("body"))


def knight(model: Model, colour: Colour) -> None:
    foot, at = base(1.72)
    neck = (0.9, 1.3)
    lathe(model, colour, [*foot, [at, (0.95, 1.15), neck], [neck, (0, 1.3)]])
    # Along the head: from the forehead down and forward to the muzzle.
    brow, nose = (-0.2, 3.95), (-1.62, 3.0)
    solids: list[Solid] = [
        # The chest, and the neck arching up and back from it.
        s.ellipsoid((0, -0.2, 1.7), (0.7, 0.8, 0.5)),
        s.cone((0, 0.3, 1.6), (0, 0.0, 3.6), 0.88, 0.55, blend=0.35),
        s.ellipsoid((0, 0.55, 3.0), (0.5, 0.45, 1.0), turn=(-18, 0, 0), blend=0.25),
        # The head: a long wedge tapering to the muzzle, the jowl behind it.
        s.cone((0, brow[0], brow[1]), (0, nose[0], nose[1]), 0.58, 0.34, blend=0.15),
        s.sphere((0, nose[0] - 0.05, nose[1] - 0.02), 0.37, blend=0.08),
        s.sphere((0, 0.0, 3.35), 0.62, blend=0.12),
        # The throat: cut in under the jaw, which leaves the jaw line sharp.
        s.sphere((0, -1.2, 2.25), 0.66, op="carve", blend=0.1),
        # Flat cheeks and sides, as turned from a board.
        s.box((0, 0, 3.0), (1.16, 8, 8), op="intersect", blend=0.1),
        # The jaw's edge: a groove from under the ear round to the mouth.
        *s.mirrored([s.cone((0.62, 0.45, 3.05), (0.6, -0.6, 2.72), 0.1, 0.06, op="carve", blend=0.03)]),
        # The mane: a ridge down the back of the neck, combed into locks.
        s.cone((0, 0.25, 4.3), (0, 0.95, 2.9), 0.22, 0.27, blend=0.08),
        s.cone((0, 0.95, 2.9), (0, 1.12, 1.6), 0.27, 0.3, blend=0.08),
        *[s.sphere((0, 0.62 + 0.14 * k, 4.12 - 0.46 * k), 0.11, op="carve", blend=0.03) for k in range(1, 5)],
        # Pricked ears, and the forelock between them.
        *s.mirrored([s.cone((0.2, 0.0, 4.25), (0.23, 0.12, 5.0), 0.17, 0.04, blend=0.06)]),
        s.ellipsoid((0, -0.45, 4.2), (0.18, 0.3, 0.12), turn=(30, 0, 0), blend=0.06),
        # Eyes in their sockets under a brow.
        *s.mirrored([s.sphere((0.55, -0.5, 3.78), 0.16, op="carve", blend=0.03)]),
        *s.mirrored([s.sphere((0.45, -0.5, 3.77), 0.1, blend=0.01)]),
        *s.mirrored([s.ellipsoid((0.44, -0.48, 3.95), (0.1, 0.22, 0.07), blend=0.05)]),
        # Nostrils and the mouth.
        *s.mirrored([s.sphere((0.2, -1.97, 3.05), 0.1, op="carve", blend=0.03)]),
        s.box((0, -2.0, 2.8), (0.56, 0.4, 0.07), turn=(34, 0, 0), op="carve", blend=0.02),
    ]
    head = model.add(g.sculpt(s.scaled(solids, CM), cell=0.02 * CM, triangles=5000, material=FINISH[colour], name="head"))
    head.embed_in(model.part("body"))


SHAPES = {"pawn": pawn, "rook": rook, "knight": knight, "bishop": bishop, "queen": queen, "king": king}


def piece(colour: Colour, kind: Kind) -> Model:
    """One piece. The export leaves out the root's own turn, so the piece is
    a model inside the root, turned there."""
    root = Model(f"{colour}_{kind}")
    shape = root.add(Model(kind))
    SHAPES[kind](shape, colour)
    if colour == "white":
        shape.rotate("z", 180)
    return root
