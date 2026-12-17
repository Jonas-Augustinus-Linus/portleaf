import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from tools.native_release import CODE, export, inspect, realm, sources

USER = 'g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h'


class Fixture:
    def __init__(self):
        self.path = realm(USER)
        self.files = {k: v.decode() for k, v in sources(USER).items()}
        self.files['gnomod.toml'] += f'\n[addpkg]\n  creator = "{USER}"\n'
        self.meta = dict(path=self.path, status='live', creator=USER, height=31)
        self.state = dict(chain='onyx-1', version=1, height=50)
        self.calls = []

    def tip(self, network):
        return dict(chain='onyx-1', height=50)

    def query(self, network, method, data, height):
        if not data.startswith(self.path) or height != 50 or network != 'onyx':
            raise AssertionError('Unpinned query')
        self.calls.append(method)
        suffix = data[len(self.path):]
        if method == 'vm/qpkgmeta_json':
            return json.dumps(self.meta)
        if method == 'vm/qfile':
            return self.files[suffix[1:]] if suffix else '\n'.join(sorted(self.files))
        if method == 'vm/qrender':
            if suffix == ':info':
                return json.dumps(self.state)
            if suffix == ':en':
                return '# Portleaf\nonyx-1\nPayment requests'
        raise AssertionError('Unexpected read')


class ReleaseTests(unittest.TestCase):
    def test_export_is_minimal_and_never_overwrites(self):
        with TemporaryDirectory() as temp:
            dest = Path(temp) / 'realm'
            with self.assertRaises(ValueError):
                export(USER[:-1] + 'p', dest)
            self.assertFalse(dest.exists())
            manifest = export(USER, dest)
            self.assertEqual(set(manifest), set(CODE) | {'gnomod.toml'})
            self.assertEqual(set(manifest), {p.name for p in dest.iterdir()})
            self.assertIn(realm(USER), (dest / 'gnomod.toml').read_text())
            with self.assertRaises(FileExistsError):
                export(USER, dest)

    def test_parked_and_missing_are_never_ready(self):
        for status, pending in [('absent', False), ('inert', False), ('live', True)]:
            reader = Fixture()
            reader.meta.update(status=status, pending=pending)
            self.assertFalse(inspect('onyx', USER, reader=reader)['verified'])
            self.assertEqual(reader.calls, ['vm/qpkgmeta_json'])

    def test_matches_source_and_render_at_one_block(self):
        report = inspect('onyx', USER, reader=Fixture())
        self.assertTrue(report['verified'])
        self.assertEqual(report['height'], 50)
        self.assertEqual(report['submittedAtBlock'], 31)

    def test_refuses_divergent_source_creator_or_chain(self):
        for field in ('file', 'extra', 'creator', 'manifest', 'chain', 'height'):
            with self.subTest(field=field):
                r = Fixture()
                if field == 'file':
                    r.files['payments.gno'] += '\n'
                elif field == 'extra':
                    r.files['extra.gno'] = 'package portleaf'
                elif field == 'creator':
                    r.meta['creator'] = 'another'
                elif field == 'manifest':
                    r.files['gnomod.toml'] = r.files['gnomod.toml'].replace('/v1', '/other')
                elif field == 'chain':
                    r.state['chain'] = 'gnoland-1'
                else:
                    r.state['height'] = 49
                with self.assertRaises(ValueError):
                    inspect('onyx', USER, reader=r)
