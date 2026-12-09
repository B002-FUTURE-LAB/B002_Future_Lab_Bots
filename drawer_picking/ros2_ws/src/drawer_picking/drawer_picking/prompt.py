"""TEACH: ask the distance from the cup to the first item of a drawer (cm, one decimal allowed)."""
from drawer_picking.poses import MAX_CM, MIN_CM


def parse_cm(text):
    """Centimeters, MIN_CM to MAX_CM, at most one decimal ("8", "8.5" or "8,5").

    Returns an int for a whole number, else a float. Raises ValueError with the reason.
    """
    whole, sep, frac = text.replace(',', '.').partition('.')
    ok = (whole.isascii() and whole.isdigit() and (not sep or (frac.isascii() and frac.isdigit()
                                                               and len(frac) == 1)))
    value = float(text.replace(',', '.')) if ok else None
    if value is None or not MIN_CM <= value <= MAX_CM:
        raise ValueError(f'type a number from {MIN_CM} to {MAX_CM} cm, at most one decimal (e.g. 8.5)')
    return int(value) if value.is_integer() else value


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
        elif key in '0123456789.,-':          # every typed char is shown, then checked by parse_cm
            text += key
            out(key, end='', flush=True)
