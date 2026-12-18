"""Check the hosted entry and original ledger profile without using a live chain."""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

from gateway import LANGUAGES, STATIC, make_gateway
from hub import start


class EntryPage(unittest.TestCase):
    def test_locale_and_receipt_integrity(self):
        copy = json.loads((start.APP / 'start.json').read_text())
        self.assertEqual(set(copy), set(LANGUAGES))
        self.assertEqual(set(copy), set(start.NAMES))
        self.assertEqual(start.render('unknown'), start.render('en'))
        for lang in LANGUAGES:
            with self.subTest(lang=lang):
                self.assertEqual(copy[lang].keys(), copy['en'].keys())
                html = start.render(lang).decode()
                self.assertNotIn('<script', html)
                self.assertNotIn('__MODE__', html)
                self.assertEqual(html.count('aria-current='), 1)
                self.assertIn(f'lang="{lang}" aria-current="page"', html)
                self.assertEqual(tuple(re.findall(r'chain=onyx#tx/([0-9a-f]{64})', html)), start.TRANSACTIONS)
                self.assertNotIn('localhost', html)
                self.assertIn(f'href="/check?lang={lang}"', html)
                self.assertNotIn('/Orbit.mp4', html)

    def test_sample_routes(self):
        with tempfile.TemporaryDirectory() as root:
            app = make_gateway(0, storage=root, preview=True)
            server = threading.Thread(target=app.serve_forever, daemon=True)
            server.start()
            try:
                for path in ('/check', '/check.css', '/check.js', '/check-data.js', '/Orbit.mp4'):
                    with self.subTest(path=path):
                        source, mime = STATIC[path]
                        url = f'http://127.0.0.1:{app.server_port}' + path
                        with urllib.request.urlopen(url) as res:
                            self.assertEqual(res.status, 200)
                            self.assertEqual(res.headers['Content-Type'], mime)
                            self.assertIsNone(res.headers['Set-Cookie'])
                            self.assertEqual(res.read(), source.read_bytes())
            finally:
                app.shutdown()
                app.server_close()
                app.alerts.close()
                server.join(3)

    def test_hosted_profile(self):
        with tempfile.TemporaryDirectory() as root:
            app = make_gateway(0, storage=root, preview=True)
            app.legacy_pool = True
            server = threading.Thread(target=app.serve_forever, daemon=True)
            server.start()
            origin = f'http://127.0.0.1:{app.server_port}'
            try:
                with urllib.request.urlopen(origin + '/') as response:
                    self.assertIn(b'data-pool="v1"', response.read())
                for name in ('/signer.js', '/transfer-form.js', '/journal/rewards/state/0'):
                    with self.assertRaises(urllib.error.HTTPError) as error:
                        urllib.request.urlopen(origin + name)
                    self.assertEqual(error.exception.code, 404)
                    error.exception.close()
                def check(lang):
                    req = urllib.request.Request(origin + '/start?lang=' + lang, headers={'Cookie':'leaf_lang=fr'})
                    with urllib.request.urlopen(req) as res:
                        self.assertEqual(res.headers['Content-Language'], lang)
                        self.assertIsNone(res.headers['Set-Cookie'])
                        self.assertIn('no-store', res.headers['Cache-Control'])
                        self.assertEqual(res.read(), start.render(lang))
                with ThreadPoolExecutor(5) as pool:
                    list(pool.map(check, LANGUAGES))
            finally:
                app.shutdown()
                server.join(3)
                app.alerts.close()
                app.server_close()
