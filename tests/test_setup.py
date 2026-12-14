import json
import threading
import unittest
import urllib.request as u
from urllib.error import HTTPError
from unittest.mock import patch
from tools import setup_telegram as cfg


class SetupTests(unittest.TestCase):
    def test_loopback_and_one_shot(self):
        seen=[]
        server=cfg.local_server(lambda x:seen.append(len(x)) or 'TestDemoBot')
        threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        url=server.origin
        self.assertEqual(server.server_address[0],'127.0.0.1')
        with u.urlopen(url) as r:
            ui=r.read().decode()
            self.assertNotIn(server.secret,ui)
            self.assertIn('no-store',r.headers['Cache-Control'])
        def post(origin,code,token):
            req=u.Request(url+'/configure',json.dumps({'value':token}).encode(),headers={
                'Origin':origin,'Content-Type':'application/json','X-Portleaf-Key':code})
            try:
                with u.urlopen(req) as res:return res.status
            except HTTPError as e:
                e.close()
                return e.code
        key=server.secret
        fake='12345678:'+'X'*35
        self.assertEqual(post('https://bad.invalid',key,fake),403)
        self.assertEqual(post(url,'wrong',fake),403)
        self.assertEqual(post(url,key,'bad'),400)
        self.assertEqual(seen,[])
        self.assertEqual(post(url,key,fake),200)
        self.assertEqual(len(seen),1)
        self.assertIn(post(url,key,fake),(403,409))
        self.assertEqual(len(seen),1)

    def test_token_does_not_go_in_argv(self):
        with patch.object(cfg.subprocess,'run') as run:
            run.return_value.returncode=0
            sample='12345678:'+'X'*35
            cfg.store('user@host',sample)
            args,kwargs=run.call_args
            self.assertNotIn(sample,str(args))
            self.assertEqual(kwargs['input'],sample.encode())
            self.assertNotIn(sample,str(kwargs.get('env',{})))

    def test_do_not_repurpose_webhooks(self):
        with patch.object(cfg,'api',side_effect=[{'username':'ExistingBot','is_bot':True},{'url':'https://example.com'}]),\
             patch.object(cfg,'store') as store:
            with self.assertRaisesRegex(cfg.SetupError,'webhook'):cfg.configure('user@host','12345678:'+'X'*35)
            store.assert_not_called()

    def test_prompt_requires_an_interactive_terminal(self):
        with patch.object(cfg.sys.stdin,'isatty',return_value=False),patch.object(cfg.getpass,'getpass') as ask:
            with self.assertRaises(SystemExit):cfg.terminal('user@host')
            ask.assert_not_called()

    def test_prompt_does_not_echo_the_token(self):
        from contextlib import redirect_stdout
        from io import StringIO
        sample='12345678:'+'X'*35
        output=StringIO()
        with patch.object(cfg.sys.stdin,'isatty',return_value=True),patch.object(cfg.getpass,'getpass',return_value=sample),\
             patch.object(cfg,'api',side_effect=[{'username':'DemoPortleafBot','is_bot':True},{'url':''}]),\
             patch.object(cfg,'store') as store,redirect_stdout(output):
            cfg.terminal('user@host')
            store.assert_called_once_with('user@host',sample)
        self.assertIn('DemoPortleafBot',output.getvalue())
        self.assertNotIn(sample,output.getvalue())

