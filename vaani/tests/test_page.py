import os, re

HTML = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "static", "index.html")


def _html():
    return open(HTML, encoding="utf-8").read()


def test_every_element_the_script_looks_up_exists():
    html = _html()
    ids = set(re.findall(r'id="([^"]+)"', html))
    used = set(re.findall(r"\$\('([^']+)'\)", html))
    assert used - ids == set(), "script uses ids missing from the page: %s" % sorted(used - ids)


def test_export_option_inputs_exist():
    html = _html()
    for el in ("maxChars", "maxLines", "maxDur", "maxWords", "gapClose", "fps"):
        assert 'id="%s"' % el in html