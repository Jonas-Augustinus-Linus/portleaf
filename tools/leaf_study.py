#!/usr/bin/env python3
"""Build the read-only comparison from matched local receipts.

The evidence contains no private keys. Verification checks consistency of
the supplied calls, balances, events and results, not independent consensus.
"""
import argparse
import base64
import csv
import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from forum_meter import _envelope, _field, _fields
from hub.chain import address, storage_events
from leaf_audit import CAP, FAUCET, GNOT, LEAF, REALM, call_args, check, expected_events
from tools.compare_leaf import ROOT, START, gas_limit, orders, price, variant


# Amounts in millionths. Only these measured combinations are shown. Do not
# interpolate gas or fees for an order sequence that did not execute.
MATRIX = {
    'mixed': [(k,0) for k in (0,1000,2000,5000,10000,15000,20000,25000,50000,100000)]
             + [(10000,10),(25000,10),(25000,20)],
    'ten': [(k,0) for k in (0,2000,5000,10000,20000,25000,50000,100000)]
           + [(10000,10),(25000,10)],
    'one': [(k,0) for k in (0,1000,2000,5000,10000)] + [(10000,10),(10000,20)],
    'dust': [(0,0),(10000,0),(10000,10)],
}


def measure(root,jobs):
    """Create new loopback chains in separate processes. Never reuse a ledger."""
    root.mkdir()
    tasks = []
    for mode in ('trials','sized'):
        (root/mode).mkdir()
        for profile,values in MATRIX.items():
            for target,limit in values:
                folder = root/mode/f'{profile}-{target}-{limit}'
                args = [sys.executable,'-Bu',str(ROOT/'tools/compare_leaf.py'),str(folder),
                        '--profile',profile,'--target',str(target),'--limit',str(limit)]
                if mode=='sized':
                    args.append('--sized')
                tasks.append(args)
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        for _ in pool.map(subprocess.check_call,tasks):
            pass


def verify(path):
    """Recompute every trade, fee, pending share and native burn from zero."""
    info = json.loads((path/'summary.json').read_bytes())
    profile, target, limit = info['profile'], info['target'], info['limit']
    sized = info.get('sized',False)
    check(type(sized) is bool and info['chain']=='dev')
    check(info['source']==hashlib.sha256(variant(target,limit)['leaf.gno'].encode()).hexdigest())
    check(all(address(info[k]) for k in ('pool','vault','issuer')))
    with (path/'transactions.csv').open() as f:
        rows = [{k:(v if k in ('tx','asset') else int(v)) for k,v in row.items()} for row in csv.DictReader(f)]
    blocks = [json.loads(line) for line in (path/'blocks.jsonl').read_bytes().splitlines()]
    expected = orders(profile)
    check(len(blocks)==len(rows)==len(expected)==info['count'])
    state = START
    balances = [[FAUCET,0] for _ in range(4)]
    owners = {}
    tip = 0
    hashes = set()
    for i,(order,r,p) in enumerate(zip(expected,rows,blocks,strict=True),1):
        w, asset, amount = order
        q = price(state,asset,amount,target,limit)
        check(r['i']==i and r['wallet']==w and all(r[k]==v for k,v in q.items()))
        e = p['entry']
        check(e['id']==i and address(e['owner']) and e['height']>tip and e['time']>0)
        check(owners.setdefault(w,e['owner'])==e['owner'])
        tip = e['height']
        check(all(e[k]==q[k] for k in q if k not in ('spent','pending','age')))
        wanted = gas_limit(sized,q['budget']>0)
        raw = base64.b64decode(p['raw'],validate=True)
        txhash = hashlib.sha256(raw).hexdigest()
        check(r['tx']==p['hash']==txhash and txhash not in hashes)
        hashes.add(txhash)
        fields = _fields(raw)
        sent,name,args = call_args(e)
        msg = _field(1,e['owner']) + _field(2,sent) + _field(3,str(CAP)+'ugnot')
        msg += _field(4,REALM) + _field(5,name) + b''.join(_field(6,a) for a in args)
        check(set(fields)=={1,2,3} and fields[1]==_envelope('/vm.m_call',msg))
        check(_fields(fields[2])=={1:wanted,2:(str(wanted//1000)+'ugnot').encode()})
        check(p['gasFee']==r['network']==wanted//1000 and 0<p['gas']==r['gas']<=wanted)
        events = p['events']
        cost = storage_events({'Events':events})
        check(cost and int(cost['locked'])==r['deposit']==p['locked']<=CAP and not int(cost['unlocked']))
        transfers = [v for v in events if v['@type']!='/tm.StorageDepositEvent']
        check(all(x['pkg_path']==REALM for x in events if x['@type']=='/tm.StorageDepositEvent'))
        moves = expected_events(e,info['pool'],info['vault'])
        if not q['budget']:
            moves = moves[:4]+[{'@type':'/tm.Event','type':'LeafQueued','pkg_path':REALM,
                'attrs':[{'key':'pending','value':str(q['pending'])},{'key':'target','value':str(target)}]}]
        check(transfers==moves)
        check(p['vault']==r['vault']==q['fees']-q['spent'])
        check(p['supply']==r['supply']==LEAF-q['burned'])
        balances[w][0] += (-amount if asset=='GNOT' else q['output'])-r['network']-r['deposit']
        balances[w][1] += q['output'] if asset=='GNOT' else -amount
        check(min(balances[w])>=0 and sum(v[1] for v in balances)+q['y']==p['supply'])
        state = q
    check(len(set(owners.values()))==len(owners)==4)
    for k in ('fee','budget','burn','network','deposit','gas'):
        check(info[k]==sum(row[k] for row in rows))
    check(info['gasMax']==max(row['gas'] for row in rows))
    check(info['pending']==state['pending'] and info['burnCount']==sum(row['budget']>0 for row in rows))
    check(info['budget']+info['pending']==info['fee']//5)
    check(state['x']+rows[-1]['vault']+sum(v[0] for v in balances)+info['network']+info['deposit']==GNOT+4*FAUCET)
    return info,rows


def compact(info,rows):
    # A negative point records a settlement in that transaction. A positive
    # point is the accumulated budget after a swap that did not settle.
    result = {k:info[k] for k in ('target','limit','fee','burnCount','budget','burn',
                                  'gas','network','deposit','pending')}
    result['wait'] = max(r['age'] for r in rows)
    if result['target']:
        result['path'] = [r['pending'] or -r['budget'] for r in rows]
        result['burns'] = [r['burn'] for r in rows if r['burn']]
    return result


def study(root):
    by_profile = {}
    seen = set()
    entries = {}
    audits = []
    for mode in ('trials','sized'):
        paths = sorted((root/mode).glob('*/summary.json'))
        for path in paths:
            info,rows = verify(path.parent)
            check(bool(info.get('sized'))==(mode=='sized'))
            for row in rows:
                check(row['tx'] not in seen)
                seen.add(row['tx'])
            profile = info['profile']
            key = (profile,info['target'],info['limit'])
            data = compact(info,rows)
            audits.append(dict(mode=mode,**info,wait=data['wait']))
            if mode=='trials':
                check(key not in entries)
                entries[key] = data
                by_profile.setdefault(profile,[]).append(data)
            else:
                original = entries[key]
                check('sized' not in original and all(v==original[k] for k,v in data.items() if k not in ('gas','network')))
                original['sized'] = data['network']
    check(set(entries)=={(p,t,n) for p,limits in MATRIX.items() for t,n in limits})
    check(all('sized' in v for v in entries.values()))
    for name,items in by_profile.items():
        items.sort(key=lambda row:(row['target'],row['limit']))
        check(items[0]['target']==0 and len(items)>1)
    return dict(version=1,chain='dev',profiles=by_profile), audits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='folder containing trials/ and sized/ or new folder with --run')
    parser.add_argument('output',type=Path,help='comparison JSON for the static dashboard')
    parser.add_argument('--run',action='store_true',help='first replay all 66 runs on new local chains')
    parser.add_argument('--jobs',type=int,choices=range(1,9),default=1,help='chains in parallel with --run')
    opts = parser.parse_args()
    os.umask(0o077)
    if opts.run:
        measure(opts.source.resolve(),opts.jobs)
    data,audits = study(opts.source)
    check(set(data['profiles'])=={'mixed','one','ten','dust'})
    opts.output.write_text(json.dumps(data,separators=(',',':'))+'\n')
    print('Verified',len(audits),'dev runs and',sum(x['count'] for x in audits),'signed swaps')


if __name__=='__main__':
    main()
