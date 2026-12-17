"""Local-only disk state for one Portleaf dev ledger. No HTTP or public-chain client."""
import base64
import contextlib
import fcntl
import hashlib
import hmac
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import sqlite3
import subprocess
import threading
import time

from port import UnfundedDraft

COOKIE_AGE = 90 * 86400
ADDRESS = re.compile(r'g1[a-z0-9]{38}')
TOKEN = re.compile(r'[a-f0-9]{64}')
ROLE = {'realm': 'gno.land/r/demo/portleaf', 'native': 'gno.land/r/demo/portleaf/v1',
        'journal': 'gno.land/r/demo/portleaf/journal'}
SCHEMA = """
CREATE TABLE identity(role TEXT PRIMARY KEY, treasury TEXT, seal TEXT);
CREATE TABLE sessions(token_hash TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE tip(id INTEGER PRIMARY KEY CHECK(id=1), height INTEGER, txhash TEXT);
CREATE TABLE upload(id INTEGER PRIMARY KEY CHECK(id=1), who TEXT, file TEXT, revision INTEGER, digest TEXT);
"""


def require(condition, reason):
    if not condition:
        raise RuntimeError('Portleaf storage: ' + reason)


def private(directory):
    path = Path(directory)
    require(path.is_absolute() and not path.is_symlink() and path.is_dir()
            and path.stat().st_uid == os.geteuid() and path.stat().st_mode & 0o077 == 0,
            'expected service-owned private directory')
    return path


def service_directory():
    # systemd DynamicUser may present the service-owned directory via /var/lib/private.
    return private(Path(os.environ['STATE_DIRECTORY']).resolve(strict=True))


def notify_ready():
    target = os.getenv('NOTIFY_SOCKET')
    if target:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as notify:
            notify.connect('\0' + target[1:] if target.startswith('@') else target)
            notify.sendall(b'READY=1')


def password_from_service():
    key = (Path(os.environ['CREDENTIALS_DIRECTORY']) / 'ledger-key').read_bytes()
    require(re.fullmatch(rb'[a-f0-9]{64}\n', key), 'invalid service credential')
    return key


def wallet_set(home):
    require((home / 'data/keys.db/CURRENT').is_file(), 'missing wallet database')
    result = subprocess.run(['gnokey', 'list', '-home', str(home)],
                            capture_output=True, timeout=30, check=True)
    rows = (result.stdout + result.stderr).decode()
    found = re.findall(r'\(local\) - addr: (g1[a-z0-9]{38}) pub:', rows)
    require(found and len(found) == len(set(found)), 'invalid key inventory')
    return set(found)


def session_owners(folder, value):
    if folder in ('native', 'journal'):
        require(isinstance(value, list) and len(value) == 2 and value[0] != value[1], 'invalid wallet pair')
        return set(value)
    require(isinstance(value, dict) and isinstance(value['activity'], list) and len(value['activity']) <= 20,
            'invalid wallet record')
    return {value['address']}


def seal(key, root, folder, treasury):
    # Bind the service credential to this ledger, its genesis and the original signed blocks.
    digest = hmac.new(key, ('portleaf-v1/' + folder + '/' + treasury).encode(), 'sha256')
    for name in ('genesis.json', 'history.json'):
        with (root / name).open('rb') as f:
            digest.update(hashlib.file_digest(f, 'sha256').digest())
    return digest.hexdigest()


def token_hash(token):
    require(isinstance(token, str) and TOKEN.fullmatch(token), 'invalid browser session')
    return hashlib.sha256(token.encode('ascii')).hexdigest()


class WorkerHTTP(ThreadingHTTPServer):
    # Drain accepted requests on shutdown before closing the signer and Gno DB.
    daemon_threads = False

    def handle_error(self, *args):
        pass

    def service_actions(self):
        if any(p and p.poll() is not None for p in (self.node.proc, self.node.web_proc)):
            raise RuntimeError('Portleaf child stopped')


class SessionBook:
    """Keep browser bearer tokens out of storage. Only the digests reach SQLite."""
    def __init__(self, ledger=None, *, leaf=False):
        self.table = 'leaf_sessions' if leaf else 'sessions'
        self.ledger = ledger
        self.lock = threading.RLock()
        self.items = {}
        if ledger:
            for key, data, expires in ledger.db.execute('SELECT token_hash,value,expires FROM '+self.table):
                self.items[key] = (json.loads(data), expires)

    def __len__(self):
        with self.lock:
            now = time.time()
            return sum(exp > now for _, exp in self.items.values())

    def get(self, token):
        if not isinstance(token, str) or not TOKEN.fullmatch(token):
            return None
        with self.lock:
            key = token_hash(token)
            value, expires = self.items.get(key, (None, 0))
            now = int(time.time())
            if expires <= now:
                return None
            if self.ledger and expires <= now + COOKIE_AGE - 86400:
                self[token] = value
            return value

    def __setitem__(self, token, value):
        with self.lock:
            key = token_hash(token)
            expires = int(time.time()) + COOKIE_AGE
            if self.ledger:
                with self.ledger.transaction() as db:
                    db.execute('INSERT OR REPLACE INTO '+self.table+' VALUES(?,?,?)',
                               (key, json.dumps(value, separators=(',', ':')), expires))
            self.items[key] = (value, expires)


class Ledger:
    """Open existing state only. A bad mount, wrong key or missing DB must never mint a new wallet."""
    @classmethod
    def service(cls, folder):
        return cls(service_directory() / 'live', folder, password_from_service())

    def __init__(self, root, folder, key, *, bootstrap=False):
        self.root = private(root)
        self.home = self.root / 'keys'
        self.folder = folder
        self.key = key
        self.lock = threading.RLock()
        self.db = None
        self.handle = (self.root / 'writer.lock').open('rb')
        try:
            fcntl.flock(self.handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.db = sqlite3.connect((self.root / 'ledger.sqlite').as_uri() + '?mode=rw',
                                      uri=True, check_same_thread=False)
            self.db.execute('PRAGMA synchronous=FULL')
            require(self.db.execute('PRAGMA quick_check').fetchall() == [('ok',)], 'damaged session database')
            [(role, self.treasury, mac)] = self.db.execute('SELECT * FROM identity').fetchall()
            require(role == folder and ADDRESS.fullmatch(self.treasury) and
                    hmac.compare_digest(mac, seal(key, self.root, role, self.treasury)), 'ledger identity mismatch')
            self.history = json.loads((self.root / 'history.json').read_bytes())
            require(type(self.history) is list, 'bad block archive')
            self.owners = wallet_set(self.home)
            known = {self.treasury}
            for hashed, data in self.db.execute('SELECT token_hash,value FROM sessions'):
                owners = session_owners(folder, json.loads(data))
                require(TOKEN.fullmatch(hashed) and not owners.intersection(known), 'ambiguous session')
                known.update(owners)
            self.has_rewards = bool(self.db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='rewards'").fetchone())
            if self.has_rewards:
                require(folder == 'journal' and self.db.execute('SELECT version FROM rewards').fetchall() == [(2,)],
                        'invalid LEAF rewards ledger')
            self.has_leaf = bool(self.db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='leaf_sessions'").fetchone())
            if self.has_leaf:
                require(folder == 'journal', 'unexpected LEAF ledger')
                for hashed, data in self.db.execute('SELECT token_hash,value FROM leaf_sessions'):
                    owner = json.loads(data)
                    require(isinstance(owner, str) and ADDRESS.fullmatch(owner) and
                            TOKEN.fullmatch(hashed) and owner not in known, 'ambiguous LEAF session')
                    known.add(owner)
            require(known <= self.owners, 'missing signer')
            if not bootstrap:
                for name in ('blockstore', 'state', 'gnolang'):
                    require((self.root / 'chain/db' / (name + '.db') / 'CURRENT').is_file(), 'missing node database')
                require(self.db.execute('SELECT count(*) FROM tip').fetchone()[0] == 1, 'no committed tip')
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.db is not None:
            self.db.close()
            self.db = None
        self.handle.close()

    @contextlib.contextmanager
    def transaction(self):
        with self.lock, self.db:
            yield self.db

    def command(self, rpc):
        return ['portleaf-node', 'run', str(self.root / 'chain'), rpc.split(':')[1], str(self.root / 'genesis.json')]

    def block(self, node, height):
        if 1 <= height <= len(self.history):
            item = self.history[height - 1]
            require(item['height'] == height, 'wrong block index')
            return {'header': {'height': height, 'time': item['time'], 'chain_id': 'dev'},
                    'data': {'txs': item['txs']}}
        return node._rpc('/block?height=' + str(height))['block']

    @staticmethod
    def txhash(block, height):
        h = block['header']
        require(int(h['height']) == height and h['chain_id'] == 'dev', 'unexpected block')
        txs = block['data']['txs'] or []
        require(len(txs) <= 1, 'unexpected transaction count')
        if not txs:
            return ''
        return base64.b64encode(hashlib.sha256(base64.b64decode(txs[0], validate=True)).digest()).decode()

    def checkpoint(self, height, digest):
        with self.transaction() as db:
            db.execute('INSERT OR REPLACE INTO tip VALUES(1,?,?)', (height, digest))

    def verify(self, node):
        height = int(node._rpc('/status')['sync_info']['latest_block_height'])
        require(height > len(self.history), 'chain is behind imported state')
        row = self.db.execute('SELECT height,txhash FROM tip').fetchone()
        if row is not None:
            saved, digest = row
            require(len(self.history) < saved <= height and
                    self.txhash(self.block(node, saved), saved) == digest, 'chain rolled back')
        else:
            self.checkpoint(height, self.txhash(self.block(node, height), height))
        self.retry_cleanup(node)
        self.recover_upload(node)

    def begin_upload(self, who, ident, rev, sha):
        with self.transaction() as db:
            db.execute('INSERT INTO upload VALUES(1,?,?,?,?)', (who, ident, rev, sha))

    def finish_upload(self):
        with self.transaction() as db:
            db.execute('DELETE FROM upload')

    def recover_upload(self, node):
        # Only an interrupted multipart upload has a marker. A committed Publish always wins.
        with self.lock:
            row = self.db.execute('SELECT who,file,revision,digest FROM upload').fetchone()
        if not row:
            return
        if self._close_draft(node, row):
            self.finish_upload()
            return
        # Older releases could spend the last available gas on Begin/Append.
        # Retain that exact marker without monopolizing the sole writer slot.
        # The insert and the deletion are committed together. No balance is
        # topped up, and the original on-chain draft still belongs to who.
        with self.transaction() as db:
            db.execute('CREATE TABLE IF NOT EXISTS pending_cleanup('
                       'who TEXT PRIMARY KEY, file TEXT UNIQUE, revision INTEGER, digest TEXT)')
            db.execute('INSERT INTO pending_cleanup VALUES(?,?,?,?)', row)
            db.execute('DELETE FROM upload')

    def retry_cleanup(self, node, who=None):
        """Retry on startup or before that owner writes again. Never sign as another user."""
        with self.lock:
            if not self.db.execute("SELECT 1 FROM sqlite_master WHERE type='table' "
                                   "AND name='pending_cleanup'").fetchone():
                return
            sql = 'SELECT who,file,revision,digest FROM pending_cleanup'
            if who is None:
                rows = self.db.execute(sql).fetchall()
            else:
                rows = self.db.execute(sql+' WHERE who=?', (who,)).fetchall()
        for row in rows:
            if self._close_draft(node, row):
                with self.transaction() as db:
                    db.execute('DELETE FROM pending_cleanup WHERE who=? AND file=? AND revision=? AND digest=?', row)

    @staticmethod
    def _close_draft(node, row):
        who, ident, rev, sha = row
        require(ADDRESS.fullmatch(who) and re.fullmatch('[a-f0-9]{32}', ident) and
                1 <= rev <= 2147483647 and TOKEN.fullmatch(sha), 'invalid upload journal')
        draft = node.draft(ident)
        if draft:
            require((draft['owner'], draft['revision'], draft['digest']) == (who, rev, sha), 'draft conflict')
            try:
                node._call(who, 'Cancel', ident, rev, sha)
            except UnfundedDraft:
                return False
            require(node.draft(ident) is None, 'draft still open')
        return True
