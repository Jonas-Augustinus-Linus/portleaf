"""How many distinct full-size files fit one disposable Drive wallet?

The 25M setting changes Begin, Append and Publish only. Both fill runs keep
the normal admission check, on-disk test realm and Faucet. The mixed set
uses the same transient local ledger as drive_lab for comparable trials.
"""
import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from durable import Ledger
from ledger_admin import fresh
from port import DEV_GAS, upload_budget
from tools.drive_lab import (BINARY, MAX_BYTES, Drive, auth, balance, drive_cases, reject_without_debit,
                             require, sample, sha)
from tools.drive_segments import ledger_bytes


class Series(Drive):
    def gas_limit(self, action, args):
        if getattr(self, 'tracking', False):
            require(action == 'call' and args[args.index('-func')+1] in ('Begin', 'Append', 'Publish'),
                    'unexpected measured call')
            return self.requested
        return super().gas_limit(action, args)


def mixed(out, gas):
    with closing(Series()) as n, (out / 'blocks.jsonl').open('x') as blocks, \
            (out / 'cases.jsonl').open('x') as cases:
        n.start(dict(blocks=blocks, cases=cases))
        n.requested = gas
        drive_cases(n, quick=False)
    events = [json.loads(line) for line in (out / 'blocks.jsonl').read_text().splitlines()]
    require(all(row['wanted'] == gas for row in events), 'unexpected gas setting')
    print('PASS mixed Drive cases', len(events), 'calls, max gas used', max(r['gas'] for r in events))


def run(root, out, gas):
    password = (secrets.token_hex(32) + '\n').encode()
    fresh(root, 'realm', password, examples=False)
    target = root / 'live'
    saved = []
    series = []
    with (out / 'blocks.jsonl').open('x') as blocks, (out / 'cases.jsonl').open('x') as cases:
        with closing(Series(ledger=Ledger(target, 'realm', password))) as n:
            n.start(dict(blocks=blocks, cases=cases))
            n.requested = gas
            owner = n.open_account()
            start = balance(n, owner)
            disk = ledger_bytes(target)
            t0 = time.monotonic()
            for i in range(1, 51):
                data = sample(MAX_BYTES, 'series-' + str(i))
                label = 'max-' + str(i)
                if balance(n, owner) < upload_budget(MAX_BYTES):
                    reject_without_debit(n, owner, lambda: n.store(owner, 'sample.bin', BINARY, data), 'balance')
                    require(n.ledger.db.execute('SELECT COUNT(*) FROM upload').fetchone() == (0,), 'draft opened')
                    break
                meta = n.measure(owner, label, data)
                saved.append(meta)
                series.append(dict(index=i, balance=balance(n, owner), disk=ledger_bytes(target)-disk,
                                   elapsedMs=round((time.monotonic()-t0)*1000)))
            else:
                raise RuntimeError('expected to exhaust synthetic funds')
            end, head = balance(n, owner), auth(n, owner)
            require(len(saved) > 20 and len({s['digest'] for s in saved}) == len(saved), 'missing files')
            n.proc.kill()
            n.proc.wait(15)
        with closing(Series(ledger=Ledger(target, 'realm', password))) as n:
            require(end == balance(n, owner) and head == auth(n, owner), 'wrong balance after restart')
            listing = []
            for k in range((len(saved)+19)//20):
                page = json.loads(n.render('mine/' + owner + '/' + str(k)))
                listing += page['files']
                require(page['more'] == ((k+1)*20 < len(saved)), 'page flag')
            require(listing == list(reversed(saved)), 'directory changed')
            t1 = time.monotonic()
            for i, meta in enumerate(saved, 1):
                reread, content = n.read_file(meta['id'], 1)
                require(reread == meta and content == sample(MAX_BYTES, 'series-' + str(i))
                        and sha(content) == meta['digest'], 'file lost')
            elapsed = round((time.monotonic()-t1)*1000)
            events = [json.loads(s) for s in (out / 'blocks.jsonl').read_text().splitlines()]
            require(all(e['wanted'] == gas for e in events) and
                    start-end == sum(e['fee']+e['locked'] for e in events), 'debit mismatch')
            check = dict(gas=gas, files=len(saved), bytes=len(saved)*MAX_BYTES, count=len(events),
                         maximumUsed=max(e['gas'] for e in events), balanceBefore=start, balanceAfter=end,
                         fees=sum(e['fee'] for e in events), deposit=sum(e['locked'] for e in events),
                         admission=upload_budget(MAX_BYTES), nextRejected=True, reread=len(saved),
                         rereadMs=elapsed, series=series)
            print('PASS', {k:v for k,v in check.items() if k != 'series'}, flush=True)
            (out / 'check.json').write_text(json.dumps(check, indent=2) + '\n')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--gas', type=int, choices=(DEV_GAS, 25_000_000), default=DEV_GAS)
    parser.add_argument('--mixed', action='store_true', help='use the varied Drive cases instead of filling a wallet')
    args = parser.parse_args()
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    if args.mixed:
        mixed(args.output, args.gas)
    else:
        with tempfile.TemporaryDirectory(prefix='drive-series-') as tmp:
            run(Path(tmp), args.output, args.gas)
