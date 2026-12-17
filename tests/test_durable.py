import base64
import hashlib
from pathlib import Path
import secrets
import sqlite3
import tempfile
import threading
from unittest import TestCase
from unittest.mock import Mock, patch

from durable import COOKIE_AGE, Ledger, SCHEMA, SessionBook, private, seal, token_hash
from ledger_admin import file_digests, restore
from port import Problem, UnfundedDraft


class StateTests(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.store = Ledger.__new__(Ledger)
        self.store.root = self.root
        self.store.lock = threading.RLock()
        self.store.db = sqlite3.connect(self.root / 'ledger.sqlite')
        self.addCleanup(self.store.db.close)
        self.store.db.executescript(SCHEMA)
        self.store.history = []
        self.token = secrets.token_hex(32)
        self.address = 'g1' + 'a' * 38

    def test_only_digests_persist(self):
        session = {'address': self.address, 'activity': [{'id': 17}]}
        book = SessionBook(self.store)
        book[self.token] = session
        loaded = SessionBook(self.store)
        self.assertIsNone(loaded.get(token_hash(self.token)))
        self.assertIsNone(loaded.get(None))
        self.assertEqual(loaded.get(self.token), session)
        self.assertNotIn(self.token.encode(), (self.root / 'ledger.sqlite').read_bytes())

    def test_payment_session_idle_expiry(self):
        with patch('durable.time.time', return_value=100):
            book = SessionBook(self.store)
            book[self.token] = [self.address, 'g1' + 'b' * 38]
        with patch('durable.time.time', return_value=COOKIE_AGE):
            self.assertEqual(SessionBook(self.store).get(self.token)[0], self.address)
        with patch('durable.time.time', return_value=COOKIE_AGE + 101):
            self.assertEqual(len(SessionBook(self.store)), 1)
        with patch('durable.time.time', return_value=3 * COOKIE_AGE):
            self.assertIsNone(SessionBook(self.store).get(self.token))
            self.assertEqual(len(SessionBook(self.store)), 0)
            self.assertEqual(self.store.db.execute('SELECT count(*) FROM sessions').fetchone(), (1,))

    def test_old_hash_is_not_valid_at_a_new_height(self):
        raw = b'signed'
        h = base64.b64encode(hashlib.sha256(raw).digest()).decode()
        block = {'header': {'chain_id':'dev', 'height':'3'},
                 'data': {'txs':[base64.b64encode(raw).decode()]}}
        self.assertEqual(Ledger.txhash(block, 3), h)
        with self.assertRaises(RuntimeError):
            Ledger.txhash(block, 2)
        self.store.checkpoint(3, h)
        peer = Mock()
        peer._rpc.return_value = {'sync_info': {'latest_block_height': 2}}
        with self.assertRaisesRegex(RuntimeError, 'rolled back'):
            self.store.verify(peer)
        block['data']['txs'] = ['ZWxzZQ==']
        peer._rpc.side_effect = [{'sync_info': {'latest_block_height': 4}}, {'block':block}]
        with self.assertRaisesRegex(RuntimeError, 'rolled back'):
            self.store.verify(peer)

    def test_imported_blocks_and_later_blocks(self):
        self.store.history = [{'height': 1, 'time': '2026-01-01T00:00:00Z', 'txs': ['YWJj']}]
        peer = Mock()
        first = self.store.block(peer, 1)
        self.assertEqual(first['header']['time'], self.store.history[0]['time'])
        peer._rpc.assert_not_called()
        peer._rpc.return_value = {'block':'later'}
        self.assertEqual(self.store.block(peer, 2), 'later')
        peer._rpc.assert_called_once_with('/block?height=2')

    def test_recover_draft_only_for_exact_owner_and_revision(self):
        peer = Mock()
        ident, sha = '0' * 32, '1' * 64
        self.store.begin_upload(self.address, ident, 4, sha)
        draft = {'owner':self.address, 'revision':4, 'digest':sha}
        for change in ({'revision':3}, {'owner':'other'}, {'digest':'f' * 64}):
            peer.draft.return_value = {**draft, **change}
            with self.assertRaisesRegex(RuntimeError, 'draft conflict'):
                self.store.recover_upload(peer)
            peer._call.assert_not_called()
        peer.draft.side_effect = [draft, None]
        self.store.recover_upload(peer)
        self.store.recover_upload(peer)
        peer._call.assert_called_once_with(self.address, 'Cancel', ident, 4, sha)

    def test_finish_acknowledged_publish_after_interruption(self):
        self.store.begin_upload(self.address, '0' * 32, 3, '1' * 64)
        peer = Mock()
        peer.draft.return_value = None
        self.store.recover_upload(peer)
        peer._call.assert_not_called()
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM upload').fetchone(), (0,))

    def test_only_a_verified_underfunded_marker_can_be_deferred(self):
        peer = Mock()
        ident, digest = 'a'*32, 'b'*64
        info = {'owner': self.address, 'revision': 1, 'digest': digest}
        self.store.begin_upload(self.address, ident, 1, digest)
        peer.draft.return_value = info
        peer._call.side_effect = Problem('transaction')
        with self.assertRaisesRegex(Problem, 'transaction'):
            self.store.recover_upload(peer)
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM upload').fetchone(), (1,))
        peer._call.side_effect = UnfundedDraft('balance')
        self.store.recover_upload(peer)
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM upload').fetchone(), (0,))
        self.assertEqual(self.store.db.execute('SELECT * FROM pending_cleanup').fetchall(),
                         [(self.address, ident, 1, digest)])
        peer.reset_mock()
        self.store.retry_cleanup(peer, 'g1'+'b'*38)
        peer.draft.assert_not_called()
        peer.draft.return_value = dict(info, digest='e'*64)
        with self.assertRaisesRegex(RuntimeError, 'draft conflict'):
            self.store.retry_cleanup(peer)
        peer._call.assert_not_called()
        peer._call.side_effect = None
        peer.draft.side_effect = [info, None]
        self.store.retry_cleanup(peer, self.address)
        self.store.retry_cleanup(peer)
        peer._call.assert_called_once_with(self.address, 'Cancel', ident, 1, digest)
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM pending_cleanup').fetchone(), (0,))

    def test_wrong_ledger_or_changed_history_does_not_match(self):
        for name in ('genesis.json', 'history.json'):
            (self.root / name).write_text('{}')
        def compute(key=b'one', role='native'):
            return seal(key, self.root, role, self.address)
        value = compute()
        self.assertNotEqual(value, compute(role='realm'))
        self.assertNotEqual(value, compute(key=b'two'))
        (self.root / 'history.json').write_text('[]')
        self.assertNotEqual(value, compute())

    def test_no_new_store_on_missing_database(self):
        empty = self.root / 'empty'
        empty.mkdir(mode=0o700)
        (empty / 'writer.lock').touch()
        with self.assertRaises(sqlite3.OperationalError):
            Ledger(empty, 'native', b'key')
        self.assertFalse((empty / 'ledger.sqlite').exists())

    def test_restore_only_valid_snapshot_names_without_overwrite(self):
        for name in ('..', '/', 'live', '../live', '0' * 20 + '-' + 'a' * 24 + '/..'):
            with self.assertRaisesRegex(RuntimeError, 'identifier'):
                restore(self.root, 'native', b'key', name)
        (self.root / 'live').mkdir(mode=0o700)
        with self.assertRaisesRegex(RuntimeError, 'overwrite'):
            restore(self.root, 'native', b'key', '0' * 20 + '-' + '0' * 24)

    def test_private_snapshot_does_not_follow_links(self):
        folder = self.root / 'copy'
        folder.mkdir(mode=0o700)
        (folder / 'escape').symlink_to(self.root / 'ledger.sqlite')
        with self.assertRaisesRegex(RuntimeError, 'link'):
            file_digests(folder)
        folder.chmod(0o755)
        with self.assertRaisesRegex(RuntimeError, 'private'):
            private(folder)
