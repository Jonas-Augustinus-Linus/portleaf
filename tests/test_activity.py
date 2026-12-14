import unittest
from unittest.mock import patch
from hub import chain as c
from hub.activity import Activity
from test_chain import ALICE, BOB, PATH, call, tx


class ActivityTests(unittest.TestCase):
    def setUp(self):
        self.now=100
        self.results=Activity(clock=lambda:self.now)
        self.blocks=[{'height':500+i,'chain_id':'gnoland-1','time':f'2026-12-12T12:{i//60:02}:{i%60:02}Z',
                     'num_txs':{0:3,9:1,10:1,239:14}.get(i,0)} for i in range(240)]
        self.send={'value': {'__typename':'BankMsgSend','from_address':ALICE,'to_address':BOB,'amount':'1200034ugnot'}}
        self.swap=call(ALICE,PATH,'ExactInSwapRoute')
        self.rows=[tx(500,0,0,self.send),tx(500,1,1,self.send,success=False),tx(500,2,2,self.send,self.send,self.swap),
                   tx(509,0,3,call(BOB,'gno.land/r/other/test','Do')),tx(510,0,4,self.swap,success=False)]
        self.rows.extend(tx(739,i,i+8,self.swap) for i in range(14))
        self.query={'chain':'main','height':739,'blocks':240}

    def index(self):
        data=c.aggregate('main',self.blocks,self.rows,keep=True)
        with patch('hub.activity.chain.pulse',return_value=data):
            return self.results.index('main',240)

    def test_timeline(self):
        data=self.index()
        self.assertNotIn('_records',data)
        self.assertEqual(data['bins'][:2],[4,1])
        self.assertEqual(data['series']['failed'][:2],['1','1'])
        self.assertEqual(data['series']['wallets'][0],'2')
        self.assertEqual(data['series']['send'][0],str(3*1200034))
        self.assertEqual(data['bankSent'],str(3*1200034))
        self.assertEqual(sum(map(int,data['series']['gas'])),int(data['gasUsed']))
        self.assertEqual(sum(map(int,data['series']['fees'])),int(data['fees']))
        self.assertEqual(sum(map(int,data['series']['failed'])),data['failed'])

    def test_concentration_and_page(self):
        d=self.index()
        slot=self.results.detail(dict(self.query,slot=0))
        self.assertEqual((slot['start'],slot['end'],slot['count'],slot['failed']),(500,509,4,1))
        self.assertEqual(slot['apps'][0]['name'],'bank.send')
        path=next(i for i,x in enumerate(d['apps']) if x['app']==PATH)
        sub=self.results.detail(dict(self.query,slot=0,app=path))
        self.assertEqual(sub['count'],1)
        self.assertEqual(sub['entries'][0]['height'],500)
        failures=self.results.detail(dict(self.query,failed=True))
        self.assertEqual((failures['count'],failures['size']),(2,19))
        self.assertEqual(failures['bankSent'],'0')
        a,b=[self.results.detail(dict(self.query,slot=23,page=n)) for n in (0,1)]
        self.assertTrue(a['more'])
        self.assertFalse(b['more'])
        self.assertEqual([x['index'] for x in a['entries']+b['entries']],list(range(13,-1,-1)))
        self.assertEqual(self.results.detail(dict(self.query,slot=2))['entries'],[])

    def test_mistyped_and_expired_snapshots(self):
        self.index()
        for bad in [{'slot':24},{'app':99},{'slot':False},{'page':-1},{'height':'x'},{'chain':[]},{'blocks':1},{'failed':'true'}]:
            with self.assertRaises(c.Invalid):self.results.detail(dict(self.query,**bad))
        with self.assertRaises(c.Unavailable):self.results.detail(dict(self.query,chain='onyx'))
        self.now+=421
        with self.assertRaises(c.Unavailable):self.results.detail(self.query)

