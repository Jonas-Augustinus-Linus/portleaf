#!/usr/bin/env python3
"""Create a standalone copy of the two public receipt examples."""
import argparse
from base64 import b64encode
from pathlib import Path

from build_offline import bundle, render, root


def single(text, pattern, replacement):
    if text.count(pattern) != 1:
        raise ValueError(f'Expected one occurrence of {pattern}')
    return text.replace(pattern, replacement)


def build():
    folder = root / 'dashboard'
    template = (folder / 'check.html').read_text(encoding='utf-8')
    policy = ("default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; "
              "script-src 'sha256-__JS_HASH__'; style-src 'sha256-__CSS_HASH__'; "
              "media-src blob:; img-src data:")
    marker = '<meta charset="utf-8">'
    template = single(template, marker, marker + f'<meta http-equiv="Content-Security-Policy" content="{policy}">')
    template = single(template, '<a class="logo" href="/start" id="home">', '<div class="logo">')
    template = single(template, '</svg>Portleaf</a>', '</svg>Portleaf</div>')
    template = single(template, ', or <a href="/start">open the guide</a>', '')
    first = template.index('<div class="next">')
    last = template.index('</div>', first) + len('</div>')
    template = template[:first] + template[last:]
    template = single(template, '<link rel="stylesheet" href="/check.css">', '<style>__STYLE__</style>')
    video = b64encode((root / 'examples/Orbit.mp4').read_bytes()).decode('ascii')
    template = single(template, '<script type="module" src="/check.js"></script>',
                      f'<div id="embedded" hidden>{video}</div><script>__SCRIPT__</script>')
    css = (folder / 'check.css').read_text(encoding='utf-8').strip()
    return render(template, bundle('dashboard/check.js'), css).encode('utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New HTML file, for example Portleaf-Check.html')
    args = parser.parse_args()
    body = build()
    with args.output.open('xb') as target:
        target.write(body)
    print(f'Wrote {len(body)} bytes to {args.output.name}')
