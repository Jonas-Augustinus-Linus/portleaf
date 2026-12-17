"""Measure Portleaf file costs on private, disposable loopback Gno nodes.

Run this module from a Portleaf checkout. The fixtures are generated locally
and never use user files, wallet homes, HTTP endpoints or a public chain.
All currency amounts are integers in micro TEST GNOT, all sizes are bytes.
"""
import argparse
import base64
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from forum_meter import _envelope, _field
from hub.chain import storage_events
from journal_node import JournalNode
from port import CHUNK, MAX_BYTES, DevNode, Problem
from tools.check_forum_cost import balance

BINARY = 'application/octet-stream'
KIB = 1024


def require(value, label):
    if not value:
        raise RuntimeError(label)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def b64(data):
    return base64.b64encode(data).decode('ascii')


def sample(size, seed='drive'):
    return hashlib.shake_256(('Portleaf-v1/' + seed).encode()).digest(size)


def auth(node, who):
    base = node._rpc('/abci_query?path=%22auth%2Faccounts%2F' + who + '%22')['response']['ResponseBase']
    require(base['Error'] is None, 'account query')
    account = json.loads(base64.b64decode(base['Data'], validate=True))['BaseAccount']
    require(account['address'] == who, 'account mismatch')
    return int(account['account_number']), int(account['sequence'])


def emit(out, row):
    print(json.dumps(row, separators=(',', ':')), file=out, flush=True)


def checked_result(node, receipt, user, func, args, cap):
    """Match the signed call, fee, block hash of the transaction and VM events."""
    height = str(receipt['height'])
    block = node._rpc('/block?height=' + height)['block']
    txs = block['data']['txs']
    results = node._rpc('/block_results?height=' + height)['results']['deliver_tx']
    require(block['header']['chain_id'] == 'dev' and str(block['header']['height']) == height
            and len(txs) == len(results) == 1, 'expected one dev transaction')
    raw = base64.b64decode(txs[0], validate=True)
    require(b64(hashlib.sha256(raw).digest()) == receipt['hash'], 'transaction hash')
    row = results[0]
    base = row['ResponseBase']
    require(base['Error'] is None and receipt['action'] == func, 'failed call')
    wanted, gas = int(row['GasWanted']), int(row['GasUsed'])
    fee = (wanted + 999) // 1000
    msg = (_field(1, user) + _field(3, str(cap) + 'ugnot') + _field(4, node.realm)
           + _field(5, func) + b''.join(_field(6, str(x)) for x in args))
    prefix = (_field(1, _envelope('/vm.m_call', msg)) +
              _field(2, _field(1, wanted) + _field(2, str(fee) + 'ugnot')))
    require(raw.startswith(prefix) and 0 < gas <= wanted, 'fee, gas or call mismatch')
    storage = storage_events(base)
    require(storage is not None, 'missing storage results')
    events = {key: int(value) for key, value in storage.items()}
    require(events['locked'] == events['addedBytes'] * 100 <= cap and
            events['unlocked'] == events['removedBytes'] * 100, 'unexpected deposit')
    return dict(height=int(height), action=func, sha256=sha(raw), txBytes=len(raw), gas=gas,
                wanted=wanted, fee=fee, cap=cap, **events), txs[0]


class Capture:
    """Test mixin for both Drive and the separate one-call journal."""

    def start(self, target, replay=None):
        require(self.rpc.startswith('127.0.0.1:') and self.state(None)['chain'] == 'dev',
                'expected a private loopback test chain')
        self.logs = target
        self.replay = iter(replay) if replay is not None else None
        self.tracking = False

    def gas_limit(self, action, args):
        if getattr(self, 'tracking', False) and self.replay is not None:
            expected = next(self.replay)
            require(action == 'call' and args[args.index('-func') + 1] == expected['action']
                    and expected['case'] == self.label, 'replay order')
            # A second execution of the same inputs on a fresh chain. This is
            # a lab budget from measured work, not a user fee quotation.
            return ((expected['gas'] * 105 + 99_999) // 100_000 + 1) * 1000
        return super().gas_limit(action, args)

    def _call(self, who, name, *args):
        if not getattr(self, 'tracking', False):
            return super()._call(who, name, *args)
        require(self.user == who, 'unexpected sender')
        t = time.monotonic()
        receipt = super()._call(who, name, *args)
        self.elapsed += time.monotonic() - t
        self.commits.append((receipt, name, args))
        return receipt

    def begin(self, who, case):
        require(not self.tracking, 'nested measurement')
        self.label = case
        self.user = who
        self.account, self.sequence = auth(self, who)
        self.before = balance(self, who)
        self.commits = []
        self.elapsed = 0
        self.tracking = True
        self.t0 = time.monotonic()

    def finish(self, data, source_size, read_ms, **extra):
        self.tracking = False
        after = balance(self, self.user)
        count = len(self.commits)
        require(auth(self, self.user) == (self.account, self.sequence + count), 'sender sequence')
        records = []
        for i, (receipt, name, args) in enumerate(self.commits):
            event, raw = checked_result(self, receipt, self.user, name, args,
                                        self.deposit_limit(name, args))
            event.update(case=self.label, part=i, account=self.account, sequence=self.sequence+i)
            emit(self.logs['blocks'], dict(**event, raw=raw))
            records.append(event)
        total = {k: sum(r[k] for r in records)
                 for k in ('txBytes', 'gas', 'wanted', 'fee', 'locked', 'unlocked', 'withheld',
                           'addedBytes', 'removedBytes')}
        cost = self.before - after
        require(cost == total['fee'] + total['locked'] - total['unlocked'] + total['withheld'],
                'account debit mismatch')
        row = dict(case=self.label, rawBytes=source_size, storedBytes=len(data), digest=sha(data),
                   txs=count, balanceBefore=self.before, balanceAfter=after, debit=cost,
                   signCommitMs=round(1000 * self.elapsed), readMs=read_ms,
                   **total, **extra)
        emit(self.logs['cases'], row)
        print(self.label, len(data), count, total['fee'], total['locked'], cost, flush=True)
        return row

    def complete(self):
        if self.replay is not None:
            require(next(self.replay, None) is None, 'incomplete replay')


class Drive(Capture, DevNode):
    def measure(self, who, case, data, name='sample.bin', mime=BINARY, old=None):
        self.begin(who, case)
        ident, previous = (old['id'], old['revision']) if old else ('', 0)
        result = self.store(who, name, mime, data, ident, previous)
        took = round(1000 * (time.monotonic() - self.t0))
        meta = result['file']
        require(meta['owner'] == who and meta['size'] == len(data) and meta['digest'] == sha(data)
                and meta['name'] == name and meta['mime'] == mime and meta['revision'] == previous + 1
                and (not ident or meta['id'] == ident), 'stored metadata')
        require(len(result['receipts']) == len(self.commits) == 2 + (len(data)+CHUNK-1)//CHUNK,
                'wrong part count')
        t = time.monotonic()
        require(self.read_file(meta['id'], meta['revision']) == (meta, data), 'pinned read')
        read_ms = round(1000 * (time.monotonic() - t))
        self.finish(data, len(data), read_ms, id=meta['id'], revision=meta['revision'],
                    uploadMs=took, payloadOnly=len(data) * 100)
        return meta


class Journal(Capture, JournalNode):
    def measure(self, who, case, source, kind, *, mime=BINARY, title='sample.bin', repeat=False):
        if kind == 'digest':
            data = ('sha256:' + sha(source) + '\nbytes:' + str(len(source))).encode()
            title = 'SHA-256'
            mime = 'text/plain'
        else:
            data = source
        body = dict(title=title, kind=kind, mime=mime, content=b64(data), digest=sha(data),
                    nonce=self.state(who)['nonce'])
        self.begin(who, case)
        proof = self.save(who, body)
        took = round(1000 * (time.monotonic() - self.t0))
        number = proof['entry']['id']
        t = time.monotonic()
        again = self.proof(number)
        require(base64.b64decode(again['content'], validate=True) == data and
                again['entry']['kind'] == kind and len(self.commits) == int(not repeat)
                and bool(proof.get('duplicate')) == repeat, 'journal content')
        read_ms = round(1000 * (time.monotonic() - t))
        require(again['entry']['owner'] == who, 'journal owner')
        if kind == 'digest' and not repeat:
            require(all(name == 'Save' and args[3] == b64(data) for _, name, args in self.commits),
                    'unexpected original in hash call')
        self.finish(data, len(source), read_ms, kind=kind, sourceSha256=sha(source),
                    record=number, uploadMs=took)


def reject_without_debit(node, user, callback, error):
    state = balance(node, user), auth(node, user)
    try:
        callback()
    except Problem as e:
        require(str(e) == error, 'unexpected rejection ' + str(e))
    else:
        raise RuntimeError('invalid input accepted')
    require((balance(node, user), auth(node, user)) == state, 'debit on local rejection')


def drive_cases(n, quick):
    a, b = n.open_account(), n.open_account()
    for size in (0, MAX_BYTES+1):
        reject_without_debit(n, a, lambda: n.store(a, 'sample.bin', BINARY, sample(size)), 'size')
    first = n.measure(a, 'first-300', ('가'*100).encode(), 'note.txt', 'text/plain')
    n.measure(a, 'next-300', ('나'*100).encode(), 'note.txt', 'text/plain')
    reject_without_debit(n, b, lambda: n.store(b, 'sample.bin', BINARY, b'a', first['id'], 1), 'conflict')
    if quick:
        for count in (CHUNK, CHUNK+1):
            n.measure(a, 'raw-'+str(count), sample(count))
        return
    for count in (1, 1024, 4096, CHUNK-1, CHUNK, CHUNK+1, 16384, 32768, 65536, 131072, 191*KIB,
                  MAX_BYTES-1, MAX_BYTES):
        n.measure(a, 'raw-'+str(count), sample(count))
    for name in ('Studio.webp', 'Horizon.webp', 'Orbit.mp4'):
        kind = 'video/mp4' if name.endswith('.mp4') else 'image/webp'
        n.measure(a, name, (ROOT / 'examples' / name).read_bytes(), name, kind)
    original = sample(16384, 'revisions')
    prev = n.measure(a, 'version-1', original)
    second = n.measure(a, 'version-2-same', original, old=prev)
    third = n.measure(a, 'version-3-change', original[:-1] + bytes([original[-1] ^ 1]), old=second)
    reject_without_debit(n, a, lambda: n.store(a, 'sample.bin', BINARY, original, prev['id'], 1), 'conflict')
    n.measure(a, 'last-on-page', sample(1024, 'page20'))
    n.measure(a, 'next-page', sample(1024, 'page21'))
    n.measure(b, 'new-owner', sample(1024, 'b'))
    require(n.read_file(prev['id'], 1) == (prev, original) and n.read_file(prev['id'], 2) ==
            (second, original) and n.manifest(prev['id'], 0) == third, 'old revision lost')
    pages = [json.loads(n.render('mine/' + a + '/' + str(i))) for i in (0, 1)]
    require(len(pages[0]['files']) == 20 and pages[0]['more'] and not pages[1]['more'] and
            pages[1]['files'] == [first] and n.read_file(first['id'], 1)[1] == ('가'*100).encode(),
            'old or paginated file missing')


def journal_cases(n, quick):
    a = n.open_account()
    n.measure(a, 'first-300', ('가'*100).encode(), 'note', mime='text/plain', title='note.txt')
    n.measure(a, 'next-300', ('나'*100).encode(), 'note', mime='text/plain', title='note.txt')
    if not quick:
        for count in (1024, CHUNK, 16384, 32768):
            n.measure(a, 'raw-'+str(count), sample(count), 'file')
        for name in ('Studio.webp', 'Horizon.webp'):
            n.measure(a, name, (ROOT / 'examples' / name).read_bytes(), 'file', mime='image/webp', title=name)
        n.measure(a, 'same-again', sample(16384), 'file', repeat=True)
        n.measure(a, 'link', b'https://example.org/portleaf/document', 'link',
                  mime='text/plain', title='example')
    for count in ([MAX_BYTES] if quick else [1024, MAX_BYTES, 1024*KIB, 10*1024*KIB, 100*1024*KIB]):
        n.measure(a, 'hash-'+str(count), sample(count), 'digest')
    n.measure(a, 'hash-repeat', sample(MAX_BYTES), 'digest', repeat=True)


def run(folder, family, fine, quick=False):
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    cases, node_type = (drive_cases, Drive) if family == 'drive' else (journal_cases, Journal)
    replay = None
    if fine:
        replay = [json.loads(line) for line in (folder.parent / (family+'-stock') / 'blocks.jsonl').read_text().splitlines()]
    with closing(node_type()) as n, (folder / 'blocks.jsonl').open('x') as blocks, \
            (folder / 'cases.jsonl').open('x') as results:
        n.start({'blocks': blocks, 'cases': results}, replay)
        cases(n, quick)
        n.complete()
    if fine:
        def read(base):
            return [json.loads(t) for t in (base / 'cases.jsonl').read_text().splitlines()]
        defaults = read(folder.parent / (family+'-stock'))
        for old, new in zip(defaults, read(folder), strict=True):
            for k in ('case', 'rawBytes', 'storedBytes', 'digest', 'txs', 'locked', 'unlocked', 'withheld'):
                require(old[k] == new[k], 'different replay ' + k)
            expected = sum((r['gas']*105 + 99_999)//100_000+1 for r in replay if r['case'] == old['case'])
            require(new['fee'] == expected and new['debit'] == old['debit'] - old['fee'] + expected,
                    'unexpected replay debit')
    print('PASS', family, 'replay' if fine else 'stock', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='new output directory')
    parser.add_argument('--family', choices=('drive', 'journal', 'both'), default='both')
    parser.add_argument('--quick', action='store_true', help='small smoke test only')
    args = parser.parse_args()
    os.umask(0o077)
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    for family in (('drive', 'journal') if args.family == 'both' else (args.family,)):
        for mode in ('stock', 'replay'):
            run(args.output / (family + '-' + mode), family, mode == 'replay', args.quick)
