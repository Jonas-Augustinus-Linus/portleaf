import unittest
import urllib.request as net
from urllib.error import HTTPError
import threading, json, http.cookiejar, base64
from server import make_server
from port import DEV_FEE, upload_budget, upload_terms

class HTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http=make_server(0,seed=False)
        cls.url="http://127.0.0.1:"+str(cls.http.server_port)
        threading.Thread(target=cls.http.serve_forever,daemon=True).start()
        cls.addClassCleanup(cls.http.node.close)
        cls.addClassCleanup(cls.http.server_close)
        cls.addClassCleanup(cls.http.shutdown)
    def test_local(self):
        a = net.build_opener(net.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        def post(path,data,origin=self.url):
            request=net.Request(self.url+'/api/'+path,json.dumps(data).encode(),
                headers={'Content-Type':'application/json','Origin':origin,'X-Portleaf':'dev'})
            with a.open(request,timeout=24) as r:
                return json.load(r)
        with self.assertRaises(HTTPError) as denied:
            post('start',{},'https://bad.invalid')
        denied.exception.close()
        with self.assertRaises(HTTPError) as denied:
            post('swap',dict(asset='PORT',amount=10,minimum=1))
        denied.exception.close()
        state=post('start',{})
        self.assertTrue(state['address'].startswith('g1'))
        self.assertEqual(state['address'],post('start',{})['address'])
        terms=state['uploadTerms']
        self.assertEqual(terms,dict(upload_terms(),balance=terms['balance']))
        with net.urlopen(self.url+'/api/state') as r:
            visitor=json.load(r)
            self.assertIsNone(visitor['address'])
            self.assertNotIn('uploadTerms',visitor)
        text='Olá 안녕하세요'.encode()
        saved=post('files',dict(name='note.txt',mime='text/plain',data=base64.b64encode(text).decode()))
        cost=saved['state']['activity'][0]['cost']
        self.assertEqual(cost['fee'],3*DEV_FEE)
        self.assertGreater(cost['deposit'],len(text)*100)
        self.assertEqual(cost['debit'],cost['fee']+cost['deposit'])
        self.assertEqual(cost['debit'],terms['balance']-saved['state']['uploadTerms']['balance'])
        self.assertEqual(saved['debit'],cost['debit'])
        self.assertLess(saved['debit'],upload_budget(len(text)))
        path='/'+saved['file']['id']+'/1'
        with a.open(self.url+'/api/content'+path) as r:
            self.assertEqual(r.read(),text)
        with a.open(self.url+'/api/manifest'+path) as r:
            self.assertEqual(json.load(r),saved['file'])
        with a.open(self.url+'/api/mine/0') as r:
            self.assertEqual(json.load(r),{'files':[saved['file']],'more':False})
        result=post('swap',dict(asset='PORT',amount=100,minimum=198))
        self.assertEqual(result['state']['swap']['tide'],10199)
        event=result['state']['activity'][0]
        self.assertEqual(event['id'],1)
        with a.open(self.url+'/api/record/1') as r:
            self.assertEqual(json.load(r),dict(id=1,owner=state['address'],asset='PORT',amount=100,out=199))
        with a.open(self.url+'/api/record/2') as r:
            self.assertIsNone(json.load(r))
        with self.assertRaises(HTTPError) as denied:
            post('files',dict(name='bad',mime='image/png',data='%%%'))
        denied.exception.close()
