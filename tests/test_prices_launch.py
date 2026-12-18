"""The price chart must preserve a small positive provider observation."""
from unittest import TestCase
from unittest.mock import patch

from hub import markets
from hub.transport import Unavailable


class PricePrecision(TestCase):
    def test_tiny_chart_and_positive_bounds(self):
        now = 1_800_000_000
        rows = [[(now - 86_400) * 1000, 5.6e-11], [now * 1000, 1e-12]]
        with patch.object(markets, 'fetch', return_value={'prices': rows}), \
                patch.object(markets.time, 'time', return_value=now):
            curve = markets.curve('usd', '1')
            self.assertEqual(curve['points'], [[now - 86_400, 5.6e-11], [now, 1e-12]])
            for invalid in (0, -1e-12, '1e-12', None):
                with self.subTest(invalid=invalid), self.assertRaises(Unavailable):
                    rows[-1][1] = invalid
                    markets.curve('usd', '1')
