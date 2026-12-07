"""Dashboard HTTP API: status and command queueing (no ROS)."""
import json
import queue
import urllib.error
import urllib.request

from drawer_picking import web
from drawer_picking.state_machine import DrawerStateMachine


class NoRobot:
    def move(self, *a): pass
    def linear(self, *a): pass
    def forward(self, *a): pass
    def pump(self, on): pass


def call(port, path, body=None):
    req = urllib.request.Request(f'http://127.0.0.1:{port}{path}', method='POST' if body is not None else 'GET',
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_status_and_commands():
    poses = {n: [0.0] * 6 for n in ('home', 'dropoff', 'drawer_A_approach', 'drawer_B_approach', 'drawer_C_approach')}
    sm = DrawerStateMachine(NoRobot(), poses, {'A': .09, 'B': .1, 'C': .1}, ('A', 'B', 'C'),
                            settle=0, on_state=lambda s: None, sleep=lambda s: None, items=2)
    status = web.Status('sim', sm, ('A', 'B', 'C'), 2)
    sm.on_state = status.on_state
    requests = queue.Queue()
    server = web.serve(0, status, requests, {'A', 'B', 'C', 'g', 'h'})
    port = server.server_address[1]
    try:
        assert sm.run_cycle('A')
        code, s = call(port, '/status')
        assert code == 200 and s['state'] == 'IDLE' and not s['busy'] and not s['gesture_ready']
        assert [(d['name'], d['items_left']) for d in s['drawers']] == [('A', 1), ('B', 2), ('C', 2)]
        assert 'SUCTION_ON (drawer A)' in s['log']

        assert call(port, '/command', {'cmd': 'c'}) == (202, {'accepted': 'C'})
        assert call(port, '/command', {'cmd': 'h'})[0] == 409, 'a command is already queued'
        assert requests.get_nowait() == 'C'
        assert call(port, '/command', {'cmd': 'G'}) == (202, {'accepted': 'g'})
        requests.get_nowait()
        assert call(port, '/command', {'cmd': 'q'})[0] == 400, 'quit is terminal-only'
        assert call(port, '/command', {'cmd': 'D'})[0] == 400

        sm.state = 'APPROACH (drawer B)'
        assert call(port, '/command', {'cmd': 'A'})[0] == 409, 'busy'
        assert requests.empty()
    finally:
        server.shutdown()
