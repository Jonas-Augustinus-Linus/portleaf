"""Local development chain adapter. Only its own loopback Gno node is reachable."""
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

# Per-call upper bounds on the local dev ledgers, in micro TEST GNOT.
# Keep a separate Cancel allowance even if the final call uses up its fee.
DEV_GAS = 300_000_000
DEV_FEE = (DEV_GAS + 999) // 1000
STORAGE_PER_BYTE = 100
HEADER_CAP = 4096 * STORAGE_PER_BYTE
PART_CAP = 1024 * STORAGE_PER_BYTE
CANCEL_CAP = 1000
LEGACY_CANCEL_GAS = 25_000_000


class Problem(Exception):
    """Safe error code. Never pass node logs or arguments to clients."""


class UnfundedDraft(Problem):
    """Only raised before signing cleanup of an unfunded legacy draft."""


def upload_terms():
    return dict(part=CHUNK, fee=DEV_FEE, perByte=STORAGE_PER_BYTE, fixedCap=2*HEADER_CAP,
                partCap=PART_CAP, cancelReserve=DEV_FEE+CANCEL_CAP)


def upload_budget(size):
    """Return the admission balance, not a prediction of the final debit."""
    if type(size) is not int or not 0 < size <= MAX_BYTES:
        raise Problem("size")
    parts = (size + CHUNK - 1) // CHUNK
    return ((parts + 2) * DEV_FEE + 2 * HEADER_CAP + parts * PART_CAP +
            size * STORAGE_PER_BYTE + DEV_FEE + CANCEL_CAP)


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

    def __init__(self, *, web_port=None, ledger=None, password=None):
        if web_port is not None and (type(web_port)!=int or not 1024<=web_port<=65535):
            raise ValueError("invalid gnoweb port")
        web = ["-no-web"] if web_port is None else [
            "-web-listener", "127.0.0.1:"+str(web_port),
            "-web-home", self.realm.removeprefix("gno.land"),
            "-web-html=false", "-web-analytics=false",
        ]
        self.lock = threading.RLock()
        self.ledger = ledger
        self.home = None if ledger else tempfile.TemporaryDirectory(prefix="portleaf-")
        self.key_home = str(ledger.home) if ledger else self.home.name
        self.keytool = shutil.which("gnokey")
        self.proc = self.web_proc = None
        self.password = ledger.key if ledger else password or (secrets.token_urlsafe(32) + "\n").encode()
        self.client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.rpc = "127.0.0.1:" + str(sock.getsockname()[1])
        try:
            self.treasury = ledger.treasury if ledger else self._key()
            if ledger and ledger.folder != self.folder:
                raise Problem('network')
            command = ledger.command(self.rpc) if ledger else [
                "gnodev", "local", "-home", self.key_home, "-root", os.environ["GNOROOT"],
                "-chain-id", "dev", "-no-watch", "-unsafe-api=false", *web,
                "-node-rpc-listener", self.rpc, "-add-account", self.treasury + "=1000000000000ugnot",
                str(ROOT / self.folder)]
            self.proc = self._spawn(command)
            for _ in range(450 if ledger else 120):
                if self.proc.poll() is not None:
                    raise Problem("node_start")
                try:
                    if self.state(None)['chain'] == 'dev' and (not ledger or
                            int(self._rpc('/status')['sync_info']['latest_block_height']) > len(ledger.history)):
                        break
                except urllib.error.HTTPError as error:
                    error.close()
                except (OSError, ValueError, KeyError, Problem):
                    pass
                time.sleep(.12)
            else:
                raise Problem("node_start")
            if ledger:
                ledger.verify(self)
                if web_port:
                    self._start_web(web_port)
        except BaseException:
            self.close()
            raise

    def _spawn(self, args):
        # Leave the lint workspace out of gnodev genesis. Optional realms need a checked deployer.
        return subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, cwd=self.ledger.root if self.ledger else self.key_home)

    def _start_web(self, port):
        url = '127.0.0.1:' + str(port)
        self.web_proc = self._spawn(['gnoweb', '-bind', url, '-remote', self.rpc, '-chainid', 'dev',
                                     '-html=false', '-with-analytics=false', '-no-index'])
        for _ in range(120):
            if self.web_proc.poll() is not None:
                break
            try:
                with self.client.open('http://' + url + self.realm.removeprefix('gno.land'), timeout=6) as r:
                    if r.status == 200 and b'md-renderer' in r.read(260001):
                        return
            except urllib.error.HTTPError as exc:
                exc.close()
            except OSError:
                pass
            time.sleep(.1)
        raise Problem("web_start")

    def close(self):
        for child in (self.web_proc, self.proc):
            if child and child.poll() is None:
                child.terminate()
                try:
                    child.wait(15)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
        if self.home:
            self.home.cleanup()
        if self.ledger:
            self.ledger.close()

    def _key(self):
        response = subprocess.run(
            [self.keytool, "add", "-home", self.key_home, "-insecure-password-stdin",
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

    def _query(self, mode, query):
        data = (self.realm + query).encode().hex()
        base = self._rpc('/abci_query?path=%22vm%2F' + mode + '%22&data=0x' + data)['response']['ResponseBase']
        if base.get('Error') is not None or not isinstance(base.get('Data'), str):
            raise Problem('read')
        return base64.b64decode(base['Data'], validate=True).decode()

    def render(self, path):
        return self._query('qrender', ':' + path)

    def draft(self, ident):
        if not ID.fullmatch(ident):
            raise Problem('file')
        raw = self._query('qeval_json', '.Draft("' + ident + '")')
        return json.loads(json.loads(raw)['results'][0]['V']['value'])

    def state(self, who):
        data = json.loads(self.render('state/' + (who or '-')))
        if data.get('chain') != 'dev':
            raise Problem("network")
        data.update(address=who, realm=self.realm, limit=MAX_BYTES,persistent=bool(getattr(self,'ledger',None)))
        return data

    def gas_limit(self, action, args):
        return DEV_GAS

    def _upload_balance(self, who):
        # Both versioned file ledgers use a dedicated signer with only ugnot.
        if not isinstance(who, str) or not re.fullmatch(r'g1[a-z0-9]{38}', who):
            raise Problem('wallet')
        path = '/abci_query?path=%22bank%2Fbalances%2F' + who + '%22'
        base = self._rpc(path)['response']['ResponseBase']
        if base.get('Error') is not None or not isinstance(base.get('Data'), str):
            raise Problem('read')
        try:
            raw = base64.b64decode(base['Data'], validate=True).decode('ascii').strip()
            value = json.loads(raw) if raw.startswith('"') else raw
        except ValueError:
            raise Problem('read') from None
        if value == '':
            return 0
        if not isinstance(value, str) or not re.fullmatch('[0-9]{1,19}ugnot', value):
            raise Problem('read')
        return int(value[:-5])

    def _tx(self, who, action, args, *, gas=None):
        if self._rpc('/status')['node_info']['network'] != 'dev':
            raise Problem('network')
        if gas is None:
            gas = self.gas_limit(action, args)
        cmd = [self.keytool, 'maketx', action, '-home', self.key_home, '-insecure-password-stdin',
               '-remote', self.rpc, '-chainid', 'dev', '-gas-wanted', str(gas),
               '-gas-fee', str((gas + 999) // 1000)+'ugnot', *args, who]
        result = subprocess.run(cmd, input=self.password, timeout=35, capture_output=True)
        text = (result.stdout + result.stderr).decode(errors='replace')
        height = re.search(r'HEIGHT:\s+(\d+)', text)
        receipt = re.search(r'TX HASH:\s+(\S+)', text)
        if result.returncode or not height or not receipt or 'OK!' not in text:
            raise Problem("transaction")
        result = {"height": int(height[1]), "hash": receipt[1]}
        if self.ledger:
            self.ledger.checkpoint(result['height'], result['hash'])
        return result

    def deposit_limit(self, name, values):
        if name in ('Begin', 'Publish'):
            return HEADER_CAP
        if name == 'Append':
            return PART_CAP + STORAGE_PER_BYTE * len(base64.b64decode(values[3], validate=True))
        if name == 'Cancel':
            return CANCEL_CAP
        return 100000000

    def _call(self, who, name, *values):
        args = ['-max-deposit', str(self.deposit_limit(name, values))+'ugnot', '-pkgpath', self.realm, '-func', name]
        for value in values:
            args += ['-args', str(value)]
        if name == 'Cancel' and self.ledger:
            # A marker from a previous release can predate the reserve. Allow
            # a smaller simulated cleanup on that signer. Never auto-fund it.
            remaining = self._upload_balance(who)
            if remaining < DEV_FEE:
                if remaining < LEGACY_CANCEL_GAS // 1000:
                    raise UnfundedDraft('balance')
                return dict(self._tx(who, "call", args, gas=LEGACY_CANCEL_GAS), action=name)
        return dict(self._tx(who, "call", args), action=name)

    def open_account(self):
        with self.lock:
            # Only development coins, funded by this isolated ledger.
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
            if self.ledger:
                self.ledger.recover_upload(self)
                self.ledger.retry_cleanup(self, who)
            # One writer holds the lock through the last call. Reject before
            # creating a marker or paying for a partial version.
            before = self._upload_balance(who)
            if before < upload_budget(len(raw)):
                raise Problem('balance')
            if self.ledger:
                self.ledger.begin_upload(who, ident, rev, sha)
            try:
                receipts = [self._call(who, 'Begin', ident, expected, name, mime, len(raw), sha)]
                for i, pos in enumerate(range(0,len(raw),CHUNK)):
                    encoded = base64.b64encode(raw[pos:pos+CHUNK]).decode()
                    receipts.append(self._call(who, 'Append', ident, rev, i, encoded, sha))
                receipts.append(self._call(who, 'Publish', ident, rev, sha))
            except (Problem,subprocess.TimeoutExpired):
                # A cancelled draft leaves the last published version intact.
                if self.ledger:
                    self.ledger.recover_upload(self)
                elif self.draft(ident):
                    self._call(who, 'Cancel', ident, rev, sha)
                raise
            if self.ledger:
                self.ledger.finish_upload()
            info, read_back = self.read_file(ident, rev)
            if read_back != raw:
                raise Problem('digest')
            result = {'file':info, 'receipts':receipts, 'state':self.state(who)}
            if self.realm == REALM:
                # No other upload or swap can spend this dev account while
                # we hold the writer lock. Optional receipt enrichment must
                # never make an acknowledged Publish look like a failed write.
                try:
                    result['debit'] = before - self._upload_balance(who)
                except (KeyError, OSError, Problem, ValueError):
                    pass
            return result
