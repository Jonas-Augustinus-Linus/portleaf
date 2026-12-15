"""Consent, isolated sessions and the script-free view of the journal."""
from base64 import b64encode
from hashlib import sha256
from http.client import HTTPConnection
import json
from tempfile import TemporaryDirectory
import threading
from unittest import TestCase
from unittest.mock import Mock, patch

from durable import COOKIE_AGE
from gateway import make_gateway
from journal_node import JournalNode, Problem, unpack, charge, GAS_SMALL, GAS_LARGE
from journal_reader import ROOT, PAGE, page


def payload(kind, body, **extra):
    raw = body.encode()
    value = dict(kind=kind, content=b64encode(raw).decode(), title='Gno', mime='text/plain',
                 digest=sha256(raw).hexdigest())
    return dict(value, **extra)


class JournalInputs(TestCase):
    def test_fee_threshold_and_valid_data(self):
        self.assertEqual(charge(2048), GAS_SMALL)
        self.assertEqual(charge(2049), GAS_LARGE)
        for k,v in [('note','가나다\nTest'),('link','https://example.org/a'),
                    ('youtube','https://www.youtube.com/watch?v=abcdefghijk'),
                    ('digest','sha256:'+'a'*64+'\nbytes:1000000'),
                    ('snapshot','Portleaf · price')]:
            self.assertEqual(unpack(payload(k,v))[3],v.encode())

    def test_disallow_noncanonical_data(self):
        for data in [payload('link','https://example.org/path?q=private'),
                     payload('link','http://example.org/'), payload('link','https://user@example.org'),
                     payload('youtube','https://youtu.be/abcdefghijk?si=private'),
                     payload('note','a',title='가'*43),payload('note','\u202e'),
                     payload('note','a',digest='f'*64),payload('note','x'*32769),
                     payload('note','a',mime='text/html'),payload('digest','incorrect')]:
            with self.assertRaises(Problem):
                unpack(data)

    def test_invalid_text_stops_before_ledger(self):
        node = object.__new__(JournalNode)
        sample = dict(board='help',topic=0,title='Question',text='Hello',nonce=1,
                      digest=sha256(b'Hello').hexdigest())
        for change,reason in [({'board':'new'},'topic'),({'topic':True},'topic'),
                              ({'topic':-1},'topic'),({'topic':2},'name'),
                              ({'title':'한'*43},'name'),({'text':'한'*1366},'text'),
                              ({'text':'x\u0000'},'text'),({'digest':'f'*64},'digest')]:
            with self.assertRaisesRegex(Problem,reason):
                node.post(None,dict(sample,**change))

    def test_script_free_pages_validate_and_escape_every_body(self):
        node=object.__new__(JournalNode)
        raw=b'<script>text & "quotes"</script>'
        row=dict(board='help',topic=1,id=1,time=1700000000,owner='A&B',height=83,kind='post',
                 size=len(raw),title='<em>Title</em>',digest=sha256(raw).hexdigest())
        result=dict(rows=[dict(entry=row,content=b64encode(raw).decode())],more=True)
        node.render=Mock(return_value=json.dumps(result))
        for lang in ('de','fr','es','ko','en'):
            data=page(node,PAGE.fullmatch(ROOT+':'+lang+'/thread/1/0')).decode()
            self.assertIn('lang="'+lang+'"',data)
            self.assertIn('&lt;script&gt;text &amp;',data)
            self.assertNotIn('<em>',data)
            self.assertNotIn('<script',data)
            self.assertIn('thread/1/1',data)
            self.assertIn('A&amp;B',data)
            self.assertIn(row['digest'],data)
        row['digest']='1'*64
        node.render.return_value=json.dumps(result)
        with self.assertRaisesRegex(Problem,'mismatch'):
            page(node,PAGE.fullmatch(ROOT+':ko/thread/1/0'))

    def test_reader_routes_are_bounded(self):
        for path in [':kr/boards',':ko/entry/1',':ko/thread/0/0',':ko/topics/games/0',
                     ':en/thread/1/10000000',':es/topics/markets/-1',':ko/thread/2/0/']:
            self.assertIsNone(PAGE.fullmatch(ROOT+path))


class IsolatedGateway(TestCase):
    HOST='portleaf-demo.invalid'
    ORIGIN='https://'+HOST

    @classmethod
    def setUpClass(cls):
        directory=TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.app=make_gateway(0,lab_port=1,storage=directory.name,origin=cls.ORIGIN,
                             native_port=2,journal_port=3)
        threading.Thread(target=cls.app.serve_forever,daemon=True).start()
        cls.addClassCleanup(cls.app.alerts.close)
        cls.addClassCleanup(cls.app.server_close)
        cls.addClassCleanup(cls.app.shutdown)

    def request(self,path,body=None,**headers):
        conn=HTTPConnection('127.0.0.1',self.app.server_port,timeout=5)
        base={'Host':self.HOST,'Origin':self.ORIGIN,'Content-Type':'application/json','X-Portleaf':'journal'}
        try:
            conn.request('GET' if body is None else 'POST',path,body=body,headers={**base,**headers})
            res=conn.getresponse()
            return res.status,res.headers,res.read()
        finally:
            conn.close()

    def test_preview_ignores_configured_bot(self):
        for origin, preview in ((self.ORIGIN, False), ('', True)):
            with TemporaryDirectory() as storage, patch('gateway.alerts.Alerts.start') as start:
                app = make_gateway(0, storage=storage, origin=origin, preview=preview, credential='unused')
                try:
                    self.assertTrue(app.preview)
                    start.assert_not_called()
                finally:
                    app.alerts.close()
                    app.server_close()

    def test_preview_switch_is_on_the_server(self):
        self.assertIn(b'data-mode="preview"',self.request('/')[2])
        self.assertEqual(self.request('/signer.js')[0],404)
        self.assertEqual(self.request('/live/alerts/pair','{}')[0],404)
        status,headers,raw=self.request('/live/alerts/status')
        self.assertEqual(status,200)
        self.assertFalse(json.loads(raw)['ready'])
        self.assertNotIn('Set-Cookie',headers)

    def test_no_write_with_wrong_origin_or_method(self):
        with patch('gateway.HTTPConnection') as proxy:
            self.assertEqual(self.request('/journal/start','{}',Origin='https://elsewhere.test')[0],403)
            self.assertEqual(self.request('/journal/start','{}',**{'X-Portleaf':'native'})[0],403)
            self.assertEqual(self.request('/journal/post')[0],404)
            self.assertEqual(self.request('/journal/delete','{}')[0],404)
            self.assertEqual(self.request('/journal/post?x=1','{}')[0],403)
            self.assertEqual(self.request('/journal/boards','{}')[0],404)
            self.assertEqual(self.request('/journal/post',' '*12001)[0],400)
            proxy.assert_not_called()

    def test_only_journal_cookie_reaches_this_worker(self):
        session='leafjournal='+'3'*64
        cookies='portdev='+'1'*64+'; leafdemo='+'2'*64+'; '+session
        with patch('gateway.HTTPConnection') as proxy:
            response=proxy.return_value.getresponse.return_value
            response.status=200
            response.read.return_value=b'{}'
            response.getheader.return_value=session+'; Path=/; Max-Age='+str(COOKIE_AGE)
            _,headers,_=self.request('/journal/start','{}',Cookie=cookies)
            proxy.assert_called_with('127.0.0.1',3,timeout=160)
            outbound=proxy.return_value.request.call_args.kwargs['headers']
            self.assertEqual(outbound['Cookie'],session)
            self.assertEqual(outbound['Origin'],'http://127.0.0.1:3')
            for token in ['HttpOnly','SameSite=Strict','Secure','Max-Age='+str(COOKIE_AGE)]:
                self.assertIn(token,headers['Set-Cookie'])
            _,headers,_=self.request(ROOT+':fr/boards',Cookie=cookies,**{'Sec-Fetch-Site':'cross-site'})
            self.assertNotIn('Cookie',proxy.return_value.request.call_args.kwargs['headers'])
            self.assertNotIn('Set-Cookie',headers)
            self.assertIn('text/html',headers['Content-Type'])
            self.assertIn("default-src 'none'",headers['Content-Security-Policy'])
            self.assertNotIn('script-src',headers['Content-Security-Policy'])
