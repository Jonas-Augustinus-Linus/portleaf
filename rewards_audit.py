"""Replay one LEAF v2 dev receipt, including call bytes, fee routing and mint ceiling.

Offline integrity checks do not prove inclusion or consensus. The node also checks
the block, execution, native bank balances and (for a thank-you) forum source.
"""
import base64
import hashlib
import json

from forum_meter import _envelope, _field, _fields
from hub.chain import address, storage_events
from leaf_audit import check
from port import Problem
from rewards_rules import (CAP, CEILING, DENOM, GUARDS, REALM, SEED, THANKS,
                           check_entry, gas, issued)


def call_args(e):
    sent = str(e['amount']) + (DENOM if e['asset'] == 'LEAF' else 'ugnot')
    if e['mode'] == 'seed':
        return sent, 'Seed', []
    if e['mode'] == 'thanks':
        return sent, 'Thank', [str(e['post']), str(e['postBytes']), e['digest'], e['recipient'], str(e['id'] - 1)]
    args = [e['mode'], e['asset'], e['amount'], e['output'], e['reward'], e['id']-1]
    return sent, 'Swap', [str(a) for a in args + [e[k] for k in GUARDS]]


def events(e, pool, vault):
    who = e['owner']

    def move(src, dst, coins):
        return {'@type': '/bank.TransferEvent', 'from': src, 'to': dst, 'coins': coins}

    def event(name, **values):
        return {'@type': '/tm.Event', 'type': 'Rewards'+name, 'pkg_path': REALM,
                'attrs': [dict(key=k, value=str(v)) for k, v in values.items()]}

    paid = move(who, pool, call_args(e)[0])
    if e['mode'] == 'seed':
        return [paid, event('Seed', amount=SEED, cap=CEILING, unit=DENOM)]
    if e['mode'] == 'thanks':
        return [paid, move(pool, e['recipient'], str(THANKS)+DENOM),
                event('Thanks', post=e['post'], bytes=e['postBytes'], recipient=e['recipient'], digest=e['digest'], amount=THANKS)]
    result = [
        paid,
        move(pool, who, str(e['output']) + (DENOM if e['asset'] == 'GNOT' else 'ugnot')),
        move(pool, vault, str(e['fee'])+'ugnot'),
        event('Fill', **{'id': e['id'], 'route': e['mode'], 'asset': e['asset'],
                         'in': e['amount'], 'out': e['output'], 'fee': e['fee']}),
        move(vault, pool, str(e['liquidity'])+'ugnot'),
        event('Liquidity', added=e['liquidity'], total=e['fees']*3//5)
    ]
    if e['budget']:
        result += [
            move(vault, pool, str(e['budget'])+'ugnot'),
            move(pool, vault, str(e['burn'])+DENOM),
            event('Burn', spent=e['budget'], burned=e['burn'])
        ]
    gross = issued(e['credits'])
    return result + [event('Credit', weight=e['credit'], reward=e['reward'],
                           issued=gross, supply=gross-e['burned'])]


def audit(proof):
    e = proof['entry']
    check(proof['chain'] == 'dev' and proof['realm'] == REALM and proof['denom'] == DENOM)
    check(all(address(proof[k]) for k in ('pool', 'vault', 'issuer')))
    check(len({proof['pool'], proof['vault'], proof['issuer']}) == 3)
    check_entry(e, proof['before'], proof['issuer'])
    raw = base64.b64decode(proof['raw'], validate=True)
    check(hashlib.sha256(raw).hexdigest() == proof['hash'])
    tx = _fields(raw)
    sent, name, args = call_args(e)
    msg = _field(1, e['owner']) + _field(2, sent) + _field(3, str(CAP)+'ugnot')
    msg += _field(4, REALM) + _field(5, name) + b''.join(_field(6, arg) for arg in args)
    check(set(tx) == {1, 2, 3} and tx[1] == _envelope('/vm.m_call', msg))
    wanted = gas(e['postBytes'])
    check(_fields(tx[2]) == {1: wanted, 2: (str(wanted//1000)+'ugnot').encode()})
    check(all(type(proof[k]) is int for k in ('gasFee', 'depositLimit', 'gasUsed', 'locked')))
    check(proof['gasFee'] == wanted//1000 and proof['depositLimit'] == CAP and 0 < proof['gasUsed'] <= wanted)
    emitted = proof['events']
    cost = storage_events({'Events': emitted})
    check(cost and 0 < int(cost['locked']) == proof['locked'] <= CAP and not int(cost['unlocked']))
    check([x for x in emitted if x.get('@type') != '/tm.StorageDepositEvent'] ==
          events(e, proof['pool'], proof['vault']))
    check(all(x.get('pkg_path') == REALM for x in emitted if x.get('@type') == '/tm.StorageDepositEvent'))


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
