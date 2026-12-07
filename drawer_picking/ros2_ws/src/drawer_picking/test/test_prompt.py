import pytest

from drawer_picking.prompt import ask_distance, parse_cm


def answer(keys):
    keys = iter(keys)
    return ask_distance(lambda: next(keys), 'A', out=lambda *a, **k: None)


@pytest.mark.parametrize('cm', range(5, 14))
def test_parse_cm(cm):
    assert parse_cm(str(cm)) == cm


@pytest.mark.parametrize('text, cm', [('8.5', 8.5), ('8,5', 8.5), ('5.0', 5), ('12.9', 12.9), ('13', 13)])
def test_parse_cm_decimals(text, cm):
    assert parse_cm(text) == cm


@pytest.mark.parametrize('text', ['', '0', '4', '4.9', '13.1', '14', '8.55', '8.', '.5', '8.5.1',
                                  '-9', 'nan', 'inf', '1e1', '²'])
def test_parse_cm_refuses(text):
    with pytest.raises(ValueError):
        parse_cm(text)


def test_asks_until_valid_and_backspace_works():
    assert answer('\n4\n8.55\n8\n') == 8
    assert answer('9,5\n') == 9.5
    assert answer('19\x7f2\n') == 12


@pytest.mark.parametrize('key', ['x', 'q'])
def test_cancel(key):
    assert answer('8' + key) is None
