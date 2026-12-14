import unittest
from unittest.mock import patch
from hub import signals as s
from hub.transport import Invalid,Unavailable,Snapshots

def encode(*args):
    return '0x'+''.join('%064x'%(x%(1<<256)) for x in args)


class Feeds(unittest.TestCase):
    def test_prices_and_heartbeat(self):
        good=encode(48,1317432100,900,999,48)
        r=s.decode('ETH',good,1000,1010)
        self.assertEqual((r['ticker'],r['price'],r['updated'],r['stale']),('ETH','13.17432100',999,False))
        self.assertTrue(s.decode('ETH',good,1000,4900)['stale'])
        for bad in [encode(48,-1,900,999,48),encode(48,1,900,0,48),encode(48,1,900,1111,48),encode(0,1,900,999,0),good[:4]]:
            with self.assertRaises(Unavailable):s.decode('ETH',bad,1000,1010)

    def test_providers_must_agree(self):
        with patch.object(s,'headers',return_value=500),patch.object(s,'rounds',side_effect=[('0x1',500,[]),('0x2',500,[])]):
            with self.assertRaises(Unavailable):s.feeds()

    def test_disallow_injected_routes(self):
        with patch.object(s,'fetch') as f:
            for a,b in [('Gno','Base'),('1','1'),('1','Gnoland'),('1','8453&foo=1')]:
                with self.assertRaises(Invalid):s.lane(a,b)
            for x in ['0x123','0x'+'a'*65,'https://example.com',None]:
                with self.assertRaises(Invalid):s.message(x)
            f.assert_not_called()

    def test_deprecated_lane_is_not_active(self):
        m={'totalMs':10000,'lane':{'sourceNetworkInfo':{'chainSelector':s.CHAINS['1'][1],'deprecated':True,'environment':'mainnet'},
          'destNetworkInfo':{'chainSelector':s.CHAINS['8453'][1],'environment':'mainnet','deprecated':False,'isPrivate':False}}}
        with patch.object(s,'fetch',return_value=m):
            with self.assertRaises(Unavailable):s.lane('1','8453')

    def test_message_response(self):
        key='0x'+'05'*32
        m={'messageId':key,'status':'SUCCESS','sendTimestamp':'2025-10-08T13:38:52.000Z',
           'sourceNetworkInfo':{'displayName':'TestA','environment':'testnet'},
           'destNetworkInfo':{'displayName':'TestB','environment':'testnet'},
           'data':'irrelevant','sender':'private'}
        with patch.object(s,'fetch',return_value=m):
            got=s.message(key)
            self.assertEqual(got['source'],'TestA')
            self.assertNotIn('sender',got)
            self.assertNotIn('data',got)
            with self.assertRaises(Unavailable):s.message('0x'+'aa'*32)

    def test_snapshot_freshness(self):
        now=[10]
        cache=Snapshots(lambda:now[0])
        def fail():raise Unavailable()
        self.assertFalse(cache.get('a',lambda:{'value':2},10,30)['cachedStale'])
        now[0]=15
        self.assertEqual(cache.get('a',fail,10,30)['value'],2)
        now[0]=21
        self.assertTrue(cache.get('a',fail,10,30)['cachedStale'])
        now[0]=50
        with self.assertRaises(Unavailable):cache.get('a',fail,10,30)


    def test_backup_only_for_missing_answers(self):
        answer=('0x'+'1'*64,12,[{'updated':10,'heartbeat':3600}])
        def partly_missing(host,block):
            self.assertEqual(block,110)
            if host==s.PROVIDERS[1]:raise Unavailable()
            return answer
        with patch.object(s,'headers',return_value=112),patch.object(s,'rounds',side_effect=partly_missing):
            data=s.feeds()
            self.assertEqual(data['providers'],2)
            self.assertIn('1rpc.io',data['sources'])
        with patch.object(s,'headers',return_value=112),patch.object(s,'rounds',side_effect=[answer,('0x'+'2'*64,12,answer[2])]) as call:
            with self.assertRaises(Unavailable):s.feeds()
            self.assertEqual(call.call_count,2)
        with patch.object(s,'headers',side_effect=Unavailable()):
            with self.assertRaises(Unavailable):s.feeds()

