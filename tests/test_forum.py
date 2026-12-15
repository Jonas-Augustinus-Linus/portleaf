"""Read-only pricing, canonical receipts and views rebuilt from both realms."""
import base64
import hashlib
import unittest
from unittest.mock import Mock

import forum_meter as meter
from forum_index import BOARDS, ForumIndex, decode_record
from journal_server import ESTIMATE
from port import Problem

ALICE = 'g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h'
BOB = 'g199999999999999999999999999999999umx8jt'


class PriceReads(unittest.TestCase):
    def test_only_lengths_and_public_topic_number(self):
        self.assertTrue(ESTIMATE.fullmatch('/journal/estimate/help/0/10/300'))
        self.assertTrue(ESTIMATE.fullmatch('/journal/estimate/builders/21/0/4096'))
        for path in ('other/0/10/20', 'general/-1/0/12', 'help/1/0/0',
                     'help/1/0/10000', 'help/1/0/hello', 'help/1/0/12?x', 'help/1/0/2/'):
            self.assertFalse(ESTIMATE.fullmatch('/journal/estimate/'+path))
        index = object.__new__(ForumIndex)
        index.meter = Mock()
        for group, ref, title, size in [('help', 0, 129, 300), ('help', 0, 0, 1),
                                        ('help', 44, 4, 20), ('help', 0, 1, 4097)]:
            with self.assertRaises(Problem):
                index._estimate(group, ref, title, size, 0)
        index.meter.estimate.assert_not_called()

    def test_meter_rejects_nonlocal_or_other_network(self):
        node = Mock()
        node.rpc = 'rpc.gno.land:443'
        with self.assertRaisesRegex(Problem, 'network'):
            meter.Meter(node)
        node._rpc.assert_not_called()
        node.rpc = '127.0.0.1:38941'
        node._rpc.return_value = {'node_info':{'network':'gnoland-1'}}
        with self.assertRaisesRegex(Problem, 'network'):
            meter.Meter(node)
        node._rpc.assert_called_once_with('/status')

    def test_malformed_or_ambiguous_results(self):
        for raw in (None, b'\x08', b'\x08\x01', b'\x0a\x20', b'\x00\x00',
                    b'\x08\x02\x08\x02', b'\x80'*11, b'\x0b\x01'):
            with self.assertRaisesRegex(Problem, 'estimate'):
                meter._fields(raw)
        f = meter._field
        def result(lock, kind='/tm.StorageDepositEvent', path=meter.REALM):
            event = meter._envelope(kind, f(1,487)+f(2,lock)+f(3,path))
            return f(1,f(2,'(2 int)\n\n')+f(3,event))+f(2,meter.GAS_LIMIT)+f(3,4100000)
        self.assertEqual(meter._result(result('48700ugnot'),1),(4100000,48700))
        for wrong in [result('1ugnot'),result('48700usdc'),result('48700ugnot',path='wrong'),
                      result('48700ugnot','/tm.StorageUnlockEvent'),result('48700ugnot')[:-1]]:
            with self.assertRaises(Problem):
                meter._result(wrong,1)
        with self.assertRaises(Problem):
            meter._result(result('48700ugnot'),2)

    def test_estimate_commits_to_test_amount_only(self):
        p = object.__new__(meter.Meter)
        p.simulate = Mock(return_value=(4000000,48700))
        q = p.estimate('builders',0,10,300,4)
        self.assertEqual(q,dict(slot=4,fee=4850,deposit=48700,cap=49700))
        args = p.simulate.call_args.args[0]
        self.assertEqual(len(args[2].encode()),10)
        self.assertEqual(len(base64.b64decode(args[3])),300)
        self.assertEqual(args[-1],'4')
        p.simulate.return_value = meter.GAS_LIMIT,48700
        with self.assertRaises(Problem):
            p.estimate('help',0,1,1,4)

    def test_wrong_digest_title_caller_or_fee_fails_proof(self):
        f = meter._field
        args = meter.arguments('general',0,'title',b'hello',4)
        msg = f(1,meter._message(ALICE,args,49700))
        def tx(fee):
            return msg+f(2,f(1,5000000)+f(2,fee))+f(3,b'signature')
        raw = tx('5000ugnot')
        self.assertEqual(meter.proof_cost(raw,ALICE,args),(5000,49700))
        for b,who,values in [(tx('4999ugnot'),ALICE,args),(raw,BOB,args),
                             (raw,ALICE,meter.arguments('general',0,'title',b'other',4)),
                             (raw,ALICE,meter.arguments('general',0,'Title',b'hello',4)),
                             (raw+msg,ALICE,args)]:
            with self.assertRaises(Problem):
                meter.proof_cost(b,who,values)


class ThreadIndex(unittest.TestCase):
    def test_compact_multiline_decode(self):
        payload = f'{ALICE}\n0000010\n1797281000\ng\n0\n제목\nfirst\nreply\n말'.encode()
        row, body = decode_record(base64.b64encode(payload), 1)
        self.assertEqual((body,row['height'],row['title'],row['digest']),
                         ('first\nreply\n말'.encode(),36,'제목',hashlib.sha256(body).hexdigest()))
        with self.assertRaises(Problem):
            decode_record(base64.b64encode(payload.replace(b'\ng\n',b'\nz\n')),1)

    def test_rebuild_and_topic_bumps(self):
        node = Mock()
        node.raw_state.return_value = {'last':2}
        node.raw_entry.side_effect = [
            dict(id=1,kind='post',topic=1,board='help',title='Old',owner=ALICE,height=2),
            dict(id=2,kind='send',owner=ALICE,to=BOB,height=9)]
        def record(height,parent,title):
            raw = f'{BOB}\n{height:07}\n1797281000\nh\n{parent}\n{title}\nbody'.encode()
            return base64.b64encode(raw).decode()
        records = [record(3,0,'New'),record(11,-1,''),record(12,1,'')]
        from unittest.mock import patch
        with patch('forum_index.provision'),patch('forum_index.Meter'),patch.object(
                ForumIndex,'render',return_value='\n'.join(records)),patch.object(ForumIndex,'head',return_value=3):
            index=ForumIndex(node)
        self.assertEqual(index.journal,{1:1,2:3})
        self.assertEqual(index.compact,{1:2,2:4,3:5})
        self.assertEqual(index.parent('help',1),-1)
        self.assertEqual(index.parent('help',2),1)
        with self.assertRaises(Problem):
            index.parent('markets',1)
        self.assertEqual(index.entry(4)['title'],'Old')
        self.assertEqual(index.entry(5)['topic'],2)
        self.assertEqual([r['first']['id'] for r in index.read('topics/help/0')['topics']],[2,1])
        self.assertEqual([r['id'] for r in index.history(BOB,0)['rows']],[5,4,3,2])
        self.assertEqual(len(index.read('boards')['boards']),len(BOARDS))
        self.assertEqual(index.history(BOB,1),dict(rows=[],more=False))
        with self.assertRaises(Problem):
            index.read('topics/markets/1')
