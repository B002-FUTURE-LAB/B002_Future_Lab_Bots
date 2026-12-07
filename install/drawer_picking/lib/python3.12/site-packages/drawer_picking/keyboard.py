"""Read single key presses (no Enter needed) from the terminal."""
import os
import select
import sys
import termios
import tty


class Keyboard:
    """Use as `with Keyboard() as kb: key = kb.get()`. get() returns None on timeout.

    Keys are read straight from the file descriptor (os.read), not through
    sys.stdin: its text buffer would swallow keys typed together (e.g. while
    the program is busy), and select() would then not see them, so every
    later key would come out one press late.
    """

    def __enter__(self):
        self.fd = sys.stdin.fileno()
        self.is_tty = sys.stdin.isatty()
        if self.is_tty:
            self.old = termios.tcgetattr(self.fd)
            tty.setcbreak(self.fd)
        return self

    def __exit__(self, *exc):
        if self.is_tty:
            termios.tcsetattr(self.fd, termios.TCSADRAIN, self.old)

    def get(self, timeout=0.2):
        if not self.is_tty:                     # piped input: one key per line
            line = sys.stdin.readline()
            return (line[:1] or 'q') if line else 'q'
        ready, _, _ = select.select([self.fd], [], [], timeout)
        if not ready:
            return None
        data = os.read(self.fd, 1)
        return data.decode(errors='replace') if data else 'q'   # b'' = terminal closed

    def flush(self):
        """Drop keys typed while the program was busy (they were meant for an earlier prompt)."""
        if self.is_tty:
            termios.tcflush(self.fd, termios.TCIFLUSH)
