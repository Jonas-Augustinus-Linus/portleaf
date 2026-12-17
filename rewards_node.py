"""An isolated native LEAF pool, shared with the two local forum identities."""
import base64
from collections import Counter, defaultdict
import hashlib
import json
import re
import time

from hub.chain import address, storage_events
from leaf_audit import check
from leaf_node import natural
from port import ROOT, Problem
from realm_source import provision_source
from rewards_audit import audit, call_args
from rewards_rules import (CAP, CEILING, DENOM, GAS, GUARDS, KEYS, MAX, PERSONAL, RATES, REALM,
                           RESERVES, SEED, SEED_GNOT, TARGET, TEXT, THANKS, TIMEOUT, WIDTH, check_entry,
                           check_pool, gas, guard, issued, quote, transfer)

NUMBERS = RESERVES + ('supply', 'bankGnot', 'bankLeaf', 'vaultGnot', 'vaultLeaf')
REVIEW = {'actor', 'address', 'expected', 'gasFee', 'depositLimit', 'amount'}


def decode(row):
    return {k: (v if k in TEXT else natural(v))
            for k, v in zip(KEYS, row.split('|'), strict=True)}


def sources():
    return {name: (ROOT/'rewards'/name).read_text(encoding='utf-8')
            for name in ('curve.gno', 'pool.gno', 'forum.gno', 'gnomod.toml')}


class RewardPool:
    def __init__(self, node, *, install=False):
        self.node = node
        check(node.book and node.folder == 'journal' and node.realm == 'gno.land/r/demo/portleaf/journal')
        check(re.fullmatch(r'127\.0\.0\.1:[0-9]{1,5}', node.rpc))
        check(node._rpc('/status')['node_info']['network'] == 'dev')
        provision_source(node, 'rewards', sources(), install)
        s = self._bank(None)
        if not s['supply']:
            if not install:
                raise Problem('rewards_upgrade')
            check(all(s[k] == 0 for k in NUMBERS))
            self._call(dict(mode='seed', asset='GNOT', amount=SEED_GNOT, owner=node.treasury))
        self.state()
        self.proof(0)
        if s['count']:
            self.proof(s['count'])
        if node.ledger and install:
            with node.ledger.transaction() as db:
                db.execute('CREATE TABLE IF NOT EXISTS rewards(version INTEGER PRIMARY KEY CHECK(version=2))')
                db.execute('INSERT OR IGNORE INTO rewards VALUES(2)')

    def _render(self, path):
        data = (REALM+':'+path).encode().hex()
        base = self.node._rpc('/abci_query?path=%22vm%2Fqrender%22&data=0x'+data)['response']['ResponseBase']
        if base['Error'] is not None or not base.get('Data'):
            raise Problem('missing')
        return base64.b64decode(base['Data'], validate=True).decode()

    def _bank(self, who):
        if who is not None and not address(who):
            raise Problem('wallet')
        v, chain, pool, vault, issuer, denom, *values = self._render('state/'+(who or '-')).split('|')
        check(v == 'leaf.v2' and chain == 'dev' and denom == DENOM and issuer == self.node.treasury)
        check(len({pool, vault, issuer}) == 3 and address(pool) and address(vault))
        keys = NUMBERS + (PERSONAL if who else ())
        s = dict(zip(keys, map(natural, values), strict=True), chain=chain, realm=REALM,
                 pool=pool, vault=vault, issuer=issuer, denom=denom, address=who)
        s['count'] = s['swaps']+s['tips']
        return s

    def _state(self, who):
        s = self._bank(who)
        check_pool(s)
        gross = issued(s['credits'])
        lp, allocated = s['fees']*3//5, s['fees']//5
        check(s['supply'] == gross-s['burned'] and s['bankLeaf'] == s['y'] and s['bankGnot'] == s['x'])
        check(s['vaultLeaf'] == 0 and s['vaultGnot'] == s['fees']-lp-s['spent'])
        s.update(initial=SEED, ceiling=CEILING, width=WIDTH, issued=gross, era=s['credits']//WIDTH,
                 reinvested=lp, operations=s['fees']-lp-allocated, pending=allocated-s['spent'],
                 rates=RATES, target=TARGET, timeout=TIMEOUT, thanks=THANKS, gasFee=GAS//1000,
                 depositLimit=CAP, max=MAX, persistent=bool(self.node.ledger), legacy=bool(self.node.leaf))
        return s

    def state(self, who=None):
        with self.node.lock:
            s = self._state(who)
            recent = self.history(s['count'])
            check(all(s[k] == recent[0][k] for k in RESERVES))
            return dict(s, recent=recent, now=int(time.time()))

    def head(self, who=None):
        """Small polling response. A full snapshot is still required before every order."""
        with self.node.lock:
            s = self._state(who)
            return dict(count=s['count'], issuer=s['issuer'], address=who,
                        gnot=s.get('gnot'), now=int(time.time()))

    def _entry(self, ident):
        row = decode(self._render('entry/'+str(ident)))
        check(row['id'] == ident)
        return row

    def history(self, ident):
        with self.node.lock:
            rows = [decode(line) for line in self._render('recent/'+str(ident)).splitlines()]
            check(len(rows) == min(8, ident+1) and rows[0]['id'] == ident)
            prev = self._entry(ident-8) if ident >= 8 else None
            for row in reversed(rows):
                check_entry(row, prev, self.node.treasury)
                prev = row
            return rows

    def _thanks(self, who, post):
        count, mine = self._render('thanks/'+str(post)+'/'+(who or '-')).split('|')
        check(mine in ('0', '1'))
        return dict(count=natural(count), mine=mine == '1')

    def posts(self, who, numbers):
        with self.node.lock:
            self.node.state(None)
            result = {}
            for ident in numbers:
                compact, post = self.node.book.source.get(ident, (False, None))
                if compact:
                    result[ident] = dict(self._thanks(who, post), post=post,
                                         gasFee=gas(self.node.entry(ident)['size'])//1000)
            return dict(posts=result, address=who, thanks=THANKS)

    def _call(self, e):
        sent, name, args = call_args(e)
        params = ['-send', sent, '-max-deposit', str(CAP)+'ugnot', '-pkgpath', REALM, '-func', name]
        for arg in args:
            params += ['-args', arg]
        return self.node._tx(e['owner'], 'call', params, gas=gas(e.get('postBytes', 0)))

    def _review(self, who, body, fields):
        if set(body) != REVIEW | fields:
            raise Problem('format')
        if not address(who) or body['address'] != who:
            raise Problem('wallet')
        if (type(body['actor']) is not int or body['actor'] not in (0, 1) or
                any(type(body[k]) is not int for k in ('expected', 'gasFee', 'depositLimit', 'amount'))):
            raise Problem('format')
        prev = self._state(who)
        if body['expected'] != prev['count']:
            raise Problem('stale')
        if body['depositLimit'] != CAP or ('post' not in fields and body['gasFee'] != GAS//1000):
            raise Problem('quote')
        return prev

    def swap(self, who, body):
        with self.node.lock:
            prev = self._review(who, body, {'mode', 'asset', 'fee', 'output', 'reward', *GUARDS})
            if body['asset'] == 'LEAF' and body['amount'] > prev['leaf']:
                raise Problem('balance')
            trade = quote(prev, body['mode'], body['asset'], body['amount'])
            if any(type(body[k]) is not int or body[k] != trade[k] for k in ('fee', 'output', 'reward')):
                raise Problem('quote')
            trade.update({k: body[k] for k in GUARDS})
            guard(prev, trade, int(time.time()))
            if trade['expires'] and trade['expires'] < int(time.time())+4:
                raise Problem('condition')
            return self._settle(who, prev, trade)

    def thank(self, who, body):
        with self.node.lock:
            prev = self._review(who, body, {'id', 'post', 'digest', 'recipient'})
            ident = body['id']
            if type(ident) is not int or type(body['post']) is not int or body['amount'] != THANKS:
                raise Problem('format')
            self.node.state(None)
            compact, post = self.node.book.source.get(ident, (False, None))
            if not compact or post != body['post']:
                raise Problem('topic')
            entry = self.node.entry(ident)
            if body['gasFee'] != gas(entry['size'])//1000:
                raise Problem('quote')
            if entry['owner'] != body['recipient'] or entry['digest'] != body['digest']:
                raise Problem('quote')
            if entry['owner'] == who or self._thanks(who, post)['mine']:
                raise Problem('duplicate')
            if prev['leaf'] < THANKS:
                raise Problem('balance')
            received = self._state(entry['owner'])
            trade = transfer(prev, post, entry['size'], entry['owner'], entry['digest'])
            result = self._settle(who, prev, trade)
            after = self._state(entry['owner'])
            check(all(after[k] == received[k]+THANKS for k in ('leaf', 'received')))
            check(self._thanks(who, post)['mine'])
            return result

    def _settle(self, who, prev, trade):
        buy = trade['asset'] == 'GNOT'
        tip = trade['mode'] == 'thanks'
        payment = trade['amount']
        if prev['gnot'] < gas(trade['postBytes'])//1000 + CAP + (payment if buy else 0):
            raise Problem('balance')
        expected = dict(trade, id=prev['count']+1, owner=who)
        tx = self._call(expected)
        proof = self.proof(expected['id'])
        check(bytes.fromhex(proof['hash']) == base64.b64decode(tx['hash'], validate=True))
        check(proof['entry']['height'] == tx['height'] and all(proof['entry'][k] == v for k, v in expected.items()))
        s = self.state(who)
        check(s['count'] == expected['id'] and all(s[k] == expected[k] for k in RESERVES))
        cost = proof['gasFee'] + proof['locked']
        check(s['gnot'] == prev['gnot'] - cost + (-payment if buy else 0 if tip else trade['output']))
        check(s['leaf'] == prev['leaf'] + (trade['output'] if buy else -payment) + trade['reward'])
        check(s['earned'] == prev['earned']+trade['reward'] and s['myFees'] == prev['myFees']+trade['fee'])
        check(s['fills'] == prev['fills'] + int(not tip) and s['sent'] == prev['sent'] + (THANKS if tip else 0))
        return dict(state=s, proof=proof)

    def proof(self, ident):
        with self.node.lock:
            e = self._entry(ident)
            before = None
            if ident:
                prev = self._entry(ident-1)
                before = {k: prev[k] for k in ('id', 'height', *RESERVES)}
            h = e['height']
            block = self.node._rpc('/block?height='+str(h))['block']
            check(int(block['header']['height']) == h and block['header']['chain_id'] == 'dev')
            [raw] = block['data']['txs']
            txhash = hashlib.sha256(base64.b64decode(raw, validate=True)).hexdigest()
            result = self.node._rpc('/block_results?height='+str(h))
            [execution] = result['results']['deliver_tx']
            base = execution['ResponseBase']
            wanted = gas(e['postBytes'])
            check(int(result['height']) == h and not base['Error'] and int(execution['GasWanted']) == wanted)
            cost = storage_events(base)
            check(cost)
            s = self._state(None)
            check(ident <= s['count'])
            if ident == s['count']:
                check(all(s[k] == e[k] for k in RESERVES))
            proof = {k: s[k] for k in ('chain', 'realm', 'denom', 'issuer', 'pool', 'vault')}
            proof.update(entry=e, before=before, hash=txhash, raw=raw, gasFee=wanted//1000,
                         gasUsed=int(execution['GasUsed']), locked=int(cost['locked']),
                         depositLimit=CAP, events=base['Events'])
            if e['mode'] == 'thanks':
                ident = self.node.book.compact.get(e['post'])
                check(ident)
                post = self.node.entry(ident)
                check(post['size'] == e['postBytes'])
                check(post['digest'] == e['digest'] and post['owner'] == e['recipient'] and post['height'] < h)
                check(self._thanks(e['owner'], e['post'])['mine'])
            audit(proof)
            return proof

    def evidence(self, signers):
        """Replay every transfer and reconcile all six native and personal totals."""
        s = self._state(None)
        track = defaultdict(Counter)
        seen = set()
        counts = Counter()
        digest = hashlib.sha256()
        previous = None
        for i in range(s['count']+1):
            receipt = self.proof(i)
            e = receipt['entry']
            check_entry(e, previous, s['issuer'])
            previous = e
            who = e['owner']
            check(who in signers)
            account = track[who]
            if e['mode'] == 'thanks':
                key = who, e['post']
                check(key not in seen and e['recipient'] in signers)
                seen.add(key)
                counts[e['post']] += 1
                account['leaf'] -= THANKS
                account['sent'] += THANKS
                track[e['recipient']]['leaf'] += THANKS
                track[e['recipient']]['received'] += THANKS
            elif i:
                account['leaf'] += e['reward'] + (e['output'] if e['asset'] == 'GNOT' else -e['amount'])
                account['earned'] += e['reward']
                account['myFees'] += e['fee']
                account['fills'] += 1
            check(account['leaf'] >= 0)
            digest.update(json.dumps(receipt, sort_keys=True).encode())
        for post, count in counts.items():
            check(self._thanks(None, post)['count'] == count)
        balances = {}
        for who in sorted(signers):
            bank = self._state(who)
            check(all(bank[k] == track[who][k] for k in PERSONAL if k != 'gnot'))
            balances[who] = {k: bank[k] for k in PERSONAL}
        check(sum(a['leaf'] for a in balances.values()) + s['y'] == s['supply'])
        check(sum(a['earned'] for a in balances.values()) + SEED == s['issued'])
        check(sum(a['myFees'] for a in balances.values()) == s['fees'])
        return dict(state=s, balances=balances, receipts=digest.hexdigest())
