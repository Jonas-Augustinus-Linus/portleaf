"""Offline GnoSwap fixtures. All RPC reads, timestamps and accounts are synthetic."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import tempfile
import threading
from unittest import TestCase
from unittest.mock import patch

import gateway
from gateway import make_gateway
from hub import chain, dex, listings, markets, pool_orders as orders
from hub.transport import Invalid, Unavailable, RetryLater

W = chain.TOKENS['WUGNOT']
G = chain.TOKENS['GNS']
NEW = 'gno.land/r/sample/community.FERN'
FACTORY = 'gno.land/r/demo/defi/grc20factory.PERUN'
FRESH = W+':'+NEW+':500'
PATH = markets.PATH
WHO = 'g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
NOW = 1800000000


def top(h=500, txs=0):
    stamp = NOW+4*(h-500)
    return dict(height=h,indexed=h,time=stamp,chain='gnoland-1',blocks=[[h,stamp,txs]])


def directory(*paths):
    data = ''.join(p+'|'+str(2**96)+'|' for p in paths)
    values = ','.join('(123 int64),(456 int64)' for p in paths)
    return f'({len(paths)} int)\n("{data}" string)\n(slice[{values}] []int64)'


def created(path=FRESH):
    a,b,f = path.split(':')
    fields = dict(poolPath=path,token0Path=a,token1Path=b,fee=f)
    return dict(type='CreatePool',pkg_path=markets.POOL+'/v1',
                attrs=[dict(key=k,value=v) for k,v in fields.items()])


def swap(path=FRESH):
    attrs = dict(poolPath=path,token0Amount='2000000',token1Amount='-400000000',zeroForOne='true')
    return dict(type='Swap',pkg_path=markets.POOL+'/v1',
                attrs=[dict(key=k,value=v) for k,v in attrs.items()])


def output(amounts='1000000,999999|', rate='15', version='/v2'):
    return f'("{amounts}" string)\n({rate} uint64)\n("{chain.ROUTER}{version}" string)'


def listed(paths=(PATH,)):
    reader=dex.Markets(discover=True)
    pairs=[dex.pair('main',p,{NEW:('FERN',8)}) for p in paths]
    reader.publish('main',{'pairs':pairs})
    return reader,dict(chain='main',pool=pairs[0]['id'],side='buy',amount='1000000')


class Directory(TestCase):
    def test_canonical_path_fee_identity_and_duplicate_fields(self):
        self.assertEqual(listings.created(created()),FRESH)
        bad=created()
        bad['attrs'].append(bad['attrs'][0])
        for ev in (bad,dict(created(),pkg_path=markets.POOL+'x/v1'),
                   dict(created(),type='Create'),created(NEW+':'+W+':500')):
            self.assertIsNone(listings.created(ev))
        for s in (None,[],1, W+':'+W+':3000',FRESH+':3000', FRESH+' ',
                  FRESH.replace('FERN','FERN"'),FRESH.replace('500','0500'),FRESH.replace('500','250'),
                  FRESH.replace('community','../community'),FRESH.replace('sample','x'*120)):
            self.assertIsNone(listings.split(s))
        ev=created()
        ev['attrs'][2]['value']=W
        self.assertIsNone(listings.created(ev))

    def test_batched_catalog_handles_empty_slot_and_unknown_tier(self):
        raw=directory(PATH,FRESH).replace(PATH+'|'+str(2**96),PATH+'|').replace(
            '(123 int64),(456 int64),','').replace('FERN:500','FERN:250')
        with patch.object(chain,'query',return_value=raw) as call:
            paths,total,spots=listings.directory('main',500)
        self.assertEqual((paths,total),((PATH,),2))
        self.assertNotIn(PATH,spots)
        self.assertIn('GetPools()',call.call_args.args[2])
        self.assertEqual(call.call_args.args[3],500)
        for bad in (directory(PATH,PATH),directory(PATH).replace('1 int','2 int'),
                    directory(PATH).replace('123 int64','-123 int64'),directory(PATH)+'\n(3 int)',
                    directory(PATH).replace('123 int64',str(1<<63)+' int64')):
            with patch.object(chain,'query',return_value=bad), self.assertRaises(Unavailable):
                listings.directory('main',500)

    def test_max_tree_scan_and_minimal_fallback(self):
        paths=[W+':gno.land/r/sample/t.T'+str(i)+':3000' for i in range(64)]
        raw='(71 int)\n("'+'|'.join(paths)+'|" string)'
        c=listings.Catalog()
        with patch.object(chain,'query',side_effect=[Unavailable('query'),raw]) as query:
            c.refresh('main',501,NOW)
            self.assertEqual(query.call_count,2)
            self.assertEqual(len(c.paths),64)
            self.assertTrue(c.bounded and c.ready)
            c.refresh('main',502,NOW+1)
            self.assertEqual(query.call_count,2)
        with patch.object(chain,'query',side_effect=RetryLater(60)) as query:
            c.refresh('main',511,NOW+2,gap=True)
            c.refresh('main',512,NOW+3,gap=True)
            query.assert_called_once()
            self.assertFalse(c.ready)

    def test_registry_one_read_and_no_guessed_decimals(self):
        keys=[NEW,NEW+'2',NEW+'3',NEW+'4']
        raw='(slice[(0 int),(18 int),(-1 int),(19 int)] []int)'
        with patch.object(chain,'query',return_value=raw) as call:
            self.assertEqual(listings.precisions('main',keys,8),{NEW:('FERN',0),NEW+'2':('FERN2',18)})
            for bad in ([],keys*2,['evil'],[NEW+'\n']):
                with self.assertRaises(Invalid):
                    listings.precisions('main',bad,8)
            call.assert_called_once()
        p=dex.pair('main',FRESH,pending=True)
        self.assertIsNone(p['baseDecimals'])
        self.assertEqual(p['quoteDecimals'],6)

    def test_open_before_history_then_empty_join_no_io(self):
        reader=dex.Markets(discover=True)
        with patch.object(chain,'query',side_effect=[directory(FRESH,PATH),'(slice[(8 int)] []int)']) as rpc, \
             patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[])) as events:
            fast=reader.opening('main',top())
            self.assertTrue(fast['loadingTape'] and fast['noTape'])
            events.assert_not_called()
            board=reader.read('main',top())
            more=reader.read('main',top(501))
            self.assertIsNone(reader.opening('main',top(501)))
            self.assertEqual(board['version'],more['version'])
            self.assertEqual(rpc.call_count,2)
            events.assert_called_once()
        self.assertEqual(len(board['pairs']),2)
        p=next(r for r in board['pairs'] if r['path']==FRESH)
        self.assertTrue(p['unlisted'])
        self.assertNotIn('created',p)
        self.assertEqual(p['inventory']['base'],'456')
        self.assertEqual(float(p['inventory']['spot']),100)
        self.assertEqual((p['time'],p['last'],p['high'],p['count']),(None,None,None,0))

    def test_new_pool_receipt_and_first_fill_in_one_block(self):
        reader=dex.Markets(discover=True)
        with patch.object(chain,'query',return_value=directory(PATH)), \
             patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[])):
            reader.read('main',top())
        tx=dict(hash='1'*64,block_height=501,index=0,success=True,response={'events':[created(),swap()]})
        with patch.object(chain,'query',side_effect=[directory(PATH,FRESH),'(slice[(8 int)] []int)']), \
             patch.object(chain,'graph',return_value={'getTransactions':[tx]}) as graph:
            board=reader.read('main',top(501,1))
            graph.assert_called_once()
            self.assertIn('CreatePool',graph.call_args.args[1])
        p=board['pairs'][0]
        self.assertEqual(p['created'],dict(hash=chain.txhash(tx['hash']),height=501,time=NOW+4))
        self.assertEqual((p['count'],p['buys'],p['volume'],float(p['last'])),(1,1,'2000000',.5))
        self.assertEqual(board['oldest'],NOW+4)
        small=dex.board(board,board['pairs'][1]['id'])
        self.assertNotIn('trades',small['pairs'][0])
        self.assertEqual(len(reader.tape('main',p['id'])['trades']),1)
        self.assertEqual(reader.tape('main',p['id'])['tapeKey'],p['tapeKey'])
        with self.assertRaises(Invalid):
            reader.tape('onyx',p['id'])

    def test_native_only_fallback_and_backoff(self):
        reader=dex.Markets(discover=True)
        with patch.object(chain,'query',return_value=directory(PATH)) as rpc, \
             patch.object(dex,'events',side_effect=Unavailable('index')) as history:
            a=reader.read('main',top())
            b=reader.read('main',top(501))
            self.assertTrue(a['noTape'] and b['noTape'])
            self.assertEqual(len(b['pairs']),1)
            rpc.assert_called_once()
            history.assert_called_once()
            with self.assertRaises(Unavailable):
                reader.read('main',dict(top(),height=None))
        with patch.object(chain,'query',return_value=directory(PATH)):
            no_index=dex.Markets(discover=True).read('main',dict(top(),indexed=None,blocks=[]))
            self.assertTrue(no_index['noTape'])

    def test_busy_provider_delays_are_honored_for_all_pools(self):
        catalog=listings.Catalog()
        with patch.object(listings.time,'monotonic',return_value=100), \
             patch.object(chain,'query',side_effect=RetryLater(300)) as rpc:
            catalog.refresh('main',500,NOW)
            self.assertEqual(catalog.retry,400)
            catalog.refresh('main',501,NOW+4,gap=True)
            rpc.assert_called_once()
            catalog.paths=(FRESH,)
            catalog.update('main',[],dex.TOKENS['main'],501)
            self.assertEqual(catalog.registry_retry,400)
            catalog.paths=(FRESH.replace('FERN','FERN2'),)
            catalog.update('main',[],dex.TOKENS['main'],502)
            self.assertEqual(rpc.call_count,2)
            reader=dex.Markets(discover=True)
            with patch.object(dex,'events',side_effect=RetryLater(420)):
                with self.assertRaises(Unavailable):
                    reader.read('main',top())
            self.assertEqual(reader.pause['main'],520)

    def test_traffic_coalesces_concurrent_cold_readers(self):
        reader=dex.Markets(discover=True)
        with patch.object(chain,'query',return_value=directory(PATH)) as rpc, \
             patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[])) as events, \
             ThreadPoolExecutor(8) as group:
            answers=list(group.map(lambda _:reader.read('main',top()),range(32)))
        self.assertTrue(all(a==answers[0] for a in answers))
        rpc.assert_called_once()
        events.assert_called_once()

    def test_spot_balances_one_call_and_bad_identity(self):
        p=dex.pair('main',PATH)
        raw=f'(200 int64)\n(300 int64)\n("{2**97}" string)'
        with patch.object(chain,'query',return_value=raw) as rpc:
            row=dex.reserves('main',p,top())
            self.assertEqual((row['base'],row['quote'],float(row['spot'])),('300','200',.25))
            self.assertIn('GetBalances',rpc.call_args.args[2])
            self.assertIn('GetSlot0SqrtPriceX96',rpc.call_args.args[2])
            with self.assertRaises(Invalid):
                dex.reserves('main',dict(p,path=FRESH),top())
            rpc.assert_called_once()


class DirectQuotes(TestCase):
    def setUp(self):
        tip=patch.object(chain,'tip',return_value=top())
        clock=patch.object(orders.time,'time',return_value=NOW)
        self.tip=tip.start()
        clock.start()
        self.addCleanup(tip.stop)
        self.addCleanup(clock.stop)

    def test_two_directions_and_tiers_at_one_height(self):
        for fee in sorted(listings.TIERS):
            for path in (W+':'+G+':'+fee,FACTORY+':'+W+':'+fee,FRESH):
                reader,body=listed([path])
                p=reader.selected('main',body['pool'])
                for side in ('buy','sell'):
                    with patch.object(chain,'query',return_value=output()) as rpc:
                        q=orders.quote(reader,dict(body,side=side))
                        rpc.assert_called_once()
                        key,method,expr,h=rpc.call_args.args
                        self.assertEqual((key,method,h),('main','vm/qeval',500))
                        self.assertIn('DrySwapRoute',expr)
                        self.assertNotIn('Approve',expr)
                        self.assertEqual((q['out'],q['routerBps']),('999999',15))
                        src,dst,tier=q['path'].split(':')
                        self.assertEqual((src if side=='buy' else dst),W)
                        self.assertEqual(tier,str(p['fee']))
                        self.assertIn('a:="'+src+'";b:="'+dst+'"',expr)

    def test_compare_does_not_switch(self):
        alt=PATH.rsplit(':',1)[0]+':10000'
        reader,body=listed([PATH,alt])
        with patch.object(chain,'query',return_value=output('1000000,8|1000000,17|')) as call:
            q=orders.quote(reader,body)
            call.assert_called_once()
        self.assertEqual(q['out'],'8')
        self.assertEqual(q['alternatives'][0]['out'],'17')
        self.assertEqual(q['id'],body['pool'])
        with patch.object(chain,'query',return_value=output('|1000000,17|')),self.assertRaises(Unavailable):
            orders.quote(reader,body)
        with patch.object(chain,'query',side_effect=[Unavailable('query'),output()]):
            self.assertEqual(orders.quote(reader,body)['alternatives'],[])
        with patch.object(chain,'query',side_effect=RetryLater(120)) as calls,self.assertRaises(RetryLater):
            orders.quote(reader,body)
        calls.assert_called_once()

    def test_four_tiers_still_compare_in_one_vm_read(self):
        paths=[PATH.rsplit(':',1)[0]+':'+fee for fee in sorted(listings.TIERS)]
        reader,body=listed(paths)
        row=next(reversed(reader.listed['main'].values()))
        with patch.object(chain,'query',return_value=output('1000000,10|1000000,11|')) as call:
            q=orders.quote(reader,dict(body,pool=row['id']))
        call.assert_called_once()
        self.assertTrue(q['observedHead'])
        self.assertEqual(q['id'],row['id'])
        self.assertEqual(len(q['alternatives']),1)
        self.assertIn('[]string{"%s","%s"}'%(row['fee'],q['alternatives'][0]['fee']),call.call_args.args[2])

    def test_untrusted_inputs_never_reach_rpc(self):
        reader,body=listed()
        cases=[dict(body,amount=a) for a in (0,True,{},'0','1.0','01',str(1<<63),'"','-4','1e6')]
        cases.extend((dict(body,side='ask'),dict(body,chain='onyx'),dict(body,pool='evil'),
                      dict(body,pool=[]),dict(body,router='injected'),dict(body,path=PATH)))
        for bad in cases:
            with self.assertRaises(Invalid):
                orders.quote(reader,bad)
        self.tip.assert_not_called()
        for field,value in (('inverse',False),('id','a'*16),('quoteDecimals',10),('fee',100)):
            with self.assertRaises(Invalid):
                orders.direction('main',dict(dex.pair('main',PATH),**{field:value}),'sell')

    def test_unknown_scale_partial_stale_and_implementation_changes(self):
        reader,body=listed()
        for raw in (output('1,2|'),output('1000000,0|'),output('1000000,1.2|'),output(rate='10001'),
                    output('1000000,9223372036854775808|'),output(version='/v9'),output('||'),output('|')):
            with patch.object(chain,'query',return_value=raw),self.assertRaises(Unavailable):
                orders.quote(reader,body)
        with self.assertRaises(Invalid):
            orders.direction('main',dex.pair('main',FRESH,pending=True),'buy')
        self.tip.return_value=dict(top(),time=NOW-46)
        with patch.object(chain,'query',return_value=output()),self.assertRaises(Unavailable):
            orders.quote(reader,body)

    def test_balances_are_read_per_request_at_pinned_height(self):
        reader,body=listed()
        funds=dict(body,address=WHO)
        del funds['amount']
        with patch.object(chain,'balances',return_value='42') as gas,patch.object(chain,'query',return_value='(23 int64)') as token:
            for _ in range(2):
                row=orders.funds(reader,funds)
                self.assertEqual((row['token'],row['available'],row['gnot']),(W,'23','42'))
            self.assertEqual((gas.call_count,token.call_count),(2,2))
            gas.assert_called_with('main',WHO,500)
            self.assertIn(listings.REGISTRY+'.MustGet("'+W+'")',token.call_args.args[2])
            self.assertEqual(token.call_args.args[3],500)
            with self.assertRaises(Invalid):
                orders.funds(reader,dict(funds,address=WHO+'!'))
            self.assertEqual(token.call_count,2)


class SwapCosts(TestCase):
    def sample(self):
        event=swap(PATH)
        event['attrs'].append(dict(key='prevRealm',value=chain.ROUTER))
        events=[event,dict(fee_delta=dict(amount=2100,denom='ugnot')),
                dict(fee_delta=dict(amount=5400,denom='ugnot'))]
        calls=[dict(value=dict(pkg_path=chain.WUG,func='Approve')),
               dict(value=dict(pkg_path=chain.ROUTER,func='ExactInSwapRoute'))]
        return dict(success=True,messages=calls,response=dict(events=events),hash='A'*43+'=',
                    gas_fee=dict(amount=189000,denom='ugnot'),block_height=500,index=0)

    def test_match_transaction_shape_and_ignore_missing_fields(self):
        tx=self.sample()
        self.assertEqual(dex.comparable_cost(tx),(189000,7500))
        for wrong in (dict(success=False),dict(messages=tx['messages']*2),dict(messages=[None,None]),
                      dict(gas_fee={'denom':'other','amount':1}),dict(gas_fee=None),
                      dict(response={'events':tx['response']['events']*2})):
            self.assertIsNone(dex.comparable_cost(dict(tx,**wrong)))
        for i,field,value in [(0,'pkg_path','wrong'),(0,'func','Wrap'),
                              (1,'func','ExactOutSwapRoute'),(1,'pkg_path','fake')]:
            altered=self.sample()
            altered['messages'][i]['value'][field]=value
            self.assertIsNone(dex.comparable_cost(altered))
        tx['response']['events']=tx['response']['events'][:1]
        self.assertEqual(dex.comparable_cost(tx),(189000,None))
        self.assertIsNone(dex.cost_range([]))
        self.assertIsNone(dex.cost_range([(1,10),(2,None)])['locked'])

    def test_range_uses_current_window_no_double_count_or_tape_growth(self):
        tx=self.sample()
        with patch.object(dex,'query_events',return_value=[tx]), \
             patch.object(dex,'block_times',return_value={499:(NOW-4,1),500:(NOW,1)}):
            _,_,_,rows=dex.events('main',499,500)
        self.assertEqual(rows[0]['cost'],(189000,7500))
        rows+=[dict(rows[0],cost=(191000,4100),height=499,time=NOW-4),
               dict(rows[0],cost=(999999,999999),height=1,time=NOW-86401)]
        board=dex.summarize('main',top(),NOW-86400,NOW,rows)
        self.assertEqual(board['directCosts'],dict(count=2,gas=['189000','191000'],locked=['4100','7500']))
        self.assertTrue(all('cost' not in fill for p in board['pairs'] for fill in p['trades']))


class Settlement(TestCase):
    @staticmethod
    def event(pkg,kind,**fields):
        return dict(type=kind,pkg_path=pkg,attrs=[dict(key=k,value=v) for k,v in fields.items()])

    def setUp(self):
        self.row=dict(app=chain.ROUTER,action='ExactInSwapRoute',ok=True,signer=WHO)
        self.p1=self.event(markets.POOL+'/v1','Swap',prevRealm=chain.ROUTER,poolPath=FACTORY+':'+W+':3000',
                           token0Amount='5000000',token1Amount='-2000000',zeroForOne='true')
        self.p2=self.event(markets.POOL+'/v1','Swap',prevRealm=chain.ROUTER,poolPath=W+':'+G+':10000',
                           token0Amount='2000000',token1Amount='-3000000',zeroForOne='true')
        self.fee=self.event(orders.IMPLEMENTATION,'SwapRouteFee',amount='4500',tokenPath=G)
        self.paid=self.event(orders.IMPLEMENTATION,'ExactInSwap',input=FACTORY,output=G,prevAddr=WHO,
                             resultInputAmount='5000000',resultOutputAmount='2995500',exactAmount='5000000')
        self.batch=[self.p1,self.p2,self.fee,self.paid]

    def test_final_amount_not_a_leg_unchanged_proof(self):
        result=orders.settlement('main',self.row,self.batch)
        self.assertEqual(result['paid'],dict(label='PERUN',path=FACTORY,amount='5000000',decimals=6))
        self.assertEqual(result['received'],dict(label='GNS',path=G,amount='2995500',decimals=6))
        self.assertEqual((result['fee'],result['legs']),('4500',2))
        self.assertIsNone(chain.swap_fill(self.row,self.batch))
        # Unknown token scales stay in raw units. A new registry entry is irrelevant.
        batch=json.loads(json.dumps(self.batch).replace(FACTORY,'gno.land/r/a/token.FERN'))
        with patch.object(chain,'query',side_effect=AssertionError):
            self.assertIsNone(orders.settlement('main',self.row,batch)['paid']['decimals'])

    def test_partial_inconsistent_or_multiple_fills_are_suppressed(self):
        for invalid in (self.batch[1:],self.batch[:-1],self.batch+[self.fee],
                        self.batch+[self.paid],self.batch+[self.p2],
                        [self.p1,self.p2,self.paid],[self.fee,self.paid]):
            self.assertIsNone(orders.settlement('main',self.row,invalid))
        for original,change in (('2000000','2000001'),('4500','4501'),('2995500','2995501'),
                                ('/pool/v1','/other/v1'),(WHO,'wrong'),('ExactInSwap','ExactOutSwap')):
            mutated=json.loads(json.dumps(self.batch).replace(original,change,1))
            self.assertIsNone(orders.settlement('main',self.row,mutated))
        self.assertIsNone(orders.settlement('main',dict(self.row,ok=False),self.batch))


class PoolGateway(TestCase):
    def test_bounded_cache_preview_readonly_and_focus(self):
        with tempfile.TemporaryDirectory() as storage:
            app=make_gateway(0,1,storage,preview=True)
            origin='http://127.0.0.1:'+str(app.server_port)
            thread=threading.Thread(target=app.serve_forever,daemon=True)
            thread.start()
            def call(path,body=None,status=200,src=origin):
                conn=HTTPConnection('127.0.0.1',app.server_port,timeout=3)
                try:
                    conn.request('GET' if body is None else 'POST',path,
                                 None if body is None else json.dumps(body),
                                 headers={'Content-Type':'application/json','Origin':src,'X-Portleaf':'dashboard'})
                    resp=conn.getresponse()
                    self.assertEqual(resp.status,status)
                    self.assertEqual(resp.headers['Cache-Control'],'no-store')
                    return json.loads(resp.read())
                finally:
                    conn.close()
            try:
                for n in range(100):
                    app.pool_cache('main',str(n))
                self.assertEqual(app.pool_cache.cache_info().currsize,64)
                with patch('gateway.live.latest',return_value=top()),\
                     patch.object(chain,'query',side_effect=[directory(PATH,FRESH),'(slice[(8 int)] []int)']),\
                     patch.object(dex,'events',return_value=(1,NOW-86400,NOW,[])):
                    fast=call('/live/dex?layout=open')
                    self.assertTrue(fast['loadingTape'])
                    focus=fast['pairs'][1]['id']
                    board=call('/live/dex?layout=board&focus='+focus)
                    self.assertNotIn('trades',board['pairs'][0])
                    self.assertEqual(board['pairs'][1]['trades'],[])
                    self.assertNotIn('pairs',call('/live/dex?version='+board['version']))
                    self.assertEqual(call('/live/tape?pool='+focus)['id'],focus)
                    call('/live/dex?focus=not-a-hash',status=400)
                    call('/live/tape?pool='+focus+'&chain=onyx',status=400)
                body=dict(chain='main',pool=focus,amount='1000000',side='buy')
                with patch('gateway.pool_orders.quote',return_value={'quoted':True}) as quote:
                    self.assertTrue(call('/live/pool-quote',body)['quoted'])
                    call('/live/pool-quote',body,status=403,src='https://example.invalid')
                    quote.assert_called_once()
                with patch('gateway.pool_orders.funds') as funds:
                    call('/live/pool-funds',body,status=404)
                    funds.assert_not_called()
                call('/signer.js',status=404)
            finally:
                app.shutdown()
                thread.join()
                app.server_close()
                app.alerts.close()


    def test_download_integrity_validator_and_compression_fallback(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(gateway,'COMPRESSED',Path(folder)):
            app=make_gateway(0,1,folder,preview=True)
            thread=threading.Thread(target=app.serve_forever,daemon=True)
            thread.start()
            def read(headers):
                conn=HTTPConnection('127.0.0.1',app.server_port,timeout=4)
                try:
                    conn.request('GET','/Portleaf-Markets.html',headers=headers)
                    r=conn.getresponse()
                    return r,r.read()
                finally:
                    conn.close()
            try:
                r,raw=read({})
                self.assertEqual(r.status,200)
                digest=hashlib.sha256(raw).hexdigest()
                tag='W/"'+digest+'"'
                self.assertEqual(r.getheader('ETag'),tag)
                self.assertEqual(r.getheader('Content-Disposition'),'attachment; filename="Portleaf-Markets.html"')
                self.assertEqual(r.getheader('Vary'),'Accept-Encoding')
                self.assertIn(b"default-src 'none'",raw)
                self.assertNotIn(b"'unsafe-inline'",raw)
                for start,end in ((b'<script type="module">',b'</script>'),(b'<style>',b'</style>')):
                    data=raw.split(start)[1].split(end)[0]
                    self.assertIn(b'sha256-'+base64.b64encode(hashlib.sha256(data).digest()),raw)
                for url in (rpc for net in chain.NETWORKS.values() for rpc in net['rpc']):
                    self.assertIn(url.encode(),raw.split(b'connect-src ')[1].split(b';')[0])
                self.assertIsNone(re.search(rb'adena|Approve\(|DoContract|broadcast_tx|/vm\.m_call',raw))
                r,data=read({'Accept-Encoding':'gzip','If-None-Match':tag})
                self.assertEqual((r.status,data),(304,b''))
                path=Path(folder)/digest
                path.write_bytes(b'x'*40)
                gateway.compressed_asset.cache_clear()
                r,data=read({'Accept-Encoding':'br, gzip','If-None-Match':'W/"old"'})
                self.assertEqual((r.status,r.getheader('Content-Encoding')),(200,'gzip'))
                self.assertEqual(gzip.decompress(data),raw)
                self.assertEqual(r.getheader('ETag'),tag)
                r,data=read({'Accept-Encoding':'br;q=0, gzip;q=0'})
                self.assertEqual(data,raw)
                self.assertIsNone(r.getheader('Content-Encoding'))
            finally:
                app.shutdown()
                thread.join()
                app.server_close()
                app.alerts.close()
                gateway.compressed_asset.cache_clear()
