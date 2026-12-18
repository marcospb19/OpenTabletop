"""The black bishop: see staunton.py."""

import staunton
from zizi3d import Model


def build() -> Model:
    return staunton.piece("black", "bishop")
