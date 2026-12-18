"""Deterministic coverage for the public observation path. No real network or secrets."""
from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import patch

from hub import chain, dex, live, markets, updates
from hub.transport import Invalid, RetryLater, Snapshots, Unavailable, fetch_bytes, retry_delay

NOW = 1800000000
TOP = dict(height=500, time=NOW, chain='gnoland-1')


def blocks(a,b):
    return [dict(height=h, num_txs=0, chain_id='gnoland-1',
                 time=datetime.fromtimestamp(NOW+(h-500)*4, timezone.utc).isoformat())
            for h in range(b,a-1,-1)]


def snap(h):
    return dict(TOP, height=h, indexed=h, blocks=[[h,NOW+(h-500)*4,0]])


def event(path=markets.PATH, x='2000000', y='-4000000', zero='true'):
    values = dict(poolPath=path,token0Amount=x,token1Amount=y,zeroForOne=zero)
    return dict(type='Swap', pkg_path=markets.POOL+'/v1',
                attrs=[dict(key=k,value=v) for k,v in values.items()])


def tx(h, index=0):
    return dict(block_height=h,index=index,hash='%064x'%(h*100+index),
                success=True,response={'events':[event(),{},event()]})


class MarketData(TestCase):
    def test_fiat_currency_universe_and_partial_quotes(self):
        from urllib.parse import urlparse, parse_qs
        units = 'usd eur jpy gbp krw cny chf cad aud hkd sgd inr brl twd mxn'.split()
        self.assertEqual(list(markets.CURRENCIES), units)
        data = dict(last_updated_at=NOW)
        for i,unit in enumerate(units,1):
            data.update({unit:i/10,unit+'_market_cap':1000*i,unit+'_24h_change':i-2})
        with patch.object(markets,'fetch',return_value={'gno-land':data}) as fetch, patch.object(markets.time,'time',return_value=NOW):
            quote=markets.fiat()
            self.assertEqual(fetch.call_count,1)
            query=parse_qs(urlparse(fetch.call_args.args[0]).query)
            self.assertEqual(query['vs_currencies'],[','.join(units)])
            self.assertEqual(query['ids'],['gno-land'])
            self.assertEqual(set(quote['prices']),set(units))
            self.assertEqual(quote['prices']['jpy'],dict(price=.3,change=1,marketCap=3000))
            data.update(jpy=10**390, krw=-1, chf_24h_change=float('nan'), aud_market_cap=False)
            live=markets.fiat()['prices']
            self.assertNotIn('jpy',live)
            self.assertNotIn('krw',live)
            self.assertIsNone(live['chf']['change'])
            self.assertNotIn('marketCap',live['aud'])
            self.assertEqual(live['usd']['marketCap'],1000)
            alerts={r['currency']:r['price'] for r in markets.alert_prices()['rows']}
            self.assertEqual(set(alerts),set(live))
            self.assertEqual(alerts['usd'],'0.1')
            self.assertEqual(alerts['eur'],'0.2')

    def test_chart_units_never_interpolate_untrusted_params(self):
        with patch.object(markets,'fetch') as fetch, patch.object(markets.time,'time',return_value=NOW):
            for unit in ('JPY','jpn','jpy&days=7','xxx','',None):
                with self.assertRaises(Invalid):
                    markets.curve(unit,'1')
            fetch.assert_not_called()
            for iso in markets.CURRENCIES:
                for days in ('1','7'):
                    fetch.return_value=dict(prices=[[(NOW-int(days)*86400)*1000,.0123],[NOW*1000,.04]])
                    result=markets.curve(iso,days)
                    self.assertEqual([result['currency'],result['days']],[iso,days])
                    self.assertIn('vs_currency='+iso+'&days='+days,fetch.call_args.args[0])

    def test_provider_outage_coalesces_retries_without_extending_expiry(self):
        now = [0]
        cache = Snapshots(lambda:now[0])
        attempts = []
        def fail():
            attempts.append(now[0])
            raise Unavailable('upstream')
        def get(loader):
            return cache.get('chart',loader,fresh=300,stale=900)
        for _ in range(3):
            with self.assertRaises(Unavailable):
                get(fail)
        self.assertEqual(attempts,[0])
        self.assertFalse(cache.get('other',lambda:dict(price=41))['cachedStale'])
        now[0] = 30
        self.assertEqual(get(lambda:dict(price=40))['price'],40)
        now[0] = 925
        result = get(fail)
        self.assertTrue(result['cachedStale'])
        self.assertEqual(result['asOf'],30)
        now[0] = 932
        with self.assertRaises(Unavailable):
            get(fail)
        self.assertEqual(attempts,[0,925])
        now[0] = 955
        self.assertFalse(get(lambda:dict(price=42))['cachedStale'])
        self.assertEqual(get(fail)['price'],42)

    def test_rate_limit_covers_currencies_but_not_onchain_reads(self):
        now = [100]
        cache = Snapshots(lambda:now[0])
        def read(key, fn):
            return cache.get(key, fn, fresh=5, stale=9, provider='coingecko')
        self.assertEqual(read('eur',lambda:dict(tick=9))['tick'],9)
        def throttle():
            raise RetryLater(8)

        now[0] = 104
        with self.assertRaises(RetryLater) as issue:
            read('usd',throttle)
        self.assertEqual(issue.exception.delay,8)
        self.assertFalse(read('eur',self.fail)['cachedStale'])
        self.assertFalse(cache.get('pool',lambda:dict(spot=14))['cachedStale'])
        now[0] = 106.75
        self.assertTrue(read('eur',self.fail)['cachedStale'])
        with self.assertRaises(RetryLater) as issue:
            read('krw',self.fail)
        self.assertEqual(issue.exception.delay,6)
        now[0] = 111
        with self.assertRaises(RetryLater) as issue:
            read('eur',self.fail)
        self.assertEqual(issue.exception.delay,1)
        now[0] = 112
        self.assertFalse(read('usd',lambda:dict(tick=10))['cachedStale'])
        self.assertEqual(read('krw',lambda:dict(tick=7))['tick'],7)

    def test_retry_after_validation_and_transport(self):
        from urllib.error import HTTPError
        with patch('hub.transport.time.time',return_value=0):
            self.assertEqual(retry_delay('Thu, 01 Jan 1970 00:00:09 GMT'),9)
        for bad in [None,'-7','33\\n','9'*90,'not a date']:
            self.assertEqual(retry_delay(bad),60)
        self.assertEqual(RetryLater(0).delay,1)
        self.assertEqual(RetryLater(999999999).delay,86400)
        with patch('hub.transport.urllib.request.build_opener') as build:
            build.return_value.open.side_effect=HTTPError('https://invalid',429,'limit',{'Retry-After':'11'},None)
            with self.assertRaises(RetryLater) as issue:
                fetch_bytes('https://invalid')
        self.assertEqual(issue.exception.delay,11)

    def test_stationary_tip_is_distinct_from_a_cache_failure(self):
        item = dict(TOP, indexed=TOP['height'], lag=0)
        now = [NOW]
        with patch.object(live, 'head', return_value=item), \
             patch.object(live.time, 'time', side_effect=lambda: now[0]):
            cache=Snapshots(lambda:now[0])
            self.assertFalse(live.latest(cache,'main')['delayed'])
            now[0]+=21
            tip=live.latest(cache,'main')
            self.assertTrue(tip['delayed'])
            self.assertFalse(tip['cachedStale'])
            self.assertNotIn('delayed',item)
            self.assertFalse(live.timed(item,25)['delayed'])
            now[0]+=5
            self.assertTrue(live.timed(item,25)['delayed'])
            self.assertFalse(live.timed(item,150)['delayed'])
            self.assertTrue(live.timed(dict(item,cachedStale=True),150)['delayed'])

    def test_halt_keeps_last_pool_readable_but_rejects_a_quote(self):
        status={'node_info':{'network':'gnoland-1'},'sync_info':{
            'latest_block_height':'2300800','latest_block_time':datetime.fromtimestamp(NOW,timezone.utc).isoformat(),
            'catching_up':False}}
        with patch.object(chain,'rpc',return_value=status), patch.object(chain.time,'time',return_value=NOW+85), \
             patch.object(markets,'_read',return_value=f'("{2**97}" string) (undefined)') as read, \
             patch.object(chain,'query') as query:
            r=markets.spot('main')
            self.assertEqual((r['height'],r['spot']),(2300800,'4'))
            self.assertTrue(live.timed(r)['delayed'])
            read.assert_called_once_with('main',2300800,'GetSlot0SqrtPriceX96')
            with self.assertRaisesRegex(Unavailable,'stale'):
                markets.quote('main','WUGNOT','1')
            query.assert_not_called()

    def test_index_and_rpc_disagreement(self):
        data = dict(latestBlockHeight=501,getBlocks=blocks(497,501))
        with patch.object(chain,'tip',return_value=TOP), patch.object(chain,'graph',return_value=data):
            fresh = live.head('main')
            self.assertEqual(fresh['indexed'],500)
            self.assertEqual(len(fresh['blocks']),4)
            data['getBlocks'][2]['chain_id']='onyx-1'
            delayed=live.head('main')
            self.assertEqual(delayed['height'],500)
            self.assertIsNone(delayed['indexed'])
            self.assertIsNone(delayed['lag'])
            self.assertEqual(delayed['blocks'],[])

    def test_newer_index_supports_charts_but_not_wallet_cursors(self):
        data = dict(latestBlockHeight=1000,getBlocks=blocks(996,1000))
        with patch.object(chain,'tip',return_value=TOP), patch.object(chain,'graph',return_value=data), \
                patch.object(live.time,'time',return_value=NOW+2002):
            item=live.latest(Snapshots(),'main')
            self.assertTrue(item['delayed'])
            self.assertTrue(item['indexOnly'])
            self.assertEqual((item['height'],item['time']),(500,NOW))
            self.assertEqual((item['indexHeight'],item['indexTime']),(1000,NOW+2000))
            self.assertIsNone(item['indexed'])
            self.assertIsNone(item['lag'])
            self.assertEqual(item['blocks'],[])
            feed=live.analytics(item)
            self.assertIsNone(item['indexed'])
            self.assertEqual((feed['height'],feed['indexed']),(500,1000))
            book=live.Rolling()
            with patch.object(chain,'window',return_value=(blocks(761,1000),[])):
                pulse=book.get('main',240,feed)
                self.assertEqual((pulse['tip'],pulse['height'],pulse['lag']),(500,1000,None))
                self.assertTrue(pulse['indexOnly'])
                with self.assertRaisesRegex(Unavailable,'clock'):
                    book.get('main',240,dict(feed,indexTime=NOW))
            with patch.object(dex,'events',return_value=(1,NOW,NOW+2000,[])):
                self.assertEqual(dex.Markets().read('main',feed)['height'],1000)
            for k,v in [('chain_id','onyx-1'),('height',995),('time','2099-01-01T00:00:00Z'),
                        ('num_txs',-3),('time','2004-08-01T00:00:00Z')]:
                data['getBlocks']=blocks(996,1000)
                data['getBlocks'][1][k]=v
                bad=live.head('main')
                self.assertIsNone(live.analytics(bad)['indexed'])
                self.assertNotIn('indexHeight',bad)

    def test_missing_rpc_exposes_only_verified_activity(self):
        data = dict(latestBlockHeight=500, getBlocks=blocks(496,500))
        with patch.object(chain,'tip',side_effect=Unavailable('network')), \
                patch.object(chain,'graph',return_value=data), \
                patch.object(live.time,'time',return_value=NOW+3):
            item = live.latest(Snapshots(),'main')
            self.assertTrue(item['rpcUnavailable'] and item['delayed'] and item['indexOnly'])
            self.assertEqual((item['chain'], item['indexHeight'], item['indexTime']), ('gnoland-1',500,NOW))
            for key in ('height','time','indexed','lag'):
                self.assertIsNone(item[key])
            book = live.Rolling()
            with self.assertRaisesRegex(Unavailable,'index'):
                book.get('main',240,item)
            feed = live.analytics(item)
            with patch.object(chain,'window',return_value=(blocks(261,500),[])):
                pulse = book.get('main',240,feed)
                self.assertEqual((pulse['tip'],pulse['height'],pulse['lag']),(None,500,None))
            with patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[])):
                market = live.timed(dex.Markets().read('main',feed))
                self.assertFalse(market['delayed'])
                self.assertEqual(market['height'],500)
            for k,v in [('chain_id','onyx-1'),('height',495),('time','2099-01-01T00:00:00Z'),
                        ('num_txs',-3),('time','2004-08-01T00:00:00Z')]:
                data['getBlocks']=blocks(496,500)
                data['getBlocks'][1][k]=v
                with self.assertRaisesRegex(Unavailable,'network'):
                    live.head('main')

    def test_head_uses_expiring_cache_if_both_sources_are_down(self):
        clock = [NOW]
        cache = Snapshots(clock=lambda:clock[0])
        with patch.object(chain,'tip',return_value=TOP) as tip, \
                patch.object(chain,'graph',return_value=dict(latestBlockHeight=500,getBlocks=blocks(496,500))) as graph, \
                patch.object(live.time,'time',side_effect=lambda:clock[0]):
            self.assertFalse(live.latest(cache,'main')['delayed'])
            tip.side_effect = graph.side_effect = Unavailable('network')
            clock[0] += 3
            fallback = live.latest(cache,'main')
            self.assertTrue(fallback['cachedStale'] and fallback['delayed'])
            self.assertEqual(fallback['height'],500)
            clock[0] += 44
            with self.assertRaises(Unavailable):
                live.latest(cache,'main')

    def test_rolling_window_rechecks_boundary(self):
        feed=live.Rolling()
        def load(key,first,last):
            return blocks(first,last),[]
        with patch.object(chain,'window',side_effect=load) as read:
            self.assertEqual(feed.get('main',240,snap(500))['start'],261)
            self.assertEqual(feed.get('main',240,snap(501))['start'],262)
            read.assert_called_with('main',500,501)
            feed.get('main',240,snap(501))
            self.assertEqual(read.call_count,2)
            read.side_effect=lambda *a:(blocks(502,502)+blocks(500,500),[])
            with self.assertRaisesRegex(Unavailable,'join'):
                feed.get('main',240,snap(502))
            self.assertNotIn(('main',240),feed.windows)
            with self.assertRaises(Unavailable):
                feed.get('main',240,dict(snap(502),cachedStale=True))

    def test_display_price_identity_age_and_finite_numbers(self):
        coin={'last_updated_at':NOW-1,'usd':0.4,'eur':False,'krw':float('inf'),'usd_24h_change':-101}
        with patch.object(markets,'fetch',return_value={'gno-land':coin,'gno':{'usd':900}}), \
             patch.object(markets.time,'time',return_value=NOW):
            self.assertEqual(markets.fiat()['prices'],{'usd':{'price':0.4,'change':None}})
            for bad in (-901,61):
                coin['last_updated_at']=NOW+bad
                with self.assertRaises(Unavailable):
                    markets.fiat()

    def test_chart_coverage_and_order(self):
        points=[[(NOW-86400)*1000,0.4],[(NOW-2)*1000,0.5],[NOW*1000,0.7],[NOW*1000+50,0.6]]
        with patch.object(markets,'fetch',return_value={'prices':points}), \
             patch.object(markets.time,'time',return_value=NOW):
            result=markets.curve('krw','1')
            self.assertEqual(result['points'],[[NOW-86400,0.4],[NOW-2,0.5],[NOW,0.6]])
            with self.assertRaises(Invalid):
                markets.curve('other','1')
            with self.assertRaises(Unavailable):
                markets.curve('krw','7')
            points.reverse()
            with self.assertRaises(Unavailable):
                markets.curve('krw','1')

    def test_only_complete_observed_intervals(self):
        slot = '(struct{(%s int64),(0 int64),("7879" string),(true bool)} gno.land/r/gnoswap/pool.Observation)\n(undefined)'
        raw = ('(slice[(0 int64),(0 int64),(300 int64)] []int64)\n'
               '(slice[("1" string),("2" string),("3" string)] []string)\n(undefined)')
        with patch.object(markets,'_read',side_effect=[slot%(NOW-634),raw]) as read:
            self.assertEqual(markets.shorter_history('main',TOP),['1','1.0001'])
            self.assertEqual(read.call_args.args[-1],',[]uint32{600,300,0}')
        for value in (slot%(NOW-599),slot%(NOW+10),'invalid'):
            with patch.object(markets,'_read',return_value=value) as read:
                self.assertEqual(markets.shorter_history('main',TOP),[])
                self.assertEqual(read.call_count,1)
        with self.assertRaises(Unavailable):
            markets.observe(raw,3)

    def test_pool_identity_and_optional_history(self):
        a,b,_=chain.route('WUGNOT')
        vals={'GetToken0Path':a,'GetToken1Path':b,'GetSlot0SqrtPriceX96':2**97,'GetLiquidity':1}
        def reader(key,h,k,arg):
            self.assertEqual((key,h),('main',500))
            if k not in vals:
                raise Unavailable('short')
            return f'("{vals[k]}" string) (undefined)'
        with patch.object(chain,'tip',return_value=TOP), patch.object(markets,'_read',side_effect=reader):
            result=markets.pool('main')
            self.assertEqual(result['id'],dex.pair('main',result['path'])['id'])
            self.assertEqual(result['id'],'f4c29cb54a5328d7')
            self.assertEqual((result['spot'],result['mean'],result['history']),('4',{},[]))
            vals['GetToken0Path']=b
            with self.assertRaisesRegex(Unavailable,'pair'):
                markets.pool('main')

    def test_oracle_intervals_round_down_negative_ticks(self):
        def data(inc):
            a=','.join(f'({-n} int64)' for n in range(13))
            b=','.join(f'("{n*inc}" string)' for n in range(13))
            return f'(slice[{a}] []int64) (slice[{b}] []string) (undefined)'
        self.assertEqual(markets.observe(data(1)),[markets.tick_price(-1)]*12)
        with self.assertRaises(Unavailable):
            markets.observe(data(0))
        with self.assertRaises(Unavailable):
            markets.consult('(1 int32) ("0" string) (undefined)')
        self.assertEqual(markets.consult('(0 int32) ("10" string) (undefined)'),'1')

    def test_slow_and_fast_price_reads_are_labelled(self):
        slow=dict(TOP,spot='2')
        fast=dict(TOP,spot='3',height=501,time=NOW+1)
        with patch.object(markets,'pool',return_value=slow), patch.object(markets,'spot',return_value=fast), \
             patch.object(markets,'fiat') as money:
            row=markets.board(Snapshots(),'onyx')
            money.assert_not_called()
            self.assertNotIn('fiat',row)
            pool=row['pool']
            self.assertEqual((pool['height'],pool['observationHeight'],pool['spot']),(501,500,'3'))

    def test_fee_inclusive_comparison_at_quote_height(self):
        quote={'in':'1000000','out':'3980000','height':123}
        raw=f'("{2**97}" string) (undefined)'
        with patch.object(chain,'quote',return_value=quote), patch.object(markets,'_read',return_value=raw) as read:
            result=markets.quote('main','WUGNOT','1')
            self.assertEqual(float(result['poolDifference']),-0.5)
            read.assert_called_once_with('main',123,'GetSlot0SqrtPriceX96')


class DexData(TestCase):
    def test_direction_decimals_and_unknown_tokens(self):
        p=dex.pair('main',markets.PATH)
        self.assertEqual((p['base'],p['quote'],p['fee']),('GNS','WUGNOT',3000))
        fill=dex.decode('main',event())
        self.assertTrue(fill['buy'])
        self.assertEqual(fill['price'],'0.5')
        self.assertFalse(dex.decode('main',event(x='-2',y='4',zero='false'))['buy'])
        gn=next(k for k,(name,d) in dex.TOKENS['main'].items() if name=='GNOMI')
        path=gn+':'+chain.TOKENS['WUGNOT']+':500'
        self.assertEqual(dex.decode('main',event(path,'1','-500000'))['price'],'0.500000')
        self.assertIsNone(dex.decode('onyx',event(path)))
        self.assertIsNone(dex.decode('main',event('unlisted:token:3000')))
        for ev in (event(y='0'),event(y='1'),event(zero='false'),event(x=str(2**63))):
            with self.assertRaises(Unavailable):
                dex.decode('main',ev)

    def test_deduplicate_boundary_but_preserve_two_legs(self):
        pages=[[tx(500),tx(499),tx(498)],[tx(498),tx(497)]]
        stamps={h:(1000+h,1) for h in range(497,501)}
        with patch.object(dex,'LIMIT',3),patch.object(dex,'query_events',side_effect=pages) as query, \
             patch.object(dex,'block_times',return_value=stamps):
            lo,a,b,rows=dex.events('main',497,500)
            query.assert_called_with('main',497,498)
        self.assertEqual((lo,a,b,len(rows)),(497,1497,1500,8))
        self.assertEqual(len({(e['hash'],e['event']) for e in rows}),8)
        with patch.object(dex,'query_events',return_value=[tx(500),tx(500)]):
            with self.assertRaisesRegex(Unavailable,'duplicate'):
                dex.events('main',497,500)

    def test_summary_recent_prices_and_exact_quote_units(self):
        r=dict(dex.decode('main',event()),height=500,time=NOW,index=0,event=1)
        older=dict(r,height=499,time=NOW-50,price='0.25',quote='1000000',buy=False)
        hidden=dict(time=NOW,index=1,height=500,event=0)
        summary=dex.summarize('main',snap(500),NOW-86400,NOW,[older,hidden,r,dict(older,time=NOW-86401)])
        self.assertFalse(summary['partial'])
        self.assertEqual(summary['omitted'],1)
        p=summary['pairs'][0]
        self.assertEqual((p['count'],p['buys'],p['volume'],float(p['change'])),(2,1,'3000000',100.0))
        self.assertEqual(p['last'],r['price'])

    def test_empty_advance_and_capped_increment(self):
        reader=dex.Markets()
        trade=dict(dex.decode('main',event()),height=500,time=NOW,index=0,event=1)
        with patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[trade])) as read:
            orig=reader.read('main',snap(500))
            self.assertFalse(orig['partial'])
            same=reader.read('main',snap(501))
            self.assertEqual(same['version'],orig['version'])
            read.assert_called_once()
            read.return_value=(505,NOW+20,NOW+32,[])
            partial=reader.read('main',snap(508))
            self.assertTrue(partial['partial'])
            self.assertEqual(partial['pairs'],[])
            self.assertEqual(partial['start'],NOW+20)
            with self.assertRaises(Invalid):
                reader.selected('main',orig['pairs'][0]['id'])
            with self.assertRaises(Unavailable):
                reader.read('main',dict(snap(509),cachedStale=True))


class Notices(TestCase):
    def test_release_pins_version_and_prerelease(self):
        v=dict(tag_name='v1.9.0',prerelease=True,draft=False,published_at='2026-12-14T01:00:00Z')
        with patch.object(updates,'fetch',return_value=[v,dict(v,draft=True),dict(v,tag_name='../other')]):
            items=updates.releases()['items']
        self.assertEqual(len(items),1)
        self.assertEqual(items[0]['state'],'preview')
        self.assertEqual(items[0]['url'],'https://github.com/gnolang/gno/releases/tag/v1.9.0')

    def test_separate_caches_and_source_failure(self):
        def fail():
            raise Unavailable('network')
        sources={'status':(fail,180),'blog':(lambda:{'items':['ok']},300)}
        with patch.object(updates,'SOURCES',sources):
            data=updates.feed(Snapshots())['sources']
        self.assertIsNone(data['status'])
        self.assertEqual(data['blog']['items'],['ok'])

    def test_use_only_approved_blog_route_and_channel(self):
        text='### [Release](/r/gnoland/blog:p/post-1)\n12 Dec 2026\n### [Other](https://example.org)\n13 Dec 2026'
        with patch.object(chain,'query',return_value=text):
            rows=updates.blog()['items']
            self.assertEqual([r['title'] for r in rows],['Release'])
        self.assertFalse(updates.clean('<a>click</a>'))
        self.assertEqual(updates.clean('A\u202eB'),'AB')
        feed=('<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">'
              '<entry><yt:channelId>'+updates.CHANNEL+'</yt:channelId><yt:videoId>abcdefghijk</yt:videoId>'
              '<title>Gno</title><published>2026-12-15T00:00:00Z</published></entry></feed>')
        with patch.object(updates,'fetch_bytes',return_value=feed.encode()) as read:
            self.assertEqual(updates.videos()['items'][0]['url'],'https://www.youtube.com/watch?v=abcdefghijk')
            for bad in [feed.replace(updates.CHANNEL,'other'),'<bad', '<!DOCTYPE feed>'+feed]:
                read.return_value=bad.encode()
                with self.assertRaises(Unavailable):
                    updates.videos()
