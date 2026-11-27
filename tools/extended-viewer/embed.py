#!/usr/bin/env python3
"""
Build a self-contained copy of the extended viewer with characters embedded,
so it opens from disk with no server and no file pickers.

    python3 tools/extended-viewer/embed.py demo.html \
        "Redhead=character-spritesheet.png,character-spritesheet.json" \
        "Other=other.png,other.json"

Each argument after the output path is NAME=PNG,JSON as exported by the
generator (Download -> ZIP: PNG + extended JSON).
"""
import base64, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PLACEHOLDER = re.compile(r'<script type="application/json" id="embedded">\s*null\s*</script>')


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out, specs = sys.argv[1], sys.argv[2:]
    characters = []
    for spec in specs:
        name, files = spec.split("=", 1)
        png, js = files.split(",", 1)
        with open(png, "rb") as fh:
            data = "data:image/png;base64," + base64.b64encode(fh.read()).decode("ascii")
        with open(js) as fh:
            doc = json.load(fh)
        characters.append({"name": name, "png": data, "doc": doc})
    with open(os.path.join(HERE, "index.html")) as fh:
        html = fh.read()
    if not PLACEHOLDER.search(html):
        sys.exit("placeholder not found in index.html")
    payload = json.dumps({"characters": characters}, separators=(",", ":")).replace("</", "<\\/")
    html = PLACEHOLDER.sub(lambda _: f'<script type="application/json" id="embedded">{payload}</script>', html, count=1)
    with open(out, "w") as fh:
        fh.write(html)
    print(f"wrote {out} ({os.path.getsize(out) // 1024} KB, {len(characters)} characters)")


if __name__ == "__main__":
    main()
