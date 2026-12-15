"""Replay the exact prior order list without a node and check every settlement."""
import json
from pathlib import Path
import unittest

from leaf_audit import LEAF, GNOT, quote
from port import Problem
from tools.leaf_study import MATRIX
from tools.compare_leaf import START, gas_limit, orders, price, variant


class BatchComparison(unittest.TestCase):
    def test_unmodified_immediate_arm_and_all_funds(self):
        rows = orders('mixed')
        self.assertEqual(len(rows),130)
        for target,limit in [(0,0),(1,0),(1000,0),(10000,0),(20000,0),(25000,10),(100000,0)]:
            s, balances = START, [0]*4
            for w,asset,n in rows:
                t = price(s,asset,n,target,limit)
                if target <= 1:
                    for key,value in quote(s,asset,n).items():
                        self.assertEqual(t[key],value)
                balances[w] += t['output'] if asset=='GNOT' else -n
                self.assertGreaterEqual(min(balances),0)
                self.assertEqual(sum(balances)+t['y']+t['burned'],LEAF)
                self.assertEqual(t['spent']+t['pending'],t['fees']//5)
                self.assertEqual(bool(t['burn']),bool(t['budget']))
                if t['budget']:
                    self.assertEqual(t['pending'],0)
                    self.assertEqual(t['age'],0)
                else:
                    self.assertTrue(0<t['pending']<target)
                    self.assertTrue(not limit or t['age']<limit)
                s=t
            if target==0:
                self.assertEqual([s['spent'],s['burned'],s['fees']],[386427,36827171,1932137])
            if target==20000:
                self.assertEqual(s['pending'],11195)

    def test_exact_boundary_and_fractional_carry(self):
        state=START
        for i in range(12):
            state=price(state,'GNOT',10_000_000,10000)
            self.assertEqual(state['budget'],10000 if i==9 else 0)
            self.assertEqual(state['pending'],(i+1)%10*1000)
        carry=price(dict(START,fees=49999),'GNOT',12000,10000)
        self.assertEqual(carry['budget'],10001)
        self.assertEqual(carry['pending'],0)
        self.assertEqual(carry['x'],GNOT+12000-6+10001)

    def test_count_limit_is_in_trades(self):
        state=START
        for i in range(23):
            state=price(state,'GNOT',10000,10_000,10)
            self.assertEqual(state['budget'],10 if (i+1)%10==0 else 0)
            self.assertEqual(state['age'],(i+1)%10)
        self.assertEqual((state['spent'],state['pending']),(20,3))

    def test_only_local_fixture_uses_experimental_source(self):
        self.assertNotIn('LeafQueued',variant(0,0)['leaf.gno'])
        other=variant(25000,10)['leaf.gno']
        self.assertIn('LeafQueued',other)
        self.assertRegex(other,r'target\s+int64 = 25000')
        self.assertRegex(other,r'maxSwaps\s+int64 = 10')
        self.assertIn('runtime.ChainID() != "dev"',other)
        self.assertEqual(gas_limit(False,False),15_000_000)
        self.assertEqual([gas_limit(True,b) for b in (False,True)],[9_000_000,10_000_000])

    def test_public_study_matches_all_orders(self):
        source=Path(__file__).resolve().parents[1]/'dashboard/leaf-study.json'
        data=json.loads(source.read_bytes())
        self.assertEqual((data['chain'],data['version']),('dev',1))
        self.assertEqual(set(data['profiles']),set(MATRIX))
        total=0
        for label,arms in data['profiles'].items():
            sequence=orders(label)
            self.assertEqual([(r['target'],r['limit']) for r in arms],sorted(MATRIX[label]))
            self.assertIn((10000,10),MATRIX[label])
            for r in arms:
                with self.subTest(profile=label,threshold=r['target'],limit=r['limit']):
                    s=START
                    rows=[]
                    for _,asset,amount in sequence:
                        s=price(s,asset,amount,r['target'],r['limit'])
                        rows.append(s)
                    total+=len(rows)
                    burns=[v['burn'] for v in rows if v['burn']]
                    if r['target']:
                        self.assertEqual(r['path'],[v['pending'] or -v['budget'] for v in rows])
                        self.assertEqual(r['burns'],burns)
                    else:
                        self.assertNotIn('path',r)
                        self.assertEqual(r['burnCount'],len(sequence))
                    self.assertEqual(r['burnCount'],len(burns))
                    self.assertEqual(r['wait'],max(v['age'] for v in rows))
                    self.assertEqual((r['fee'],r['budget'],r['burn'],r['pending']),
                                     (s['fees'],s['spent'],s['burned'],s['pending']))
                    self.assertEqual(r['network'],15000*len(rows))
                    self.assertEqual(r['sized'],9000*len(rows)+1000*len(burns))
                    self.assertTrue(0<r['gas']<=1000*r['network'])
                    self.assertGreater(r['deposit'],0)
        self.assertEqual(total,3690)
        mixed={(r['target'],r['limit']):r for r in data['profiles']['mixed']}
        self.assertEqual([mixed[key]['wait'] for key in ((10000,10),(25000,0))],[6,12])
        self.assertEqual(mixed[10000,10]['sized']-mixed[25000,0]['sized'],18000)

    def test_reject_bad_arguments(self):
        for n,t,a in [(True,100,1),(9999,100,0),(10000,-1,0),(10000,0,2),(10000,1,-1),(10000,2,True)]:
            with self.assertRaises(Problem):
                price(START,'GNOT',n,t,a)
