"""State machine logic with a fake robot (no ROS needed).

Run: cd drawer_picking/ros2_ws/src/drawer_picking && python3 -m pytest test -q
"""
import pytest

from drawer_picking.poses import DEFAULT_POSES
from drawer_picking.state_machine import DrawerStateMachine


class FakeRobot:
    """Logs moves as 'name' (free), '~name' (straight line to a pose) or '>label 8cm'
    (straight line forward). Fails once at `fail_on`.

    fail_on: a log entry ('dropoff', '>drawer_B_item 8cm', 'pump_on'...);
    nth: fail at its nth occurrence (1 = first).
    """

    def __init__(self, fail_on=None, nth=1):
        self.log = []
        self.fail_on, self.nth = fail_on, nth

    def _do(self, entry):
        if entry == self.fail_on:
            self.nth -= 1
            if self.nth == 0:
                self.fail_on = None
                raise RuntimeError(f'simulated failure at {entry}')
        self.log.append(entry)

    def move(self, name, joints):
        self._do(name)

    def linear(self, name, joints):
        self._do('~' + name)

    def forward(self, label, distance):
        self._do(f'>{label} {distance * 100:g}cm')

    def pump(self, on):
        self._do('pump_on' if on else 'pump_off')


def make(robot=None, distances=None):
    states = []
    sm = DrawerStateMachine(robot or FakeRobot(), DEFAULT_POSES, distances or dict.fromkeys('AB', 0.08), settle=0,
                            on_state=states.append, sleep=lambda s: None)
    return sm, states


def test_cycle_order():
    sm, states = make()
    assert sm.run_cycle('B')
    assert sm.robot.log == [
        'home', 'drawer_B_safe', 'drawer_B_approach', '>drawer_B_item 8cm', 'pump_on', '~drawer_B_approach',
        'drawer_B_safe', 'home', 'dropoff', 'pump_off', 'home']
    assert states[0] == 'GO_HOME (drawer B)' and states[-1] == 'IDLE'


def test_drawer_in_and_out_are_straight_lines():
    sm, _ = make()
    sm.run_cycle('A')
    log = sm.robot.log
    i = log.index('>drawer_A_item 8cm')
    assert log[i - 1] == 'drawer_A_approach' and log[i + 2] == '~drawer_A_approach'
    assert log[i - 2] == 'drawer_A_safe' and log[i + 3] == 'drawer_A_safe', 'through the safe pose both ways'
    assert log[i - 3] == 'home' and log[i + 4] == 'home', 'and through home'


@pytest.mark.parametrize('drawer', ['A', 'B'])
def test_each_drawer_uses_its_own_poses(drawer):
    sm, _ = make()
    assert sm.run_cycle(drawer)
    assert f'>drawer_{drawer}_item 8cm' in sm.robot.log
    assert f'~drawer_{drawer}_approach' in sm.robot.log, 'back to the same single pose'


def forwards(sm):
    return [entry for entry in sm.robot.log if entry.startswith('>')]


def test_each_drawer_uses_its_taught_distance():
    sm, _ = make(distances={'A': 0.08, 'B': 0.12})
    for d in 'AB':
        assert sm.run_cycle(d)
    assert forwards(sm) == ['>drawer_A_item 8cm', '>drawer_B_item 12cm']


def test_each_access_goes_further_even_with_others_in_between():
    sm, _ = make()
    for d in 'ABAAB':
        assert sm.run_cycle(d)
    assert forwards(sm) == ['>drawer_A_item 8cm', '>drawer_B_item 8cm', '>drawer_A_item 10.5cm',
                            '>drawer_A_item 13cm', '>drawer_B_item 10.5cm']


@pytest.mark.parametrize('fail_on', ['>drawer_A_item 8cm', 'pump_on'])
def test_nothing_taken_does_not_advance(fail_on):
    sm, _ = make(FakeRobot(fail_on=fail_on))
    assert not sm.run_cycle('A')
    assert sm.items_taken('A') == 0


def test_item_taken_advances_even_if_the_cycle_fails_later():
    sm, _ = make(FakeRobot(fail_on='~drawer_A_approach'))
    assert not sm.run_cycle('A')
    assert sm.item_distance('A') == pytest.approx(0.105)


@pytest.mark.parametrize('what', ['pose', 'distance'])
def test_retaught_drawer_restarts_the_count(what):
    sm, _ = make()
    sm.run_cycle('A')
    if what == 'pose':
        sm.poses = dict(sm.poses, drawer_A_approach=[0.1] * 6)
    else:
        sm.distances = dict(sm.distances, A=0.09)
    assert sm.items_taken('A') == 0


def test_only_three_accesses_per_drawer():
    sm, _ = make()
    assert [sm.run_cycle('A') for _ in range(4)] == [True, True, True, False]
    assert forwards(sm) == ['>drawer_A_item 8cm', '>drawer_A_item 10.5cm', '>drawer_A_item 13cm']
    assert sm.state == 'IDLE' and sm.is_empty('A')
    assert sm.run_cycle('B'), 'the other drawers are not affected'


def test_retaught_drawer_is_full_again():
    sm, _ = make()
    for _ in range(3):
        sm.run_cycle('A')
    sm.distances = dict(sm.distances, A=0.09)
    assert not sm.is_empty('A') and sm.run_cycle('A')


def test_repeated_cycles():
    sm, _ = make()
    for d in 'ABABB':
        assert sm.run_cycle(d)
    assert sm.cycles_done == 5 and sm.robot.log.count('pump_on') == 5


def test_refuses_invalid_drawer_or_busy():
    sm, _ = make()
    assert not sm.run_cycle('C')
    sm.state = 'APPROACH (drawer A)'
    assert not sm.run_cycle('A')
    assert sm.robot.log == []


def test_failure_entering_drawer_backs_out_straight_then_home():
    sm, states = make(FakeRobot(fail_on='>drawer_B_item 8cm'))
    assert not sm.run_cycle('B')
    assert any(s.startswith('ERROR') for s in states)
    assert 'pump_on' not in sm.robot.log
    assert sm.robot.log[-3:] == ['~drawer_B_approach', 'drawer_B_safe', 'home']
    assert sm.back_out is None and not sm.near_cabinet and sm.past_safe is None and sm.state == 'IDLE'


def test_failure_leaving_drawer_with_item_backs_out_then_drops():
    sm, _ = make(FakeRobot(fail_on='~drawer_B_approach'))
    assert not sm.run_cycle('B')
    assert sm.robot.log[-6:] == ['~drawer_B_approach', 'drawer_B_safe', 'home', 'dropoff', 'pump_off', 'home']
    assert not sm.holding
    assert sm.run_cycle('B'), 'accepts a new cycle after recovering'


def test_failure_on_suction_backs_out_of_drawer():
    sm, _ = make(FakeRobot(fail_on='pump_on'))
    assert not sm.run_cycle('B')
    assert sm.robot.log[-3:] == ['~drawer_B_approach', 'drawer_B_safe', 'home']


def test_failure_going_to_the_drawer_goes_back_through_the_safe_pose():
    sm, _ = make(FakeRobot(fail_on='drawer_A_approach'))
    assert not sm.run_cycle('A')
    assert sm.robot.log == ['home', 'drawer_A_safe', 'drawer_A_safe', 'home']


def test_failure_going_to_the_safe_pose_goes_home():
    sm, _ = make(FakeRobot(fail_on='drawer_A_safe'))
    assert not sm.run_cycle('A')
    assert sm.robot.log == ['home', 'home']


def test_failure_leaving_the_safe_pose_with_item_drops_it():
    sm, _ = make(FakeRobot(fail_on='drawer_A_safe', nth=2))
    assert not sm.run_cycle('A')
    assert sm.robot.log[-4:] == ['home', 'dropoff', 'pump_off', 'home']


def test_dropoff_is_a_free_move():
    sm, _ = make()
    sm.run_cycle('A')
    assert 'dropoff' in sm.robot.log and '~dropoff' not in sm.robot.log


def test_failure_on_release_retries_at_the_dropoff():
    sm, _ = make(FakeRobot(fail_on='pump_off'))
    assert not sm.run_cycle('A')
    tail = sm.robot.log[sm.robot.log.index('dropoff') + 1:]
    assert tail == ['dropoff', 'pump_off', 'home']
    assert tail.count('home') == 1, 'the dropoff is not near the cabinet'


def test_failed_recovery_turns_pump_off():
    class Broken(FakeRobot):
        def move(self, name, joints):
            if name == 'dropoff':
                raise RuntimeError('stuck')
            super().move(name, joints)

    sm, states = make(Broken())
    assert not sm.run_cycle('A')
    assert 'recovery failed' in states[-2] and sm.robot.log[-1] == 'pump_off'
    assert not sm.holding and sm.state == 'IDLE'


# --- gesture mode -----------------------------------------------------------------

def test_gesture_looks_then_runs_the_chosen_drawer():
    sm, states = make()
    offered = []
    assert sm.run_by_gesture(lambda drawers: offered.append(drawers) or 'B') == 'B'
    assert offered == [['A', 'B']]
    assert sm.robot.log[:4] == ['look', 'home', 'drawer_B_safe', 'drawer_B_approach'], 'look -> home -> safe -> drawer'
    assert '>drawer_B_item 8cm' in sm.robot.log and sm.robot.log[-1] == 'home'
    assert states[:2] == ['GO_LOOK', 'IDENTIFY_DRAWER (A, B)']
    assert sm.state == 'IDLE' and sm.cycles_done == 1


def test_gesture_nothing_shown_goes_home():
    sm, _ = make()
    assert sm.run_by_gesture(lambda drawers: None) is None
    assert sm.robot.log == ['look', 'home']
    assert sm.state == 'IDLE' and sm.cycles_done == 0


def test_gesture_offers_only_drawers_with_items():
    sm, _ = make()
    for _ in range(3):
        sm.run_cycle('A')
    offered = []
    sm.run_by_gesture(lambda drawers: offered.append(drawers) or 'B')
    assert offered == [['B']]
    for _ in range(2):
        sm.run_cycle('B')
    sm.robot.log.clear()
    assert sm.run_by_gesture(lambda drawers: 'A') is None, 'all empty: refused'
    assert sm.robot.log == [], 'refused before moving'


def test_gesture_drawer_not_offered_is_refused():
    sm, _ = make()
    for _ in range(3):
        sm.run_cycle('A')
    sm.robot.log.clear()
    assert sm.run_by_gesture(lambda drawers: 'A') is None
    assert sm.robot.log == ['look', 'home']


@pytest.mark.parametrize('where', ['look', 'camera'])
def test_gesture_failure_goes_home(where):
    def identify(drawers):
        raise RuntimeError('camera not found')
    sm, states = make(FakeRobot(fail_on='look' if where == 'look' else None))
    assert sm.run_by_gesture((lambda d: 'A') if where == 'look' else identify) is None
    assert any(s.startswith('ERROR') for s in states)
    assert sm.robot.log[-1] == 'home' and 'pump_on' not in sm.robot.log
    assert sm.state == 'IDLE'
    assert sm.run_by_gesture(lambda d: 'A') == 'A', 'works again after recovering'
