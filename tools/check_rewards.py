#!/usr/bin/env python3
"""Test the dev-only reward pool, one-shot order conditions, forum tips and recovery.

The default run creates a temporary v1 fixture to exercise an offline upgrade.
Use --fresh for a new v2-only chain. No remote RPC or existing state accepted.
"""
import argparse
from contextlib import ExitStack, closing
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import subprocess
import threading
import sys
import tempfile
import time
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gateway import make_gateway
from journal_server import make_server
from durable import Ledger, require
from journal_node import JournalNode
from ledger_admin import backup, encode, fresh, leaf_digest, restore, snapshot, verify_live
from rewards_audit import audit
from port import Problem
from rewards_rules import SEED, SEED_GNOT, THANKS, gas, quote
from tools.check_journal import boot
from tools.check_leaf import client, payload as legacy_payload
from tools.check_storage import check, crash, request


def add_rewards(root, key):
    """Offline only. The old pool stays in its original denomination, with read-only history."""
    from rewards_node import RewardPool
    backup(root, 'journal', key)
    ledger = Ledger(root/'live', 'journal', key)
    node = JournalNode(ledger=ledger, leaf=ledger.has_leaf)

    def archive():
        if not node.leaf:
            return None
        data = node.leaf.evidence(ledger.owners)
        # The treasury alone funds the new reserve, deployment and dev transaction costs.
        data['balances'][ledger.treasury][0] = None
        return data

    try:
        before = snapshot(node, 'journal', ledger.owners)
        original = archive()
        pool = RewardPool(node, install=not ledger.has_rewards)
        expected = leaf_digest(pool, ledger.owners)
        require(before == snapshot(node, 'journal', ledger.owners) and archive() == original,
                'original journal or v1 pool changed')
        legacy = leaf_digest(node.leaf, ledger.owners) if node.leaf else None
    finally:
        node.close()
    result = verify_live(root/'live', 'journal', key)
    require(result['digest'] == sha256(encode(before)).hexdigest()
            and result['rewardsDigest'] == expected and result.get('leafDigest') == legacy,
            'journal or LEAF balances changed across restart')
    backup(root, 'journal', key)
    return result


def browser_test():
    """Use a new pool and gateway so unrelated suites neither change prices nor share a quota."""
    with ExitStack() as stack:
        storage = stack.enter_context(tempfile.TemporaryDirectory(prefix='portleaf-reward-ui-'))
        journal = make_server(0)
        stack.callback(journal.node.close)
        stack.callback(journal.server_close)
        gateway = make_gateway(0, 1, storage, native_port=1, journal_port=journal.server_port)
        stack.callback(gateway.alerts.close)
        stack.callback(gateway.server_close)
        for server in (journal, gateway):
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            stack.callback(thread.join, 5)
            stack.callback(server.shutdown)
        origin = 'http://127.0.0.1:'+str(gateway.server_port)
        subprocess.run(['node', 'tests/leaf.cjs'], check=True, cwd=Path(__file__).resolve().parents[1],
                       env=dict(os.environ, REWARDS_PREVIEW=origin))


def review(s):
    return dict(actor=s['actor'], address=s['address'], expected=s['count'],
                gasFee=s['gasFee'], depositLimit=s['depositLimit'])


def order(s, mode='swap', asset='GNOT', amount=10_000_000):
    result = quote(s, mode, asset, amount)
    args = dict(review(s), mode=mode, asset=asset, amount=amount, output=result['output'],
                fee=result['fee'], reward=result['reward'], minimum=0, after=0, expires=0)
    if mode != 'swap':
        args.update(minimum=result['output'], after=s['swaps'], expires=int(time.time())+300)
    return args


def stable(state):
    return {k: v for k, v in state.items() if k != 'now'}


def contract_checks():
    """Direct calls on a new disposable dev chain also enforce the reviewed conditions."""
    with closing(JournalNode(rewards=True)) as node:
        pool = node.rewards
        buyer, writer = node.open_account(), node.open_account()
        initial = dict(pool.state(buyer), actor=0)
        check(not node.ledger and node.rpc.startswith('127.0.0.1:') and initial['chain'] == 'dev', 'fixture')

        def reject(entry):
            before = [stable(pool.state(w)) for w in (buyer, writer)]
            try:
                pool._call(entry)
            except Problem as error:
                check(str(error) == 'transaction', 'unexpected development error')
            else:
                raise AssertionError('invalid direct call was accepted')
            check([stable(pool.state(w)) for w in (buyer, writer)] == before, 'rejected call changed state')

        reject(dict(mode='seed', asset='GNOT', amount=SEED_GNOT, owner=node.treasury))
        first = order(initial)
        valid = dict(first, id=1, owner=buyer)
        for change in (dict(id=2), dict(output=first['output']-1), dict(reward=first['reward']+1),
                       dict(minimum=1), dict(mode='free'), dict(amount=9999)):
            reject(dict(valid, **change))
        waiting = dict(order(initial, 'quick'), id=1, owner=buyer)
        reject(waiting)
        reject(dict(waiting, mode='limit', expires=int(time.time())-1))
        reject(dict(waiting, mode='limit', minimum=waiting['output']+1))
        audit(pool.swap(buyer, first)['proof'])
        reject(valid)
        print('PASS Gno checks for seed, order conditions, price, reward, stale execution and fee mode', flush=True)

        raw = b'A journal test'
        post = dict(board='general', topic=0, title='Leaf', text=raw.decode(),
                    digest=sha256(raw).hexdigest(), nonce=node.state(writer)['nonce'],
                    estimate=node.estimate('general', 0, 4, len(raw)))
        node.post(writer, post)
        own = dict(post, nonce=node.state(buyer)['nonce'], estimate=node.estimate('general', 0, 4, len(raw)))
        node.post(buyer, own)
        tip = dict(mode='thanks', id=2, owner=buyer, asset='LEAF', amount=THANKS, post=1,
                   postBytes=len(raw), digest=post['digest'], recipient=writer)
        for change in (dict(post=2, recipient=buyer), dict(recipient=node.treasury),
                       dict(digest='0'*64), dict(postBytes=len(raw)-1), dict(amount=THANKS-1)):
            reject(dict(tip, **change))
        req = dict(review(dict(pool.state(buyer), actor=0)), gasFee=gas(len(raw))//1000,
                   id=1, post=1, digest=post['digest'], amount=THANKS, recipient=writer)
        audit(pool.thank(buyer, req)['proof'])
        reject(dict(tip, id=3))
        check(pool.state(writer)['leaf'] == THANKS and pool.state(writer)['earned'] == 0, 'author credit')
        print('PASS Gno checks for recipient, digest, body length, self-tip, fixed amount and duplicate', flush=True)


def exercise(root, legacy, boundary):
    secret = (secrets.token_hex(32)+'\n').encode()
    (root/'credential').mkdir(mode=0o700)
    (root/'credential/ledger-key').write_bytes(secret)
    fresh(root, 'journal', secret, pool_fixture='v1' if legacy else 'v2')
    jar, browser = client()
    _, stranger = client()

    def call(path, data=None, who=browser):
        # Only the gateway rejects requests with 429, before they reach the worker.
        for attempt in range(12):
            try:
                return request(url, '/journal/'+path, data, client=who)
            except urllib.error.HTTPError as err:
                with err:
                    if err.code in (401, 409):
                        return json.load(err)['error']
                    if err.code != 429 or attempt == 11:
                        raise
                    time.sleep(int(err.headers['Retry-After']))

    def pool(path='state/0', data=None, who=browser):
        return call('rewards/'+path, data, who)

    def create_post():
        a, b = call('start', {})['users']
        payment = dict(actor=0, address=a, nonce=call('state/0')['nonce'], to=b, amount='1000000')
        check(call('send', payment)['entry']['id'] == 1, 'journal source fixture')
        estimate = call('estimate/general/0/4/4096')
        text = 'x'*4096
        data = dict(actor=1, address=b, nonce=call('state/1')['nonce'], title='Test', text=text, topic=0,
                    digest=sha256(text.encode()).hexdigest(), board='general', estimate=estimate)
        post = call('post', data)
        check(post['sourceId'] == 1 and post['entry']['id'] == 2, 'compact and global ids')
        return post

    if legacy:
        with boot(root) as (url, _):
            post = create_post()
            wallet = call('leaf/start', {})
            old = call('leaf/swap', legacy_payload(wallet, 'GNOT', 10_000_000))
            check(pool() == 'rewards_upgrade', 'ordinary worker installed rewards')
        result = add_rewards(root, secret)
        check(result['leafSwaps'] == 1 and result['rewardsFills'] == 0, 'incorrect upgrade')
        print('PASS offline upgrade of a populated v1 ledger with two journal identities', flush=True)
    with boot(root) as (url, worker):
        read = pool(who=stranger)
        check(not read['address'] and read['supply'] == SEED and read['legacy'] == legacy, 'seed')
        if legacy:
            check(call('leaf/state') == dict(old['state'], archived=True), 'legacy balances changed')
            check(call('leaf/receipt/1') == old['proof'], 'legacy receipt changed')
            check(call('leaf/start', {}) == 'archived', 'v1 faucet open')
            check(call('leaf/swap', legacy_payload(old['state'], 'GNOT', 10**6)) == 'archived', 'v1 trading open')
            check(call('entry/2') == post, 'original post changed')
        else:
            check(call('leaf/state') == 'missing' and not jar, 'unexpected v1 issue or wallet')
            post = create_post()
        seed = pool('receipt/0')
        audit(seed)
        proofs = [seed]
        s = pool()
        first = order(s, amount=100_000_000)
        check(pool('swap', first, stranger) == 'wallet', 'wrong cookie')
        for patch, error in [
            (dict(actor=1), 'wallet'), (dict(amount=True), 'format'), (dict(expected=False), 'format'),
            (dict(fee=1), 'quote'), (dict(output=1), 'quote'), (dict(reward=0), 'quote'),
            (dict(depositLimit=1), 'quote'), (dict(after=2), 'condition'), (dict(memo=1), 'format')]:
            check(pool('swap', dict(first, **patch)) == error, 'rejection '+str(patch))
        check(stable(pool()) == stable(s), 'rejection moved funds')
        with ThreadPoolExecutor(2) as jobs:
            results = list(jobs.map(lambda _: pool('swap', first), range(2)))
        check(results.count('stale') == 1, 'concurrent re-sign')
        bought = next(v for v in results if isinstance(v, dict))
        proofs.append(bought['proof'])
        s = pool()
        check(s['earned'] == 12_500 and s['reinvested'] == 30_000 and s['spent'] == 10_000 and
              s['burned'] == 9_773 and s['supply'] == SEED+2_727, 'seed buy')
        quick = order(s, 'quick')
        limit = order(s, 'limit', 'LEAF', 1_000_000)
        for req in [quick, dict(limit, minimum=limit['output']+1), dict(limit, expires=int(time.time())-1),
                    dict(limit, expires=int(time.time())+700)]:
            check(pool('swap', req) == 'condition', 'guard')
        check(stable(pool()) == stable(s), 'unfilled automation charged fees')
        proofs.append(pool('swap', limit)['proof'])
        new = order(pool(), 'quick')
        check(new['output'] >= quick['minimum'], 'quick minimum')
        new.update({k: quick[k] for k in ('minimum', 'after', 'expires')})
        proofs.append(pool('swap', new)['proof'])
        s, author = pool(), pool('state/1')
        entry = post['entry']
        give = dict(review(s), gasFee=gas(entry['size'])//1000, id=2, post=1, digest=entry['digest'], recipient=entry['owner'], amount=THANKS)
        check(pool('thank', dict(give, recipient=s['address'])) == 'quote', 'recipient redirect')
        check(pool('thank', dict(give, id=1)) == 'topic', 'wrong global post')
        check(pool('thank', dict(give, actor=1, address=author['address'])) == 'duplicate', 'self-tip')
        tip = pool('thank', give)
        check(isinstance(tip, dict), 'maximum-size post thank rejected '+str(tip if type(tip) is str else ''))
        proofs.append(tip['proof'])
        check(pool('thank', dict(give, expected=pool()['count'])) == 'duplicate', 'duplicate tip')
        check(pool('state/1')['leaf'] == THANKS and pool('state/1')['earned'] == 0, 'tip minted')
        check(pool('posts/0/1,2')['posts'] == {'2': dict(count=1, mine=True, post=1, gasFee=give['gasFee'])}, 'tip index')
        check(pool('posts/1/2')['posts']['2']['mine'] is False, 'wrong tip identity')
        check(pool()['swaps'] == 3 and pool()['credits'] == s['credits'], 'tip farming')
        print('PASS reviewed amounts, stale quotes, simultaneous requests, both order modes and author checks', flush=True)
        for _ in range(32 if boundary else 8):
            result = pool('swap', order(pool(), amount=123_456))
            proofs.append(result['proof'])
        for i, proof in enumerate(proofs):
            audit(proof)
            row = proof['entry']
            check(row['id'] == i and (i == 0 or row['x'] * row['y'] >= proof['before']['x']*proof['before']['y']),
                  'pool product')
        check(proofs[12]['entry']['burn'] and not any(x['entry']['burn'] for x in proofs[2:12]), 'batch')
        for i in range(len(proofs)-1, -1, -8):
            check(pool('history/'+str(i))['entries'] == [p['entry'] for p in proofs[max(0,i-7):i+1][::-1]],
                  'pagination')
        final = [stable(pool('state/'+str(i))) for i in (0, 1)]
        check(final[0]['leaf']+final[1]['leaf']+final[0]['y'] == final[0]['supply'], 'outstanding')
        check(final[0]['myFees'] == final[0]['fees'] == final[0]['reinvested']+final[0]['operations']+
              final[0]['spent']+final[0]['pending'], 'fee accounting')
        print('PASS', len(proofs), 'receipts. Max gas', max(p['gasUsed'] for p in proofs),
              'max deposit', max(p['locked'] for p in proofs), flush=True)
        crash(worker)
    check(all(c.value.encode() not in (root/'live/ledger.sqlite').read_bytes() for c in jar), 'cookie on disk')
    with boot(root) as (url, _):
        check([stable(pool('state/'+str(i))) for i in (0, 1)] == final, 'wallet lost on crash')
        for i, proof in enumerate(proofs):
            check(pool('receipt/'+str(i)) == proof, 'receipt changed after crash')
        print('PASS hard stop, balances, earned history and all receipts', flush=True)
    verified = verify_live(root/'live', 'journal', secret)
    check(add_rewards(root, secret) == verified, 'second install issued tokens')
    name = sorted(p.name for p in (root/'snapshots').iterdir() if p.is_dir())[-1]
    (root/'live').rename(root/'previous')
    check(restore(root, 'journal', secret, name) == verified, 'backup differs')
    with boot(root) as (url, _):
        check(stable(pool()) == final[0] and call('entry/2') == post, 'cold recovery')
        result = pool('swap', order(pool(), asset='LEAF', amount=10_000_000))
        check(result['state']['count'] == len(proofs), 'write after recovery')
        print('PASS offline replay, repeat install, cold restore and subsequent sale', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--guards', action='store_true', help='Check direct Gno calls on a temporary pool only')
    parser.add_argument('--browser', action='store_true', help='Only run the isolated browser checks')
    parser.add_argument('--fresh', action='store_true')
    parser.add_argument('--boundary', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    for key in ('STATE_DIRECTORY', 'CREDENTIALS_DIRECTORY', 'PORT_ORIGIN'):
        os.environ.pop(key, None)
    if args.guards:
        contract_checks()
        sys.exit(0)
    if args.browser:
        browser_test()
        sys.exit(0)
    with tempfile.TemporaryDirectory(prefix='portleaf-rewards-') as folder:
        exercise(Path(folder), not args.fresh, args.boundary)
