#!/bin/sh
# Builds the site into _site/ (served at https://ingmmo.com/openizakaya/; every link is relative):
# the documentation at the root (site/index.html, and docs/*.md rendered by tools/md.py into
# site/page.html), and in play/ the web host with the sample module, Café Nachtfalter, drawn with
# the engine's stand-in art (the module's page with its paths moved: play/web, play/engine,
# play/lang beside the module's own files).
#   sh tools/site.sh            (then: python3 -m http.server -d _site 8000)
set -e
cd "$(dirname "$0")/.."
rm -rf _site
mkdir -p _site/play

# The game: the host, the core, the interface words, and the sample module at play/'s root.
cp -r web engine lang _site/play/
cp -r modules/nachtfalter/. _site/play/
sed -e "s#\.\./\.\./web/#./web/#g" modules/nachtfalter/index.html > _site/play/index.html
if grep -q '\.\./' _site/play/index.html; then echo "play/index.html still points outside play/" >&2; exit 1; fi

# The documentation.
cp site/index.html site/docs.css _site/
cp site/*.jpg _site/ 2>/dev/null || true
python3 tools/md.py docs/FORMAT.md site/page.html format > _site/format.html
python3 tools/md.py docs/ENGINE.md site/page.html engine > _site/engine.html
python3 tools/md.py docs/WRITING.md site/page.html writing > _site/writing.html
python3 tools/md.py docs/GM.md site/page.html gm > _site/gm.html

touch _site/.nojekyll
echo "site built in _site/ ($(du -sh _site | cut -f1))"
