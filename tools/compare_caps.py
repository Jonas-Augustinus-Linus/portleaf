#!/usr/bin/env python3
"""Compare LEAF units with real dev transactions. No user ledger, RPC, or wallet arguments."""
import argparse
from contextlib import closing, ExitStack, contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from journal_node import JournalNode
from port import Problem
import rewards_audit
import rewards_node
import rewards_rules as rules
from tools.check_rewards import order, review
from tools.check_storage import check


@contextmanager
def model(units, accelerated=False):
    """Compile constants into a disposable package. Neither mode is accessible from HTTP."""
    check(units in (1, 21, 100) and (not accelerated or units == 1), 'unrecognized experiment')
    files = rewards_node.sources()
    seed = rules.SEED*units
    width = 19_800 if accelerated else rules.WIDTH
    cap = seed+9900 if accelerated else rules.CEILING*units
    tip = rules.THANKS*units
    replacements = {'units': units}
    if accelerated:
        replacements.update(phaseWidth=width, maxIssued=cap)
    body = files['curve.gno']
    for name, value in replacements.items():
        body, count = re.subn(r'(?m)^(\s*'+name+r'\s+int64 = ).+$', lambda m: m[1]+str(value), body)
        check(count == 1, 'expected exactly one '+name)
    files['curve.gno'] = body
    limits = dict(rules.MAX, LEAF=rules.MAX['LEAF']*units)
    common = dict(SEED=seed, CEILING=cap, THANKS=tip)
    with ExitStack() as stack:
        stack.enter_context(patch.multiple(rules, **common, WIDTH=width, MAX=limits, UNITS=units,
                                           MAX_RESERVE=rules.MAX_RESERVE*units,
                                           INITIAL=dict(rules.INITIAL, y=seed)))
        stack.enter_context(patch.multiple(rewards_node, **common, MAX=limits, WIDTH=width))
        stack.enter_context(patch.object(rewards_node, 'sources', return_value=files))
        stack.enter_context(patch.multiple(rewards_audit, **common))
        yield


def summary(proof):
    e = proof['entry']
    fields = ('id', 'mode', 'asset', 'amount', 'output', 'fee', 'liquidity', 'budget', 'burn',
              'credit', 'reward', 'credits', 'burned', 'x', 'y')
    return dict({key: e[key] for key in fields}, issued=rules.issued(e['credits']),
                era=e['credits']//rules.WIDTH, gas=proof['gasUsed'], deposit=proof['locked'], tx=proof['hash'])


def compare(k, accelerated=False, include_proofs=False):
    with model(k, accelerated), closing(JournalNode(rewards=True)) as node:
        pool = node.rewards
        user = node.open_account()
        owners = {node.treasury, user}
        start = pool.state(user)
        check(start['y'] == rules.SEED and start['x'] == 10**10, 'starting pool')
        rows = []
        receipts = [pool.proof(0)]

        def record(result):
            p = result['proof']
            rewards_audit.audit(p)
            receipts.append(p)
            rows.append(summary(p))

        def swap(amount, mode='swap', asset='GNOT'):
            s = dict(pool.state(user), actor=0)
            req = order(s, mode, asset, amount)
            if mode == 'quick':
                req['after'] -= 1
            record(pool.swap(user, req))

        if accelerated:
            # Reduce both the remaining budget and the fee interval by the
            # same factor. The funded pool and initial mint rate stay intact.
            swap(19_800_000)
            swap(39_600_000)
            for _ in range(7):
                swap(100_000_000)
            check(rows[0]['reward'] == 2475 and rows[1]['reward'] == 3712, 'boundary split')
            check(rows[-2]['issued'] == rules.CEILING and rows[-1]['reward'] == 0 and rows[-1]['burn'] > 0,
                  'cap reopened')
        else:
            for mode in ('swap', 'limit', 'quick'):
                swap(10_000_000, mode)
            check([r['reward'] for r in rows] == [1250*k]*3, 'premium changed grant')
            author = node.open_account()
            owners.add(author)
            raw = 'A small dev thank-you'.encode()
            message = dict(board='general', topic=0, title='Leaf', text=raw.decode(),
                           digest=hashlib.sha256(raw).hexdigest(), nonce=node.state(author)['nonce'],
                           estimate=node.estimate('general', 0, 4, len(raw)))
            node.post(author, message)
            s = dict(pool.state(user), actor=0)
            payload = dict(review(s), gasFee=rules.gas(len(raw))//1000, id=1, post=1,
                           amount=rules.THANKS, recipient=author, digest=message['digest'])
            record(pool.thank(user, payload))
            check(pool.state(author)['leaf'] == rules.THANKS, 'author payment')
            swap(10_000_000*k, asset='LEAF')
            swap(100_000_000)
            swap(1_000_000)
            swap(10_000)
            check(rows[-3]['burn'] and rows[-2]['reward'] == 125*k, 'burn or small order')
        evidence = pool.evidence(owners)
        final = evidence['state']
        result = dict(accelerated=accelerated, units=k, cap=rules.CEILING, initial=rules.SEED,
                      initialGnot=rules.SEED_GNOT, interval=rules.WIDTH, thanks=rules.THANKS,
                      issued=final['issued'], burned=final['burned'], supply=final['supply'],
                      receipts=evidence['receipts'], rows=rows)
        if include_proofs:
            result['proofs'] = receipts
        return result


def verify(results):
    """Rebuild accounting and check all exported call bytes and event sequences offline."""
    check(len(results) == 4, 'expected three cap trials and one acceleration fixture')
    seen = set()
    for result, (units, accelerated) in zip(results, ((1, False), (21, False), (100, False), (1, True))):
        with model(units, accelerated):
            numeric = ('units', 'initial', 'initialGnot', 'cap', 'interval', 'thanks', 'issued', 'burned', 'supply')
            check(all(type(result[k]) is int for k in numeric), 'non-integer totals')
            check(result['units'] == units and result['accelerated'] is accelerated, 'trial mismatch')
            check((result['initial'], result['initialGnot'], result['cap'], result['interval'], result['thanks']) ==
                  (rules.SEED, rules.SEED_GNOT, rules.CEILING, rules.WIDTH, rules.THANKS), 'parameters')
            check(len(result['proofs']) == 1+len(result['rows']) == (10 if accelerated else 9), 'proof count')
            digest = hashlib.sha256()
            first = result['proofs'][0]
            if accelerated:
                sequence = [('swap', 'GNOT', a) for a in [19_800_000, 39_600_000]+[100_000_000]*7]
            else:
                sequence = [(mode, 'GNOT', 10_000_000) for mode in ('swap', 'limit', 'quick')]
                sequence += [('thanks', 'LEAF', rules.THANKS), ('swap', 'LEAF', 10_000_000*units)]
                sequence += [('swap', 'GNOT', a) for a in (100_000_000, 1_000_000, 10_000)]
            prev = None
            for i, proof in enumerate(result['proofs']):
                rewards_audit.audit(proof)
                check(proof['hash'] not in seen, 'repeated transaction')
                seen.add(proof['hash'])
                check(all(first[k] == proof[k] for k in ('pool', 'vault', 'issuer')), 'mixed ledgers')
                e = proof['entry']
                check(e['id'] == i, 'index mismatch')
                rules.check_entry(e, prev, first['issuer'])
                if prev:
                    check(proof['before'] == {k: prev[k] for k in ('id', 'height', *rules.RESERVES)}, 'continuity')
                    check(e['x']*e['y'] >= prev['x']*prev['y'], 'pool product fell')
                    check((e['mode'], e['asset'], e['amount']) == sequence[i-1], 'unexpected order')
                    check(e['owner'] == result['proofs'][1]['entry']['owner'], 'mixed trading accounts')
                    expected = summary(proof)
                    row = result['rows'][i-1]
                    check(row == expected and all(type(row[k]) is type(v) for k, v in expected.items()),
                          'summary changed')
                prev = e
                digest.update(json.dumps(proof, sort_keys=True).encode())
            check(result['receipts'] == digest.hexdigest(), 'proof digest')
            check(result['burned'] == prev['burned'] and result['issued'] == rules.issued(prev['credits'])
                  and result['supply'] == result['issued'] - result['burned'], 'ending supply')
    print('PASS 37 offline receipt replays, fee transfers, pool continuity and supply', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, help='Write integer observations in millionths to a new JSON file')
    parser.add_argument('--proofs', action='store_true', help='Include the disposable dev transaction receipts')
    parser.add_argument('--verify', type=Path, help='Check a previous --proofs JSON bundle offline')
    args = parser.parse_args()
    if args.verify:
        if args.out or args.proofs or args.verify.stat().st_size > 2_000_000:
            parser.error('Expected one bounded evidence file')
        try:
            verify(json.loads(args.verify.read_bytes()))
        except (OSError, Problem, RuntimeError, TypeError, ValueError, IndexError, KeyError, AttributeError):
            parser.error('Incomplete or inconsistent comparison records')
        return
    os.umask(0o077)
    for key in ('STATE_DIRECTORY', 'CREDENTIALS_DIRECTORY', 'PORT_ORIGIN'):
        os.environ.pop(key, None)
    results = []
    for factor in (1, 21, 100):
        result = compare(factor, include_proofs=args.proofs)
        results.append(result)
        print('PASS cap', result['cap']//10**6, 'first reward', result['rows'][0]['reward'],
              'tip', result['thanks'], 'microLEAF', flush=True)
    results.append(compare(1, True, include_proofs=args.proofs))
    print('PASS shortened curve, boundary crossing, cap and buyback without reissuance', flush=True)
    if args.proofs:
        verify(results)
    if args.out:
        with args.out.open('x', encoding='utf-8') as out:
            json.dump(results, out, indent=2)
            out.write('\n')


if __name__ == '__main__':
    main()
