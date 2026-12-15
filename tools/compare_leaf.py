#!/usr/bin/env python3
"""Measure LEAF settlement on fresh loopback Gno chains, never on a supplied RPC.

All amounts are integer millionths. Target 0 uses the exact serving realm.
Other targets compile the test-only variant in tools/leaf_batch. An optional
trade limit settles the accrued amount in the next eligible swap, without a
timer, separate signer or extra transaction. A partial tail stays in the vault.
"""
import argparse
import base64
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from forum_meter import _fields
from hub.chain import storage_events
from journal_node import JournalNode
from leaf_audit import (CAP, FAUCET, GAS, GNOT, LEAF, MAX, REALM, call_args, check,
                        expected_events, out)
from leaf_node import LeafPool
from realm_source import provision_source

FIXTURE = ROOT / 'tools/leaf_batch'
START = dict(x=GNOT, y=LEAF, fees=0, spent=0, burned=0, age=0)


def gas_limit(sized, settling):
    # Compare identical per-path caps in a separate experiment. The normal
    # dashboard and the fixed-fee comparison both keep their existing limit.
    if not sized:
        return GAS
    return 10_000_000 if settling else 9_000_000


def orders(profile):
    if profile == 'mixed':
        with (FIXTURE / 'orders.csv').open() as f:
            return [(int(row['wallet']), row['asset'], int(row['amount_micro'])) for row in csv.DictReader(f)]
    amount = {'ten': 10_000_000, 'one': 1_000_000, 'dust': 10_000}[profile]
    return [(i % 4, 'GNOT', amount) for i in range(100)]


def price(prev, asset, amount, target, limit=0):
    """Independent integer reference. No settlement of unused end balances."""
    check(type(amount) is int and asset in MAX and 0 < amount <= MAX[asset])
    check(type(target) is int and 0 <= target <= 1_000_000 and
          type(limit) is int and 0 <= limit <= 1000 and (target or not limit))
    x, y = prev['x'], prev['y']
    if asset == 'GNOT':
        fee = amount // 2000
        net = amount - fee
        result = out(net, x, y)
        x, y = x+net, y-result
    else:
        gross = out(amount, y, x)
        fee = gross // 2000
        result = gross-fee
        x, y = x-gross, y+amount
    check(fee >= 5 and result > 0 and 0 < x <= LEAF and 0 < y <= LEAF)
    fees = prev['fees'] + fee
    age = prev['age'] + 1
    total = fees//5 - prev['spent']
    check(total > 0)
    budget = total if total >= target or (limit and age >= limit) else 0
    burn = out(budget, x, y) if budget else 0
    check((not budget or burn > 0) and y > burn and x+budget <= LEAF)
    check((x+budget)*(y-burn) >= prev['x']*prev['y'])
    return dict(asset=asset, amount=amount, output=result, fee=fee, budget=budget, burn=burn,
                x=x+budget, y=y-burn, fees=fees, spent=prev['spent']+budget,
                burned=prev['burned']+burn, pending=total-budget, age=0 if budget else age)


def variant(target, limit):
    folder = FIXTURE if target else ROOT/'leaf'
    files = {name:(folder/name).read_text() for name in ('leaf.gno','gnomod.toml')}
    if target:
        for key, val in [('target',target), ('maxSwaps',limit)]:
            text, n = re.subn(r'(?m)^(\s*'+key+r'\s+int64 = )\d+$',
                              lambda m:m[1]+str(val), files['leaf.gno'])
            check(n == 1)
            files['leaf.gno'] = text
    return files


class Trial(LeafPool):
    """Use the same seed, direct signed calls and state decoder for all arms."""

    def __init__(self, node, source):
        self.node = node
        check(node.ledger is None and re.fullmatch(r'127\.0\.0\.1:\d+',node.rpc))
        check(node._rpc('/status')['node_info']['network'] == 'dev')
        provision_source(node, 'leaf', source, True)
        check(not self._bank(None)['supply'])
        self._call(dict(asset='seed', amount=GNOT, owner=node.treasury))
        self.proof(0)

    def submit(self, q, ident, who, gas):
        sent, method, args = call_args(dict(q, id=ident))
        params = ['-send', sent, '-max-deposit', str(CAP)+'ugnot', '-pkgpath', REALM, '-func', method]
        for arg in args:
            params.extend(['-args', arg])
        return self.node._tx(who, 'call', params, gas=gas)

    def record(self, tx, who, ident, q, target, wanted=GAS):
        e = self._entry(ident)
        height = str(tx['height'])
        check(e['height'] == tx['height'] and e['owner'] == who)
        check(all(e[k] == q[k] for k in q if k not in ('age','spent','pending')))
        block = self.node._rpc('/block?height='+height)['block']
        check(block['header']['chain_id'] == 'dev' and str(block['header']['height']) == height)
        [raw] = block['data']['txs']
        data = base64.b64decode(raw, validate=True)
        digest = hashlib.sha256(data).digest()
        check(_fields(_fields(data)[2]) == {1:wanted, 2:(str(wanted//1000)+'ugnot').encode()})
        check(digest == base64.b64decode(tx['hash'],validate=True))
        res = self.node._rpc('/block_results?height='+height)
        [run] = res['results']['deliver_tx']
        base = run['ResponseBase']
        check(str(res['height']) == height and not base['Error'] and int(run['GasWanted']) == wanted)
        gas = int(run['GasUsed'])
        cost = storage_events(base)
        check(cost and 0 < gas <= wanted and int(cost['unlocked']) == 0)
        locked = int(cost['locked'])
        check(0 <= locked <= CAP)
        s = self._bank(who)
        check(s['count'] == ident and s['x'] == s['bankGnot'] == q['x'] and s['y'] == s['bankLeaf'] == q['y'])
        check(s['vaultGnot'] == q['fees']-q['spent'] and s['vaultLeaf'] == 0 and s['fees'] == q['fees'])
        check(s['supply'] == LEAF-q['burned'] and s['burned'] == q['burned'])
        check(q['spent']+q['pending'] == s['fees']//5)
        transfers = [r for r in base['Events'] if r['@type'] != '/tm.StorageDepositEvent']
        expected = expected_events(e,s['pool'],s['vault'])
        if not q['budget']:
            expected = expected[:4]+[{'@type':'/tm.Event','type':'LeafQueued','pkg_path':REALM,
                'attrs':[{'key':'pending','value':str(q['pending'])},{'key':'target','value':str(target)}]}]
        check(transfers == expected)
        evidence = dict(entry=e, raw=raw, hash=digest.hex(), events=base['Events'], gas=gas,
                        gasFee=wanted//1000, locked=locked, supply=s['supply'], vault=s['vaultGnot'])
        return s, evidence


def run(folder, profile, target, limit=0, length=None, *, sized=False):
    book = orders(profile)[:length]
    check(bool(book))
    price(START,*book[0][1:],target,limit)
    files = variant(target,limit)
    rows = []
    prev = START
    node = JournalNode(compact=False)
    try:
        pool = Trial(node,files)
        users = [pool.open_account() for _ in range(4)]
        balances = [[FAUCET,0] for _ in users]
        with (folder/'blocks.jsonl').open('x') as evidence:
            for i,(wallet,asset,amount) in enumerate(book,1):
                who = users[wallet]
                q = price(prev,asset,amount,target,limit)
                buy = asset == 'GNOT'
                gb,lb = balances[wallet]
                wanted = gas_limit(sized, q['budget'] > 0)
                check(gb >= wanted//1000+CAP+(amount if buy else 0) and lb >= (0 if buy else amount))
                tx = pool.submit(q, i, who, wanted)
                s, proof = pool.record(tx, who, i, q, target, wanted)
                charged = proof['gasFee'] + proof['locked']
                balances[wallet] = [gb-charged+(-amount if buy else q['output']),lb+(q['output'] if buy else -amount)]
                check(balances[wallet] == [s['gnot'],s['leaf']])
                check(sum(b[1] for b in balances)+s['y'] == s['supply'])
                evidence.write(json.dumps(proof,separators=(',',':'))+'\n')
                rows.append(dict(i=i, wallet=wallet, **q, gas=proof['gas'], network=proof['gasFee'],
                                 deposit=proof['locked'], supply=s['supply'], vault=s['vaultGnot'], tx=proof['hash']))
                prev = q
                if i == 1 or i % 25 == 0:
                    evidence.flush()
                    print(profile,target,limit,i,q['pending'],q['budget'],proof['gas'],proof['locked'],flush=True)
        for i,who in enumerate(users):
            s = pool._bank(who)
            check([s['gnot'],s['leaf']] == balances[i])
        check(sum(b[0] for b in balances)+s['x']+s['vaultGnot']+sum(r['network']+r['deposit'] for r in rows)
              == GNOT + FAUCET*len(users))
        summary = dict(profile=profile, target=target, limit=limit, count=len(rows), chain='dev',
                       source=hashlib.sha256(files['leaf.gno'].encode()).hexdigest(),
                       pool=s['pool'], vault=s['vault'], issuer=s['issuer'],
                       burnCount=sum(r['budget']>0 for r in rows),
                       **{k:sum(r[k] for r in rows) for k in ['fee','budget','burn','gas','network','deposit']},
                       pending=prev['pending'], gasMax=max(r['gas'] for r in rows))
        check(summary['fee']//5==summary['budget']+summary['pending'])
        if sized:
            summary['sized'] = True
        with (folder/'transactions.csv').open('x',newline='') as f:
            writer = csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
            writer.writeheader()
            writer.writerows(rows)
        (folder/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
        print('PASS',json.dumps(summary),flush=True)
    finally:
        node.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path,help='a new directory for public dev observations')
    parser.add_argument('--profile',choices=['mixed','ten','one','dust'],default='mixed')
    parser.add_argument('--target',type=int,default=10_000,help='micro TEST GNOT, or 0 for immediate')
    parser.add_argument('--limit',type=int,default=0,help='optional maximum trades since last burn')
    parser.add_argument('--sized',action='store_true',help='compare 9M gas on accrual and 10M on settlement')
    parser.add_argument('--length',type=int,choices=range(1,131),metavar='N')
    args = parser.parse_args()
    os.umask(0o077)
    args.output.mkdir()
    run(args.output,args.profile,args.target,args.limit,args.length,sized=args.sized)
