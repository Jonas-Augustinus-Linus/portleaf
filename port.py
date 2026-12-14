"""Local development chain adapter. It only connects to its own loopback gnodev."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unicodedata
import urllib.request

ROOT = Path(__file__).resolve().parent
REALM = "gno.land/r/demo/portleaf"
MAX_BYTES = 256 * 1024
CHUNK = 12 * 1024
ID = re.compile("[0-9a-f]{32}")


class Problem(Exception):
    """Safe error code. Never pass node logs or arguments to clients."""


def check_file(name, mime, raw):
    if not isinstance(name, str) or not name.strip() or len(name.encode()) > 128 or any(
        c in '/"\\' or unicodedata.category(c)[0] == 'C' for c in name
    ):
        raise Problem("name")
    if not 0 < len(raw) <= MAX_BYTES:
        raise Problem("size")
    allowed = {
        "text/plain": b'\x00' not in raw,
        "application/pdf": raw.startswith(b'%PDF-'),
        "image/png": raw.startswith(b'\x89PNG\r\n\x1a\n'),
        "image/jpeg": raw.startswith(b'\xff\xd8\xff'),
        "image/webp": raw.startswith(b'RIFF') and raw[8:12] == b'WEBP',
        "image/gif": raw.startswith((b'GIF87a', b'GIF89a')),
        "video/mp4": raw[4:8] == b'ftyp',
        "video/webm": raw.startswith(b'\x1aE\xdf\xa3'),
        "application/octet-stream": True,
    }
    if not isinstance(mime, str) or not allowed.get(mime):
        raise Problem("format")
    if mime == "text/plain":
        try:
            raw.decode('utf-8')
        except UnicodeError:
            raise Problem("format") from None


class DevNode:
    realm = REALM
    folder = "realm"

    def __init__(self, *, web_port=None):
        if web_port is not None and (type(web_port)!=int or not 1024<=web_port<=65535):
            raise ValueError("invalid gnoweb port")
        web = ["-no-web"] if web_port is None else [
            "-web-listener", "127.0.0.1:"+str(web_port),
            "-web-home", self.realm.removeprefix("gno.land"),
            "-web-html=false", "-web-analytics=false",
        ]
        self.lock = threading.RLock()
        self.home = tempfile.TemporaryDirectory(prefix="portleaf-")
        self.keytool = shutil.which("gnokey")
        self.proc = None
        self.password = (secrets.token_urlsafe(32) + "\n").encode()
        self.treasury = self._key()
        self.client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.rpc = "127.0.0.1:" + str(sock.getsockname()[1])
        try:
            self.proc = subprocess.Popen([
                "gnodev", "local", "-home", self.home.name, "-root", os.environ["GNOROOT"],
                "-chain-id", "dev", "-no-watch", "-unsafe-api=false", *web,
                "-node-rpc-listener", self.rpc, "-add-account", self.treasury + "=1000000000000ugnot",
                str(ROOT / self.folder)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, cwd=ROOT)
            for _ in range(120):
                if self.proc.poll() is not None:
                    raise Problem("node_start")
                try:
                    if self.state(None)['chain'] == 'dev':
                        return
                except urllib.error.HTTPError as error:
                    error.close()
                except (OSError, ValueError, KeyError, Problem):
                    pass
                time.sleep(.12)
            raise Problem("node_start")
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(4)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        self.home.cleanup()

    def _key(self):
        response = subprocess.run(
            [self.keytool, "add", "-home", self.home.name, "-insecure-password-stdin",
             "-nobackup", secrets.token_hex(10)], input=self.password * 2,
            capture_output=True, timeout=15)
        addr = re.search(rb"\bg1[a-z0-9]{38}\b", response.stdout + response.stderr)
        if not addr or response.returncode:
            raise Problem('account')
        return addr[0].decode()

    def _rpc(self, path):
        if self.proc.poll() is not None:
            raise Problem("node")
        with self.client.open('http://' + self.rpc + path, timeout=12) as response:
            if response.url != 'http://' + self.rpc + path:
                raise Problem('node')
            return json.load(response)['result']

    def render(self, path):
        data = (self.realm + ':' + path).encode().hex()
        base = self._rpc('/abci_query?path=%22vm%2Fqrender%22&data=0x' + data)['response']['ResponseBase']
        if base.get('Error') is not None or not isinstance(base.get('Data'), str):
            raise Problem('read')
        return base64.b64decode(base['Data'], validate=True).decode()

    def state(self, who):
        data = json.loads(self.render('state/' + (who or '-')))
        if data.get('chain') != 'dev':
            raise Problem("network")
        data.update(address=who, realm=self.realm, limit=MAX_BYTES)
        return data

    def _tx(self, who, action, args):
        if self._rpc('/status')['node_info']['network'] != 'dev':
            raise Problem('network')
        cmd = [self.keytool, 'maketx', action, '-home', self.home.name, '-insecure-password-stdin',
               '-remote', self.rpc, '-chainid', 'dev', '-gas-wanted', '300000000',
               '-gas-fee', '300000ugnot', *args, who]
        result = subprocess.run(cmd, input=self.password, timeout=35, capture_output=True)
        text = (result.stdout + result.stderr).decode(errors='replace')
        height = re.search(r'HEIGHT:\s+(\d+)', text)
        receipt = re.search(r'TX HASH:\s+(\S+)', text)
        if result.returncode or not height or not receipt or 'OK!' not in text:
            raise Problem("transaction")
        return {"height": int(height[1]), "hash": receipt[1]}

    def _call(self, who, name, *values):
        args = ['-max-deposit', '100000000ugnot', '-pkgpath', self.realm, '-func', name]
        for value in values:
            args += ['-args', str(value)]
        return dict(self._tx(who, "call", args), action=name)

    def open_account(self):
        with self.lock:
            # Only disposable development coins, sent from a fresh, isolated genesis.
            who = self._key()
            self._tx(self.treasury, 'send', ['-to', who, '-send', '1000000000ugnot'])
            self._call(who, 'Faucet')
            return who

    def quote(self, asset, amount):
        if asset not in ('PORT','TIDE') or type(amount) != int or not 1 <= amount <= 1000000:
            raise Problem('amount')
        return int(self.render('quote/' + asset + '/' + str(amount)))

    def swap(self, who, asset, amount, minimum):
        with self.lock:
            if type(minimum) != int or minimum < 1 or minimum > self.quote(asset, amount):
                raise Problem('quote')
            if not who or self.state(who)['swap'][asset.lower()] < amount:
                raise Problem('balance')
            receipt = self._call(who, 'Swap', asset, amount, minimum)
            return {'state': self.state(who), 'receipts': [receipt]}

    def manifest(self, ident, rev):
        if not isinstance(ident, str) or not ID.fullmatch(ident) or type(rev) != int or not 0 <= rev <= 2147483647:
            raise Problem('file')
        return json.loads(self.render('manifest/' + ident + '/' + str(rev)))

    def read_file(self, ident, rev):
        info = self.manifest(ident, rev)
        if not info:
            raise Problem('file')
        pieces = (self.render('chunk/%s/%s/%s' % (ident,info['revision'],i)) for i in range(info['chunks']))
        data = b''.join(base64.b64decode(part, validate=True) for part in pieces)
        if len(data) != info['size'] or hashlib.sha256(data).hexdigest() != info['digest']:
            raise Problem('digest')
        return info, data

    def store(self, who, name, mime, raw, ident='', expected=0):
        check_file(name, mime, raw)
        if not who or type(expected) != int or not 0 <= expected < 2147483647:
            raise Problem('file')
        with self.lock:
            if ident:
                earlier = self.manifest(ident, expected)
                current = self.manifest(ident, 0)
                if not earlier or not current or current['owner'] != who or current['revision'] != expected:
                    raise Problem('conflict')
            elif ident == '' and expected == 0:
                ident = secrets.token_hex(16)
            else:
                raise Problem('file')
            rev = expected + 1
            sha = hashlib.sha256(raw).hexdigest()
            receipts = [self._call(who, 'Begin', ident, expected, name, mime, len(raw), sha)]
            try:
                for i, pos in enumerate(range(0,len(raw),CHUNK)):
                    encoded = base64.b64encode(raw[pos:pos+CHUNK]).decode()
                    receipts.append(self._call(who, 'Append', ident, rev, i, encoded, sha))
                receipts.append(self._call(who, 'Publish', ident, rev, sha))
            except (Problem,subprocess.TimeoutExpired):
                # A cancelled draft leaves the last published version intact.
                if self.manifest(ident, rev) is None:
                    self._call(who, 'Cancel', ident, rev, sha)
                raise
            info, read_back = self.read_file(ident, rev)
            if read_back != raw:
                raise Problem('digest')
            return {'file':info, 'receipts':receipts, 'state':self.state(who)}
