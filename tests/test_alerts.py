import tempfile
import unittest
from unittest.mock import patch
from hub import alerts
from hub.transport import Invalid,Unavailable
from hub.chain import txhash

ALICE='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
HASH=txhash('ab'*32)
SID='a'*64
OTHER='b'*64


class TestAlerts(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.sent=[]
        self.now=1800000000
        self.directory=directory.name
        self.service=alerts.Alerts(directory.name,clock=lambda:self.now)
        self.addCleanup(self.service.close)
        self.service.username='PortleafTestBot'
        self.service.send=lambda chat,body:self.sent.append((chat,body))

    def chat(self,text,who=89,kind='private',sender=None):
        self.service.message({'chat':{'id':who,'type':kind},'from':{'id':sender or who,'is_bot':False},'text':text})

    def start(self):
        key=self.service.pair(SID)['code']
        self.chat('/start '+key)
        return self.sent[-1][1].splitlines()[-1]

    def link(self):
        pin=self.start()
        self.assertRegex(pin,'^[0-9]{6}$')
        self.service.confirm(SID,pin)
        self.assertTrue(self.service.status(SID)['linked'])

    def test_private_chat_and_second_factor(self):
        code=self.service.pair(SID)['code']
        self.chat('/start '+code,kind='group')
        self.chat('/start '+code,who=90,sender=500)
        self.assertEqual(self.sent,[])
        self.chat('/start '+code)
        self.assertFalse(self.service.status(SID)['linked'])
        pin=self.sent[-1][1].splitlines()[-1]
        with self.assertRaises(Invalid):self.service.confirm(OTHER,pin)
        with self.assertRaises(Invalid):self.service.confirm(SID,'000000' if pin!='000000' else '100001')
        self.service.confirm(SID,pin)
        self.assertFalse(self.service.status(OTHER)['linked'])
        self.assertNotIn('chat',self.service.status(SID))
        with self.assertRaises(Invalid):self.service.confirm(SID,pin)
        self.chat('/start '+code,who=91)
        self.assertFalse(self.service.status(OTHER)['linked'])

    def test_expire(self):
        key=self.service.pair(SID)['code']
        self.now+=301
        self.chat('/start '+key)
        self.assertFalse(self.service.status(SID)['pending'])
        self.assertFalse(self.service.status(SID)['linked'])

    def test_pin_lockout(self):
        pin=self.start()
        for _ in range(5):
            with self.assertRaises(Invalid):self.service.confirm(SID,'000000' if pin!='000000' else '100001')
        with self.assertRaises(Invalid):self.service.confirm(SID,pin)

    def test_stop_and_no_private_leaks(self):
        self.link()
        self.chat('/stop',who=42)
        self.assertTrue(self.service.status(SID)['linked'])
        self.chat('/stop')
        self.assertFalse(self.service.status(SID)['linked'])
        with self.assertRaises(Invalid):self.service.manual(SID,{'chain':'main','hash':HASH})
        self.assertTrue(all(ALICE not in msg for _,msg in self.sent))

    def test_bad_options(self):
        self.link()
        for kw in [{'address':'bad'},{'chain':'staging'},{'watch':'true'},{'price':'INVALID'},
                   {'currency':'jpn'},{'currency':None},{'currency':{}},{'threshold':'0'},{'threshold':'1e9'},{'direction':'execute'}]:
            with self.subTest(kw=kw),self.assertRaises(Invalid):
                self.service.configure(SID,dict(self.options(),**kw))

    @staticmethod
    def options():
        return dict(address=ALICE,chain='main',watch=True,price='GNOT',threshold='2000',direction='above',lang='ko')

    def test_alert_cursor_and_no_backfill(self):
        self.link()
        opts=dict(self.options(),price='',threshold='')
        with patch('hub.alerts.chain.activity',return_value={'height':450,'entries':[]}):
            self.service.configure(SID,opts)
        self.sent.clear()
        entry={'height':451,'ok':True,'app':'bank.send','action':'Send','fee':'10','hash':HASH}
        with patch('hub.alerts.chain.activity',return_value={'height':452,'entries':[entry,dict(entry,height=449)]}), \
             patch('hub.alerts.chain.receipt',return_value=dict(entry,chain='gnoland-1')):
            self.service.poll()
            self.service.poll()
        self.assertEqual(len(self.sent),1)
        self.assertIn(HASH,self.sent[0][1])
        self.assertNotIn(ALICE,self.sent[0][1])
        self.assertNotIn('449',self.sent[0][1])
        self.service.unlink(SID)
        with patch('hub.alerts.chain.activity') as source:
            self.service.poll()
            source.assert_not_called()

    def test_price_cross_only(self):
        self.link()
        self.service.configure(SID,dict(self.options(),address='',watch=False))
        self.sent.clear()
        for price,stale in [('1800',False),('2100',True),('2300',False),('2200',False),('1850',False),('2100',False)]:
            with patch('hub.alerts.markets.alert_prices',return_value={'rows':[{'ticker':'GNOT','price':price,'stale':stale,'updated':self.now,'heartbeat':3600}]}):
                self.service.poll()
        self.assertEqual(len(self.sent),2)
        self.assertTrue(all('GNOT' in text for _,text in self.sent))

    def test_alert_currency_is_locked_until_explicit_change(self):
        self.link()
        opts=dict(self.options(),address='',watch=False)
        self.service.configure(SID,opts)
        self.sent.clear()
        def tick(usd,jpy=None):
            rows=[dict(ticker='GNOT',currency=k,price=v,updated=self.now,heartbeat=300,stale=False)
                  for k,v in (('usd',usd),('jpy',jpy)) if v is not None]
            with patch('hub.alerts.markets.alert_prices',return_value={'rows':rows}):
                self.service.poll()
        tick('1000','3000')
        self.service.configure(SID,dict(opts,currency='jpy'))
        tick('1000','3000')  # First yen price establishes a fresh baseline.
        tick('3000','1000')
        tick('3000')         # Missing yen data cannot fall back to USD.
        self.assertEqual(self.sent,[])
        tick('1000','2100')
        self.assertEqual(len(self.sent),1)
        self.assertIn('GNOT / JPY  2100 ≥ 2000',self.sent[0][1])
        rows=[dict(ticker='GNOT',currency=iso,price=v,updated=self.now,stale=False)
              for iso,v in [('usd','1000'),('jpy','2100')]]
        with patch('hub.alerts.markets.alert_prices',return_value={'rows':rows}):
            self.chat('/price')
            self.assertIn('GNOT / JPY  2100',self.sent[-1][1])
            self.assertNotIn('USD',self.sent[-1][1])

    def test_deny_forwarded_or_non_receipt(self):
        self.link()
        with self.assertRaises(Invalid):self.service.manual(SID,{'message':'untrusted text'})
        with self.assertRaises(Invalid):self.service.manual(OTHER,{'chain':'main','hash':HASH})
        with patch('hub.alerts.chain.receipt',return_value={'chain':'gnoland-1','hash':HASH,'height':667,'app':'bank.send','action':'Send','ok':True,'fee':'800'}):
            self.service.manual(SID,{'chain':'main','hash':HASH})
        self.assertIn(HASH,self.sent[-1][1])
        self.assertEqual(self.sent[-1][0],89)

    def test_offline(self):
        self.service.username=''
        with self.assertRaises(Unavailable):self.service.pair(SID)

    def test_chat_cannot_take_over(self):
        self.link()
        code=self.service.pair(OTHER)['code']
        self.chat('/start '+code)
        self.assertFalse(self.service.status(OTHER)['pending'])
        self.assertTrue(self.service.status(SID)['linked'])

    def test_verified_amounts_and_language(self):
        entry={'height':12,'chain':'gnoland-1','ok':True,'app':'bank.send','action':'Send',
               'fee':'800','coins':'1350000ugnot','hash':HASH,'to':ALICE}
        self.assertIn('받은 금액 · 1.35 GNOT',alerts.notice(entry,'ko',ALICE))
        self.assertIn('Comisión · 0.0008 GNOT',alerts.notice(entry,'es'))
        self.assertNotIn(ALICE,alerts.notice(entry,'fr',ALICE))
        self.assertNotIn('1.35',alerts.notice(dict(entry,ok=False),'de',ALICE))
        swapped=dict(entry,app='gno.land/r/gnoswap/router',action='ExactInSwapRoute',checks={
           'swap':{'from':'WUGNOT','to':'GNS','in':'1000000','out':'3514141'}})
        self.assertIn('1 WUGNOT → 3.514141 GNS',alerts.notice(swapped,'en'))
        code=self.service.pair(SID,'fr')['code']
        self.chat('/start '+code)
        self.assertIn('Entrez',self.sent[-1][1])
        self.service.confirm(SID,self.sent[-1][1].splitlines()[-1])
        self.chat('/help')
        self.assertIn('Dernier reçu',self.sent[-1][1])
        self.assertIn('/price · Cours du GNOT',self.sent[-1][1])

    def test_price_label_includes_observation_time_and_suppresses_stale_value(self):
        self.link()
        tick=dict(ticker='GNOT',price='0.042',updated=self.now,stale=False)
        with patch('hub.alerts.markets.alert_prices',return_value={'rows':[tick]}):
            self.chat('/price')
            self.assertIn('GNOT price\nGNOT / USD  0.042',self.sent[-1][1])
            self.assertIn('CoinGecko · 2027-01-15 08:00:00 UTC',self.sent[-1][1])
            tick['stale']=True
            self.chat('/price')
            self.assertIn('GNOT / USD  Delayed',self.sent[-1][1])
            self.assertNotIn(tick['price'],self.sent[-1][1])

    def test_mismatch_does_not_advance_cursor(self):
        self.link()
        opt=dict(self.options(),price='',threshold='')
        with patch('hub.alerts.chain.activity',return_value={'height':7,'entries':[]}):
            self.service.configure(SID,opt)
        self.sent.clear()
        tx={'height':8,'ok':True,'app':'bank.send','action':'Send','fee':'100','hash':HASH}
        result=dict(tx,chain='gnoland-1')
        with patch('hub.alerts.chain.activity',return_value={'height':9,'entries':[tx]}), \
             patch('hub.alerts.chain.receipt',side_effect=[dict(result,height=7),result]):
            self.service.poll()
            self.assertFalse(self.sent)
            self.assertEqual(self.service._linked(SID)['cursor'],7)
            self.service.configure(SID,dict(opt,lang='de'))
            self.service.poll()
            self.assertEqual(len(self.sent),1)
            self.assertIn('Bestätigt',self.sent[0][1])
            self.assertEqual(self.service._linked(SID)['cursor'],9)

    def test_price_threshold_preserved_when_saving_same_settings(self):
        self.link()
        opts=dict(self.options(),watch=False,address='')
        self.service.configure(SID,opts)
        self.sent.clear()
        def poll(price):
            with patch('hub.alerts.markets.alert_prices',return_value={'rows':[{'ticker':'GNOT','price':price,'stale':False,'updated':self.now,'heartbeat':3600}]}):
                self.service.poll()
        poll('1950')
        self.service.configure(SID,dict(opts,lang='es'))
        poll('2050')
        self.assertEqual(len(self.sent),1)
        self.service.configure(SID,dict(opts,threshold='2010'))
        poll('2051')
        self.assertEqual(len(self.sent),1)


    def demo_bill(self):
        self.link()
        self.sent.clear()
        ticket={'id':5,'reference':'a'*64,'status':'open','expires':self.now+600,'height':0,'ugnot':'1750001'}
        self.service.dev_invoice=lambda _:dict(ticket)
        self.service.dev_receipt=lambda *a:{'chain':'dev','app':'gno.land/r/demo/portleaf/v1','ok':True,
            'height':11,'action':'Pay','coins':'1750001ugnot','hash':HASH}
        data={**ticket,'enabled':True}
        return data,ticket

    def test_dev_delivery_one_attempt(self):
        data,ticket=self.demo_bill()
        for _ in range(2):self.service.follow(SID,data,lambda _ :ticket)
        self.assertEqual(len(self.service.status(SID)['bills']),1)
        self.service.poll()
        self.assertFalse(self.sent)
        ticket.update(status='paid',height=12)
        self.service.poll()
        self.assertFalse(self.sent)
        ticket['height']=11
        self.service.poll()
        self.service.poll()
        self.assertEqual(len(self.sent),1)
        self.assertIn('1.750001 GNOT',self.sent[0][1])
        self.assertIn(HASH,self.sent[0][1])
        self.assertNotIn(ticket['reference'],self.sent[0][1])
        self.assertEqual(self.service.status(SID)['bills'],[])
        with self.assertRaises(Invalid):self.service.follow(SID,data,lambda _:ticket)

    def test_dev_disconnect_and_mismatch(self):
        data,ticket=self.demo_bill()
        for changes in ({'id':True},{'reference':'b'*64},{'reference':'?','enabled':False},{'enabled':1}):
            with self.assertRaises(Invalid):self.service.follow(SID,dict(data,**changes),lambda _:ticket)
        with self.assertRaises(Invalid):self.service.follow(OTHER,data,lambda _:ticket)
        for field,val in [('status','cancelled'),('status','expired'),('reference','b'*64)]:
            self.service.follow(SID,data,lambda _:ticket)
            original=ticket[field]
            ticket[field]=val
            self.service.poll()
            self.assertEqual(self.service.status(SID)['bills'],[])
            ticket[field]=original
        self.assertFalse(self.sent)
        self.service.follow(SID,data,lambda _:ticket)
        self.service.follow(SID,dict(data,enabled=False),None)
        self.assertEqual(self.service.status(SID)['bills'],[])
        self.service.follow(SID,data,lambda _:ticket)
        self.chat('/stop')
        count=len(self.sent)
        ticket.update(status='paid',height=11)
        self.service.poll()
        self.assertEqual(len(self.sent),count)
        self.assertEqual(self.service.db.execute('select count(*) from bills').fetchone()[0],0)

    def test_dev_attempt_does_not_retry_on_timeout(self):
        data,ticket=self.demo_bill()
        self.service.follow(SID,data,lambda _:ticket)
        ticket.update(status='paid',height=11)
        with patch.object(self.service,'send',side_effect=Unavailable('timeout')) as send:
            self.service.poll()
            self.service.poll()
            self.assertEqual(send.call_count,1)
            self.assertEqual(self.service.status(SID)['bills'],[])

    def bridge_state(self,height,paused=True,**extra):
        return dict({'chain':'gnoland-1','height':height,'time':self.now,
          'routes':[{'token':token,'route':v[0],'paused':{'sends':paused,'credits':False,'payouts':False}}
                    for token,v in alerts.bridge.ROUTES.items()]},**extra)

    def bridge_link(self):
        self.link()
        self.sent.clear()
        opts=dict(self.options(),watch=False,address='',price='',bridge=True)
        self.service.configure(SID,opts)
        return opts

    def test_bridge_observation_only(self):
        opts=self.bridge_link()
        state=self.bridge_state(100)
        self.service.bridge_source=lambda:state
        self.service.poll()
        self.assertEqual(self.sent,[])
        self.chat('/bridge')
        self.assertIn('BUBBLE · Gno → Solana · 중단',self.sent.pop()[1])
        self.service.configure(SID,opts)
        for update in [self.bridge_state(99,False),self.bridge_state(100,False),
                       self.bridge_state(101,False,cachedStale=True),self.bridge_state(102,False,time=self.now-400),
                       self.bridge_state(103,False,chain='onyx-1'),self.bridge_state(104,1)]:
            state=update
            self.service.poll()
        self.assertEqual(self.sent,[])
        state=self.bridge_state(105,False)
        self.service.poll()
        msg=self.sent.pop()[1]
        self.assertIn('GNOT · Gno → Solana · 중단 표시 없음',msg)
        self.assertIn('gnoland-1 #105',msg)
        self.assertNotIn(ALICE,msg)
        self.assertNotIn('지급',msg)
        state=self.bridge_state(106,False)
        self.service.poll()
        self.assertEqual(self.sent,[])
        self.chat('/stop')
        self.assertIsNone(self.service.db.execute('select 1 from bridge_seen').fetchone())

    def test_disable_bridge_while_reading(self):
        opts=self.bridge_link()
        self.service.bridge_source=lambda:self.bridge_state(105)
        self.service.poll()
        def disable():
            self.service.configure(SID,dict(opts,bridge=False))
            return self.bridge_state(106,False)
        self.service.bridge_source=disable
        self.service.poll()
        self.assertEqual(self.sent,[])
        self.assertIsNone(self.service.db.execute('select 1 from bridge_seen').fetchone())
        with patch.object(self.service,'bridge_source',side_effect=AssertionError()):
            self.service.poll()
        with self.assertRaises(Invalid):
            self.service.configure(SID,dict(opts,bridge='true'))

    def test_bridge_ambiguous_delivery_once(self):
        self.bridge_link()
        with patch.object(self.service,'bridge_source',side_effect=[self.bridge_state(7),self.bridge_state(8,False),
                          self.bridge_state(9,False)]),patch.object(self.service,'send',side_effect=Unavailable()) as send:
            for _ in range(3):self.service.poll()
            self.assertEqual(send.call_count,1)
