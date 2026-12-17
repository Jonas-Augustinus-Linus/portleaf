#!/usr/bin/env python3
"""Exercise LEAF on throwaway loopback dev nodes. Never accepts a remote RPC."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from journal_node import JournalNode
from leaf_audit import CAP, GAS, GNOT, LEAF, REALM, audit, quote
from ledger_admin import add_leaf, fresh, restore, verify_live
from port import Problem
from tools.check_journal import boot
from tools.check_storage import check, request


def client():
    jar = http.cookiejar.CookieJar()
    return jar, urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(jar))


def payload(state, asset, amount):
    output = quote(state, asset, amount)['output']
    return dict(address=state['address'], expected=state['count'], asset=asset, amount=amount, minimum=output)


def invalid_calls():
    node = JournalNode(leaf=True)
    try:
        pool = node.leaf
        who = pool.open_account()
        prev = pool.state(who)
        check(not node.ledger and node.rpc.startswith('127.0.0.1:') and prev['chain']=='dev', 'wrong node')
        trade = payload(prev, 'GNOT', 10000000)
        for owner, method, paid, args in [
                (node.treasury, 'Seed', str(GNOT)+'ugnot', []),
                (who, 'Swap', '10000000ugnot', ['GNOT', 10000000, trade['minimum'], 1]),
                (who, 'Swap', '10000000ugnot', ['GNOT', 10000000, trade['minimum']+1, 0]),
                (who, 'Swap', '10000000ugnot', ['GNOT', 10000000, 0, 0]),
                (who, 'Swap', '9000000ugnot', ['GNOT', 10000000, trade['minimum'], 0]),
                (who, 'Swap', '10000000ugnot', ['LEAF', 10000000, trade['minimum'], 0]),
                (who, 'Swap', '9999ugnot', ['GNOT', 9999, 1, 0])]:
            params = ['-send', paid, '-max-deposit', str(CAP)+'ugnot', '-pkgpath', REALM, '-func', method]
            for arg in args:
                params.extend(['-args', str(arg)])
            try:
                node._tx(owner, 'call', params, gas=GAS)
            except Problem as e:
                check(str(e) == 'transaction', 'unexpected transaction result')
            else:
                raise RuntimeError('invalid transaction accepted')
            check(pool.state(who) == prev, 'failed operation changed bank or supply')
        check(pool.swap(who, trade)['proof']['entry']['burn'] == 99501, 'recovery after invalid calls')
        print('PASS dev realm rejected reseed, stale slot, wrong output, payment, denom and dust', flush=True)
    finally:
        node.close()


def exercise(root, boundary):
    secret = (secrets.token_hex(32)+'\n').encode()
    (root/'credential').mkdir(mode=0o700)
    (root/'credential/ledger-key').write_bytes(secret)
    fresh(root, 'journal', secret, pool_fixture='v1')
    jar, a = client()
    _, b = client()

    def call(path='state', data=None, browser=a):
        # Gateway rejects these before forwarding them. Never retry ambiguous writes.
        for attempt in range(12):
            try:
                return request(url, '/journal/leaf/'+path, data, client=browser)
            except urllib.error.HTTPError as err:
                if err.code != 429 or attempt == 11:
                    raise
                with err:
                    time.sleep(int(err.headers['Retry-After']))

    def submit(body, browser=a):
        try:
            return call('swap', body, browser)
        except urllib.error.HTTPError as error:
            with error:
                check(error.code in (401, 409), 'unexpected API rejection')
                return json.load(error)['error']

    with boot(root) as (url, proc):
        initial = call()
        check(not jar and not initial['address'] and initial['supply'] == LEAF, 'read created a wallet')
        seed = call('receipt/0')
        audit(seed)
        start = call('start', {})
        check(start == call('start', {}) and start['gnot'] == 10**9, 'faucet replay')
        check(not request(url, '/journal/state/0', client=a)['active'], 'shared journal wallet')
        body = payload(start, 'GNOT', 10**7)
        check(submit(body, b) == 'wallet', 'missing session')
        other = call('start', {}, b)
        check(other['address'] != start['address'] and submit(body, b) == 'wallet', 'wallet isolation')
        check(submit(dict(body, expected=False)) == 'stale', 'boolean accepted')
        check(submit(dict(body, minimum=body['minimum']-1)) == 'quote', 'weakened quote')
        check(submit(dict(body, asset='LEAF', address=other['address']), b) == 'balance', 'unfunded sell')
        with ThreadPoolExecutor(2) as ex:
            results = list(ex.map(submit, [body, body]))
        check(results.count('stale') == 1 and submit(body) == 'stale', 'replay executed')
        buy = next(r for r in results if isinstance(r, dict))
        state = buy['state']
        receipts = [seed, buy['proof']]
        check(state['burned'] == 99501 and state['leaf'] == 995509473, 'buy')
        for i in range(1, 34 if boundary else 4):
            sell = bool(i % 2)
            result = submit(payload(state, 'LEAF' if sell else 'GNOT', 100000000 if sell else 12345678))
            state, proof = result['state'], result['proof']
            audit(proof)
            receipts.append(proof)
            check(state['bankLeaf']+state['leaf']+state['burned']==LEAF, 'supply')
            check(state['vaultGnot']+state['spent']==state['fees'], 'fee split')
            check(state['x']*state['y'] >= proof['before']['x']*proof['before']['y'], 'product')
        check(call(browser=b)['leaf'] == 0 and not call(browser=None)['address'], 'wallet leak')
        for last in range(state['count'], -1, -8):
            rows = call('history/'+str(last))['entries']
            check(rows == [p['entry'] for p in receipts[max(0,last-7):last+1][::-1]], 'history page')
        print('PASS', state['count'], 'atomic swaps, no duplicate signing, two wallets, all pages', flush=True)
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait(15)
    cookie, = jar
    check(cookie.name=='leafpool' and cookie.value.encode() not in (root/'live/ledger.sqlite').read_bytes(),
          'unexpected cookie persistence')
    with boot(root) as (url, _):
        check(call()==state, 'state lost on crash')
        for i, proof in enumerate(receipts):
            check(call('receipt/'+str(i))==proof, 'proof lost on crash')
        print('PASS test wallet, pool, fee vault, burn and all receipts after hard stop', flush=True)
    before = verify_live(root/'live', 'journal', secret)
    check(add_leaf(root, secret) == before, 'upgrade issued new coins')
    name = sorted(p.name for p in (root/'snapshots').iterdir() if p.is_dir())[-1]
    (root/'live').rename(root/'previous')
    check(restore(root, 'journal', secret, name) == before, 'backup data changed')
    with boot(root) as (url, _):
        check(call() == state and call('receipt/0') == seed, 'cold recovery')
        more = submit(payload(state, 'LEAF', 10000000))
        check(more['state']['count'] == state['count']+1, 'write after recovery')
        print('PASS full replay, repeat upgrade, cold restore and next sale', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', action='store_true', help='Also run the original v1 UI regression suite')
    parser.add_argument('--boundary', action='store_true', help='Cross the 32-receipt storage boundary')
    args = parser.parse_args()
    os.umask(0o077)
    for key in ('STATE_DIRECTORY', 'CREDENTIALS_DIRECTORY', 'PORT_ORIGIN'):
        os.environ.pop(key, None)
    invalid_calls()
    if args.browser:
        with tempfile.TemporaryDirectory(prefix='portleaf-legacy-') as folder:
            root = Path(folder)
            secret = (secrets.token_hex(32)+'\n').encode()
            (root/'credential').mkdir(mode=0o700)
            (root/'credential/ledger-key').write_bytes(secret)
            fresh(root, 'journal', secret, pool_fixture='v1')
            with boot(root) as (url, _):
                subprocess.run(['node', 'tests/legacy-leaf.cjs'], check=True,
                               env=dict(os.environ, LEGACY_PREVIEW=url))
    with tempfile.TemporaryDirectory(prefix='portleaf-leaf-') as folder:
        exercise(Path(folder), args.boundary)
