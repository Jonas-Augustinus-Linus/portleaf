"""Run with python3 -m unittest discover -s tests. No outside RPC or funded keys."""
import base64, hashlib, unittest
from port import DevNode, check_file, Problem

class Demo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.node = DevNode()
        cls.addClassCleanup(cls.node.close)
        cls.a = cls.node.open_account()
        cls.b = cls.node.open_account()

    def test_ownership_and_readback(self):
        node = self.node
        original = bytes(range(256)) * 57
        def save(owner, raw, ident='', expected=0):
            return node.store(owner, 'draft.bin', 'application/octet-stream', raw, ident, expected)
        saved = save(self.a, original)
        meta = saved['file']
        self.assertEqual(meta['digest'], hashlib.sha256(original).hexdigest())
        self.assertEqual(meta['chunks'], 2)
        self.assertEqual(len(saved['receipts']), 4)
        key = meta['id']
        self.assertEqual(node.read_file(key, 1)[1], original)
        with self.assertRaises(Problem):
            save(self.b, b'not-owner', key, 1)
        current = save(self.a, b'updated', key, 1)
        self.assertEqual(current['file']['revision'],2)
        self.assertEqual(node.read_file(key, 2)[1], b'updated')
        self.assertEqual(node.read_file(key, 1)[1], original)
        with self.assertRaises(Problem):
            save(self.a, b'stale', key, 1)
        self.assertEqual(node.manifest(key, 0)['revision'], 2)
        self.assertEqual(node.state(self.a)['files'][0]['id'], key)

    def test_quote_and_swap(self):
        n = self.node
        acct = n.state(self.a)['swap']
        self.assertEqual(acct['port'],10000)
        quote = n.quote('PORT', 100)
        self.assertEqual(quote, 199)
        with self.assertRaises(Problem):
            n.swap(self.a,'PORT',100,quote+1)
        self.assertEqual(acct, n.state(self.a)['swap'])
        result = n.swap(self.a,'PORT',100,quote)
        self.assertGreater(result['receipts'][0]['height'],0)
        account = n.state(self.a)['swap']
        self.assertEqual((account['port'], account['tide']), (9900,10199))
        self.assertEqual(n.state(self.b)['swap']['tide'],10000)
        self.assertEqual(n.state(None)['chain'],'dev')

    def test_invalid_files(self):
        for name,mime,content in [
            ('../bad','text/plain',b'abc'),('clip.mp4','video/mp4',b'not a movie'),
            ('img.svg','image/svg+xml',b'<svg/>'),('big','text/plain',b'a'*262145),
            ('zero','text/plain',b'')]:
            with self.assertRaises(Problem):
                check_file(name,mime,content)

