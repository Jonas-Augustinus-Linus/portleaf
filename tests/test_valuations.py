"""Cap labels and clocks are deliberately separate from transaction and reserve data."""
from unittest import TestCase
from unittest.mock import patch

from hub import chain, dex, markets
from hub.transport import Snapshots, Unavailable

NOW = 1800000000
GNS = chain.TOKENS['GNS']


class Valuations(TestCase):
    def test_optional_cap_does_not_discard_a_price(self):
        row=dict(usd=0.04,krw=58,eur=0.038,last_updated_at=NOW)
        with patch.object(markets,'fetch',return_value={'gno-land':row}) as read,patch.object(markets.time,'time',return_value=NOW):
            for invalid in (False,None,-1,0,'100',float('inf'),float('nan'),10**80):
                row['usd_market_cap']=invalid
                self.assertEqual(markets.fiat()['prices']['usd'],{'price':0.04,'change':None})
            row.update(usd_market_cap=15000000.5,krw_market_cap=19000000000,eur_market_cap=14000000)
            prices=markets.fiat()['prices']
            self.assertEqual([prices[iso]['marketCap'] for iso in ('usd','krw','eur')],[15000000.5,19000000000,14000000])
            self.assertIn('include_market_cap=true',read.call_args.args[0])
            self.assertIn('ids=gno-land&',read.call_args.args[0])

    def test_exact_realm_supply_classification_and_duplicates(self):
        body=[dict(path=k,marketCap='500000.01',usd='0.01') for k in dex.TOKENS['main']]
        body.extend([{'path':'ugnot','marketCap':'58000000','usd':'0.04'},
                     dict(path='gno.land/r/example/gns.GNS',marketCap='123',usd='1'),
                     {'path':[]},None])
        with patch.object(dex,'fetch',return_value=dict(data=body)):
            token=dex.token_values()['tokens']
            self.assertEqual({k:r['basis'] for k,r in token.items()},
                             {'GNS':'issued','GNOMIC':'circulating','BUBBLE':'wrapped','PERUN':'issued'})
            self.assertEqual(token['GNS']['usd'],'500000.01')
            body.append(dict(path=GNS,marketCap='501',usd='0.01'))
            self.assertNotIn('GNS',dex.token_values()['tokens'])

    def test_unknown_and_unsafe_numbers_are_missing(self):
        for bad in (False,True,10,{},'0','',None,'1E20','1.00x','-1','.5','NaN','inf','5'*78,'1\n'):
            for k in ('marketCap','usd'):
                item={'path':GNS,'marketCap':'3000','usd':'0.01'}
                item[k]=bad
                with patch.object(dex,'fetch',return_value={'data':[item]}),self.assertRaises(Unavailable):
                    dex.token_values()
        for bad in (None,[],{},dict(data=[dict(path=GNS,marketCap='1',usd='0.000000000000000001')])):
            with patch.object(dex,'fetch',return_value=bad),self.assertRaises(Unavailable):
                dex.token_values()

    def test_cache_independence_and_stale_status(self):
        clock=[NOW]
        cache=Snapshots(clock=lambda:clock[0])
        fiat={'time':NOW-32,'prices':{'usd':{'marketCap':421234.01}}}
        data={'tokens':{'GNS':{'usd':'1.50','path':GNS,'basis':'issued'}}}
        with patch.object(markets,'fiat',return_value=fiat) as spot,patch.object(dex,'token_values',return_value=data) as read:
            first=dex.valuations(cache)
            self.assertEqual(first['chain'],'gnoland-1')
            self.assertEqual(first['gnot']['time'],NOW-32)
            self.assertEqual(first['tokens']['asOf'],NOW)
            self.assertNotIn('time',first['tokens'])
            self.assertEqual(first,dex.valuations(cache))
            self.assertEqual((spot.call_count,read.call_count),(1,1))
            self.assertEqual(cache.get('fiat',markets.fiat,180)['prices'],fiat['prices'])
            self.assertEqual(spot.call_count,1)
            clock[0]+=95
            read.side_effect=Unavailable('down')
            updated=dex.valuations(cache)
            self.assertTrue(updated['tokens']['cachedStale'])
            self.assertFalse(updated['gnot']['cachedStale'])
            clock[0]+=452
            self.assertIsNone(dex.valuations(cache)['tokens'])
            read.side_effect=None
            spot.side_effect=Unavailable('down')
            partial=dex.valuations(Snapshots())
            self.assertIsNone(partial['gnot'])
            self.assertEqual(partial['tokens']['tokens'],data['tokens'])
