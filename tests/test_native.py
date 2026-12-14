"""Transactions below use only a private gnodev genesis and disposable wallets."""
import base64
import hashlib
import http.cookiejar
import json
import socket
import tempfile
import threading
import unittest
import urllib.request as web
from urllib.error import HTTPError

from gateway import make_gateway
from native_server import make_server
from native_web import ROOT, Body
from port import Problem


class NativeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=s.getsockname()[1]
        tmp=tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.worker=make_server(0,port)
        cls.addClassCleanup(cls.worker.node.close)
        cls.app=make_gateway(0,lab_port=1,storage=tmp.name,native_port=cls.worker.server_port)
        cls.addClassCleanup(cls.app.alerts.close)
        for app in (cls.worker,cls.app):
            threading.Thread(target=app.serve_forever,daemon=True).start()
            cls.addClassCleanup(app.server_close)
            cls.addClassCleanup(app.shutdown)
        cls.base='http://127.0.0.1:'+str(cls.app.server_port)

    def setUp(self):
        self.jar=http.cookiejar.CookieJar()
        self.client=web.build_opener(web.ProxyHandler({}),web.HTTPCookieProcessor(self.jar))

    def req(self,path,data=None,status=200,origin=None,scope="native",raw=False):
        r=web.Request(self.base+path,json.dumps(data).encode() if data is not None else None,headers={
            'Content-Type':'application/json','Origin':origin or self.base,'X-Portleaf':scope})
        try:
            response=self.client.open(r,timeout=80)
        except HTTPError as e:
            response=e
        with response:
            content=response.read()
            self.assertEqual(status,response.code,content[:130])
            if raw:
                self.assertIn("default-src 'none'",response.headers['Content-Security-Policy'])
                return content
            return json.loads(content)

    def test_create_pin_pay_and_prove(self):
        a,b=self.req('/native/start',{})['users']
        self.assertEqual([c.name for c in self.jar],['leafdemo'])
        alice={'actor':0,'address':a}
        bob={'actor':1,'address':b}
        def save(raw,**edit):
            return self.req('/native/document',dict(alice,name='demo[1].txt',mime='text/plain',
                          content=base64.b64encode(raw).decode(),**edit))['file']
        text=b'hello\n\n<script>alert(1)</script>\n![outside](https://invalid.example/test)'
        file=save(text)
        self.assertEqual(file["name"],"demo[1].txt")
        result=self.req('/native/request',dict(alice,ugnot='1250500',minutes=60,file=file['id'],revision=1))
        p=result['invoice']
        self.assertEqual(p['sha256'],hashlib.sha256(text).hexdigest())
        save(b'edited',file=file['id'],revision=1)
        self.assertEqual(text,self.req('/native/content/'+file['id']+'/1',raw=True))
        html=self.req(ROOT+':ko/file/'+file['id']+'/1',raw=True).decode()
        self.assertNotIn('src=',html)
        self.assertNotIn('<script',html)
        self.assertNotIn('href="https://',html)
        self.assertIn('v1',html)
        self.assertIn('doc='+file['id'],html)
        payload={k:p[k] for k in ('id','reference','recipient','ugnot')}
        for user,bad in [(alice,{}),(bob,{'ugnot':'1250501'}),(bob,{'reference':'0'*64}),
                         (bob,{'recipient':b}),(bob,{'address':a}),(bob,{'actor':True})]:
            self.req('/native/pay',{**user,**payload,**bad},409)
        self.req('/native/cancel',{**bob,**payload},409)
        self.req('/native/proof/'+str(p['id']),status=409)
        initial=int(self.req('/native/state/0')["balance"])
        self.assertEqual(self.req('/native/invoice/'+str(p['id']))['status'],'open')
        confirmed=self.req('/native/pay',{**bob,**payload})
        self.assertEqual(confirmed['invoice']['payer'],b)
        self.assertEqual(confirmed['invoice']['status'],'paid')
        self.assertEqual(confirmed['invoice']['sha256'],file['digest'])
        self.assertEqual(int(self.req('/native/state/0')["balance"])-initial,1250500)
        proof=self.req('/native/proof/'+str(p['id']))
        self.assertEqual(proof['height'],confirmed['receipts'][0]['height'])
        self.assertEqual(proof['hash'],confirmed['receipts'][0]['hash'])
        from gateway import native_receipt
        from hub.transport import Unavailable
        minimal=native_receipt(self.worker.server_port,p['id'],p['reference'])
        self.assertEqual(set(minimal),{'height','app','chain','action','ok','coins','hash'})
        self.assertEqual(minimal['coins'],'1250500ugnot')
        self.assertEqual(minimal['hash'],proof['hash'])
        self.assertNotIn(p['sha256'],str(minimal))
        with self.assertRaises(Unavailable):
            native_receipt(self.worker.server_port,p['id'],'f'*64)
        self.assertEqual(self.req('/native/sent/1/0'),self.req('/native/received/0/0'))
        self.req('/native/pay',{**bob,**payload},409)
        self.req('/native/cancel',{**alice,**payload},409)
        self.assertEqual(int(self.req('/native/state/0')["balance"])-initial,1250500)
        for lang,heading in zip(['ko','en','fr','es','de'],['결제 영수증','Receipt','Reçu','Recibo','Beleg']):
            html=self.req(ROOT+':'+lang+'/request/'+str(p['id']),raw=True).decode()
            self.assertIn(heading,html)
            self.assertIn(p['sha256'],html)
            self.assertIn(b,html)
            self.assertNotIn('func=Pay',html)

    def test_native_boundary_and_cancel(self):
        self.req('/native/start',{},403,scope="dashboard")
        self.req('/native/start',{},403,origin="http://unrelated.invalid")
        self.req('/native/request',{},401)
        for path in [ROOT+':../../reset',ROOT+'$help','/native/tx','/native/render','/native/status','/reset','/rpc','/native/state/2']:
            self.req(path,status=404)
        a,b=self.req('/native/start',{})['users']
        alice={'actor':0,'address':a}
        for bad in [{'minutes':0},{'ugnot':'01'},{'ugnot':1},{'ugnot':'-1'},{'minutes':True},{'file':'g1bad'}]:
            self.req('/native/request',{**alice,'minutes':5,'ugnot':'1000000',**bad},409)
        p=self.req('/native/request',{**alice,'minutes':1440,'ugnot':'2000000'})["invoice"]
        payload={k:p[k] for k in ('id','reference','recipient','ugnot')}
        self.req('/native/cancel',{**alice,**payload})
        self.req('/native/pay',{**payload,"address":b,"actor":1},409)
        self.assertEqual(self.req('/native/invoice/'+str(p['id']))['status'],'cancelled')
        self.assertEqual(self.req('/native/start',{})['users'],[a,b])
        self.jar.clear()
        self.assertIsNone(self.req('/native/state/0')['address'])

    def test_actual_vm_rejects_extra_coins(self):
        n=self.worker.node
        a,b=n.open_account(),n.open_account()
        p=n.request(a,'200000',60)['invoice']
        initial=n.render('balance/'+a)
        args=['-max-deposit','100000000ugnot','-pkgpath',n.realm,'-func','Pay','-send','200001ugnot']
        for v in (p["id"],a,p["ugnot"],p["reference"]):args+=['-args',str(v)]
        with self.assertRaises(Problem):
            n._tx(b,'call',args)
        self.assertEqual(n.render('balance/'+a),initial)
        self.assertEqual(n.invoice(p['id'])['status'],'open')

    def test_private_read_only_shell(self):
        parser=Body('en')
        parser.feed('<md-renderer id="main-content"><script>x</script><a href="javascript:bad">link</a><img src="data:a"><a href="//site">x</a></md-renderer>')
        self.assertTrue(parser.complete)
        self.assertNotIn('<',''.join(parser.output))
