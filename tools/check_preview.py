#!/usr/bin/env python3
"""Run Portleaf's private preview checks from a checkout or a source ZIP."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tools.local_dev import preview, smoke


def run(*cmd, cwd=ROOT):
    print(f'\n[{cwd.name}] {" ".join(cmd)}', flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument('--browser', action='store_true',
                         help='Also check offline receipts and Drive recovery in Chrome')
    options.add_argument('--full', action='store_true',
                         help='Also start fresh localhost ledgers and run UI checks with public data reads')
    args = parser.parse_args()
    missing = [name for name in ('gno', 'gnodev', 'gnokey', 'node', 'npm') if not shutil.which(name)]
    if missing:
        parser.error('Add these commands to PATH first: ' + ', '.join(missing))
    if not os.getenv('GNOROOT') or not Path(os.environ['GNOROOT']).is_dir():
        parser.error('Set GNOROOT to the Gno source directory.')
    os.environ['GNOROOT'] = str(Path(os.environ['GNOROOT']).resolve())
    os.umask(0o077)
    for setting in ('PORT_ORIGIN', 'DASHBOARD', 'PORTLEAF_URL', 'CAPTURE', 'PREVIEW_DIR', 'AUDIT_FILE',
                    'CREDENTIALS_DIRECTORY'):
        os.environ.pop(setting, None)
    os.environ.setdefault('BROWSER_CHANNEL', 'chrome')
    for folder in (ROOT / 'realm', ROOT / 'native', ROOT / 'journal', ROOT / 'forum', ROOT / 'leaf', ROOT / 'rewards', ROOT / 'tools/leaf_batch'):
        run('gno', 'fmt', '-diff', '.', cwd=folder)
        run('gno', 'lint', '.', cwd=folder)
        run('gno', 'test', '-v', '.', cwd=folder)
    run(sys.executable, '-B', '-m', 'unittest', 'discover', '-s', 'tests')
    run('npm', 'test')
    if args.browser or args.full:
        run('npm', 'run', 'test:recovery')
        if not args.full:
            run('node', 'tests/offline.cjs')
    # Bind our own servers before invoking any browser test that can write to localhost.
    with preview(spare_ports=not args.full) as origin:
        smoke(origin)
        if args.full:
            for suite in ('ui', 'launch', 'alerts', 'bandwidth', 'accessibility'):
                run('npm', 'run', 'test:' + suite)
            run('node', 'tests/load.cjs')
            run('node', 'tests/web.cjs')
    print('\nPASS requested preview checks. Disposable ledgers closed.', flush=True)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.returncode)
