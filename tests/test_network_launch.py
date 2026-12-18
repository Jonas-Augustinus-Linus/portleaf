"""Public status-page compatibility. All responses are synthetic and stay offline."""
from unittest import TestCase
from unittest.mock import patch

from hub import updates
from hub.transport import Snapshots, Unavailable


def report(uid, kind, state='resolved'):
    return {'id': uid, 'type': 'status_report', 'attributes': {
        'title': 'Example '+str(uid), 'aggregate_state': state, 'report_type': kind,
        'starts_at': '2026-01-01T10:00:00.000Z', 'ends_at': None}}


class StatusReports(TestCase):
    def load(self, rows, state='operational', company='gno.land'):
        payload = {'data': {'type': 'status_page', 'attributes': {
            'company_name': company, 'aggregate_state': state}}, 'included': rows}
        with patch.object(updates, 'fetch', return_value=payload) as read:
            result = updates.status()
        read.assert_called_once_with('https://status.gno.land/index.json', timeout=5, limit=200000)
        return result

    def test_incident_origin_is_not_the_link_path(self):
        result = self.load([report('1', 'maintenance'), report('2', 'manual'),
                            report('3', 'automatic'), report('4', 'incident')])
        self.assertEqual(result['state'], 'operational')
        self.assertEqual([v['url'] for v in result['items']], [
            'https://status.gno.land/'+v for v in ('maintenance/1', 'incident/2', 'incident/3', 'incident/4')])
        self.assertTrue(all(v['end'] is None and v['state'] == 'resolved' for v in result['items']))

    def test_distinct_conditions_and_empty_reports(self):
        for state in ('degraded', 'downtime', 'maintenance'):
            self.assertEqual(self.load([], state), {'state': state, 'items': []})
        with self.assertRaises(Unavailable):
            self.load([], company='other')

    def test_bad_or_duplicate_rows_do_not_hide_valid_updates(self):
        rows = [None, {}, report('1', 'unknown'), report('2', 'manual', None),
                report(None, 'manual'), report('x', 'manual'), report('03', 'maintenance'),
                report('4', 'automatic', 'degraded'), report('4', 'manual', 'degraded')]
        result = self.load(rows, 'degraded')
        self.assertEqual(result['state'], 'degraded')
        self.assertEqual(len(result['items']), 1)
        self.assertEqual(result['items'][0]['url'], 'https://status.gno.land/incident/4')

    def test_malformed_report_container_preserves_previous_snapshot(self):
        item = report('4', 'automatic', 'degraded')
        for bad in ({'4': item}, None, 'invalid'):
            with self.subTest(included=bad), self.assertRaises(Unavailable):
                self.load(bad)
        now = 1000
        cache = Snapshots(clock=lambda: now)
        key = ('news', 'status')
        first = cache.get(key, lambda: self.load([item], 'degraded'), 120, 900)
        now += 121
        old = cache.get(key, lambda: self.load({'4': item}), 120, 900)
        self.assertEqual(old, dict(first, cachedStale=True))
        now += 121
        recovered = cache.get(key, lambda: self.load([]), 120, 900)
        self.assertEqual(recovered, dict(items=[], state='operational', cachedStale=False, asOf=now))

    def test_report_limit_does_not_depend_on_creation_method(self):
        result = self.load([report(str(n), 'manual') for n in range(1, 8)])
        self.assertEqual(len(result['items']), 5)
