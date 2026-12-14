#!/usr/bin/env python3
"""Build the self-contained receipt consistency checker. Uses esbuild 0.28.2."""
import base64
from hashlib import sha256
import os
from pathlib import Path
from subprocess import check_output

root=Path(__file__).resolve().parents[1]
folder=root/'offline'
def digest(text):
    return base64.b64encode(sha256(text.encode('utf-8')).digest()).decode('ascii')

script=check_output([os.environ.get('ESBUILD','esbuild'),'offline/check.js','--bundle','--minify',
    '--legal-comments=inline','--platform=browser','--target=es2020','--format=iife','--charset=utf8'],
    cwd=root).decode('utf-8').strip()
css=(folder/'style.css').read_text().strip()
assert '</script' not in script.lower() and 'The MIT License' in script
text=(folder/'template.html').read_text().replace('__JS_HASH__',digest(script)).replace('__CSS_HASH__',digest(css))
text=text.replace('__SCRIPT__',script).replace('__STYLE__',css)
(root/'dashboard/Portleaf-offline.html').write_text(text,encoding='utf-8',newline='\n')

# Keep the archive exporter pinned to exactly this checker, including its CSP.
import re
exporter=root/'dashboard/archive.js'
pin=sha256((root/'dashboard/Portleaf-offline.html').read_bytes()).hexdigest()
updated,count=re.subn(r"const checkerDigest='[0-9a-f]{64}'","const checkerDigest='"+pin+"'",exporter.read_text())
assert count==1
exporter.write_text(updated,encoding='utf-8',newline='\n')
