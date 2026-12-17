"""Static consistency checks for a checkout or an unpacked source release."""
import base64
from hashlib import sha256
import json
from pathlib import Path
import re
import unittest

from gateway import STATIC
from server import STATIC as LAB_STATIC

ROOT = Path(__file__).resolve().parents[1]
LANGS = ('en', 'de', 'es', 'fr', 'ko')


class PreviewAssets(unittest.TestCase):
    def test_translation_keys(self):
        def unique(entries):
            self.assertEqual(len(entries), len(dict(entries)), 'duplicate key')
            return dict(entries)

        for folder, prefix in [('web','')]+[('dashboard',part) for part in
                                                  ('','book-','guide-','bulletin-','exchange-','orders-','extras-','leaf-','compare-','rewards-')]:
            baseline = None
            for lang in LANGS:
                with self.subTest(folder=folder, lang=lang, prefix=prefix):
                    catalog = ROOT / folder / (prefix + lang + '.json')
                    values = json.loads(catalog.read_text(encoding='utf-8'), object_pairs_hook=unique)
                    self.assertTrue(all(isinstance(v, str) and v.strip() for v in values.values()))
                    if baseline is None:
                        baseline = set(values)
                    self.assertEqual(set(values), baseline)
                    route = '/' + ('hub-' if folder == 'dashboard' and not prefix else '') + catalog.name
                    self.assertEqual(STATIC[route][0], catalog)

    def test_dashboard_routes(self):
        module = re.compile(r"""(?:\bfrom\s*|\bimport\(\s*)['"](?:\.?/)([-\w]+\.js)['"]""")
        for route, (path, mime) in STATIC.items():
            with self.subTest(route=route):
                self.assertTrue(path.is_file() and path.stat().st_size > 0)
                if path.suffix == '.js':
                    self.assertEqual(mime, 'text/javascript')
                    for name in module.findall(path.read_text(encoding='utf-8')):
                        self.assertIn('/' + name, STATIC)
        for route, (name, mime) in LAB_STATIC.items():
            path = ROOT / 'web' / name
            self.assertEqual(STATIC['/lab' if route == '/' else route], (path, mime))
        for name in ['backup.js', 'backup-ui.js', 'zip.js', 'lock.js', 'lock-ui.js']:
            self.assertIn('/' + name, LAB_STATIC)

    def test_checker_matches_receipt_zip(self):
        checker = STATIC['/Portleaf-offline.html'][0].read_bytes()
        exporter = STATIC['/archive.js'][0].read_text(encoding='utf-8')
        pins = re.findall(r"const checkerDigest='([a-f0-9]{64})'", exporter)
        self.assertEqual(pins, [sha256(checker).hexdigest()])
        self.assertLessEqual(len(checker), 131072)

    def test_self_contained_readers(self):
        for tool in ['dashboard/Portleaf-offline.html', 'offline/Portleaf-drive.html']:
            with self.subTest(tool=tool):
                html = (ROOT / tool).read_text(encoding='utf-8')
                self.assertIn("connect-src 'none'", html)
                for tag in ['script', 'style']:
                    body, = re.findall(f'<{tag}>(.*?)</{tag}>', html, re.S)
                    pin = base64.b64encode(sha256(body.encode()).digest()).decode()
                    self.assertIn(f"{tag}-src 'sha256-{pin}'", html)

    def test_lazy_backup_code(self):
        for entry in ['/', '/lab']:
            source = STATIC[entry][0].read_text(encoding='utf-8')
            self.assertNotRegex(source, r'(backup(-ui)?|archive|zip)\.js')
        app = STATIC['/app.js'][0].read_text(encoding='utf-8')
        self.assertIn("import('./backup-ui.js')", app)
