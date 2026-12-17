#!/usr/bin/env python3
"""Regression for an unfunded multipart cleanup. Only uses a new local dev directory."""
from contextlib import closing
import os
from pathlib import Path
import secrets
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from durable import Ledger
from ledger_admin import fresh
from native_node import NativeNode
from port import MAX_BYTES, DevNode, Problem, upload_budget
from tools.drive_lab import BINARY, auth, balance, require, sample, sha


def run(folder):
    kind = DevNode if folder == 'realm' else NativeNode
    key = (secrets.token_hex(32)+'\n').encode()
    size = 16384
    raw = sample(size)

    with tempfile.TemporaryDirectory(prefix='pl-budget-') as tmp:
        root = Path(tmp)
        fresh(root, folder, key, examples=False)

        def boot():
            return closing(kind(ledger=Ledger(root/'live', folder, key)))

        def funded(n, amount):
            user = n._key()
            n._tx(n.treasury, 'send', ['-to', user, '-send', str(amount)+'ugnot'])
            require(n._upload_balance(user) == amount == balance(n, user), 'starting balance')
            return user

        with boot() as n:
            require(n.rpc.startswith('127.0.0.1:') and n.state(None)['chain'] == 'dev', 'wrong network')
            writer = n.open_account()
            existing = n.store(writer, 'v1.bin', BINARY, sample(3096))['file']
            for amount in (upload_budget(size)-1, 700000):
                low = funded(n, amount)
                before = auth(n, low)
                try:
                    n.store(low, 'small.bin', BINARY, raw)
                except Problem as reason:
                    require(str(reason) == 'balance', 'wrong rejection')
                else:
                    raise RuntimeError('insufficient upload admitted')
                require(auth(n, low) == before and balance(n, low) == amount and
                        n.ledger.db.execute('SELECT count(*) FROM upload').fetchone() == (0,),
                        'a rejection left a marker or debit')
            print('PASS', folder, 'both rejections left balances and sequences untouched', flush=True)
            # Recreate just the already-committed Begin from a pre-reserve
            # deployment. There are no new credits after this step.
            ident = secrets.token_hex(16)
            digest = sha(raw)
            n.ledger.begin_upload(low, ident, 1, digest)
            n._call(low, 'Begin', ident, 0, 'small.bin', BINARY, size, digest)
            require(25000 < balance(n, low) < 300000 and n.draft(ident)['received'] == 0,
                    'unrepresentative old draft')
            # The deposit for an empty draft differs between realm paths.
            begin_debit = 700000 - balance(n, low)
            treasury = balance(n, n.treasury)
            n.proc.kill()
            n.proc.wait(15)
        with boot() as n:
            require(n.draft(ident) is None and n.ledger.db.execute(
                'SELECT count(*) FROM upload').fetchone() == (0,), 'legacy marker not cleared')
            require(balance(n, n.treasury) == treasury and balance(n, low) > 0, 'unexpected funding')
            require(n.read_file(existing['id'], 0) == (existing, sample(3096)), 'previous file lost')
            print('PASS', folder, 'legacy cleanup and old file read, no treasury transfer', flush=True)
            short = funded(n, begin_debit + 1800)
            waiting = secrets.token_hex(16)
            n.ledger.begin_upload(short, waiting, 1, digest)
            n._call(short, 'Begin', waiting, 0, 'small.bin', BINARY, size, digest)
            left = balance(n, short)
            require(0 < left < 25000, 'expected less than the legacy cancellation fee')
            print(folder, 'remaining micro TEST GNOT for deferred case', left, flush=True)
            treasury = balance(n, n.treasury)
            n.proc.kill()
            n.proc.wait(15)
        with boot() as n:
            row = n.ledger.db.execute('SELECT * FROM pending_cleanup').fetchall()
            require(row == [(short, waiting, 1, digest)] and n.draft(waiting)['received'] == 0,
                    'legacy marker missing')
            require(balance(n, short) == left and balance(n, n.treasury) == treasury,
                    'unfunded cleanup spent funds')
            require(n.read_file(existing['id'], 0) == (existing, sample(3096)), 'previous file lost')
            buyer = funded(n, upload_budget(MAX_BYTES))
            saved = n.store(buyer, 'x'*124+'.bin', BINARY, sample(MAX_BYTES))['file']
            require(n.read_file(saved['id'], 0) == (saved, sample(MAX_BYTES)) and
                    balance(n, buyer) >= 301000, 'max upload or cancel reserve')
            require(n.draft(waiting)['digest'] == digest, 'other user touched a pending draft')
            print('PASS', folder, 'unfunded pre-reserve draft retained, other users can read and write', flush=True)
            # Only this synthetic test deliberately supplies 0.03 more test
            # tokens to this fixture, to check that cleanup can resume.
            n._tx(n.treasury, 'send', ['-to', short, '-send', '30000ugnot'])
        with boot() as n:
            require(n.draft(waiting) is None and n.ledger.db.execute(
                'SELECT COUNT(*) FROM pending_cleanup').fetchone() == (0,), 'cleanup did not resume')
            require(n.read_file(saved['id'], 1) == (saved, sample(MAX_BYTES)), 'maximum size after restart')
            print('PASS', folder, 'deferred cleanup resumed, max-size upload at exact threshold survived', flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    for role in ('realm', 'native'):
        run(role)
