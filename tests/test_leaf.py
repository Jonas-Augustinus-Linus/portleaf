"""Integer accounting independent of the VM and receipt consistency checks."""
import random
import unittest
from unittest.mock import Mock

from leaf_audit import GNOT, LEAF, quote, check_entry
from leaf_node import LeafPool
from port import Problem

START = dict(id=0, x=GNOT, y=LEAF, fees=0, burned=0)
ALICE = 'g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h'


class DevMarket(unittest.TestCase):
    def test_random_walk_conserves_supply_and_gnot(self):
        rng = random.Random(4503)
        state, wallet, bank, spent = START, 0, 0, 0
        for _ in range(10000):
            buy = wallet < 200_000_000 or rng.random() < .49
            amount = rng.randrange(10_000, 50_000_000) if buy else rng.randrange(5_000_000, min(wallet, 5_000_000_000))
            trade = quote(state, 'GNOT' if buy else 'LEAF', amount)
            if buy:
                wallet += trade['output']
                bank -= amount
            else:
                wallet -= amount
                bank += trade['output']
            spent += trade['budget']
            self.assertEqual(spent, trade['fees']//5)
            self.assertGreater(trade['burn'], 0)
            self.assertGreaterEqual(trade['x'] * trade['y'], state['x'] * state['y'])
            self.assertEqual(wallet + trade['y'] + trade['burned'], LEAF)
            self.assertEqual(trade['x'] + trade['fees'] - spent + bank, GNOT)
            state = trade

    def test_reprice_after_user_trade(self):
        buy = quote(START, 'GNOT', 10**7)
        self.assertEqual([buy[k] for k in ('output','fee','budget','burn')], [995509473,5000,1000,99501])
        sell = quote(buy, 'LEAF', 100_000_000)
        self.assertEqual([sell[k] for k in ('output','fee','budget','burn')], [998392,499,99,9852])
        self.assertEqual(sell['burned'], 109353)
        self.assertEqual(quote(sell, 'GNOT', 12000)['budget'], 2)

    def test_bad_quotes(self):
        for amount in [0, True, -1, 9999, 100_000_001, 2**64, '10000', {}, 10000.0]:
            with self.assertRaises(Problem):
                quote(START, 'GNOT', amount)
        for token in ['GNS', 'ugnot', 'leaf', 'PORT', 'LP', None, [], 1]:
            with self.assertRaises(Problem):
                quote(START, token, 10**6)

    def test_changed_receipt(self):
        old = dict(START, height=31)
        row = dict(quote(old, 'GNOT', 10**7), id=1, height=34, time=1000, owner=ALICE)
        check_entry(row, old, ALICE)
        for k in ('id','output','fee','budget','burn','x','y','fees','burned'):
            with self.assertRaises(Problem, msg=k):
                check_entry(dict(row, **{k:row[k]+1}), old, ALICE)

    def test_only_journal_loopback_dev_can_load_code(self):
        for folder,rpc,net in [('realm','127.0.0.1:9999','dev'),('journal','dev.invalid:123','dev'),
                               ('journal','127.0.0.1:8888','onyx-1'),('journal','127.0.0.1:8888','gnoland-1')]:
            node = Mock(folder=folder, realm='gno.land/r/demo/portleaf/journal', rpc=rpc)
            node._rpc.return_value = {'node_info':{'network':net}}
            with self.assertRaises(Problem):
                LeafPool(node, install=True)
            node._tx.assert_not_called()
            if not rpc.startswith('127.0.0.1:'):
                node._rpc.assert_not_called()
