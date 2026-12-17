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
        self.files['gnomod.toml'] += f'\n[addpkg]\n  creator = "{USER}"\n  height = 31\n'
        self.meta = dict(path=self.path, status='live', creator=USER, height=31)
        self.state = dict(chain='onyx-1', version=1, height=50)
        self.end = dict(chain='onyx-1', height=50)
        self.home_height = 50
        self.home_chain = 'onyx-1'
        self.calls = []

    def tip(self, network):
        return self.end if self.calls else dict(chain='onyx-1', height=50)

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
                return f'# Portleaf\n\nHome · `{self.home_chain}` · Block #{self.home_height}\n\n## Payment requests\n'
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

    def test_moving_public_head_is_reported_without_assuming_a_snapshot(self):
        r = Fixture()
        r.state['height'] = 51
        r.home_height = 52
        r.end['height'] = 53
        result = inspect('onyx', USER, reader=r)
        self.assertTrue(result['verified'])
        self.assertEqual([result[k] for k in ('height','infoHeight','homeHeight','endHeight')],
                         [50, 51, 52, 53])

    def test_refuses_unbounded_or_inconsistent_renders(self):
        for case in ('future', 'backwards', 'end_chain', 'home_chain', 'version', 'stamp', 'format'):
            with self.subTest(case=case):
                r = Fixture()
                if case == 'future':
                    r.home_height = 51
                elif case == 'backwards':
                    r.state['height'] = 51
                    r.end['height'] = 52
                elif case == 'end_chain':
                    r.end['chain'] = 'gnoland-1'
                elif case == 'home_chain':
                    r.home_chain = 'gnoland-1'
                elif case == 'version':
                    r.state['version'] = True
                elif case == 'stamp':
                    r.files['gnomod.toml'] = r.files['gnomod.toml'].replace('height = 31', 'height = 32')
                else:
                    r.home_height = '50x'
                with self.assertRaises(ValueError):
                    inspect('onyx', USER, reader=r)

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
