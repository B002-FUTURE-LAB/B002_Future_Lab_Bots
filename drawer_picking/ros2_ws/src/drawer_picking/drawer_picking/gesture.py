"""Hand gesture: how many fingers the person shows (MediaPipe Hands). 1 = drawer A, 2 = drawer B, 3 = drawer C.

Camera (--camera):
  auto      first /dev/video* that gives a frame (simulation: the PC webcam)
  0, 1 ..   a /dev/video index
  http://.. an MJPEG stream (real robot: the cobot camera, streamed by the Jetson Nano
            with cobot's nano_camera_server.py, started by RUN_REAL.sh)

A number counts only after it was shown steadily for `hold` seconds (one hand
in view). Fingers are counted from distances between landmarks, not up/down, so
the hand may be at any angle in the image. The thumb counts too: index + middle
and thumb + index are both 2.

drawer_gesture_test: opens the camera and prints what it reads (no robot).
"""
import glob
import math
import re
import threading
import time

WRIST = 0
FINGERS = ((8, 6), (12, 10), (16, 14), (20, 18))     # (tip, pip): index, middle, ring, pinky
THUMB_TIP, THUMB_IP, INDEX_MCP, MIDDLE_MCP, PINKY_MCP = 4, 3, 5, 9, 17
WINDOW = 'drawer_picking: show 1, 2 or 3 fingers'


def _dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def count_fingers(points):
    """Extended fingers of one hand, thumb included.

    points: the 21 MediaPipe landmarks as (x, y) in pixels (not normalized:
    the image aspect would distort the distances).
    A finger is extended if its tip is clearly farther from the wrist than its
    middle joint. The thumb is extended if its tip is away from both the pinky
    side of the palm and the base of the index finger.
    """
    wrist = points[WRIST]
    fingers = sum(1 for tip, pip in FINGERS
                  if _dist(points[tip], wrist) > 1.1 * _dist(points[pip], wrist))
    palm = _dist(wrist, points[MIDDLE_MCP])
    thumb = (_dist(points[THUMB_TIP], points[PINKY_MCP]) > _dist(points[THUMB_IP], points[PINKY_MCP])
             and _dist(points[THUMB_TIP], points[INDEX_MCP]) > 0.6 * palm)
    return fingers + int(thumb)


class Stable:
    """A value is accepted only after it was seen continuously for `hold` seconds."""

    def __init__(self, hold):
        self.hold = hold
        self.value, self.since = None, None

    def update(self, value, now):
        """Feed the current reading (None = nothing valid). Returns the value once it is stable."""
        if value != self.value:
            self.value, self.since = value, now
        if value is not None and now - self.since >= self.hold:
            return value
        return None

    def progress(self, now):
        """0..1: how long the current value has been held."""
        if self.value is None:
            return 0.0
        return min(1.0, (now - self.since) / self.hold) if self.hold > 0 else 1.0


def video_devices():
    """/dev/videoN indexes, in order."""
    found = (re.fullmatch(r'/dev/video(\d+)', d) for d in glob.glob('/dev/video*'))
    return sorted(int(m.group(1)) for m in found if m)


class Camera:
    """Latest frame of a camera, read in the background (an old frame is never processed)."""

    def __init__(self, source='auto', width=640, height=480):
        import cv2
        self.cap, self.name = self._open(cv2, str(source), width, height)
        self.lock = threading.Lock()
        self.frame, self.running = None, True
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    @staticmethod
    def _open(cv2, source, width, height):
        if source == 'auto':
            candidates = video_devices()
            if not candidates:
                raise RuntimeError('no camera found (/dev/video*). Is the webcam connected? '
                                   'RUN_STATE_MACHINE.sh sim makes the host cameras visible in the container.')
        elif source.isdigit():
            candidates = [int(source)]
        else:
            cap = cv2.VideoCapture(source)
            if not cap.isOpened() or not cap.read()[0]:
                raise RuntimeError(f'cannot read the camera stream {source}. Real robot: is '
                                   'nano_camera_server.py running on the Nano (RUN_REAL.sh starts it)?')
            return cap, source
        for index in candidates:
            cap = cv2.VideoCapture(index, cv2.CAP_V4L2)
            if cap.isOpened():
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                if cap.read()[0]:
                    return cap, f'/dev/video{index}'
            cap.release()
        raise RuntimeError(f'no camera gives frames (tried /dev/video{candidates})')

    def _loop(self):
        while self.running:
            ok, frame = self.cap.read()
            if ok:
                with self.lock:
                    self.frame = frame
            else:
                time.sleep(0.02)

    def latest(self):
        """The newest frame not returned yet, or None."""
        with self.lock:
            frame, self.frame = self.frame, None
        return frame

    def close(self):
        self.running = False
        self.thread.join(timeout=2.0)
        self.cap.release()


class GestureReader:
    """Waits for the person to show a number of fingers."""

    def __init__(self, source='auto', hold=1.5, window=True, log=print):
        self.source, self.hold, self.window, self.log = source, hold, window, log

    def read(self, choices, timeout=30.0):
        """Wait until one of `choices` (number of fingers -> label) is held steadily.

        Returns that number, or None on timeout or if [q]/[Esc] is pressed in the window.
        Raises RuntimeError if the camera cannot be opened.
        """
        import cv2
        import matplotlib
        matplotlib.use('Agg')             # mediapipe imports pyplot; no Tk in the container
        import mediapipe as mp

        camera = Camera(self.source)
        self.log(f'camera {camera.name}: show {self._menu(choices)} (hold {self.hold:g} s)')
        hands = mp.solutions.hands.Hands(max_num_hands=1, model_complexity=0,
                                         min_detection_confidence=0.6, min_tracking_confidence=0.5)
        stable = Stable(self.hold)
        end = time.time() + timeout
        try:
            while time.time() < end:
                frame = camera.latest()
                if frame is None:
                    time.sleep(0.01)
                    continue
                result = hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                count = None
                if result.multi_hand_landmarks:
                    marks = result.multi_hand_landmarks[0]
                    h, w = frame.shape[:2]
                    count = count_fingers([(p.x * w, p.y * h) for p in marks.landmark])
                    if self.window:
                        mp.solutions.drawing_utils.draw_landmarks(
                            frame, marks, mp.solutions.hands.HAND_CONNECTIONS)
                now = time.time()
                chosen = stable.update(count if count in choices else None, now)
                if self.window and self._show(cv2, frame, count, choices, stable.progress(now), end - now):
                    return None
                if chosen is not None:
                    return chosen
            return None
        finally:
            hands.close()
            camera.close()
            if self.window:
                cv2.destroyWindow(WINDOW)
                cv2.waitKey(1)

    @staticmethod
    def _menu(choices):
        return ', '.join(f'{n} finger{"s" if n != 1 else ""} = {label}' for n, label in sorted(choices.items()))

    def _show(self, cv2, frame, count, choices, progress, left):
        """Draw the overlay; True if the person cancelled ([q] or [Esc])."""
        if count is None:
            text, color = 'no hand', (0, 0, 255)
        elif count in choices:
            text, color = f'{count} -> {choices[count]}', (0, 200, 0)
        else:
            text, color = f'{count} (not an option)', (0, 165, 255)
        h, w = frame.shape[:2]
        cv2.putText(frame, text, (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, color, 3)
        cv2.putText(frame, f'{self._menu(choices)}   {left:.0f} s   [q] cancel', (10, h - 15),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        cv2.rectangle(frame, (10, 55), (10 + int((w - 20) * progress), 65), color, -1)
        try:
            cv2.imshow(WINDOW, frame)
            return cv2.waitKey(1) & 0xFF in (ord('q'), 27)
        except cv2.error as err:            # no display: keep going without the window
            self.log(f'no camera window ({err}); reading without it')
            self.window = False
            return False


def main():
    import argparse
    parser = argparse.ArgumentParser(description='Camera test: prints the number of fingers it reads.')
    parser.add_argument('--camera', default='auto', help='auto, a /dev/video index or an MJPEG URL')
    parser.add_argument('--hold', type=float, default=1.0)
    parser.add_argument('--no-window', action='store_true')
    args, _ = parser.parse_known_args()
    reader = GestureReader(args.camera, args.hold, window=not args.no_window)
    choices = {n: str(n) for n in range(6)}
    print('Show 0-5 fingers. [q] in the window or Ctrl+C to quit.')
    try:
        while True:
            n = reader.read(choices, timeout=3600)
            if n is None:
                break
            print(f'read: {n} finger(s)', flush=True)
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
