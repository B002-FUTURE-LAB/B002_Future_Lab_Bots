"""Finger counting on synthetic hands (no camera, no mediapipe needed)."""
import math

import pytest

from drawer_picking.gesture import Stable, count_fingers

# Palm facing the camera, fingers up (-y). MCP joints of index, middle, ring, pinky.
MCPS = {5: (-0.3, -1.0), 9: (0.0, -1.05), 13: (0.25, -1.0), 17: (0.5, -0.9)}


def hand(index=False, middle=False, ring=False, pinky=False, thumb=False, angle=0.0, scale=100.0):
    """21 landmarks (x, y) of a hand with the given fingers extended, turned by angle (deg)."""
    p = [(0.0, 0.0)] * 21
    for mcp, up in zip((5, 9, 13, 17), (index, middle, ring, pinky)):
        x, y = MCPS[mcp]
        p[mcp] = (x, y)
        if up:     # pip, dip, tip straight on
            p[mcp + 1], p[mcp + 2], p[mcp + 3] = (x, y - 0.45), (x, y - 0.7), (x, y - 0.9)
        else:      # curled: tip folded back onto the palm
            p[mcp + 1], p[mcp + 2], p[mcp + 3] = (x, y - 0.35), (x, y - 0.1), (x, y + 0.25)
    p[1], p[2] = (-0.35, -0.25), (-0.65, -0.45)
    if thumb:      # out to the side
        p[3], p[4] = (-0.9, -0.6), (-1.15, -0.75)
    else:          # across the palm
        p[3], p[4] = (-0.3, -0.55), (0.1, -0.65)
    a = math.radians(angle)
    c, s = math.cos(a), math.sin(a)
    return [(scale * (x * c - y * s) + 320, scale * (x * s + y * c) + 240) for x, y in p]


@pytest.mark.parametrize('angle', [0, 35, 90, 180, -60])
@pytest.mark.parametrize('fingers, expected', [
    ({}, 0),
    ({'index': True}, 1),
    ({'index': True, 'middle': True}, 2),
    ({'thumb': True, 'index': True}, 2),
    ({'index': True, 'middle': True, 'ring': True}, 3),
    ({'index': True, 'middle': True, 'ring': True, 'pinky': True, 'thumb': True}, 5),
])
def test_count_fingers_at_any_angle(fingers, expected, angle):
    assert count_fingers(hand(angle=angle, **fingers)) == expected


def test_count_does_not_depend_on_hand_size():
    assert count_fingers(hand(index=True, middle=True, scale=30)) == 2
    assert count_fingers(hand(index=True, middle=True, scale=400)) == 2


def test_stable_needs_the_value_held():
    s = Stable(hold=1.0)
    assert s.update(1, 0.0) is None
    assert s.update(1, 0.5) is None
    assert s.update(1, 1.0) == 1
    assert s.progress(1.0) == 1.0


def test_stable_restarts_when_the_value_changes():
    s = Stable(hold=1.0)
    s.update(1, 0.0)
    assert s.update(2, 0.9) is None        # changed: the clock restarts
    assert s.update(2, 1.5) is None
    assert s.update(2, 2.0) == 2


def test_stable_never_returns_nothing():
    s = Stable(hold=0.5)
    assert s.update(None, 0.0) is None and s.update(None, 10.0) is None
    assert s.progress(10.0) == 0.0
