"""drawer_state_machine: press A or B to fetch an item from that drawer.

Keys: a/b drawer, g gesture, h home, q quit. Goes the taught distance into the drawer, and
2.5 cm further at each new access to the same drawer, 3 accesses per drawer.

g (gesture): the arm goes to the taught look pose, the camera watches the person,
who shows 1, 2 or 3 fingers (drawer A, B or C); then the normal cycle runs.
Camera: --camera auto (PC webcam, simulation) or the Nano MJPEG stream URL (real robot).

Usage: ros2 run drawer_picking drawer_state_machine --mode sim|real [--speed 0.3] [--linear-speed 0.05]
       [--camera auto|N|URL] [--gesture-hold 1.5] [--gesture-timeout 30] [--no-window] [--http-port 8765]

--speed only sets how fast MoveIt plans the free moves: the real arm runs them at most at the
bridge's speed 15 (mycobot_bridge.py), so a higher value only makes it lag behind the plan.
The straight lines are streamed by robot.py, so --linear-speed is the real cup speed.

The Control Center dashboard drives the same keys over HTTP (drawer_picking/web.py).
"""
import argparse
import queue
import sys
import threading

import rclpy

from drawer_picking import poses
from drawer_picking.gesture import GestureReader
from drawer_picking.keyboard import Keyboard
from drawer_picking.robot import Robot
from drawer_picking.state_machine import DrawerStateMachine
from drawer_picking import web

MENU = (f'\n  Keys: {" ".join(f"[{d}]" for d in poses.DRAWERS)} drawer   [g] gesture ('
        + ', '.join(f'{i + 1} finger{"s" * (i > 0)} = {d}' for i, d in enumerate(poses.DRAWERS))
        + ')   [h] home   [q] quit\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--mode', choices=['sim', 'real'], default='sim')
    parser.add_argument('--speed', type=float, default=0.3, help='free moves: velocity scaling 0-1')
    parser.add_argument('--linear-speed', type=float, default=0.05,
                        help='straight-line moves (in/out of the drawer): cup speed, m/s')
    parser.add_argument('--settle', type=float, default=1.0, help='seconds to wait after the pump')
    parser.add_argument('--camera', default='auto',
                        help='gesture camera: auto (first /dev/video*), an index, or an MJPEG URL (Nano)')
    parser.add_argument('--gesture-hold', type=float, default=1.5, help='seconds the fingers must be held')
    parser.add_argument('--gesture-timeout', type=float, default=30.0, help='seconds to wait for a gesture')
    parser.add_argument('--no-window', action='store_true', help='do not show the camera window')
    parser.add_argument('--http-port', type=int, default=8765, help='dashboard API port (0 = off)')
    args, ros_args = parser.parse_known_args()

    pose_set = poses.load(args.mode)
    distances = poses.load_distances(args.mode)
    missing = poses.problems(pose_set, distances)
    if missing:
        print(f'Poses not ready for mode "{args.mode}":\n  ' + '\n  '.join(missing))
        print(f'Teach them first: ./scripts/TEACH.sh {args.mode}')
        return 1
    for warning in poses.warnings(pose_set):
        print(f'WARNING: {warning}')

    rclpy.init(args=ros_args)
    node = rclpy.create_node('drawer_state_machine')
    log = node.get_logger()
    requests = queue.Queue()
    robot = Robot(node, args.speed, args.linear_speed)

    status = None

    def on_state(state):
        log.info(f'[STATE] {state}')
        if status:
            status.on_state(state)

    sm = DrawerStateMachine(robot, pose_set, distances, poses.DRAWERS, args.settle,
                            on_state=on_state, step=poses.STEP_CM / 100, items=poses.ITEMS)
    status = web.Status(args.mode, sm, poses.DRAWERS, poses.ITEMS)
    stop = threading.Event()
    reader = GestureReader(args.camera, args.gesture_hold, window=not args.no_window, log=log.info)
    by_fingers = {i + 1: d for i, d in enumerate(poses.DRAWERS)}       # 1 -> A, 2 -> B, 3 -> C

    def identify(drawers):
        """IDENTIFY_DRAWER: number of fingers -> drawer (only drawers that still have items)."""
        choices = {n: d for n, d in by_fingers.items() if d in drawers}
        n = reader.read(choices, args.gesture_timeout)
        if n is None:
            log.warn(f'No gesture in {args.gesture_timeout:g} s (or cancelled).')
            return None
        log.info(f'{n} finger(s): drawer {choices[n]}')
        return choices[n]

    def read_keys():
        with Keyboard() as kb:
            while not stop.is_set():
                key = kb.get()
                if key:
                    requests.put(key)

    try:
        robot.wait_ready()
        if args.mode == 'real':
            input('The arm will move to home with a free move. If it is inside a drawer or near the '
                  'cabinet, move it out first (TEACH.sh: [r] release). Press Enter to continue... ')
        sm.go_home()
        threading.Thread(target=read_keys, daemon=True).start()
        if args.http_port:
            web.serve(args.http_port, status, requests, set(poses.DRAWERS) | {'g', 'h'})
            log.info(f'Dashboard API on http://0.0.0.0:{args.http_port}/status')
        print(MENU, flush=True)
        while rclpy.ok():
            try:
                key = requests.get(timeout=0.2)
            except queue.Empty:
                continue
            if key == 'q':
                break
            if key == 'h':
                sm.go_home()
            elif key == 'g':
                fresh, distances = poses.load(args.mode), poses.load_distances(args.mode)
                missing = poses.problems(fresh, distances, gesture=True)
                if missing:
                    log.error('Not ready: ' + '; '.join(missing) + f'. Teach: ./scripts/TEACH.sh {args.mode} look')
                    continue
                sm.poses, sm.distances = fresh, distances
                if not sm.available():
                    log.warn('All drawers are empty. Refill them and restart the program.')
                else:
                    drawer = sm.run_by_gesture(identify)
                    if drawer:
                        log.info(f'Drawer {drawer} done ({sm.cycles_done} cycles so far).')
            elif key.upper() in poses.DRAWERS:
                fresh, distances = poses.load(args.mode), poses.load_distances(args.mode)
                missing = poses.problems(fresh, distances)
                if missing:
                    log.error('Not ready: ' + '; '.join(missing))
                    continue
                sm.poses, sm.distances = fresh, distances      # pick up what was re-taught meanwhile
                if sm.is_empty(key.upper()):
                    log.warn(f'Drawer {key.upper()}: its {poses.ITEMS} items were already taken. '
                             'Refill it and restart the program.')
                elif sm.run_cycle(key.upper()):
                    log.info(f'Drawer {key.upper()} done ({sm.cycles_done} cycles so far).')
            else:
                continue
            while not requests.empty():              # drop keys pressed during the cycle
                requests.get_nowait()
            print(MENU, flush=True)
        sm.go_home()
    except (RuntimeError, KeyboardInterrupt) as err:
        log.error(str(err) or 'interrupted')
    finally:
        stop.set()
        robot.shutdown()
        node.destroy_node()
        rclpy.try_shutdown()
    return 0


if __name__ == '__main__':
    sys.exit(main())
