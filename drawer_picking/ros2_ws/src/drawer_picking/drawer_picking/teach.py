"""drawer_teach: configuration stage. Only saves poses; it never moves the arm.

Order: home, look, then for each drawer its safe pose and its approach pose, dropoff.
Put the arm in the pose
(simulation: gimbal in RViz + Plan & Execute; real robot: [r] and move it by
hand) and press Enter.

Each drawer has a safe pose: a waypoint clear of the cabinet, between home and the
drawer, from which a free move reaches the drawer without touching the cabinet
(the arm goes home -> safe -> drawer and back the same way).
And the approach pose: the cup in front of the item, pointing at it. The
state machine does the rest: straight in along the cup axis, suction, straight
back out to this pose, 2 times per drawer, 2.5 cm further each time. After Enter
the wizard asks the distance from the pump to the FIRST item (cm, 5-13, e.g. 8.5) and
saves both ONLY if the line of that distance + 2.5 cm is possible.
The dropoff has no straight line: the arm goes there with a free move.

Keys: Enter save | r release servos (real robot, HOLD THE ARM) | k keep the saved pose
      (n skip, if none is saved) | b back | q quit
Nothing is lost by keeping or skipping: only Enter (and a pose that passes the
check) overwrites a saved pose. A refused pose leaves the saved one as it was.

Usage: ros2 run drawer_picking drawer_teach --mode sim|real [--missing] [pose names or A/B/C ...]
  e.g. "B" teaches drawer B (its safe and approach poses); "drawer_B_safe" only its safe
  pose; "dropoff" only the dropoff point; "home"; "look".
  --missing: only the poses not saved yet (a drawer without a valid distance counts as not saved).
"""
import argparse
import sys
import time

import rclpy

from drawer_picking import poses
from drawer_picking.keyboard import Keyboard
from drawer_picking.prompt import ask_distance
from drawer_picking.robot import Robot

HELP = {
    'home': 'Initial and safe pose, in front of the cabinet and well clear of it. Every trip '
            'to a drawer starts and ends here. Keep the wrist about as it will be at the drawers.',
    'dropoff': 'Cup where the item is released (reached with a free move, no straight line).',
    'look': 'Cobot camera facing the person, at about the height of their hand, clear of the cabinet '
            '(free move from home). In gesture mode (key g) the arm waits here for 1 finger '
            '(drawer A), 2 (B) or 3 (C). Check the view: ./scripts/GESTURE_TEST.sh real',
}
for d in poses.DRAWERS:
    HELP[f'drawer_{d}_safe'] = (
        f'Safe waypoint for drawer {d}: clear of the cabinet, in front of drawer {d} and a bit back from '
        'it, wrist already about as at the drawer. The arm goes home -> here -> the drawer and back the '
        'same way, so the free move from here to the drawer must not pass near the cabinet.')
    HELP[f'drawer_{d}_approach'] = (
        f'Cup in front of the item in drawer {d}, cup axis pointing at it '
        '(the way the arm must go in). Enter asks the distance to the first item and saves only if '
        f'the arm can go that far + {poses.EXTRA_CM:g} cm straight ahead.')


MOVE_HINT = {
    'sim': 'In RViz: drag the gimbal, then Plan & Execute (or set the joints in the '
           'MotionPlanning "Joints" tab) and wait for the arm to get there.',
    'real': 'Press [r], move the arm by hand, then Enter.',
}


def fmt(joints):
    return '[' + ', '.join(f'{v:+.3f}' for v in joints) + ']' if joints else '(not saved)'


def selected_poses(tokens):
    """'B' -> drawer B pose, 'dropoff' -> dropoff, else exact names."""
    valid = poses.pose_names()
    if not tokens:
        return valid
    chosen = []
    for t in tokens:
        chosen += ([f'drawer_{t.upper()}_safe', f'drawer_{t.upper()}_approach']
                   if t.upper() in poses.DRAWERS else [t])
    unknown = set(chosen) - set(valid)
    if unknown:
        sys.exit(f'Unknown pose(s): {sorted(unknown)}. Valid: {valid} or A/B/C')
    return [n for n in valid if n in chosen]


def is_saved(mode, name):
    """True if the pose is saved (a drawer also needs its distance)."""
    if name not in poses.load(mode):
        return False
    return not name.endswith('_approach') or name.split('_')[1] in poses.load_distances(mode)


def status(mode, name):
    """'saved', 'saved, first item 8 cm' or 'not saved'."""
    if not is_saved(mode, name):
        return 'not saved'
    if name.endswith('_approach'):
        return f'saved, first item {poses.load_distances(mode)[name.split("_")[1]] * 100:g} cm'
    return 'saved'


def same_as(joints, saved, name):
    """Name of another saved pose at the same joints (the arm did not move), or None."""
    for other, value in saved.items():
        if other != name and other in poses.pose_names() and \
                max(abs(a - b) for a, b in zip(joints, value)) < 0.01:
            return other
    return None


def next_key(kb):
    """Wait for a key."""
    while True:
        key = kb.get()
        if key is not None:
            return key


def teach(robot, mode, steps):
    path = poses.POSE_FILES[mode]
    released = False
    confirm = None          # pose waiting for a second Enter (arm did not move)
    failed = None           # pose whose last try was refused: it cannot be skipped

    i = 0
    with Keyboard() as kb:
        try:
            while i < len(steps):
                name = steps[i]
                saved = is_saved(mode, name)
                keys = ('[Enter] save  ' + ('[r] release servos  ' if mode == 'real' else '')
                        + ('[k] keep the saved one  ' if saved else '' if failed == name else '[n] skip  ')
                        + '[b] back  [q] quit')
                print(f'\n--- {i + 1}/{len(steps)}: {name} ---')
                if failed != name:
                    print(f'  {HELP[name]}\n  {status(mode, name)}: {fmt(poses.load(mode).get(name))}')
                elif saved:
                    print(f'  (the saved {name} is unchanged; [k] keeps it)')
                print(f'  {keys}')
                busy = True
                while True:
                    if busy:                             # keys typed while saving / releasing
                        kb.flush()
                        busy = False
                    key = kb.get()
                    if key is None:
                        continue
                    busy = True
                    if key in ('\r', '\n'):
                        time.sleep(0.5)                  # let the readings settle
                        joints = list(robot.joints)
                        same = same_as(joints, poses.load(mode), name)
                        if same and confirm != name:
                            confirm = name
                            print(f'  The arm is exactly where {same} is: it has not moved. '
                                  f'{MOVE_HINT[mode]} Press Enter again to save it anyway.')
                            continue
                        confirm = None
                        try:
                            if released:
                                robot.call('lock_servos')
                                released = False
                        except RuntimeError as err:
                            print(f'  warning: {err}')
                        cm = None
                        if name.endswith('_approach'):       # servos locked: the arm holds still to measure
                            kb.flush()
                            cm = ask_distance(lambda: next_key(kb), name.split('_')[1])
                            if cm is None:
                                print(f'  {name} not saved (pose and distance are saved together).\n  {keys}')
                                continue
                            why = None
                            for extra in range(poses.ITEMS - 1, -1, -1):     # deepest item first
                                reach = cm + extra * poses.STEP_CM
                                try:
                                    why = robot.check_forward(joints, reach / 100)
                                except RuntimeError as err:
                                    why = str(err)
                                if why:
                                    break
                            if why:
                                failed = name
                                print(f'\n  ERROR: {name} not saved ({reach:g} cm forward: {why})')
                                break
                        poses.save(path, name, joints, cm)
                        print(f'  saved {name} = {fmt(joints)}' + (f', first item at {cm:g} cm' if cm else ''))
                        failed = None
                        i += 1
                    elif key == 'r' and mode == 'real':
                        print('  HOLD THE ARM - releasing servos in 2 s...')
                        time.sleep(2.0)
                        try:
                            robot.call('release_servos')
                            released = True
                        except RuntimeError as err:
                            print(f'  error: {err}')
                        continue
                    elif (key == 'k' and saved) or (key == 'n' and failed != name):
                        if saved:
                            print(f'  kept the saved {name}')
                        failed = None
                        i += 1
                    elif key == 'b':
                        failed = None
                        i = max(0, i - 1)
                    elif key == 'q':
                        return
                    else:
                        continue
                    break
        finally:
            if released:
                robot.call('lock_servos')


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--mode', choices=['sim', 'real'], default='real')
    parser.add_argument('--missing', action='store_true', help='only the poses not saved yet')
    parser.add_argument('only', nargs='*', help='poses to teach: names, drawer letters (A, B, C) or "dropoff"')
    args, ros_args = parser.parse_known_args()
    steps = selected_poses(args.only)
    print(f'\nSaved poses ({poses.POSE_FILES[args.mode]}):')
    for name in poses.pose_names():
        print(f'  {name:<20} {status(args.mode, name)}')
    if args.missing:
        steps = [n for n in steps if not is_saved(args.mode, n)]
        if not steps:
            print('\nNothing missing. To re-teach one pose: TEACH.sh <mode> <name or drawer letter>')
            return

    rclpy.init(args=ros_args)
    node = rclpy.create_node('drawer_teach')
    robot = Robot(node)
    try:
        robot.wait_ready()
        how = ('press [r], move the arm by hand, then Enter' if args.mode == 'real'
               else 'drag the gimbal in RViz, Plan & Execute, then Enter')
        print(f'\nTEACH ({args.mode}): {len(steps)} pose(s). For each one: {how}.')
        teach(robot, args.mode, steps)
        taught = poses.load(args.mode)
        for warning in poses.warnings(taught):
            print(f'\nWARNING: {warning}')
        missing = poses.problems(taught, poses.load_distances(args.mode))
        if missing:
            print('\nStill missing:\n  ' + '\n  '.join(missing))
        else:
            print(f'\nAll poses ready. Run: ./scripts/RUN_STATE_MACHINE.sh {args.mode}')
    except (RuntimeError, KeyboardInterrupt) as err:
        node.get_logger().error(str(err) or 'interrupted')
    finally:
        robot.shutdown()
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
