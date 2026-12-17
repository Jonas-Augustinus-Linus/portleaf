"""Development-only, resumable storage experiment using the existing journal.

No service changes. Each record is stored in Gno, including the file index.
The client, not the VM, checks the whole file digest across independent records.
"""
import argparse
import base64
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
from tools.drive_lab import BINARY, Journal, auth, b64, balance, emit, require, sample, sha

PART = 32768
LIMIT = 8 * 1024 * 1024


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(',', ':')).encode()


def body(n, owner, payload, label, kind):
    return dict(title=label, kind=kind, mime=BINARY if kind == 'file' else 'text/plain',
                content=b64(payload), digest=sha(payload), nonce=n.state(owner)['nonce'])


def read_bytes(proof, owner, kind):
    content = base64.b64decode(proof['content'], validate=True)
    meta = proof['entry']
    require(meta['owner'] == owner and meta['kind'] == kind and
            len(content) == meta['size'] and sha(content) == meta['digest'], 'record mismatch')
    return content


def unpack(data, lookup):
    r = json.loads(data)
    require(set(r) == {'format', 'size', 'part', 'ids', 'sha256'} and
            r['format'] == 'portleaf-lab-v1' and r['part'] == PART and
            type(r['size']) == int and 0 < r['size'] <= LIMIT and
            type(r['ids']) == list and len(r['ids']) == (r['size']+PART-1)//PART and
            all(type(i) == int and 0 < i < 10**12 for i in r['ids']), 'bad manifest')
    buf = bytearray()
    for ident in r['ids']:
        piece = lookup(ident)
        require(len(piece) == min(PART, r['size']-len(buf)), 'wrong part size')
        buf.extend(piece)
    require(len(buf) == r['size'] and sha(buf) == r['sha256'], 'wrong whole file hash')
    return bytes(buf)


def fetch(n, owner, ident, digest):
    data = read_bytes(n.proof(ident), owner, 'note')
    require(sha(data) == digest, 'wrong root')
    return unpack(data, lambda number: read_bytes(n.proof(number), owner, 'file'))


def put(n, owner, name, raw, stop_after=None):
    require(0 < len(raw) <= LIMIT, 'invalid size')
    ids = []
    n.begin(owner, name)
    reused = 0
    for offset in range(0, len(raw), PART):
        piece = raw[offset:offset+PART]
        saved = n.save(owner, body(n, owner, piece, 'part.bin', 'file'))
        require(read_bytes(saved, owner, 'file') == piece, 'saved part')
        reused += int(saved.get('duplicate', False))
        ids.append(saved['entry']['id'])
        if len(ids) % 32 == 0:
            print(name, len(ids), 'parts', flush=True)
        if stop_after and len(ids) == stop_after:
            n.finish(raw[:offset+len(piece)], len(raw), None, completed=False, reused=reused)
            return None
    manifest = encode(dict(format='portleaf-lab-v1', size=len(raw), part=PART, ids=ids, sha256=sha(raw)))
    proof = n.save(owner, body(n, owner, manifest, 'manifest.json', 'note'))
    receipt = (proof['entry']['id'], sha(manifest))
    stored_ms = round((time.monotonic()-n.t0)*1000)
    t = time.monotonic()
    require(fetch(n, owner, *receipt) == raw, 'reassembled bytes')
    ms = round((time.monotonic()-t)*1000)
    n.finish(raw, len(raw), ms, completed=True, reused=reused, uploadMs=stored_ms,
             root=receipt[0], rootDigest=receipt[1], manifestBytes=len(manifest))
    return receipt


def ledger_bytes(p):
    return sum(f.stat().st_size for f in (p / 'chain').rglob('*') if f.is_file())


def run(root, output, size):
    key = (secrets.token_hex(32) + '\n').encode()
    fresh(root, 'journal', key, examples=False)
    target = root / 'live'
    buf = sample(size, 'segments')
    steps = 3
    with (output / 'blocks.jsonl').open('x') as blocks, (output / 'cases.jsonl').open('x') as cases:
        logs = dict(blocks=blocks, cases=cases)
        with closing(Journal(ledger=Ledger(target, 'journal', key))) as n:
            n.start(logs)
            who = n.open_account()
            start = balance(n, who)
            disk = ledger_bytes(target)
            require(put(n, who, 'before-stop', buf, stop_after=steps) is None, 'unexpected root')
            resume = balance(n, who), auth(n, who)
            n.proc.kill()
            n.proc.wait(15)
        with closing(Journal(ledger=Ledger(target, 'journal', key))) as n:
            n.start(logs)
            require(resume == (balance(n, who), auth(n, who)), 'missing checkpoint')
            first = put(n, who, 'resume', buf)
            require(len(n.commits) == size // PART - steps + 1, 'duplicate charged')
            cost = start - balance(n, who)
            print('verified initial file, including partial run', cost, flush=True)
            before = balance(n, who)
            require(put(n, who, 'duplicate', buf) == first and len(n.commits) == 0 and
                    before == balance(n, who), 'duplicate write')
            updated = bytearray(buf)
            updated[PART + 17] ^= 1
            second = put(n, who, 'one-byte-edit', bytes(updated))
            require(len(n.commits) == 2 and first != second, 'rewrite should cost one part and a root')
            end = balance(n, who)
            n.proc.kill()
            n.proc.wait(15)
        with closing(Journal(ledger=Ledger(target, 'journal', key))) as n:
            n.start(logs)
            require(balance(n, who) == end, 'balance after second restart')
            for receipt, original in [(first, buf), (second, bytes(updated))]:
                require(fetch(n, who, *receipt) == original, 'version after restart')
            try:
                fetch(n, who, first[0], second[1])
            except RuntimeError as exc:
                require(str(exc) == 'wrong root', 'unrelated error')
            else:
                raise RuntimeError('replaced manifest accepted')
            print('PASS data and two versions recovered from the ledger only', flush=True)
        (output / 'check.json').write_bytes(encode(dict(
            bytes=len(buf), part=PART, stoppedAt=steps, restarts=2, digest=sha(buf), debit=cost,
            editedDebit=before-end, reread=True, diskDelta=ledger_bytes(target)-disk)))


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--kib', type=int, choices=(256, 1024, 4096, 8192), default=256)
    args = parser.parse_args()
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix='drive-split-') as tmp:
        run(Path(tmp), args.output, args.kib*1024)
