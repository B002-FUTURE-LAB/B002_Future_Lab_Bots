"""TEACH: ask the distance from the cup to the first item of a drawer (whole cm)."""
from drawer_picking.poses import MAX_CM, MIN_CM


def parse_cm(text):
    """Whole centimeters, MIN_CM to MAX_CM. Raises ValueError with the reason."""
    if not (text.isascii() and text.isdigit() and MIN_CM <= int(text) <= MAX_CM):
        raise ValueError(f'type a whole number from {MIN_CM} to {MAX_CM} cm')
    return int(text)


def ask_distance(get_key, drawer, out=print):
    """Distance in cm, or None if cancelled with [x] / [q]. get_key() blocks and returns one key."""
    question = (f'  Drawer {drawer}: how many cm from the pump to the FIRST item? '
                f'({MIN_CM}-{MAX_CM}, Enter; [x] cancel): ')
    text = ''
    out(question, end='', flush=True)
    while True:
        key = get_key()
        if key in ('x', 'X', 'q', 'Q'):
            out('cancelled', flush=True)
            return None
        if key in ('\r', '\n'):
            out(flush=True)
            try:
                return parse_cm(text)
            except ValueError as err:
                out(f'  Invalid distance: {err}.', flush=True)
            text = ''
            out(question, end='', flush=True)
        elif key in ('\x7f', '\b'):
            if text:
                text = text[:-1]
                out('\b \b', end='', flush=True)
        elif key in '0123456789.,-':          # 8.5 must be refused, not read as 85
            text += key
            out(key, end='', flush=True)
