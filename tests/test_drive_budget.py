"""Local Drive fee limits, including the allowance to clean up a draft."""
import base64
import unittest
from unittest.mock import Mock

from port import CHUNK, DEV_FEE, MAX_BYTES, DevNode, Problem, upload_budget, upload_terms
from tools.drive_lab import sha
from tools.drive_segments import PART, encode, unpack


class SegmentedRead(unittest.TestCase):
    def test_pinned_size_order_and_whole_digest(self):
        blocks = {1: b'a'*PART, 2: b'b'*PART, 3: b'xyz'}
        raw = blocks[1] + blocks[2] + blocks[3]
        manifest = dict(format='portleaf-lab-v1', size=len(raw), part=PART, ids=[1, 2, 3], sha256=sha(raw))
        self.assertEqual(unpack(encode(manifest), blocks.__getitem__), raw)
        for change in [dict(ids=[2, 1, 3]), dict(ids=[1, 3]), dict(ids=[True, 2, 3]),
                       dict(ids=[1, 2, 2]), dict(part=0), dict(size=1), dict(sha256='0'*64)]:
            with self.assertRaises(RuntimeError):
                unpack(encode({**manifest, **change}), blocks.__getitem__)
        blocks[3] = b'xyZ'
        with self.assertRaisesRegex(RuntimeError, 'hash'):
            unpack(encode(manifest), blocks.__getitem__)


class DriveBudget(unittest.TestCase):
    def setUp(self):
        self.node = DevNode.__new__(DevNode)
        self.node._rpc = Mock()
        self.user = 'g1'+'a'*38

    def test_caps_match_admission_balance_at_chunk_boundaries(self):
        terms = upload_terms()
        for size in [1, 300, 1024, CHUNK-1, CHUNK, CHUNK+1, 2*CHUNK, MAX_BYTES-1, MAX_BYTES]:
            n = (size+CHUNK-1)//CHUNK
            gas = (n+2)*DEV_FEE
            deposit = self.node.deposit_limit('Begin', []) + self.node.deposit_limit('Publish', [])
            for i in range(0, size, CHUNK):
                data = base64.b64encode(bytes(min(CHUNK, size-i)))
                deposit += self.node.deposit_limit('Append', [None, 1, i//CHUNK, data])
            cleanup = self.node.deposit_limit('Cancel', []) + DEV_FEE
            self.assertEqual(cleanup, terms['cancelReserve'])
            self.assertEqual(deposit, terms['fixedCap'] + n*terms['partCap'] + size*terms['perByte'])
            self.assertEqual(upload_budget(size), gas+deposit+cleanup)
        self.assertEqual(upload_budget(MAX_BYTES), 36787400)
        for n in [0, -1, True, 1.5, MAX_BYTES+1, None]:
            with self.assertRaisesRegex(Problem, 'size'):
                upload_budget(n)

    def test_invalid_accounts_and_bank_responses(self):
        for who in (None, 'g1'+'a'*38+'/', '', self.user.upper()):
            with self.assertRaisesRegex(Problem,'wallet'):
                self.node._upload_balance(who)
        self.node._rpc.assert_not_called()
        base = dict(Error=None)
        self.node._rpc.return_value = {'response':{'ResponseBase':base}}
        for raw in [b'"123ugnot"', b'123ugnot', b'  "123ugnot"\n']:
            base['Data'] = base64.b64encode(raw).decode()
            self.assertEqual(self.node._upload_balance(self.user), 123)
        for raw in [b'"123coin"', b'123ugnot,10leaf', b'-1ugnot', b'1.2ugnot', b'"\xff"', b'"']:
            base['Data'] = base64.b64encode(raw).decode()
            with self.assertRaisesRegex(Problem, 'read'):
                self.node._upload_balance(self.user)
        base.update(Data='!!!')
        with self.assertRaisesRegex(Problem, 'read'):
            self.node._upload_balance(self.user)
        base.update(Error='unavailable', Data='MTIzdWdub3Q=')
        with self.assertRaisesRegex(Problem, 'read'):
            self.node._upload_balance(self.user)
