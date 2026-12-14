#!/usr/bin/env python3
"""Build the local receipt checker and Drive reader with esbuild 0.28.2."""
import argparse
import base64
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from subprocess import check_output

root = Path(__file__).resolve().parents[1]
folder = root / 'offline'


def digest(text):
    return base64.b64encode(sha256(text.encode('utf-8')).digest()).decode('ascii')


def bundle(entry, *extra):
    return check_output([os.environ.get('ESBUILD', 'esbuild'), entry, '--bundle', '--minify',
                         '--legal-comments=inline', '--platform=browser', '--target=es2020',
                         '--format=iife', '--charset=utf8', *extra], cwd=root).decode('utf-8').strip()


def render(template, script, css):
    if '</script' in script.lower() or '</style' in css.lower():
        raise ValueError('Unexpected embedded closing tag')
    return (template.replace('__JS_HASH__', digest(script)).replace('__CSS_HASH__', digest(css))
            .replace('__SCRIPT__', script).replace('__STYLE__', css))


def artifacts():
    template = (folder / 'template.html').read_text(encoding='utf-8')
    css = (folder / 'style.css').read_text(encoding='utf-8').strip()
    receipt_js = bundle('offline/check.js')
    if 'The MIT License' not in receipt_js:
        raise ValueError('Missing bundled license notice')
    receipt = render(template, receipt_js, css)
    yield root / 'dashboard/Portleaf-offline.html', receipt

    # The receipt ZIP and offline checker must always ship with the same digest.
    exporter = root / 'dashboard/archive.js'
    pin = sha256(receipt.encode()).hexdigest()
    updated, count = re.subn(r"const checkerDigest='[0-9a-f]{64}'", "const checkerDigest='" + pin + "'",
                             exporter.read_text(encoding='utf-8'))
    if count != 1:
        raise ValueError('Missing or duplicate checker digest')
    yield exporter, updated

    # Share the header, content policy, typography and labels. This file stays
    # outside the served dashboard and is never added to a receipt or Drive ZIP.
    keys = ('backupOpen', 'backupChoose', 'restoreHelp', 'backupChecked', 'backupInvalid', 'versions',
            'download', 'owner', 'details', 'digest', 'lang', 'encrypted', 'loading')
    catalogs = {}
    for lang in ('en', 'ko', 'de', 'fr', 'es'):
        labels = json.loads((root / 'web' / (lang + '.json')).read_text(encoding='utf-8'))
        catalogs[lang] = {key: labels[key] for key in keys}
    spec = json.dumps(catalogs, ensure_ascii=False, separators=(',', ':'))
    reader_js = bundle('offline/drive.js', '--define:DRIVE_CATALOGS=' + spec)
    reader = (template[:template.index('<main>')] + (folder / 'drive.html').read_text(encoding='utf-8')
              + template[template.index('<script>__SCRIPT__'):])
    styles = css + '\n' + (folder / 'drive.css').read_text(encoding='utf-8').strip()
    yield folder / 'Portleaf-drive.html', render(reader, reader_js, styles)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Check committed files without writing')
    args = parser.parse_args()
    for path, text in list(artifacts()):
        if args.check:
            if not path.is_file() or path.read_bytes() != text.encode('utf-8'):
                parser.error('Rebuild ' + str(path.relative_to(root)))
        else:
            path.write_text(text, encoding='utf-8', newline='\n')
        print(sha256(text.encode('utf-8')).hexdigest(), path.relative_to(root))


if __name__ == '__main__':
    main()
