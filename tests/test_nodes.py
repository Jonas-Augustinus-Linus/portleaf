import base64
import unittest
from unittest.mock import patch

from hub import nodes
from hub.transport import Unavailable


BLOCK_TIME = '2026-01-01T00:00:00Z'
BLOCK = base64.b64encode(b'a' * 32).decode()
OTHER = base64.b64encode(b'b' * 32).decode()


def status(height=52, block=BLOCK, net='gnoland-1', syncing=False, at=BLOCK_TIME):
    info = dict(latest_block_height=height, latest_block_hash=block,
                latest_block_time=at, catching_up=syncing)
    return dict(result=dict(node_info=dict(network=net), sync_info=info))


def history(height=52, block=BLOCK, net='gnoland-1', at=BLOCK_TIME):
    header = dict(height=height, time=at, chain_id=net)
    return dict(result=dict(block_metas=[dict(header=header, block_id=dict(hash=block))]))


class NodeComparisonTests(unittest.TestCase):
    def compare(self, first, second, third, extra=None):
        calls = []
        responses = {url+'/status': reply for url, reply in
                     zip(nodes.SERVICES.values(), (first, second, third))}
        responses.update(extra or {})

        def read(url, **opts):
            self.assertIn(url, responses)
            self.assertEqual(opts, dict(timeout=4, limit=128*1024))
            calls.append(url)
            data = responses[url]
            if isinstance(data, Exception):
                raise data
            return data

        with patch.object(nodes, 'fetch', side_effect=read), \
             patch.object(nodes.time, 'time', return_value=1767225700):
            result = nodes.compare()
        self.assertCountEqual(calls, responses)
        self.assertEqual(result['chain'], 'gnoland-1')
        self.assertEqual([r['name'] for r in result['rows']], ['gno', 'nodely', 'nodeshub'])
        self.assertTrue(all('tip' not in row for row in result['rows']))
        return result

    def test_equal_height_with_old_time_only_compares_hashes(self):
        result = self.compare(status(), status('52'), status())
        self.assertEqual(result['checked'], 3)
        self.assertIs(result['matched'], True)
        self.assertEqual(result['common'], 52)
        for row in result['rows']:
            self.assertEqual(row['hash'], '61'*32)
            self.assertEqual(row['time'], 1767225600)

    def test_adjacent_heights_read_only_same_block(self):
        suffix = '/blockchain?minHeight=52&maxHeight=52'
        extra = {nodes.SERVICES[name]+suffix: history() for name in ('gno', 'nodeshub')}
        result = self.compare(status('53', OTHER), status(), status(54, OTHER), extra)
        self.assertEqual([r['height'] for r in result['rows']], [53, 52, 54])
        self.assertEqual(result['checked'], 3)
        self.assertIs(result['matched'], True)
        self.assertEqual(result['common'], 52)

    def test_different_hashes_never_use_a_majority(self):
        result = self.compare(status(), status(), status(block=OTHER))
        self.assertEqual(result['checked'], 3)
        self.assertIs(result['matched'], False)

    def test_syncing_offline_and_wrong_chain(self):
        result = self.compare(status(), status(48, syncing=True), Unavailable('server'))
        self.assertEqual(result['checked'], 0)
        self.assertIsNone(result['matched'])
        self.assertIsNone(result['common'])
        self.assertTrue(result['rows'][1]['syncing'])
        self.assertIsNone(result['rows'][1]['hash'])
        result = self.compare(status(), status(net='onyx'), status())
        self.assertEqual(result['checked'], 2)
        self.assertIs(result['matched'], True)
        self.assertEqual(result['rows'][1], dict(name='nodely', hash=None))

    def test_invalid_status_discarded(self):
        for data in (status(0), status('52.1'), status(True), status(2**53),
                     status(syncing=0), status(at='2026-01-01T00:32:00Z'),
                     status(at='2026-01-01'), status(block=BLOCK[:-1]),
                     status(block='MA=='), status(block='!'+BLOCK), status(block=None),
                     dict(error='timeout'), [], None):
            with self.subTest(data=data):
                result = self.compare(data, status(), None)
                self.assertEqual(result['checked'], 0)
                self.assertIsNone(result['matched'])
                self.assertEqual(result['rows'][0], dict(name='gno', hash=None))

    def test_cannot_substitute_wrong_or_unavailable_metadata(self):
        url = nodes.SERVICES['nodely']+'/blockchain?minHeight=52&maxHeight=52'
        for data in (history(height=53), history(net='onyx'), history(block='MA=='),
                     history(at='2026-01-01T00:00:01Z'), dict(result=dict(block_metas=[])),
                     dict(error=True), Unavailable('timeout')):
            with self.subTest(data=data):
                result = self.compare(status(), status(53), None, {url: data})
                self.assertEqual(result['checked'], 1)
                self.assertIsNone(result['matched'])
                self.assertIsNone(result['rows'][1]['hash'])
