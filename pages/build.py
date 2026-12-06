"""Build the static GitHub Pages demo into site/ (no server; the game runs in the browser)."""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app.catalog import CATALOG, CREWS, RANKS, RARITY_POINTS  # noqa: E402

SITE = ROOT / "site"
shutil.rmtree(SITE, ignore_errors=True)
shutil.copytree(ROOT / "static", SITE / "static", ignore=shutil.ignore_patterns("index.html"))
shutil.copy(ROOT / "pages" / "local-backend.js", SITE / "static" / "local-backend.js")
data = {"CATALOG": CATALOG, "CREWS": CREWS, "RANKS": RANKS, "RARITY_POINTS": RARITY_POINTS}
(SITE / "static" / "soflo-data.js").write_text("window.SOFLO_DATA = " + json.dumps(data, ensure_ascii=False) + ";\n")

html = (ROOT / "static" / "index.html").read_text()
hook = '<script src="static/app.js"></script>'
assert hook in html, "index.html no longer loads static/app.js"
html = html.replace(hook, '<script src="static/soflo-data.js"></script>\n'
                          '<script src="static/local-backend.js"></script>\n' + hook)
(SITE / "index.html").write_text(html)
(SITE / ".nojekyll").write_text("")
print(f"built {SITE}")
