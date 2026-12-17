#!/usr/bin/env python3
"""Exercise a private migration, crash, restart and cold restore in a scratch directory."""
import base64
import concurrent.futures
import contextlib
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from durable import COOKIE_AGE, Ledger
from gateway import make_gateway
from ledger_admin import export_dev, prepare, restore as restore_backup
from native_node import NativeNode
from port import DEV_FEE, DevNode
from tools.local_dev import spare


def check(value, label):
    if not value:
        raise RuntimeError(label)


def fixture(root, native):
    folder = 'native' if native else 'realm'
    directory = root / folder
    directory.mkdir(mode=0o700)
    cred = directory / 'credential'
    cred.mkdir(mode=0o700)
    secret = (secrets.token_hex(32) + '\n').encode()
    (cred / 'ledger-key').write_bytes(secret)
    token = secrets.token_hex(32)
    node = (NativeNode if native else DevNode)()
    try:
        account = node.open_account()
        value = [account, node.open_account()] if native else {'address':account, 'activity':[]}
        data = b'legacy Gno version' * (3 if native else 1200)
        save = node.document if native else node.store
        file = save(account, 'demo.txt', 'text/plain', data)['file']['id']
        proof = None
        if native:
            bill = node.request(account, '1200345', 15, file, 1)['invoice']
            node.settle(value[1], bill['id'], bill['reference'], account, bill['ugnot'])
            proof = node.proof(bill['id'])
        else:
            node.swap(account, 'TIDE', 25, 1)
        time.sleep(.6)
        export_dev(node, {token:value}, folder, directory / 'incoming', secret)
        check(token.encode() not in (directory / 'incoming/source.json').read_bytes(), 'leaked raw cookie')
        prepare(directory, folder, secret, directory / 'incoming')
    finally:
        node.close()
    check(token.encode() not in (directory / 'live/ledger.sqlite').read_bytes(), 'leaked raw cookie')
    return dict(token=token, value=value, file=file, data=data, proof=proof)


@contextlib.contextmanager
def worker(directory, native, *, journal=False):
    port = spare()
    web = spare()
    while web == port:
        web = spare()
    env = dict(os.environ, LAB_PORT=str(port), NATIVE_PORT=str(port), JOURNAL_PORT=str(port), NATIVE_WEB_PORT=str(web),
               STATE_DIRECTORY=str(directory), CREDENTIALS_DIRECTORY=str(directory / 'credential'), PORT_ORIGIN='')
    script = 'journal_server.py' if journal else 'native_server.py' if native else 'server.py'
    p = subprocess.Popen([sys.executable, '-B', script, '--persistent'], cwd=ROOT, env=env,
                         start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        yield p, port
    finally:
        if p.poll() is None:
            p.terminate()
            try:
                check(p.wait(50) == 0, 'worker did not drain')
            finally:
                if p.poll() is None:
                    os.killpg(p.pid, signal.SIGKILL)
                    p.wait()


@contextlib.contextmanager
def stack(root):
    with worker(root / 'realm', False) as (lab, lp), worker(root / 'native', True) as (native, np):
        hub = make_gateway(0, lp, str(root / 'hub'), native_port=np)
        thread = threading.Thread(target=hub.serve_forever, daemon=True)
        thread.start()
        try:
            url = 'http://127.0.0.1:' + str(hub.server_port)
            for _ in range(180):
                check(lab.poll() is None and native.poll() is None, 'ledger worker exited')
                try:
                    if all(request(url, path)['persistent'] for path in ('/api/state', '/native/state/0')):
                        break
                except OSError:
                    pass
                time.sleep(.25)
            else:
                raise RuntimeError('startup timeout')
            yield url, lab, native
        finally:
            hub.shutdown()
            hub.server_close()
            hub.alerts.close()
            thread.join(5)


def request(origin, path, data=None, token=None, client=None):
    native = not path.startswith('/api/')
    headers = {'Content-Type':'application/json', 'Origin':origin, 'X-Portleaf':'journal' if path.startswith('/journal/') else 'native' if native else 'dev'}
    if token:
        headers['Cookie'] = ('leafdemo=' if native else 'portdev=') + token
    req = urllib.request.Request(origin + path, None if data is None else json.dumps(data).encode(), headers=headers)
    client = client or urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with client.open(req, timeout=80) as r:
        raw = r.read()
        if '/content/' in path or path.startswith('/r/'):
            return raw
        return json.loads(raw)


def state_equal(a, b):
    return {k:v for k,v in a.items() if k!='height'} == {k:v for k,v in b.items() if k!='height'}


def crash(*workers):
    for p in workers:
        os.killpg(p.pid, signal.SIGKILL)
    for p in workers:
        check(p.wait(10) == -signal.SIGKILL, 'expected a hard stop')


def interrupt_upload(url, root, lab, token, ident):
    raw = b'u' * (216 * 1024)
    row = {'name':'demo.txt', 'mime':'text/plain', 'data':base64.b64encode(raw).decode(), 'id':ident, 'expected':2}
    file = root / 'realm/live/ledger.sqlite'
    db = sqlite3.connect(file.as_uri() + '?mode=ro', uri=True)
    try:
        before = db.execute('SELECT height FROM tip').fetchone()[0]
        with concurrent.futures.ThreadPoolExecutor() as pool:
            future = pool.submit(request, url, '/api/files', row, token)
            for _ in range(600):
                if db.execute('SELECT height FROM tip').fetchone()[0] > before:
                    crash(lab)
                    break
                time.sleep(.025)
            else:
                raise RuntimeError('upload did not reach Begin')
            try:
                future.result()
            except OSError:
                return
            raise RuntimeError('interrupted upload reported success')
    finally:
        db.close()


def exercise(root):
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        drive, desk = list(pool.map(lambda n: fixture(root, n), [False, True]))
    print('PASS signed history import and two cold boots per ledger', flush=True)
    jar = http.cookiejar.CookieJar()
    browser = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(jar))
    d, n = drive['token'], desk['token']
    first, second = desk['value']
    blob = b'updated version' * 1700
    updated = {'id':drive['file'], 'expected':1, 'name':'demo.txt', 'mime':'text/plain',
               'data':base64.b64encode(blob).decode()}

    def originals(url):
        check(request(url, '/native/proof/1') == desk['proof'], 'historical proof')
        check(request(url, '/api/content/' + drive['file'] + '/1') == drive['data'], 'original drive bytes')
        check(request(url, '/native/content/' + desk['file'] + '/1') == desk['data'], 'original native bytes')
        check(request(url, '/api/state', token=d)['address'] == drive['value']['address'], 'drive wallet')
        check(request(url, '/native/state/0', token=n)['users'] == desk['value'], 'wallet pair')
        check(request(url, '/api/state')['address'] is None and not request(url, '/native/state/1')['users'],
              'anonymous session isolation')
        check(b'Payment' in request(url, '/r/demo/portleaf/v1:en/request/1'), 'Gnoweb')

    with stack(root) as (url, lab, native):
        originals(url)
        others = [request(url, path, {}, client=browser) for path in ('/api/start', '/native/start')]
        check(others[0]['address'] != drive['value']['address'] and others[1]['users'] != desk['value'], 'wallet isolation')
        check(len(jar) == 2 and all(c.expires and c.expires >= time.time() + COOKIE_AGE - 30 for c in jar),
              'missing persistent cookie')
        request(url, '/api/files', updated, d)
        request(url, '/api/swap', dict(asset='PORT', amount=31, minimum=1), d)
        account = request(url, '/api/state', token=d)
        check(len(account['activity']) == 2, 'activity history')
        doc = dict(actor=0, address=first, file=desk['file'], revision=1, name='demo.txt',
                   mime='text/plain', content=updated['data'])
        request(url, '/native/document', doc, n)
        bill = request(url, '/native/request', dict(actor=0, address=first, file=desk['file'],
                                                    revision=2, ugnot='912345', minutes=30), n)['invoice']
        args = {k:bill[k] for k in ('id', 'reference', 'recipient', 'ugnot')}
        receipt = request(url, '/native/pay', dict(actor=1, address=second, **args), n)
        check(receipt['invoice']['height'] > desk['proof']['height'], 'reused height')
        crash(native, lab)
    print('PASS issued wallets and committed writes, hard stop after payment', flush=True)

    def verify(url):
        originals(url)
        check(request(url, '/api/content/' + drive['file'] + '/2') == blob, 'revised drive bytes')
        check(request(url, '/native/content/' + desk['file'] + '/2') == blob, 'revised native bytes')
        check(request(url, '/api/start', {}, client=browser)['address'] == others[0]['address'], 'new drive account')
        check(request(url, '/native/start', {}, client=browser) == others[1], 'new payment pair')
        proof = request(url, '/native/proof/' + str(bill['id']))
        check(proof['invoice'] == receipt['invoice'] and proof['hash'] == receipt['receipts'][0]['hash'], 'new proof')
        check(state_equal(account, request(url, '/api/state', token=d)), 'wallet, swap and activity changed')
        return [request(url, '/native/state/' + str(i), token=n) for i in (0, 1)]

    with stack(root) as (url, lab, _):
        balances = verify(url)
        interrupt_upload(url, root, lab, d, drive['file'])
    print('PASS restored latest transaction and interrupted a multipart revision', flush=True)
    # The checkpoint watcher cuts power after Begin, before any Append.
    # The persisted v2, activity and deposit must survive unchanged. Begin and
    # the recovery Cancel each pay one fee, visible in the dev balance now.
    account['uploadTerms']['balance'] -= 2 * DEV_FEE
    with stack(root) as (url, _, _):
        check(all(state_equal(x,y) for x,y in zip(verify(url), balances)), 'balance mismatch')
        row = request(url, '/api/files', dict(updated, expected=2, data='b2s='), d)
        check(row['file']['revision'] == 3, 'could not resume editing')
        account = request(url, '/api/state', token=d)
        request(url, '/native/request', dict(actor=1, address=second, ugnot='101', minutes=10), n)
    print('PASS interrupted draft cleanup and additional writes from original signers', flush=True)
    restore = root / 'restored'
    for role in ('realm', 'native'):
        cold = max((root / role / 'snapshots').iterdir(), key=lambda p: p.stat().st_mtime_ns)
        copy = restore / role / 'snapshots' / cold.name
        shutil.copytree(cold, copy)
        shutil.copytree(root / role / 'credential', restore / role / 'credential')
        key = (restore / role / 'credential/ledger-key').read_bytes()
        damaged = copy / 'live/history.json'
        raw = damaged.read_bytes()
        damaged.write_bytes(b'[]')
        try:
            restore_backup(restore / role, role, key, cold.name)
        except RuntimeError:
            pass
        else:
            raise RuntimeError('accepted corrupt snapshot')
        damaged.write_bytes(raw)
        restore_backup(restore / role, role, key, cold.name)
        try:
            restore_backup(restore / role, role, key, cold.name)
        except RuntimeError:
            pass
        else:
            raise RuntimeError('overwrote existing ledger')
    with stack(restore) as (url, _, _):
        verify(url)
        check(request(url, '/api/content/' + drive['file'] + '/3') == b'ok', 'restored edit')
        check(request(url, '/native/state/1', token=n)['requests'] == 3, 'restored payment request')
    print('PASS rejected damaged snapshots and overwrites, restored real cold backups at new paths', flush=True)
    for role in ('realm','native'):
        path = restore / role / 'live'
        key = (restore / role / 'credential/ledger-key').read_bytes()
        def must_fail(pw):
            try:
                Ledger(path, role, pw).close()
            except (RuntimeError, OSError, sqlite3.DatabaseError):
                return
            raise RuntimeError('startup accepted mismatched storage')
        must_fail(b'x' * 64 + b'\n')
        with contextlib.closing(Ledger(path, role, key)):
            must_fail(key)
        for item in ('history.json', 'keys/data/keys.db/CURRENT', 'chain/db/state.db/CURRENT', 'ledger.sqlite'):
            lost = path / item
            lost.rename(path / 'missing')
            must_fail(key)
            check(not lost.exists(), 'unexpected silent initialization')
            (path / 'missing').rename(lost)
    print('PASS missing files, wrong credentials and duplicate writer refused', flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    for name in ('gnodev','gnokey','portleaf-node','gnoweb'):
        check(shutil.which(name), 'missing ' + name)
    for name in ('STATE_DIRECTORY','CREDENTIALS_DIRECTORY','PORT_ORIGIN'):
        os.environ.pop(name, None)
    with tempfile.TemporaryDirectory(prefix='portleaf-disk-test-') as folder:
        exercise(Path(folder))
