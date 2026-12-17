"""Invariants for usage-based LEAF issuance. All balances are integer micro-units."""
from collections import Counter
import random
import unittest
from unittest.mock import Mock

from port import Problem
from rewards_node import RewardPool
import rewards_rules as r
from tools.compare_caps import model


class Rewards(unittest.TestCase):
    def test_cap_candidates_and_tail(self):
        for units in (1, 21, 100):
            with self.subTest(units=units), model(units):
                self.assertEqual(r.issued(0), r.CEILING//100)
                self.assertEqual(r.issued(r.WIDTH), r.CEILING*505//1000)
                self.assertEqual(r.issued(2*r.WIDTH), r.CEILING*7525//10000)
                end = (r.CEILING-r.SEED).bit_length()*r.WIDTH
                self.assertEqual(r.issued(end-1), r.CEILING-1)
                self.assertEqual(r.issued(end), r.CEILING)
                self.assertEqual(r.issued(r.SAFE), r.CEILING)
                for n in range(1, 51):
                    c = n*r.WIDTH
                    self.assertLessEqual(r.issued(c-1), r.issued(c))
                    self.assertLessEqual(r.issued(c), r.issued(c+1))
                for invalid in (True, -1, r.SAFE+1, 1.5, None):
                    self.assertRaises(Problem, r.issued, invalid)
                for mode in r.RATES:
                    buy = r.quote(r.INITIAL, mode, 'GNOT', 10_000_000)
                    self.assertEqual(buy['reward'], 1250*units)
                    self.assertEqual(buy['fee'], 1000*r.RATES[mode])
                    self.assertEqual(buy['liquidity'], buy['fee']*3//5)
                    self.assertEqual(buy['reward']*4, 5*r.THANKS)
                for amount in (10_000, 10_001, 1_000_000, 100_000_000):
                    b = r.quote(r.INITIAL, 'swap', 'GNOT', amount)
                    self.assertLessEqual(b['reward'], amount*units//8000)
                capped = dict(r.INITIAL, fees=end, credits=end, spent=end//5, burned=100_000)
                self.assertEqual(r.quote(capped, 'swap', 'GNOT', 10**8)['reward'], 0)

    def test_first_halving_exact_and_split_order(self):
        for units in (1, 21, 100):
            with model(units):
                anchor = r.WIDTH-2_500
                s = dict(r.INITIAL, fees=anchor, credits=anchor, spent=anchor//5)
                a = r.quote(s, 'swap', 'GNOT', 10_000_000)
                self.assertEqual(a['reward'], 625*units+(625*units)//2)
                b = r.quote(s, 'swap', 'GNOT', 5_000_000)
                c = r.quote(b, 'swap', 'GNOT', 5_000_000)
                self.assertEqual(b['credits'], r.WIDTH)
                self.assertEqual(a['reward'], b['reward']+c['reward'])
                self.assertEqual(a['liquidity'], b['liquidity']+c['liquidity'])
                single = r.quote(r.INITIAL, 'swap', 'GNOT', 10_000_000)
                many, earned = r.INITIAL, 0
                for i in range(1000):
                    many = r.quote(many, 'swap', 'GNOT', 10_000)
                    earned += many['reward']
                    self.assertEqual(bool(many['burn']), i%10 == 9)
                self.assertEqual(earned, single['reward'])

    def test_multiplayer_conservation(self):
        rng = random.Random(20261216)
        for units in (1, 21, 100):
            with model(units):
                state = r.INITIAL
                coins = Counter()
                debit = lp = spent = burned = minted = fees = 0
                for i in range(10000):
                    who = i%7
                    mode = rng.choice(list(r.RATES))
                    buy = mode == 'quick' or coins[who] < 4_000_000*units or rng.random() < .30
                    amt = (rng.randint(10_000, 10_000_000) if buy else
                           rng.randint(500_000*units, min(20_000_000*units, coins[who])))
                    fill = r.quote(state, mode, 'GNOT' if buy else 'LEAF', amt)
                    coins[who] += (fill['output'] if buy else -amt)+fill['reward']
                    debit += amt if buy else -fill['output']
                    lp += fill['liquidity']
                    spent += fill['budget']
                    burned += fill['burn']
                    minted += fill['reward']
                    fees += fill['fee']
                    self.assertGreaterEqual(coins[who], 0)
                    self.assertEqual(lp, fees*3//5)
                    self.assertEqual(debit+r.SEED_GNOT, fill['x']+fees-lp-spent)
                    self.assertEqual(sum(coins.values())+fill['y']+burned, r.SEED+minted)
                    self.assertEqual(minted, r.issued(fill['credits'])-r.SEED)
                    self.assertEqual(fill['fees'], fees)
                    self.assertEqual(fill['spent'], spent)
                    self.assertEqual(fill['burned'], burned)
                    self.assertGreaterEqual(fill['x']*fill['y'], state['x']*state['y'])
                    self.assertLessEqual(fill['credit'], fill['fee'])
                    self.assertLessEqual(fill['credit']*1000*units, fill['output'] if buy else amt)
                    self.assertLessEqual(4*fill['reward'], fill['credit']*units+3)
                    self.assertEqual(fill['swaps']-fill['last'] < 10, True)
                    self.assertLess(fees//5-spent, r.TARGET)
                    if fill['burn']:
                        self.assertEqual(spent, fees//5)
                    state = fill

    def test_round_trip_does_not_pay_for_itself(self):
        for units in (1, 21, 100):
            with model(units):
                for mode in r.RATES:
                    for amount in (1_000_000, 10_000_000, 100_000_000):
                        buy = r.quote(r.INITIAL, mode, 'GNOT', amount)
                        sell = r.quote(buy, 'swap', 'LEAF', buy['output']+buy['reward'])
                        # Value the residual reward at the marginal spot rate before any costs.
                        self.assertLess(sell['output']*sell['y'] + sell['reward']*sell['x'],
                                        amount*sell['y'])

    def test_minimum_review_and_time(self):
        s = dict(r.INITIAL, swaps=2)
        good = dict(r.quote(s, 'quick', 'GNOT', 1_000_000), minimum=970_000, after=1, expires=1600)
        r.guard(s, good, 1000)
        for patch in [dict(after=2), dict(after=-1), dict(after=True), dict(expires=1601),
                      dict(expires=1000), dict(minimum=0), dict(minimum=good['output']+1),
                      dict(mode='swap')]:
            self.assertRaises(Problem, r.guard, s, dict(good, **patch), 1000)
        self.assertEqual(r.gas(4096), 65_152_000)
        self.assertRaises(Problem, r.gas, 4097)
        for args in [('free', 'GNOT', 1000000), ('limit', 'LEAF', -1), ('quick', 'LEAF', 1_000_000),
                     ('swap', 'GNOT', True), ('swap', 'GNOT', 9999), ('swap', 'TEST', 10**6),
                     ('swap', 'LEAF', 1+10**10), ('swap', 'GNOT', 100_000_001)]:
            self.assertRaises(Problem, r.quote, s, *args)

    def test_non_dev_rejected_before_provisioning(self):
        for host, chain in [('127.0.0.1:1234', 'onyx-1'), ('127.0.0.1:1234', 'gnoland-1'),
                            ('example.com:1234', 'dev')]:
            node = Mock(folder='journal', realm='gno.land/r/demo/portleaf/journal', rpc=host)
            node._rpc.return_value = {'node_info': {'network': chain}}
            self.assertRaises(Problem, RewardPool, node, install=True)
            node._tx.assert_not_called()


if __name__ == '__main__':
    unittest.main()
