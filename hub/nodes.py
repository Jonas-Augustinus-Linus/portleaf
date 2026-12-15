"""Compare only anonymous mainnet metadata. This module is never a fallback for transactions."""
from base64 import b64decode, b64encode
from concurrent.futures import ThreadPoolExecutor
import time

from . import chain
from .transport import Unavailable, fetch

SERVICES = {
    'gno': 'https://rpc.gno.land',
    'nodely': 'https://gnot.nodely.dev',
    'nodeshub': 'https://gnoland.rpc.nodeshub.online',
}
CHAIN = 'gnoland-1'
BAD_DATA = (Unavailable, KeyError, ValueError, AttributeError, IndexError, TypeError, OverflowError)


def _read(name, path):
    data = fetch(SERVICES[name]+path, timeout=4, limit=128*1024)
    if data.get('error'):
        raise Unavailable('remote')
    return data['result']


def _height(value):
    if type(value) is str and value.isascii() and value.isdigit():
        value = int(value)
    if type(value) is not int or not 1 <= value <= 2**53-1:
        raise Unavailable('height')
    return value


def _digest(value):
    raw = b64decode(value, validate=True)
    if len(raw) != 32 or b64encode(raw).decode() != value:
        raise Unavailable('block')
    return raw.hex()


def _status(name):
    try:
        data = _read(name, '/status')
        info = data['sync_info']
        if data['node_info']['network'] != CHAIN or type(info['catching_up']) is not bool:
            raise Unavailable('network')
        at = chain.moment(info['latest_block_time'])
        if not 0 < at <= time.time()+10:
            raise Unavailable('clock')
        return dict(name=name, height=_height(info['latest_block_height']), time=at,
                    syncing=info['catching_up'], tip=_digest(info['latest_block_hash']))
    except BAD_DATA:
        return dict(name=name)


def _at(row, height):
    if not height or row.get('syncing', True) or row['height']<height:
        return None
    if row['height'] == height:
        return row['tip']
    try:
        metas = _read(row['name'], f'/blockchain?minHeight={height}&maxHeight={height}')['block_metas']
        if not isinstance(metas, list) or len(metas) != 1:
            return None
        header = metas[0]['header']
        if (header['chain_id'] != CHAIN or _height(header['height']) != height
                or not 0 < chain.moment(header['time']) <= row['time']):
            return None
        return _digest(metas[0]['block_id']['hash'])
    except BAD_DATA:
        return None


def compare():
    """A same-height hash comparison, not a light client or a consensus vote."""
    with ThreadPoolExecutor(3) as group:
        rows = list(group.map(_status, SERVICES))
        heights = [r['height'] for r in rows if r.get('syncing') is False]
        common = min(heights) if len(heights)>=2 else None
        hashes = list(group.map(lambda r: _at(r, common), rows))
    for row, digest in zip(rows, hashes):
        row.pop('tip', None)
        row['hash'] = digest
    available = [h for h in hashes if h]
    same = len(set(available)) == 1 if len(available) >= 2 else None
    return dict(chain=CHAIN, common=common, matched=same, checked=len(available), rows=rows)
