import unittest
from unittest.mock import patch
from hub import signals as s
from hub.transport import Invalid,Unavailable,Snapshots

class Tracker(unittest.TestCase):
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
