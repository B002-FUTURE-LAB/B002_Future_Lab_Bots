"""Named joint poses used by the drawer cycle.

Two modes:
  sim  - DEFAULT_POSES below (example cell) + overrides from drawer_poses_sim.yaml
  real - ONLY poses taught with scripts/TEACH.sh (drawer_poses_real.yaml).
         No fallback to the simulation poses.

Joint order: joint1..joint6, radians.

All taught by hand: home, look, drawer_N_safe, drawer_N_approach, dropoff. home is
the initial and the safe pose: every trip to a drawer starts and ends there, through
drawer_N_safe both ways (a waypoint clear of the cabinet, so the free move to the
drawer does not hit it). look is where
the cobot camera faces the person, who shows 1, 2 or 3 fingers to choose the
drawer (only needed for the gesture mode, key g). Each drawer has
ONE pose (drawer_N_approach): the cup in front of the item, pointing at it.
Taught with it: drawer_N_distance, cm (one decimal allowed) from the cup to the FIRST item.
From there the state machine goes that far (+ STEP_CM per access, ITEMS accesses)
forward in a straight line along the cup axis, turns the suction on and comes
back to the same pose along the same line. TEACH only saves a drawer if the
deepest of those lines is possible, so a drawer always has to be taught. The dropoff is reached with a free move (no straight line).
"""
import os
import shutil

import yaml

JOINT_NAMES = [
    'joint2_to_joint1', 'joint3_to_joint2', 'joint4_to_joint3',
    'joint5_to_joint4', 'joint6_to_joint5', 'joint6output_to_joint6',
]

# From cobot/.../mycobot_description/urdf/mycobot_280_jn/mycobot_280_jn.urdf.xacro
JOINT_LIMITS = [
    (-2.9321, 2.9321), (-2.4434, 2.4434), (-2.6179, 2.6179),
    (-2.6179, 2.6179), (-2.7052, 2.7925), (-3.14159, 3.14159),
]

# One letter per drawer; override with DRAWERS (scripts/common.sh), e.g. DRAWERS=AB.
DRAWERS = tuple(os.environ.get('DRAWERS', 'ABC').strip().upper())

MIN_CM, MAX_CM = 5, 13   # taught distance from the cup to the first item, whole cm
STEP_CM = 2.5            # the next item of a drawer is this much further
ITEMS = 3                # accesses per drawer: taught distance, + STEP_CM, + 2 * STEP_CM
EXTRA_CM = STEP_CM * (ITEMS - 1)   # TEACH only saves a drawer if distance + this is possible

POSE_FILES = {
    'sim': '/root/drawer_config/drawer_poses_sim.yaml',
    'real': '/root/drawer_config/drawer_poses_real.yaml',
}

# Example cell (simulation): cabinet of drawer_cell.launch.py, 3 of the
# central bins of its two upper rows. Seen from the robot: A upper-left,
# B upper-right, C lower-left. Computed with MoveIt IK.
# home (initial and safe pose): cup 13 cm in front of the base, pointing at the cabinet.
# look: home turned 90 deg to the left (in simulation the PC webcam is used anyway).
DEFAULT_POSES = {
    'home': [-0.0142, -2.1008, 1.521, 1.3831, 1.0571, 0.0205],
    'look': [1.5566, -2.1008, 1.521, 1.3831, 1.0571, 0.0205],
    # Safe poses of the example cell: home itself (the example cabinet is clear of it).
    'drawer_A_safe': [-0.0142, -2.1008, 1.521, 1.3831, 1.0571, 0.0205],
    'drawer_B_safe': [-0.0142, -2.1008, 1.521, 1.3831, 1.0571, 0.0205],
    'drawer_C_safe': [-0.0142, -2.1008, 1.521, 1.3831, 1.0571, 0.0205],
    'drawer_A_approach': [0.9152, -1.7336, 1.8125, -1.4751, -2.4366, 2.0186],
    'drawer_B_approach': [-0.2007, -0.4694, -0.3141, -1.4724, 2.4829, -2.9624],
    'drawer_C_approach': [0.2857, -2.2678, 1.8266, -1.12, 1.1229, -2.5429],
    'dropoff': [1.5625, -1.4849, -1.0785, -0.5782, 2.0861, -3.0],
}


def pose_names():
    """All poses, in cycle order."""
    names = ['home', 'look']
    for d in DRAWERS:
        names += [f'drawer_{d}_safe', f'drawer_{d}_approach']
    return names + ['dropoff']


def read_yaml(path):
    if not os.path.exists(path):
        return {}
    with open(path) as f:
        return yaml.safe_load(f) or {}


def read_file(path):
    return {k: [float(v) for v in vals] for k, vals in read_yaml(path).items() if isinstance(vals, list)}


def valid_cm(cm):
    """A taught distance: int or float (not bool), MIN_CM to MAX_CM, at most one decimal."""
    return (type(cm) in (int, float) and MIN_CM <= cm <= MAX_CM
            and abs(cm * 10 - round(cm * 10)) < 1e-6)


def load_distances(mode, path=None):
    """drawer -> m from its taught pose to its first item. Drawers without a valid one are left out."""
    data = read_yaml(path or POSE_FILES[mode])
    found = {}
    for d in DRAWERS:
        cm = data.get(f'drawer_{d}_distance')
        if valid_cm(cm):
            found[d] = cm / 100
    return found


def load(mode, path=None):
    """Poses for a mode: defaults (sim only) updated with the YAML file."""
    poses = dict(DEFAULT_POSES) if mode == 'sim' else {}
    poses.update(read_file(path or POSE_FILES[mode]))
    return poses


def save(path, name, joints, cm=None):
    """Write one pose, and with a drawer pose its distance in cm, to the YAML file.

    Both go in the same write: a pose never ends up with the distance of an older one.
    The previous file is kept as .bak.
    """
    data = read_yaml(path)
    if os.path.exists(path):
        shutil.copyfile(path, path + '.bak')
    data[name] = [round(float(v), 4) for v in joints]
    if name.endswith('_approach'):
        key = name.replace('_approach', '_distance')
        data.pop(key, None)
        if cm is not None:
            data[key] = cm
    with open(path, 'w') as f:
        f.write('# Drawer cell joint poses (radians, joint1..joint6). Written by TEACH.sh.\n')
        yaml.safe_dump(data, f, sort_keys=False)


def problems(poses, distances, gesture=False):
    """List what is missing or invalid (empty list = ready to run).

    look is only required for the gesture mode (gesture=True).
    """
    found = [f'drawer_{d}_distance: missing or not {MIN_CM}-{MAX_CM} cm' for d in DRAWERS if d not in distances]
    for name in pose_names():
        if name == 'look' and not gesture:
            continue
        joints = poses.get(name)
        if joints is None:
            found.append(f'{name}: missing')
        elif len(joints) != 6:
            found.append(f'{name}: needs 6 joints, has {len(joints)}')
        else:
            for i, (v, (lo, hi)) in enumerate(zip(joints, JOINT_LIMITS)):
                if not lo <= v <= hi:
                    found.append(f'{name}: joint{i + 1}={v:.3f} outside [{lo}, {hi}]')
    return found


BIG_SWING = 1.5   # rad; a free move near the cabinet turning a joint more than this is flagged


def warnings(poses):
    """Free moves near the cabinet (home <-> safe <-> drawer approach) with a big joint swing."""
    found = []
    for d in DRAWERS:
        legs = (('home', f'drawer_{d}_safe'), (f'drawer_{d}_safe', f'drawer_{d}_approach'))
        for a_name, b_name in legs:
            a, b = poses.get(a_name), poses.get(b_name)
            if a and b:
                swing = max(abs(x - y) for x, y in zip(a, b))
                if swing > BIG_SWING:
                    found.append(f'{a_name} -> {b_name} turns a joint {swing:.1f} rad: the arm may sweep '
                                 'near the cabinet. Teach these poses with a similar wrist.')
    return found
