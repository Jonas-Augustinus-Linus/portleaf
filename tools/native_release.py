#!/usr/bin/env python3
"""Export the minimal Portleaf realm, or verify public source using read-only RPCs.

This tool never opens a keyring, connects a wallet, signs, or sends a transaction.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from hub import chain
from hub.transport import Unavailable

CODE = ('payments.gno', 'render.gno', 'storage.gno', 'words.gno')
WEB = {'main': 'https://gno.land', 'onyx': 'https://onyx.testnets.gno.land'}


def realm(creator):
    if not chain.address(creator):
        raise ValueError('Expected a valid public Gno address')
    return f'gno.land/r/{creator}/portleaf/v1'


def sources(creator, folder=ROOT / 'native'):
    path = realm(creator)
    present = {f.name for f in folder.glob('*.gno') if not f.name.endswith('_test.gno')}
    if present != set(CODE):
        raise ValueError('Review the native source inventory')
    files = {}
    for name in (*CODE, 'gnomod.toml'):
        f = folder / name
        if f.is_symlink() or not f.is_file():
            raise ValueError('Expected plain source files')
        files[name] = f.read_bytes()
    source = files['gnomod.toml'].decode()
    if tomllib.loads(source) != {'module': 'gno.land/r/demo/portleaf/v1', 'gno': '0.9'}:
        raise ValueError('Review module changes before exporting')
    files['gnomod.toml'] = f'module = "{path}"\ngno = "0.9"\n'.encode()
    return files


def export(creator, target):
    files = sources(creator)
    target.mkdir(mode=0o700, exist_ok=False)
    for name, data in files.items():
        with (target / name).open('xb') as out:
            out.write(data)
    return {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}


def inspect(network, creator, *, reader=chain):
    path = realm(creator)
    files = sources(creator)
    head = reader.tip(network)
    height = head['height']
    if head['chain'] != chain.network(network)['id'] or type(height) is not int or height < 1:
        raise ValueError('Unexpected chain or height')
    def query(mode, suffix=''):
        return reader.query(network, 'vm/' + mode, path + suffix, height)

    info = json.loads(query('qpkgmeta_json'))
    result = {'chain': head['chain'], 'height': height, 'path': path, 'verified': False}
    if info.get('path') != path:
        raise ValueError('Unexpected package')
    if info.get('status') == 'absent':
        return dict(result, status='absent')
    if info.get('creator') != creator:
        raise ValueError('Unexpected creator')
    if type(info.get('height')) is not int or not 0 < info['height'] <= height:
        raise ValueError('Invalid package height')
    result['submittedAtBlock'] = info['height']
    if info.get('status') == 'inert' or info.get('pending') is True:
        return dict(result, status='pending', reason=str(info.get('reason', ''))[:256])
    if info.get('status') != 'live' or info.get('pending', False) is not False:
        raise ValueError('Unknown activation state')

    if sorted(query('qfile').splitlines()) != sorted(files):
        raise ValueError('Unexpected published files')
    mod = tomllib.loads(query('qfile', '/gnomod.toml'))
    # The chain adds submission metadata to the published manifest.
    stamp = mod.pop('addpkg', {})
    if (mod != tomllib.loads(files['gnomod.toml'].decode()) or stamp.get('creator') != creator
            or type(stamp.get('height')) is not int or stamp['height'] != info['height']):
        raise ValueError('Module or creator mismatch')
    for name in CODE:
        if query('qfile', '/' + name).encode() != files[name]:
            raise ValueError('Source mismatch in ' + name)
    # Onyx can return the current VM state even when the caller asks for a
    # particular block. Bound both views by observed heads. Never claim that
    # the requested height proves an atomic snapshot of public data.
    state = json.loads(query('qrender', ':info'))
    if (state.get('chain') != head['chain'] or type(state.get('version')) is not int
            or state['version'] != 1 or type(state.get('height')) is not int):
        raise ValueError('Unexpected Render output')
    home = query('qrender', ':en')
    block = re.search(r' · `' + re.escape(head['chain']) + r'` · Block #([1-9][0-9]*)\n', home)
    if not home.startswith('# Portleaf\n') or '## Payment requests\n' not in home or not block:
        raise ValueError('Missing native page')
    end = reader.tip(network)
    home_height = int(block[1])
    if (end['chain'] != head['chain'] or type(end['height']) is not int
            or not height <= state['height'] <= home_height <= end['height']):
        raise ValueError('Rendered blocks outside observed chain heights')
    return dict(result, verified=True, status='live', infoHeight=state['height'],
                homeHeight=home_height, endHeight=end['height'],
                url=WEB[network] + path[len('gno.land'):])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('creator', help='public g1 address')
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--export', type=Path, help='new directory, offline operation')
    group.add_argument('--check', choices=tuple(WEB), help='compare one network with this checkout')
    args = parser.parse_args()
    try:
        if args.export:
            result = {'path': realm(args.creator), 'files': export(args.creator, args.export)}
        else:
            result = inspect(args.check, args.creator)
    except (OSError, ValueError, Unavailable, TypeError, KeyError, AttributeError) as error:
        print('No verified result. ' + str(error)[:180], file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2))
    return 0 if args.export or result['verified'] else 1


if __name__ == '__main__':
    sys.exit(main())
