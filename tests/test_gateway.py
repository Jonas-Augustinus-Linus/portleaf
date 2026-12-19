import http.cookiejar
import json
import re
import tempfile
import threading
import unittest
import urllib.request as web
from urllib.error import HTTPError
from unittest.mock import patch

from gateway import dictionary_json, make_gateway


class GatewayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp=tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.app=make_gateway(0,lab_port=1,storage=tmp.name)
        cls.base="http://127.0.0.1:"+str(cls.app.server_port)
        threading.Thread(target=cls.app.serve_forever,daemon=True).start()
        cls.addClassCleanup(cls.app.alerts.close)
        cls.addClassCleanup(cls.app.server_close)
        cls.addClassCleanup(cls.app.shutdown)

    def setUp(self):
        self.cookies=http.cookiejar.CookieJar()
        self.client=web.build_opener(web.HTTPCookieProcessor(self.cookies))

    def req(self,path,body=None,origin=None,status=200):
        req=web.Request(self.base+path,json.dumps(body).encode() if body is not None else None,headers={
            'Content-Type':'application/json','Origin':origin or self.base,'X-Portleaf':'dashboard'})
        try:
            with self.client.open(req,timeout=5) as r:
                self.assertEqual(status,r.status)
                self.assertEqual(r.headers['Cache-Control'],'no-store')
                self.assertIn("frame-ancestors 'none'",r.headers['Content-Security-Policy'])
                return json.load(r)
        except HTTPError as err:
            with err:
                self.assertEqual(err.code,status)
                return json.load(err)

    def test_only_trade_can_contact_the_mainnet_rpc(self):
        for path in ('/trade?lang=ko','/','/check','/start','/lab'):
            with self.client.open(self.base+path,timeout=5) as res:
                policy=res.headers['Content-Security-Policy']
                self.assertEqual(res.headers['Cache-Control'],'no-store')
                self.assertIn("frame-ancestors 'none'",policy)
                self.assertIn("form-action 'none'",policy)
                self.assertIn("script-src 'self';",policy)
                if path.startswith('/trade'):
                    self.assertIn("connect-src 'self' https://rpc.gno.land;",policy)
                    self.assertIn(b'src="/trade.js"',res.read())
                else:
                    self.assertIn("connect-src 'self';",policy)
                    self.assertNotIn('rpc.gno.land',policy)

    def test_chart_default_currency_and_whitelist(self):
        from hub.transport import Snapshots
        from hub.markets import CURRENCIES
        def quote(iso,days):
            return dict(currency=iso,days=days)
        with patch.object(self.app,'snapshots',Snapshots()), patch('gateway.markets.curve',side_effect=quote) as load:
            self.assertEqual(self.req('/live/chart')['currency'],'usd')
            for iso in CURRENCIES:
                data=self.req('/live/chart?currency='+iso+'&days=7')
                self.assertEqual([data['currency'],data['days']],[iso,'7'])
            for iso in ('jpn','euro','xyz','jpy%26days=7','jpy&currency=usd'):
                self.req('/live/chart?currency='+iso,status=400)
            self.assertEqual(load.call_count,len(CURRENCIES)+1)

    def test_chart_respects_shared_retry_after(self):
        from hub.transport import RetryLater,Snapshots
        with patch.object(self.app,'snapshots',Snapshots(lambda:100)), \
             patch('gateway.markets.curve',side_effect=RetryLater(7)) as load:
            for iso in ('usd','eur'):
                with self.assertRaises(HTTPError) as error:
                    self.client.open(self.base+'/live/chart?currency='+iso+'&days=1',timeout=3)
                with error.exception as r:
                    self.assertEqual(r.code,503)
                    self.assertEqual(r.headers.get('Retry-After'),'7')
                    self.assertEqual(json.load(r),{'error':'unavailable'})
            load.assert_called_once_with('usd','1')

    def test_filter(self):
        for path in ['/config','/../port.py','/api/tx','/api/auth','/bot-token','/public/key','/demo/api/start','/live/unknown']:
            self.req(path,status=404)
        self.req('/live/account',{'address':'bad','chain':'main'},status=400)
        self.req('/live/account',{'address':'bad','chain':'main'},origin='https://other.invalid',status=403)
        self.req('/live/quote',{'asset':'GNS','amount':'0','chain':'main'},status=400)
        self.req('/live/pulse?chain=local&blocks=240',status=400)
        self.req('/live/pulse?chain=main&blocks=123',status=400)
        self.req('/live/pulse?chain=main&blocks=240&chain=onyx',status=400)
        self.req('/live/lane?from=1&to=Gno',status=400)
        self.req('/live/message',{'id':'not-a-message'},status=400)
        self.req('/live/record',{'hash':'bad','chain':'onyx'},status=400)

    def test_fixed_node_comparison(self):
        from hub.transport import Snapshots
        clock=[100]
        result={'chain':'gnoland-1','checked':0,'matched':None,'common':None,'rows':[]}
        with patch.object(self.app,'snapshots',Snapshots(lambda:clock[0])), \
             patch('gateway.nodes.compare',return_value=result) as read:
            self.req('/live/nodes?chain=onyx',status=400)
            self.req('/live/nodes?url=https://other.invalid',status=400)
            self.req('/live/nodes',{},status=404)
            read.assert_not_called()
            first=self.req('/live/nodes')
            self.assertEqual(first,dict(result,asOf=100,cachedStale=False))
            clock[0]+=9
            self.assertEqual(self.req('/live/nodes'),first)
            read.assert_called_once_with()
            clock[0]+=1
            self.assertEqual(self.req('/live/nodes')['asOf'],110)
            self.assertEqual(read.call_count,2)

    def test_fixed_bridge_snapshot(self):
        pin={'height':12,'chain':'gnoland-1','solana':None}
        with patch('gateway.bridge.snapshot',return_value=pin) as read:
            self.req('/live/solana?chain=onyx',status=400)
            self.req('/live/solana?mint=GNOT',status=400)
            self.req('/live/solana',{},status=404)
            read.assert_not_called()
            reply=self.req('/live/solana')
            self.assertEqual((reply['height'],reply['cachedStale']),(12,False))
            self.assertEqual(self.req('/live/solana'),reply)
            read.assert_called_once_with()

    def test_internal_proxy(self):
        with patch('gateway.HTTPConnection') as conn:
            reply=conn.return_value.getresponse.return_value
            reply.read.return_value=b'{"chain":"dev"}'
            reply.getheader.return_value=''
            reply.status=200
            self.assertEqual(self.req('/api/state'),{'chain':'dev'})
            conn.assert_called_once_with('127.0.0.1',1,timeout=160)
            self.assertEqual(conn.return_value.request.call_args.args[:2],('GET','/api/state'))

    def test_read_snapshots(self):
        with patch('hub.live.latest',return_value={'indexed':345}), \
                patch('hub.live.Rolling.get',return_value={'total':23}) as get:
            for _ in range(3):
                self.assertEqual(self.req('/live/pulse?chain=onyx&blocks=240')['total'],23)
            get.assert_called_once_with('onyx',240,{'indexed':345})

    def test_telegram_disabled(self):
        r=self.req('/live/alerts/status',{})
        self.assertFalse(r['ready'])
        self.assertFalse(r['linked'])
        self.assertEqual([c.name for c in self.cookies],['leafhub'])
        self.req('/live/alerts/pair',{},status=503)
        self.req('/live/alerts/options',{},status=503)
        self.req('/live/alerts/send',{},status=503)

    def test_no_secret_in_error(self):
        with patch('hub.chain.account',side_effect=RuntimeError('private data')):
            r=self.req('/live/account',{'chain':'main','address':'unused'},status=503)
            self.assertNotIn('private data',str(r))

    def test_only_static_assets_are_revalidated(self):
        with self.client.open(self.base+'/market.js',timeout=4) as res:
            tag=res.headers['ETag']
            self.assertTrue(tag)
            self.assertIn('private',res.headers['Cache-Control'])
        req=web.Request(self.base+'/market.js',headers={'If-None-Match':tag})
        with self.assertRaises(HTTPError) as caught:self.client.open(req,timeout=4)
        with caught.exception as response:
            self.assertEqual(response.code,304)
            self.assertEqual(response.read(),b'')
        with self.client.open(self.base+'/',timeout=4) as res:
            self.assertEqual(res.headers['Cache-Control'],'no-store')
            self.assertIsNone(res.headers.get('ETag'))

    def test_translation_in_document(self):
        for query,expected in [('',b'en'),('lang=ko',b'ko'),('lang=fr&lang=es',b'fr'),('lang=%22%3Etag',b'en')]:
            with self.client.open(self.base+'/?'+query,timeout=4) as res:
                page=res.read()
                self.assertIn(b'lang="'+expected+b'"',page)
                self.assertIn(b'/hub-'+expected+b'.json',page)
                self.assertNotIn(b'__DICTIONARY__',page)
                self.assertNotIn(b'as="fetch"',page)
                scripts=re.findall(rb'<script type="application/json" id="bootDict"[^>]*>(.*?)</script>',page,re.S)
                self.assertEqual(len(scripts),1)
                with self.client.open(self.base+'/hub-'+expected.decode()+'.json',timeout=4) as dictionary:
                    self.assertEqual(json.loads(scripts[0]),json.load(dictionary))
                self.assertIn(b'/r/demo/portleaf/v1:'+expected,page)
                self.assertNotIn(b'__LANG__',page)

    def test_embedded_translations_are_data_only(self):
        phrase={'brackets':'</ScRiPt ><script>alert(1)</script><!-- & <', 'unicode':'불어 « français »'}
        raw=dictionary_json(json.dumps(phrase,ensure_ascii=False).encode())
        self.assertNotIn(b'<',raw)
        self.assertEqual(json.loads(raw),phrase)

    def test_browser_language_cookie_and_link(self):
        for header,cookie,query,expected in [
            ('fr-CA, fr;q=0.8,en;q=0.6','','','fr'),
            ('es-MX;q=0.6,DE-AT;q=0.9,en;q=0.4','','','de'),
            ('it-IT, ko-KR;q=0.5,es;q=0.5','','','ko'),
            ('ja,zh-Hans-CN, *;q=0.2','','','en'),
            ('fi;q=1,de;q=0,ko;q=oops,en;q=0.8','','','en'),
            ('es-419','leaf_lang=fr','','fr'),
            ('de','leaf_lang=ko','?lang=es&lite=1','es'),
            ('ko-KR','xleaf_lang=de; leaf_lang=XX','?lang=%22%3E','ko'),
            ('en-US','id=1; leaf_lang=de; other=a','','de'),
        ]:
            with self.subTest(header=header,cookie=cookie,query=query):
                req=web.Request(self.base+'/'+query,headers={'Accept-Language':header,'Cookie':cookie})
                with self.client.open(req,timeout=4) as r:
                    self.assertEqual(r.headers['Content-Language'],expected)
                    self.assertIn('Accept-Language',r.headers['Vary'])
                    self.assertIn('Cookie',r.headers['Vary'])
                    self.assertEqual(r.headers['Cache-Control'],'no-store')
                    self.assertNotIn('Set-Cookie',r.headers)
                    page=r.read().decode()
                    self.assertIn('lang="'+expected+'"',page)
                    self.assertIn('value="'+expected+'" selected',page)
                    self.assertIn('/hub-'+expected+'.json',page)
                    self.assertIn('/journal:'+expected+'/boards',page)
                    self.assertNotIn('__BROWSER__',page)

    def test_exchange_valuations_are_read_only_and_mainnet_only(self):
        with patch('gateway.dex.valuations',return_value={'chain':'gnoland-1'}) as loader:
            for qs in ('','?chain=onyx','?chain=main&token=X','?chain=main&chain=main'):
                self.req('/live/valuations'+qs,status=400)
            loader.assert_not_called()
            self.assertEqual(self.req('/live/valuations?chain=main')['chain'],'gnoland-1')
            loader.assert_called_once()

    def test_separate_read_budgets_and_recovery(self):
        caller=('network','budget-test')
        with patch('gateway.time.monotonic',return_value=0):
            self.assertTrue(self.app.allow(caller,120))
            self.assertFalse(self.app.allow(caller,4))
            self.assertTrue(self.app.allow(('ledger','budget-test'),1))
        with patch('gateway.time.monotonic',return_value=2):
            self.assertFalse(self.app.allow(caller,4))
            self.assertTrue(self.app.allow(caller,2))
