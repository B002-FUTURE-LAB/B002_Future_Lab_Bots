"""The arm, through MoveIt 2 and the services of cobot's mycobot_bridge.

The same code drives the simulation (bridge with mock:=true on the PC) and
the real robot (bridge on the Jetson Nano).
  /move_action              MoveGroup action: free joint-space move to a pose
  /compute_cartesian_path   straight-line path of the suction cup (pump_tcp)
  /joint_states_commands    joint targets streamed to the bridge (straight lines, re-sends)
  /compute_fk               cup position/orientation of a joint pose
  /check_state_validity     is a joint pose in collision (teach error messages)
  /pump_on, /pump_off       suction pump (std_srvs/Trigger)
  /release_servos, /lock_servos   hand-guiding for teaching

Two kinds of motion:
  move()    free move (planner chooses the path). Only between poses that are
            clear of the cabinet: home, the approach poses, dropoff.
  linear()  the cup tip goes in a straight line along its own axis, the axis
            keeps pointing the same way (only roll about it may change), at
            low speed. Used to come back out of a drawer to its taught pose.
  forward() same kind of straight line, a given distance along the cup axis
            from where the cup is. Used to go into the drawer to the item.
            The path is checked before moving; if it
            is not a straight line along the cup axis, nothing moves.

Why the straight lines are streamed here and not sent to MoveIt's /execute_trajectory:
cobot's mycobot_bridge plays a trajectory with send_angles at speed <= 15, one point per
time step, without waiting for the arm, in "fresh mode" (each command replaces the
last). The arm falls behind and heads straight (in joint space) for the newest point,
so the cup leaves the line, and the bridge reports success while the arm is still far
away. _follow() sends the line point by point and only goes on while the arm keeps up.

Every move ends in wait_arrival(): it waits until /joint_states really reaches the
target, re-sends the target if the arm stops short (a dropped serial command), and
raises instead of carrying on from the wrong place.
"""
import math
import threading
import time

from geometry_msgs.msg import Pose
from moveit_msgs.action import ExecuteTrajectory, MoveGroup
from moveit_msgs.msg import Constraints, JointConstraint, RobotState
from moveit_msgs.srv import GetCartesianPath, GetPositionFK, GetStateValidity
from rclpy.action import ActionClient
from rclpy.executors import MultiThreadedExecutor
from sensor_msgs.msg import JointState
from std_srvs.srv import Trigger

from drawer_picking.poses import JOINT_LIMITS, JOINT_NAMES

GROUP = 'mycobot_arm'
BASE = 'mycobot_base_link'
TCP = 'pump_tcp'                # suction cup tip; its +z axis comes out of the cup
AXIS_TOLERANCE_DEG = 5.0        # straight-line move must be this close to the cup axis
TILT_TOLERANCE_DEG = 5.0        # and keep the cup pointing the same way (roll about it is free)
# Roll of the cup about its own axis to try on a forward line, rad. The suction does not
# care, and it frees lines that would push joint 6 (coaxial with the cup) past its limit.
ROLLS = (0.0, 0.25, -0.25, 0.5, -0.5, 1.0, -1.0, 2.0, -2.0)
MAX_JOINT_STEP = 0.2            # rad between path points; more = IK flip, refuse
STEP_M = 0.005                  # straight-line paths: one IK point every 5 mm
NEAR_LIMIT = 0.05               # rad: a joint this close to its limit is "at the limit"
LOOKAHEAD = 3                   # line points the command may be ahead of the arm (3 x 5 mm)
ARRIVE_TOL = 0.05               # rad per joint: "the arm is at the target"
STALL_S = 1.5                   # s without the arm moving (and not there) = stopped short
STILL = 0.004                   # rad: less joint motion than this = not moving
RESEND_MAX = 0.35               # rad: only re-send a target this close (bridge goes straight to it)
RESENDS = 3                     # re-sends before giving up
SAME_POSE_TOL = 0.1             # rad; a linear() target this close to where the last forward line
                                # started is taken to mean "back out along that same line"


def wait(future, timeout):
    """Wait for a future (filled by the background executor). None on timeout."""
    end = time.time() + timeout
    while not future.done():
        if time.time() > end:
            return None
        time.sleep(0.02)
    return future.result()


# --- small vector / quaternion helpers (x, y, z, w) -------------------------

def cup_axis(q):
    """+z axis of a frame with orientation q, i.e. the direction the cup points."""
    x, y, z, w = q
    return (2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y))


def rolled(q, angle):
    """Orientation q turned by angle (rad) about its own cup axis."""
    x, y, z, w = q
    s, c = math.sin(angle / 2), math.cos(angle / 2)
    return (x * c + y * s, y * c - x * s, z * c + w * s, w * c - z * s)


def tilt_deg(q1, q2):
    """Angle between the cup axes of two orientations, degrees (roll about the axis ignored)."""
    dot = sum(a * b for a, b in zip(cup_axis(q1), cup_axis(q2)))
    return math.degrees(math.acos(max(-1.0, min(1.0, dot))))


def angle_to_axis_deg(vector, axis):
    """Angle between a vector and the line of an axis (either direction), degrees."""
    norm = math.sqrt(sum(v * v for v in vector))
    cos = abs(sum(v * a for v, a in zip(vector, axis))) / norm
    return math.degrees(math.acos(min(1.0, cos)))


def check_straight(start, goal):
    """Raise if start -> goal is not a straight move along the cup axis.

    start, goal: (position, quaternion) of the cup. Returns the distance (m).
    """
    (p0, q0), (p1, q1) = start, goal
    delta = [b - a for a, b in zip(p0, p1)]
    dist = math.sqrt(sum(d * d for d in delta))
    tilt = tilt_deg(q0, q1)
    if tilt > TILT_TOLERANCE_DEG:
        raise RuntimeError(f'cup axis tilts {tilt:.1f} deg on the way (max {TILT_TOLERANCE_DEG})')
    if dist > 0.005:
        off = angle_to_axis_deg(delta, cup_axis(q0))
        if off > AXIS_TOLERANCE_DEG:
            raise RuntimeError(f'path is {off:.1f} deg off the cup axis (max {AXIS_TOLERANCE_DEG})')
    return dist


def flip_reason(start, prev, now, index):
    """Why a straight line needs an IK flip between path points prev and now (point `index`).

    Usually a joint has reached its limit, so the solver jumps to another arm
    configuration; otherwise the line passes near a singularity.
    """
    jumping = max(range(len(now)), key=lambda k: abs(now[k] - prev[k]))
    where = f'after {max(0, index - 1) * STEP_M * 100:g} cm'
    flip = f'the arm would have to flip (joint{jumping + 1} jumps {abs(now[jumping] - prev[jumping]):.1f} rad)'
    for k, (value, (lo, hi)) in enumerate(zip(prev, JOINT_LIMITS)):
        limit = lo if abs(value - lo) < abs(value - hi) else hi
        if abs(value - limit) < NEAR_LIMIT:
            return (f'joint{k + 1} reaches its limit ({limit:+.2f} rad) {where} and {flip}. '
                    f'Teach the pose with joint{k + 1} further from {limit:+.2f} (now {start[k]:+.2f})')
    return f'the line passes near a singularity {where}: {flip}. Teach the pose with the wrist less stretched'


def retime(traj, duration):
    """Stretch a JointTrajectory so it lasts at least `duration` seconds."""
    if not traj.points:
        return traj
    last = traj.points[-1].time_from_start
    t0 = last.sec + last.nanosec * 1e-9
    if t0 <= 0.0:                                   # no timing: spread evenly
        n = len(traj.points)
        times = [duration * (i + 1) / n for i in range(n)]
        for point, t in zip(traj.points, times):
            point.time_from_start.sec, point.time_from_start.nanosec = int(t), int((t % 1) * 1e9)
            point.velocities, point.accelerations = [], []
        return traj
    k = max(1.0, duration / t0)
    for point in traj.points:
        t = (point.time_from_start.sec + point.time_from_start.nanosec * 1e-9) * k
        point.time_from_start.sec, point.time_from_start.nanosec = int(t), int((t % 1) * 1e9)
        point.velocities = [v / k for v in point.velocities]
        point.accelerations = [a / (k * k) for a in point.accelerations]
    return traj


class Robot:
    def __init__(self, node, speed=0.3, linear_speed=0.03):
        self.node = node
        self.speed = speed                  # MoveIt velocity/acceleration scaling, 0-1
        self.linear_speed = linear_speed    # cup speed in straight-line moves, m/s
        self.joints = None                  # latest /joint_states, in JOINT_NAMES order
        self.line_path = None               # joint points of the last forward line (start first)
        self.move_client = ActionClient(node, MoveGroup, '/move_action')
        self.exec_client = ActionClient(node, ExecuteTrajectory, '/execute_trajectory')
        self.cartesian = node.create_client(GetCartesianPath, '/compute_cartesian_path')
        self.fk_client = node.create_client(GetPositionFK, '/compute_fk')
        self.validity = node.create_client(GetStateValidity, '/check_state_validity')
        self.services = {name: node.create_client(Trigger, '/' + name)
                         for name in ('pump_on', 'pump_off', 'release_servos', 'lock_servos')}
        node.create_subscription(JointState, '/joint_states', self._on_joints, 10)
        self.cmd_pub = node.create_publisher(JointState, '/joint_states_commands', 10)
        # Spin in the background so the main thread can block on user input.
        self.executor = MultiThreadedExecutor()
        self.executor.add_node(node)
        self.thread = threading.Thread(target=self.executor.spin, daemon=True)
        self.thread.start()

    def _on_joints(self, msg):
        if set(JOINT_NAMES) <= set(msg.name):
            self.joints = [msg.position[msg.name.index(n)] for n in JOINT_NAMES]

    def wait_ready(self, timeout=20.0):
        end = time.time() + timeout
        for client, what in ((self.move_client, '/move_action'), (self.exec_client, '/execute_trajectory')):
            while not client.wait_for_server(timeout_sec=1.0):
                if time.time() > end:
                    raise RuntimeError(f'MoveIt ({what}) not found. Is RUN_SIM.sh / RUN_REAL.sh running?')
        for client in (self.cartesian, self.fk_client):
            if not client.wait_for_service(timeout_sec=max(1.0, end - time.time())):
                raise RuntimeError(f'MoveIt ({client.srv_name}) not found. Is RUN_SIM.sh / RUN_REAL.sh running?')
        while self.joints is None:
            if time.time() > end:
                raise RuntimeError('No /joint_states. Is mycobot_bridge (mock or Nano) running?')
            time.sleep(0.1)

    def shutdown(self):
        self.executor.shutdown(timeout_sec=1.0)   # stop spinning before destroying clients
        self.thread.join(timeout=2.0)
        self.move_client.destroy()
        self.exec_client.destroy()

    # --- free move ---------------------------------------------------------

    def move(self, name, joints, timeout=60.0):
        """Free joint-space move (planner chooses the path). Raises RuntimeError on failure."""
        self.node.get_logger().info(f'-> {name}')
        self.line_path = None               # a free move leaves the line
        goal = MoveGroup.Goal()
        req = goal.request
        req.group_name = GROUP
        req.allowed_planning_time = 5.0
        req.num_planning_attempts = 5
        req.max_velocity_scaling_factor = self.speed
        req.max_acceleration_scaling_factor = self.speed
        req.start_state.is_diff = True
        target = Constraints()
        for joint_name, position in zip(JOINT_NAMES, joints):
            target.joint_constraints.append(JointConstraint(
                joint_name=joint_name, position=float(position),
                tolerance_above=0.01, tolerance_below=0.01, weight=1.0))
        req.goal_constraints = [target]
        goal.planning_options.plan_only = False

        handle = wait(self.move_client.send_goal_async(goal), 10.0)
        if handle is None or not handle.accepted:
            raise RuntimeError(f'MoveIt rejected the goal {name}')
        result = wait(handle.get_result_async(), timeout)
        if result is None:
            raise RuntimeError(f'timeout moving to {name}')
        if result.result.error_code.val != 1:
            raise RuntimeError(f'could not reach {name} (MoveIt error {result.result.error_code.val})')
        self.wait_arrival(name, joints)

    # --- straight-line move ------------------------------------------------

    def fk(self, joints):
        """(position, quaternion) of the cup for a joint pose."""
        req = GetPositionFK.Request()
        req.header.frame_id = BASE
        req.fk_link_names = [TCP]
        req.robot_state.joint_state = JointState(name=JOINT_NAMES, position=[float(v) for v in joints])
        res = wait(self.fk_client.call_async(req), 5.0)
        if res is None or res.error_code.val != 1 or not res.pose_stamped:
            raise RuntimeError('forward kinematics failed (/compute_fk)')
        p = res.pose_stamped[0].pose
        return ((p.position.x, p.position.y, p.position.z),
                (p.orientation.x, p.orientation.y, p.orientation.z, p.orientation.w))

    def straight_path(self, start_joints, position, quaternion, min_fraction=0.999,
                      jump=MAX_JOINT_STEP, avoid_collisions=True):
        """Straight cup path from start_joints to a cup pose.

        Returns (solution, end joints, reachable fraction). Raises if less than
        min_fraction of the line is reachable or (jump > 0) if it needs a joint flip.
        """
        req = GetCartesianPath.Request()
        req.header.frame_id = BASE
        req.group_name = GROUP
        req.link_name = TCP
        req.start_state = RobotState(joint_state=JointState(
            name=JOINT_NAMES, position=[float(v) for v in start_joints]))
        target = Pose()
        target.position.x, target.position.y, target.position.z = position
        (target.orientation.x, target.orientation.y,
         target.orientation.z, target.orientation.w) = quaternion
        req.waypoints = [target]
        req.max_step = STEP_M
        req.jump_threshold = 0.0
        req.revolute_jump_threshold = jump    # 0 = no jump check
        req.avoid_collisions = avoid_collisions
        res = wait(self.cartesian.call_async(req), 10.0)
        if res is None or res.error_code.val != 1:
            raise RuntimeError('straight-line planning failed (/compute_cartesian_path)')
        if res.fraction < min_fraction:
            raise RuntimeError(f'only {res.fraction * 100:.0f}% of the straight line is reachable')
        traj = res.solution.joint_trajectory
        order = [traj.joint_names.index(n) for n in JOINT_NAMES]
        prev = list(start_joints)
        for index, point in enumerate(traj.points):
            now = [point.positions[i] for i in order]
            if jump and max(abs(a - b) for a, b in zip(now, prev)) > MAX_JOINT_STEP:
                raise RuntimeError(flip_reason(start_joints, prev, now, index))
            prev = now
        return res.solution, prev, res.fraction

    def _command(self, joints):
        """Send one joint target to the bridge (it moves there at once, replacing any older one)."""
        self.cmd_pub.publish(JointState(name=JOINT_NAMES, position=[float(v) for v in joints]))

    def _run_line(self, name, path, dist, timeout):
        self._follow(name, path, dist / self.linear_speed, timeout)
        self.wait_arrival(name, path[-1])

    @staticmethod
    def _points(solution, start):
        """Joint points of a straight-line solution, in JOINT_NAMES order, starting at `start`."""
        traj = solution.joint_trajectory
        order = [traj.joint_names.index(n) for n in JOINT_NAMES]
        path = [[point.positions[i] for i in order] for point in traj.points]
        if not path or max(abs(a - b) for a, b in zip(path[0], start)) > 1e-3:
            path.insert(0, list(start))
        return path

    def _nearest(self, path):
        """Index of the path point closest to where the arm is now."""
        return min(range(len(path)), key=lambda k: max(abs(a - b) for a, b in zip(self.joints, path[k])))

    def _follow(self, name, path, duration, timeout):
        """Stream a straight-line path (5 mm points) to the bridge, at most LOOKAHEAD points
        ahead of the arm, so it never cuts across to a far point. Raises if the arm stops following."""
        period = duration / len(path)
        sent, next_time = -1, time.time()
        progress, last_progress = 0, time.time()
        end = time.time() + duration + timeout
        while sent < len(path) - 1:
            now = time.time()
            if now > end or now - last_progress > STALL_S * 3:
                raise RuntimeError(f'{name}: the arm stopped following the straight line '
                                   f'({progress + 1} of {len(path)} points)')
            if self.joints is not None:
                here = min(range(sent + 1), default=0,
                           key=lambda k: max(abs(a - b) for a, b in zip(self.joints, path[k])))
                if here > progress:
                    progress, last_progress = here, now
            if now >= next_time and sent - progress < LOOKAHEAD:
                sent += 1
                self._command(path[sent])
                next_time = now + period
            time.sleep(0.02)

    def linear(self, name, joints, timeout=60.0):
        """Straight-line cup move from the current position to a joint pose. Raises RuntimeError.

        Backing out of a drawer (the target is where the last forward line started):
        the arm goes back along the SAME joint points it went in by, in reverse, from
        the point it is nearest to. No new plan and no new check: that path was planned
        and checked on the way in, so backing out cannot be refused. (A new line from
        the real arm position to the target could be a few degrees off the cup axis:
        the arm only gets within ARRIVE_TOL of each point, up to ~1 cm at the cup.)

        Otherwise: a new straight line, which must follow the cup axis without
        tilting it (checked before moving). Speed: self.linear_speed m/s.
        """
        path = self.line_path
        if path is not None and max(abs(a - float(b)) for a, b in zip(path[0], joints)) <= SAME_POSE_TOL:
            back = path[self._nearest(path)::-1]
            self.node.get_logger().info(f'-> {name} (same line back, {(len(back) - 1) * STEP_M * 100:.1f} cm)')
            self._run_line(name, back, max(len(back) - 1, 1) * STEP_M, timeout)
            self.line_path = None
            return
        start = list(self.joints)
        position, quaternion = goal_pose = self.fk(joints)
        dist = check_straight(self.fk(start), goal_pose)
        if dist < 0.001:
            return                            # already there
        self.node.get_logger().info(f'-> {name} (straight line, {dist * 100:.1f} cm)')
        solution, _, _ = self.straight_path(start, position, quaternion)
        self._run_line(name, self._points(solution, start), dist, timeout)

    def ahead(self, joints, distance):
        """Cup pose `distance` m forward along the cup axis from a joint pose."""
        position, quaternion = self.fk(joints)
        axis = cup_axis(quaternion)
        return tuple(p + distance * a for p, a in zip(position, axis)), quaternion

    def forward(self, name, distance, timeout=60.0):
        """Straight line `distance` m forward along the cup axis, from the current pose.

        The cup axis keeps its direction (it may roll about it). Speed: self.linear_speed m/s. Raises RuntimeError.
        """
        start = list(self.joints)
        self.node.get_logger().info(f'-> {name} (straight line, {distance * 100:.1f} cm forward)')
        try:
            solution, end = self.forward_path(start, distance)
        except RuntimeError as err:
            raise RuntimeError(f'cannot go {distance * 100:g} cm forward: {self.why_not(start, distance, err)}') from None
        self.line_path = self._points(solution, start)   # set before moving: recovery backs out along it
        self._run_line(name, self.line_path, distance, timeout)

    def forward_path(self, start, distance):
        """(solution, end joints) of the forward line, with the first cup roll that works.

        The line back to start must be possible too. Raises RuntimeError if no roll works.
        """
        position, quaternion = self.ahead(start, distance)
        back = self.fk(start)
        first_error = None
        for roll in ROLLS:
            try:
                solution, end, _ = self.straight_path(start, position, rolled(quaternion, roll))
                self.straight_path(end, *back)
                return solution, end
            except RuntimeError as err:
                first_error = first_error or err
        raise first_error

    def check_forward(self, joints, distance):
        """None if the `distance` m line forward along the cup axis is possible, else why not.

        Used by the teach wizard, which does not save a drawer that fails.
        """
        try:
            self.forward_path(joints, distance)
            return None
        except RuntimeError as err:
            return self.why_not(joints, distance, err)

    def why_not(self, joints, distance, err):
        """Explain a failed forward line: collision, joint flip, or out of reach / joint limit."""
        contact = self.collision(joints)
        if contact:
            return f'the pose is in collision ({contact})'
        position, quaternion = self.ahead(joints, distance)
        try:
            self.straight_path(joints, position, quaternion, jump=0.0)
            self.straight_path(joints, position, quaternion)        # reachable: only the flip fails
        except RuntimeError as flip:
            if 'flip' in str(flip):
                return str(flip)
        try:
            _, _, fraction = self.straight_path(joints, position, quaternion, min_fraction=0.0,
                                                jump=0.0, avoid_collisions=False)
        except RuntimeError:
            return str(err)
        if fraction >= 0.999:
            return 'the arm would touch itself on the way'
        return (f'only {fraction * distance * 100:.1f} cm of it is reachable '
                '(arm fully stretched or a joint at its limit)')

    def collision(self, joints):
        """'link_a touches link_b' if the joint pose is in collision, else None."""
        if not self.validity.wait_for_service(timeout_sec=2.0):
            return None
        req = GetStateValidity.Request()
        req.group_name = GROUP
        req.robot_state = RobotState(joint_state=JointState(name=JOINT_NAMES, position=[float(v) for v in joints]))
        res = wait(self.validity.call_async(req), 5.0)
        if res is None or res.valid:
            return None
        if res.contacts:
            return f'{res.contacts[0].contact_body_1} touches {res.contacts[0].contact_body_2}'
        return 'invalid state'

    # --- arrival, services ---------------------------------------------------

    def wait_arrival(self, name, joints, tol=ARRIVE_TOL, timeout=40.0):
        """Wait until /joint_states reaches the target. Raises RuntimeError if it does not.

        cobot's mycobot_bridge reports success as soon as it has sent the last
        trajectory point, while the real arm is still moving (it runs at most at
        speed 15). Without this the pump could switch before the arm arrives, and
        the next plan could start from a stale state.

        Waits as long as the arm keeps moving. If it stops short of the target
        (a command lost on the serial line), the target is sent again, up to
        RESENDS times, when it is close enough (RESEND_MAX) for the bridge's
        direct move to be safe. Otherwise: error, never carry on from the wrong place.
        """
        target = [float(v) for v in joints]
        end = time.time() + timeout
        err, resends = float('inf'), 0
        last, still_since = None, time.time()
        while time.time() < end:
            now = self.joints
            if now is not None:
                err = max(abs(a - b) for a, b in zip(now, target))
                if err <= tol:
                    return
                if last is None or max(abs(a - b) for a, b in zip(now, last)) > STILL:
                    last, still_since = list(now), time.time()
                elif time.time() - still_since > STALL_S:
                    if err > RESEND_MAX or resends >= RESENDS:
                        break
                    resends += 1
                    self.node.get_logger().info(f'{name}: arm stopped {err:.3f} rad short, sending the target again')
                    self._command(target)
                    still_since = time.time()
            time.sleep(0.05)
        raise RuntimeError(f'{name}: the arm stopped {err:.3f} rad from the target (max {tol}). Check the arm')

    def call(self, service, timeout=5.0):
        """Call a Trigger service of the bridge. Raises RuntimeError on failure."""
        client = self.services[service]
        if not client.wait_for_service(timeout_sec=2.0):
            raise RuntimeError(f'/{service} not available. Is mycobot_bridge running?')
        res = wait(client.call_async(Trigger.Request()), timeout)
        if res is None or not res.success:
            raise RuntimeError(f'/{service} failed: {res.message if res else "timeout"}')
        self.node.get_logger().info(f'/{service}: {res.message}')

    def pump(self, on):
        self.call('pump_on' if on else 'pump_off')
