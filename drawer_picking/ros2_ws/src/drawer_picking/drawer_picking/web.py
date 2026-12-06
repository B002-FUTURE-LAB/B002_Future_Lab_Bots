"""Small HTTP API so the Control Center dashboard can drive the state machine.

GET  /status            -> JSON: mode, state, busy, drawers (items left), recent log
POST /command {"cmd": X} -> X is a drawer letter, "g" (gesture) or "h" (home).
                           Refused with 409 while a cycle runs (same as keys).
It only queues the same keys the terminal accepts: the main loop does the work.
"""
import json
import threading
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Status:
    """What the dashboard shows. Written by the state machine thread, read by HTTP threads."""

    def __init__(self, mode, sm, drawers, items):
        self.mode, self.sm, self.drawers, self.items = mode, sm, drawers, items
        self.log = deque(maxlen=30)
        self.lock = threading.Lock()

    def on_state(self, state):
        with self.lock:
            self.log.append(state)

    def snapshot(self):
        sm = self.sm
        with self.lock:
            log = list(self.log)
        return {
            'mode': self.mode,
            'state': sm.state,
            'busy': sm.state != 'IDLE',
            'holding': sm.holding,
            'cycles_done': sm.cycles_done,
            'items_per_drawer': self.items,
            'drawers': [{'name': d, 'items_left': self.items - sm.items_taken(d)} for d in self.drawers],
            'gesture_ready': 'look' in sm.poses,
            'log': log,
        }


def serve(port, status, requests, commands):
    """Start the API in a daemon thread. `commands` = accepted cmd strings."""

    class Handler(BaseHTTPRequestHandler):
        def _reply(self, code, body):
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')   # dashboard is served from another port
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self._reply(204, {})

        def do_GET(self):
            if self.path.rstrip('/') == '/status':
                self._reply(200, status.snapshot())
            else:
                self._reply(404, {'detail': 'not found'})

        def do_POST(self):
            if self.path.rstrip('/') != '/command':
                return self._reply(404, {'detail': 'not found'})
            try:
                length = int(self.headers.get('Content-Length') or 0)
                cmd = str(json.loads(self.rfile.read(length) or b'{}').get('cmd', '')).strip()
            except (ValueError, AttributeError):
                return self._reply(400, {'detail': 'body must be JSON: {"cmd": "A"}'})
            cmd = cmd.upper() if len(cmd) == 1 and cmd.upper() in commands else cmd.lower()
            if cmd not in commands:
                return self._reply(400, {'detail': f'unknown command {cmd!r}; use one of {sorted(commands)}'})
            if status.sm.state != 'IDLE' or not requests.empty():
                return self._reply(409, {'detail': f'Robot is busy ({status.sm.state}). Wait for IDLE.'})
            requests.put(cmd)
            self._reply(202, {'accepted': cmd})

        def log_message(self, *args):   # keep the terminal for the state machine
            pass

    server = ThreadingHTTPServer(('0.0.0.0', port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
