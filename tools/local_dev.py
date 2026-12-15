#!/usr/bin/env python3
"""Start three disposable Gno chains with the loopback dashboard, without any Telegram credential."""
from contextlib import ExitStack, contextmanager
from pathlib import Path
import argparse
import json
import os
import shutil
import signal
import socket
import sys
import tempfile
import threading
import urllib.request as web

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))

from gateway import make_gateway
from native_server import make_server as make_native
from server import make_server as make_lab
from journal_server import make_server as make_journal


def spare():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        return s.getsockname()[1]


@contextmanager
def preview(*,spare_ports=False,public=False):
    """Own the servers for one run, including cleanup on a failed check."""
    def port(standard):
        return 0 if spare_ports else standard
    with ExitStack() as stack:
        def serve(app):
            if hasattr(app,'node'):stack.callback(app.node.close)
            else:stack.callback(app.alerts.close)
            stack.callback(app.server_close)
            threading.Thread(target=app.serve_forever,daemon=True).start()
            stack.callback(app.shutdown)
            return app.server_port
        storage=stack.enter_context(tempfile.TemporaryDirectory(prefix='portleaf-local-'))
        print('Preparing private Gno test data…',flush=True)
        lab=serve(make_lab(port(8186)))
        native=serve(make_native(port(8189),spare() if spare_ports else 8190))
        journal=serve(make_journal(port(8193)))
        hub=serve(make_gateway(port(8188),lab,storage,native_port=native,journal_port=journal,preview=public))
        url='http://127.0.0.1:'+str(hub)
        yield url


def smoke(url):
    client=web.build_opener(web.ProxyHandler({}))
    def read(path):
        with client.open(url+path,timeout=12) as r:
            if r.headers.get('X-Content-Type-Options')!='nosniff':raise RuntimeError('headers')
            return r.read()
    if b'/hub-ko.json' not in read('/?lang=ko'):raise RuntimeError('dashboard')
    for path,realm in [('/api/state','gno.land/r/demo/portleaf'),('/native/state/0','gno.land/r/demo/portleaf/v1'),('/journal/state/0','gno.land/r/demo/portleaf/journal')]:
        d=json.loads(read(path))
        if (d['chain'],d['realm'])!=('dev',realm):raise RuntimeError('unexpected chain')
    if b'Pay(id, recipient, ugnot, fingerprint)' not in read('/r/demo/portleaf/v1:en/functions'):
        raise RuntimeError('native page')
    print('PASS three isolated Gno ledgers, gateway and native page',flush=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--smoke',action='store_true',help='Use spare loopback ports, read all three chains and exit')
    parser.add_argument('--demo',action='store_true',help='Run locally with public demo restrictions')
    opts=parser.parse_args()
    os.umask(0o077)
    os.environ.pop('PORT_ORIGIN',None)
    if not all(shutil.which(cmd) for cmd in ['gnodev','gnokey']) or not os.environ.get('GNOROOT') or not Path(os.environ['GNOROOT']).is_dir():
        parser.error('Set GNOROOT and put matching gnokey and gnodev binaries on PATH.')
    stop=threading.Event()
    for sig in (signal.SIGTERM,signal.SIGINT):signal.signal(sig,lambda *_:stop.set())
    with preview(spare_ports=opts.smoke,public=opts.demo) as url:
        if opts.smoke:
            smoke(url)
            return
        print('Portleaf · '+url+' · CTRL+C resets all three test chains.',flush=True)
        stop.wait()


if __name__=='__main__':main()
