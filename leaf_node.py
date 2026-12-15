"""A native LEAF pool and fee vault on the loopback dev journal only."""
import base64
import hashlib
import json
import re

from hub.chain import address, storage_events
from leaf_audit import (CAP, DENOM, FAUCET, GAS, GNOT, KEYS, LEAF, MAX, REALM, RESERVES,
                        audit, call_args, check, check_entry, quote)
from port import ROOT, Problem
from realm_source import provision_source

NUMBERS = ('count', 'x', 'y', 'fees', 'burned', 'supply', 'bankGnot', 'bankLeaf',
           'vaultGnot', 'vaultLeaf')


def natural(value):
    check(re.fullmatch(r'0|[1-9][0-9]{0,15}', value) and int(value) < 2**53)
    return int(value)


def decode(row):
    return {k: (v if k in ('owner', 'asset') else natural(v))
            for k, v in zip(KEYS, row.split('|'), strict=True)}


class LeafPool:
    def __init__(self, node, *, install=False):
        self.node = node
        check(node.folder == 'journal' and node.realm == 'gno.land/r/demo/portleaf/journal')
        check(re.fullmatch(r'127\.0\.0\.1:[0-9]{1,5}', node.rpc))
        check(node._rpc('/status')['node_info']['network'] == 'dev')
        source = {name: (ROOT/'leaf'/name).read_text(encoding='utf-8')
                  for name in ('leaf.gno', 'gnomod.toml')}
        provision_source(node, 'leaf', source, install)
        state = self._bank(None)
        if not state['supply']:
            if not install:
                raise Problem('leaf_upgrade')
            check(all(state[k] == 0 for k in NUMBERS))
            self._call(dict(asset='seed', amount=GNOT, owner=node.treasury))
        self.state()
        self.proof(0)
        if state['count']:
            self.proof(state['count'])
        if node.ledger and install:
            with node.ledger.transaction() as db:
                db.execute('CREATE TABLE IF NOT EXISTS leaf_sessions('
                           'token_hash TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)')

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
        check(v == 'leaf.v1' and chain == 'dev' and denom == DENOM and issuer == self.node.treasury)
        check(pool != vault and address(pool) and address(vault))
        keys = NUMBERS + (('gnot', 'leaf') if who else ())
        return dict(zip(keys, map(natural, values), strict=True), chain=chain, realm=REALM,
                    pool=pool, vault=vault, issuer=issuer, denom=denom, address=who)

    def _state(self, who):
        s = self._bank(who)
        check(s['supply'] == LEAF - s['burned'] and 0 < s['bankLeaf'] == s['y'] <= s['supply'])
        check(s['vaultLeaf'] == 0 and 0 < s['bankGnot'] == s['x'] <= LEAF)
        check(s['vaultGnot'] == s['fees'] - s['fees']//5)
        s.update(initial=LEAF, spent=s['fees']//5, operations=s['fees']//2,
                 liquidity=s['vaultGnot']-s['fees']//2, gasFee=GAS//1000, depositLimit=CAP,
                 faucet=FAUCET, max=MAX, persistent=bool(self.node.ledger))
        return s

    def state(self, who=None):
        with self.node.lock:
            s = self._state(who)
            recent = self.history(s['count'])
            check(all(s[k] == recent[0][k] for k in RESERVES))
            return dict(s, recent=recent)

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

    def _call(self, e):
        sent, method, args = call_args(e)
        params = ['-send', sent, '-max-deposit', str(CAP)+'ugnot', '-pkgpath', REALM, '-func', method]
        for arg in args:
            params += ['-args', arg]
        return self.node._tx(e['owner'], 'call', params, gas=GAS)

    def open_account(self):
        with self.node.lock:
            who = self.node._key()
            self.node._tx(self.node.treasury, 'send', ['-to', who, '-send', str(FAUCET)+'ugnot'])
            s = self._state(who)
            check(s['gnot'] == FAUCET and s['leaf'] == 0)
            return who

    def swap(self, who, body):
        if set(body) != {'address', 'expected', 'asset', 'amount', 'minimum'}:
            raise Problem('format')
        if not address(who) or body['address'] != who:
            raise Problem('wallet')
        with self.node.lock:
            prev = self._state(who)
            if type(body['expected']) is not int or body['expected'] != prev['count']:
                raise Problem('stale')
            if body['asset'] == 'LEAF' and type(body['amount']) is int and body['amount'] > prev['leaf']:
                raise Problem('balance')
            trade = quote(prev, body['asset'], body['amount'])
            if type(body['minimum']) is not int or body['minimum'] != trade['output']:
                raise Problem('quote')
            buy = trade['asset'] == 'GNOT'
            payment = trade['amount']
            if prev['gnot'] < GAS//1000 + CAP + (payment if buy else 0):
                raise Problem('balance')
            ident = prev['count'] + 1
            tx = self._call(dict(trade, id=ident, owner=who))
            proof = self.proof(ident)
            check(bytes.fromhex(proof['hash']) == base64.b64decode(tx['hash'], validate=True))
            check(proof['entry']['height'] == tx['height'] and proof['entry']['owner'] == who)
            state = self.state(who)
            check(state['count'] == ident and all(state[k] == trade[k] for k in RESERVES))
            cost = proof['gasFee'] + proof['locked']
            check(state['gnot'] == prev['gnot'] - cost + (-payment if buy else trade['output']))
            check(state['leaf'] == prev['leaf'] + (trade['output'] if buy else -payment))
            return dict(state=state, proof=proof)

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
            check(int(result['height']) == h and not base['Error'] and int(execution['GasWanted']) == GAS)
            cost = storage_events(base)
            check(cost)
            s = self._state(None)
            check(ident <= s['count'])
            if ident == s['count']:
                check(all(s[k] == e[k] for k in RESERVES))
            proof = {k: s[k] for k in ('chain', 'realm', 'denom', 'issuer', 'pool', 'vault')}
            proof.update(entry=e, before=before, hash=txhash, raw=raw, gasFee=GAS//1000,
                         gasUsed=int(execution['GasUsed']), locked=int(cost['locked']),
                         depositLimit=CAP, events=base['Events'])
            audit(proof)
            return proof

    def evidence(self, signers):
        """Offline full replay and reconciliation of every LEAF held outside the pool."""
        s = self._state(None)
        balances = {}
        for who in sorted(signers):
            bank = self._state(who)
            balances[who] = [bank['gnot'], bank['leaf']]
        check(sum(v[1] for v in balances.values()) + s['y'] == s['supply'])
        digest = hashlib.sha256()
        for i in range(s['count']+1):
            proof = self.proof(i)
            check(proof['entry']['owner'] in balances)
            digest.update(json.dumps(proof, sort_keys=True).encode())
        return dict(state=s, balances=balances, receipts=digest.hexdigest())
