"""Recompute a Portleaf dev receipt from integer reserves, signed bytes and event data.

Offline checks establish consistency, not independent consensus or finality.
Only leaf_node obtains blocks and bank balances from the running dev node.
"""
import base64
import hashlib
import json

from forum_meter import _envelope, _field, _fields
from hub.chain import address, storage_events
from port import Problem

REALM = 'gno.land/r/demo/portleaf/leaf'
DENOM = '/' + REALM + ':uleaf'
GNOT, LEAF = 10**10, 10**12
MAX = {'GNOT': 100_000_000, 'LEAF': 10_000_000_000}
GAS, CAP = 15_000_000, 200_000
FAUCET = 1_000_000_000
KEYS = ('id', 'height', 'time', 'owner', 'asset', 'amount', 'output',
        'fee', 'budget', 'burn', 'x', 'y', 'fees', 'burned')
RESERVES = ('x', 'y', 'fees', 'burned')


def check(ok):
    if not ok:
        raise Problem('mismatch')


def out(amount, x, y):
    return (amount * 997 * y) // (1000 * x + 997 * amount)


def quote(prev, asset, amount):
    """Reprice both trades independently of the realm and the browser."""
    if type(asset) is not str or asset not in MAX or type(amount) is not int or not 0 < amount <= MAX[asset]:
        raise Problem('amount')
    x, y, fees, burned = (prev[k] for k in RESERVES)
    check(0 < x <= LEAF and 0 < y <= LEAF - burned and min(fees, burned) >= 0)
    if asset == 'GNOT':
        fee = amount // 2000
        net = amount - fee
        output = out(net, x, y)
        x, y = x + net, y - output
    else:
        gross = out(amount, y, x)
        fee = gross // 2000
        output = gross - fee
        x, y = x - gross, y + amount
    budget = (fees + fee) // 5 - fees // 5
    burn = out(budget, x, y)
    if fee < 5 or min(output, burn, y - burn) <= 0 or y > LEAF or x + budget > LEAF:
        raise Problem('amount')
    return dict(asset=asset, amount=amount, output=output, fee=fee, budget=budget, burn=burn,
                x=x+budget, y=y-burn, fees=fees+fee, burned=burned+burn)


def check_entry(entry, previous, issuer):
    check(set(entry) == set(KEYS) and address(entry['owner']))
    check(all(type(entry[k]) is int and 0 <= entry[k] < 2**53 for k in KEYS if k not in ('owner', 'asset')))
    check(entry['height'] > 0 and entry['time'] > 0)
    if entry['id'] == 0:
        check(entry['owner'] == issuer and previous is None)
        expected = dict(asset='seed', amount=GNOT, output=LEAF, x=GNOT, y=LEAF, fees=0,
                        burned=0, fee=0, budget=0, burn=0)
    else:
        check(previous and previous['id'] == entry['id']-1 and previous['height'] < entry['height'])
        check(all(type(previous[k]) is int and 0 <= previous[k] < 2**53 for k in RESERVES))
        expected = quote(previous, entry['asset'], entry['amount'])
    check(all(entry[k] == v for k, v in expected.items()))


def call_args(e):
    sent = str(e['amount']) + (DENOM if e['asset'] == 'LEAF' else 'ugnot')
    if e['asset'] == 'seed':
        return sent, 'Seed', []
    return sent, 'Swap', [e['asset'], str(e['amount']), str(e['output']), str(e['id'] - 1)]


def expected_events(e, pool, vault):
    who = e['owner']

    def move(src, dst, coins):
        return {'@type': '/bank.TransferEvent', 'from': src, 'to': dst, 'coins': coins}

    def event(name, **values):
        return {'@type': '/tm.Event', 'type': 'Leaf'+name, 'pkg_path': REALM,
                'attrs': [dict(key=k, value=str(v)) for k, v in values.items()]}

    paid = move(who, pool, call_args(e)[0])
    if e['id'] == 0:
        return [paid, event('Mint', amount=LEAF, unit=DENOM)]
    return [
        paid,
        move(pool, who, str(e['output']) + (DENOM if e['asset'] == 'GNOT' else 'ugnot')),
        move(pool, vault, str(e['fee'])+'ugnot'),
        event('Swap', id=e['id'], input=e['asset'], amount=e['amount'], output=e['output'], fee=e['fee']),
        move(vault, pool, str(e['budget'])+'ugnot'),
        move(pool, vault, str(e['burn'])+DENOM),
        event('Buyback', spent=e['budget'], bought=e['burn']),
        event('Burn', burned=e['burn'], supply=LEAF-e['burned'])
    ]


def audit(proof):
    e = proof['entry']
    check(proof['chain'] == 'dev' and proof['realm'] == REALM and proof['denom'] == DENOM)
    check(all(address(proof[k]) for k in ('pool', 'vault', 'issuer')))
    check_entry(e, proof['before'], proof['issuer'])
    raw = base64.b64decode(proof['raw'], validate=True)
    check(hashlib.sha256(raw).hexdigest() == proof['hash'])
    tx = _fields(raw)
    sent, name, args = call_args(e)
    msg = _field(1, e['owner']) + _field(2, sent) + _field(3, str(CAP)+'ugnot')
    msg += _field(4, REALM) + _field(5, name) + b''.join(_field(6, arg) for arg in args)
    check(set(tx) == {1, 2, 3} and tx[1] == _envelope('/vm.m_call', msg))
    check(_fields(tx[2]) == {1: GAS, 2: (str(GAS//1000)+'ugnot').encode()})
    check(proof['gasFee'] == GAS//1000 and proof['depositLimit'] == CAP and 0 < proof['gasUsed'] <= GAS)
    events = proof['events']
    cost = storage_events({'Events': events})
    check(cost and int(cost['locked']) == proof['locked'] <= CAP and not int(cost['unlocked']))
    transfers = [x for x in events if x.get('@type') != '/tm.StorageDepositEvent']
    check(transfers == expected_events(e, proof['pool'], proof['vault']))
    check(all(x.get('pkg_path') == REALM for x in events if x.get('@type') == '/tm.StorageDepositEvent'))


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('receipt', type=Path)
    args = parser.parse_args()
    try:
        if args.receipt.stat().st_size > 32768:
            parser.error('Oversize receipt')
        record = json.loads(args.receipt.read_bytes())
        audit(record)
    except (OSError, Problem, AttributeError, ValueError, TypeError, KeyError, RecursionError):
        parser.error('Inconsistent or unreadable receipt')
    print('Consistent dev transaction', record['hash'], '• chain inclusion requires the original dev ledger.')
