"""Drawer picking state machine. Pure logic: no ROS, easy to test.

Cycle for drawer N. "free" = planner chooses the path, only between poses
clear of the cabinet; "line" = cup in a straight line along its own axis.
Each drawer has two taught poses: drawer_N_safe, a waypoint clear of the cabinet
from which the arm can reach the drawer without touching it, and drawer_N_approach,
in front of the item.

home is the initial and the safe pose: every trip to a drawer starts and ends there,
and always passes through the drawer's safe pose, both ways.

  IDLE -> GO_HOME (free) -> GO_SAFE (free, to the drawer's safe pose)
       -> GO_DRAWER (free, safe pose -> taught pose; in front of the drawer)
       -> APPROACH (line, the taught distance + `step` per previous access, forward along the cup axis) -> SUCTION_ON
       -> RETRACT (line, back to the taught pose the same way)
       -> BACK_TO_SAFE (free) -> BACK_TO_HOME (free) -> GO_DROPOFF (free) -> RELEASE
       -> RETURN_HOME (free) -> IDLE

Gesture mode (key g): the drawer is chosen by the person, with the fingers.

  IDLE -> GO_LOOK (free, to the taught look pose: camera facing the person)
       -> IDENTIFY_DRAWER (waits for 1, 2 or 3 fingers: drawer A, B or C)
       -> the cycle above for that drawer (it starts at home)
  nothing shown (timeout / cancelled) -> RETURN_HOME -> IDLE

The distance to the first item of each drawer is taught. Each time the suction is
turned on in a drawer, the next access to that SAME drawer (even after visiting
others in between) goes `step` m further: the item behind the one already taken.
After `items` accesses the drawer is empty and is refused.

On any error, only known-safe paths are used:
  ERROR -> if inside a drawer: straight line back out
        -> if past the drawer's safe pose: back to it
        -> if near the cabinet: home
        -> if the item is held: release it at the dropoff
        -> home -> IDLE

`robot` is any object with:
    move(pose_name, joints)     free move, raises an exception on failure
    linear(pose_name, joints)   straight-line move, raises an exception on failure
    forward(label, distance)    straight line `distance` m along the cup axis, from where it is
    pump(on)
`distances` is drawer -> taught m to its first item.
`identify` (gesture mode) is any callable: identify(drawers) -> one of them or None.
"""
import time

# (state, action, pose or pump value). "{d}" becomes the drawer number.
CYCLE = [
    ('GO_HOME', 'move', 'home'),
    ('GO_SAFE', 'move', 'drawer_{d}_safe'),
    ('GO_DRAWER', 'move', 'drawer_{d}_approach'),
    ('APPROACH', 'forward', 'drawer_{d}_item'),
    ('SUCTION_ON', 'pump', True),
    ('RETRACT', 'linear', 'drawer_{d}_approach'),
    ('BACK_TO_SAFE', 'move', 'drawer_{d}_safe'),
    ('BACK_TO_HOME', 'move', 'home'),
    ('GO_DROPOFF', 'move', 'dropoff'),
    ('RELEASE', 'pump', False),
    ('RETURN_HOME', 'move', 'home'),
]

# Where the arm is, for error recovery. Set when a state starts / cleared when it ends.
NEAR_CABINET_FROM, NEAR_CABINET_UNTIL = 'GO_SAFE', 'BACK_TO_HOME'
PAST_SAFE_FROM, PAST_SAFE_UNTIL = 'GO_DRAWER', 'BACK_TO_SAFE'   # between the safe pose and the drawer
INSIDE = {   # state that goes in -> (state that comes out, pose to back out to)
    'APPROACH': ('RETRACT', 'drawer_{d}_approach'),
}
OUT_STATES = {out for out, _ in INSIDE.values()}


class DrawerStateMachine:
    def __init__(self, robot, poses, distances, drawers=('A', 'B'), settle=1.0,
                 on_state=print, sleep=time.sleep, step=0.025, items=3):
        self.robot = robot
        self.distances = distances
        self.step = step              # m further at each access to the same drawer
        self.items = items            # accesses allowed per drawer
        self.taken = {}               # drawer -> (its taught pose and distance, items taken)
        self.poses = poses
        self.drawers = drawers
        self.settle = settle          # seconds to wait after switching the pump
        self.on_state = on_state      # called with the state name
        self.sleep = sleep
        self.state = 'IDLE'
        self.holding = False
        self.back_out = None          # pose to return to in a straight line (arm inside)
        self.near_cabinet = False     # between home and a drawer
        self.past_safe = None         # safe pose to go back to first (arm between it and the drawer)
        self.cycles_done = 0

    def _set(self, state):
        self.state = state
        self.on_state(state)

    def _move(self, name):
        self.robot.move(name, self.poses[name])

    def _linear(self, name):
        self.robot.linear(name, self.poses[name])

    def _pump(self, on):
        self.robot.pump(on)
        self.sleep(self.settle)
        self.holding = on

    def _taught(self, drawer):
        return list(self.poses[f'drawer_{drawer}_approach']), self.distances[drawer]

    def items_taken(self, drawer):
        """Items taken from a drawer; 0 again if it was re-taught."""
        taught, count = self.taken.get(drawer, (None, 0))
        return count if taught == self._taught(drawer) else 0

    def is_empty(self, drawer):
        return self.items_taken(drawer) >= self.items

    def item_distance(self, drawer):
        """m forward from the drawer pose to the next item."""
        return self.distances[drawer] + self.items_taken(drawer) * self.step

    def go_home(self):
        self._set('RETURN_HOME')
        self._move('home')
        self._set('IDLE')

    def available(self):
        """Drawers that still have items."""
        return [d for d in self.drawers if not self.is_empty(d)]

    def run_by_gesture(self, identify):
        """GO_LOOK -> IDENTIFY_DRAWER -> the cycle of the drawer the person chose.

        identify(drawers) returns one of the drawers offered, or None (nothing shown).
        Returns the drawer whose cycle succeeded, or None (refused, nothing chosen or failed).
        """
        offered = self.available()
        if self.state != 'IDLE' or not offered:
            return None
        try:
            self._set('GO_LOOK')
            self._move('look')
            self._set(f'IDENTIFY_DRAWER ({", ".join(offered)})')
            drawer = identify(offered)
        except Exception as err:  # noqa: BLE001 - look is away from the cabinet: recovery goes home
            self._recover(err)
            self._set('IDLE')
            return None
        self._set('IDLE')
        if drawer not in offered:
            self._set('IDENTIFY_DRAWER: no drawer chosen')
            self.go_home()
            return None
        return drawer if self.run_cycle(drawer) else None

    def run_cycle(self, drawer):
        """Run the full cycle. Returns True on success, False if refused or failed."""
        if self.state != 'IDLE' or drawer not in self.drawers or self.is_empty(drawer):
            return False
        try:
            for state, action, arg in CYCLE:
                self._set(f'{state} (drawer {drawer})')
                if state == NEAR_CABINET_FROM:
                    self.near_cabinet = True
                if state == PAST_SAFE_FROM:
                    self.past_safe = f'drawer_{drawer}_safe'
                if state in INSIDE:
                    self.back_out = INSIDE[state][1].format(d=drawer)
                if action == 'move':
                    self._move(arg.format(d=drawer))
                elif action == 'linear':
                    self._linear(arg.format(d=drawer))
                elif action == 'forward':
                    self.robot.forward(arg.format(d=drawer), self.item_distance(drawer))
                else:
                    self._pump(arg)
                    if arg:      # item taken: the next one is behind it
                        self.taken[drawer] = (self._taught(drawer), self.items_taken(drawer) + 1)
                if state in OUT_STATES:
                    self.back_out = None
                if state == PAST_SAFE_UNTIL:
                    self.past_safe = None
                if state == NEAR_CABINET_UNTIL:
                    self.near_cabinet = False
            self.cycles_done += 1
            return True
        except Exception as err:  # noqa: BLE001 - any failure must end in a safe state
            self._recover(err)
            return False
        finally:
            self._set('IDLE')

    def _recover(self, err):
        self._set(f'ERROR: {err}')
        try:
            if self.back_out:                     # same straight line, reversed
                self._set(f'RECOVER: back out to {self.back_out}')
                self._linear(self.back_out)
                self.back_out = None
            at_home = False
            if self.past_safe:                    # the way the arm came, never straight across
                self._set(f'RECOVER: back to {self.past_safe} (away from the drawer)')
                self._move(self.past_safe)
                self.past_safe = None
            if self.near_cabinet:
                self._set('RECOVER: home (away from the cabinet)')
                self._move('home')
                self.near_cabinet = False
                at_home = True
            if self.holding:
                self._set('RECOVER: release at the dropoff')
                self._move('dropoff')
                self._pump(False)
                at_home = False
            if not at_home:
                self._set('RECOVER: home')
                self._move('home')
        except Exception as err2:  # noqa: BLE001
            self._set(f'ERROR: recovery failed ({err2}). Pump off; check the arm.')
            self.robot.pump(False)
            self.holding = False
            self.back_out = None
            self.past_safe = None
            self.near_cabinet = False
