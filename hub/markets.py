"""Display-only prices. Never import this module in an order or signing path."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, localcontext
import hashlib
import re
import time

from . import chain, live
from .transport import Invalid, Unavailable, fetch

POOL = 'gno.land/r/gnoswap/pool'
PATH = chain.route('WUGNOT')[-1]
# Single dated reference for all display currencies, independent of UI locale.
CURRENCIES = ('usd', 'eur', 'jpy', 'gbp', 'krw', 'cny', 'chf', 'cad', 'aud', 'hkd', 'sgd', 'inr', 'brl', 'twd', 'mxn')
COINGECKO = ('https://api.coingecko.com/api/v3/simple/price?ids=gno-land&vs_currencies='
             + ','.join(CURRENCIES) +
             '&include_24hr_change=true&include_last_updated_at=true&include_market_cap=true')
BUCKET = 300
STEPS = 12
ERRORS = (Unavailable, TypeError, IndexError, ValueError, KeyError, ArithmeticError)


def pool_id(path):
    # Same compact key for the price chart, pool directory and share links.
    return hashlib.sha256(path.encode()).hexdigest()[:16]


def fiat():
    """Use the unique coin ID, never a search by ticker. The timestamp belongs to the provider."""
    data = fetch(COINGECKO, timeout=5, limit=16384)['gno-land']
    at = chain.integer(data['last_updated_at'])
    if not -60 <= time.time() - at <= 900:
        raise Unavailable('stale')
    result = {}
    for iso in CURRENCIES:
        price = data.get(iso)
        change = data.get(iso + '_24h_change')
        if type(price) not in (int, float) or not 0 < price < 1e12:
            continue
        if type(change) not in (int, float) or not -100 <= change <= 1e6:
            change = None
        result[iso] = {'price': price, 'change': change}
        cap = data.get(iso + '_market_cap')
        if type(cap) in (int, float) and 0 < cap < 1e22:
            result[iso]['marketCap'] = cap
    if not result:
        raise Unavailable('market')
    return {'time': at, 'prices': result, 'provider': 'CoinGecko', 'asset': 'gno-land'}


def _read(key, height, name, extra=''):
    expression = f'{POOL}.{name}("{PATH}"{extra})'
    return chain.query(key, 'vm/qeval', expression, height).strip()


def _scalar(raw):
    m = re.fullmatch(r'\("([^"\s]{1,100})" string\)\s+\(undefined\)', raw)
    if m is None:
        raise Unavailable('pool')
    return m[1]


def _positive(raw, bits):
    if not re.fullmatch('[1-9][0-9]{0,48}', raw) or int(raw) >= 1 << bits:
        raise Unavailable('pool')
    return int(raw)


def tick_price(tick):
    """Both verified pool assets use six decimals. No display-unit rescaling."""
    if type(tick) is not int or not -887272 <= tick <= 887272:
        raise Unavailable('tick')
    with localcontext() as ctx:
        ctx.prec = 40
        return format(Decimal('1.0001') ** tick, '.12g')


def consult(raw):
    match = re.fullmatch(r'\((-?[0-9]{1,6}) int32\)\s+\("([0-9]+)" string\)\s+\(undefined\)', raw)
    if match is None:
        raise Unavailable('history')
    _positive(match[2], 128)
    return tick_price(int(match[1]))


def observe(raw, steps=STEPS):
    """Return only full non-overlapping intervals. An insufficient history error is not a zero."""
    match = re.fullmatch(r'\(slice\[(.+)\] \[\]int64\)\s+\(slice\[(.+)\] \[\]string\)\s+\(undefined\)', raw)
    if not match:
        raise Unavailable('history')
    ticks = match[1].split(',')
    liquid = match[2].split(',')
    if not 1 <= steps <= STEPS or len(ticks) != steps + 1 or len(ticks) != len(liquid):
        raise Unavailable('history')
    values, seconds = [], []
    for a, b in zip(ticks, liquid):
        ta = re.fullmatch(r'\((-?[0-9]{1,19}) int64\)', a.strip())
        lb = re.fullmatch(r'\("([0-9]{1,49})" string\)', b.strip())
        if not ta or not lb or not -(1 << 63) <= int(ta[1]) < (1 << 63):
            raise Unavailable('history')
        values.append(int(ta[1]))
        seconds.append(int(lb[1]))
    if any(a >= b for a, b in zip(seconds, seconds[1:])):
        raise Unavailable('liquidity')
    # Match OracleConsult rounding toward negative infinity for negative ticks.
    return [tick_price((b-a) // BUCKET) for a, b in zip(values, values[1:])]


def shorter_history(key, head):
    """A newly written single-slot oracle may cover less than an hour.
    Use the first initialized observation only to bound the retry. The pool
    still computes and validates all cumulative values for the shorter window.
    """
    slot = _read(key,head['height'],'GetObservationAt',',0')
    match = re.fullmatch(
        r'\(struct\{\(([0-9]{1,12}) int64\),\(-?[0-9]{1,19} int64\),\("[0-9]{1,49}" string\),'
        r'\(true bool\)\} gno\.land/r/gnoswap/pool\.Observation\)\s+\(undefined\)',slot)
    if not match:
        return []
    steps = min(STEPS-1,(head['time']-int(match[1]))//BUCKET)
    if steps < 2:
        return []
    times = ','.join(str(n*BUCKET) for n in reversed(range(steps+1)))
    raw = _read(key,head['height'],'Observe',',[]uint32{'+times+'}')
    return observe(raw,steps)


def pool(key):
    # Historical reads are labelled with the actual block time. Quotes still
    # require a current tip and never consume this display cache.
    head = chain.tip(key, strict=False)
    first, second, _ = chain.route('WUGNOT')
    times = ','.join(str(n*BUCKET) for n in reversed(range(STEPS+1)))
    with ThreadPoolExecutor(5) as executor:
        def read(method, extra=''):
            return executor.submit(_read, key, head['height'], method, extra)
        a, b = read('GetToken0Path'), read('GetToken1Path')
        rate, liquidity = read('GetSlot0SqrtPriceX96'), read('GetLiquidity')
        averages = {str(s): read('OracleConsult', ','+str(s)) for s in (1800, 3600)}
        graph = read('Observe', ',[]uint32{'+times+'}')
        if _scalar(a.result()) != first or _scalar(b.result()) != second:
            raise Unavailable('pair')
        _positive(_scalar(liquidity.result()), 128)
        sqrt = _positive(_scalar(rate.result()), 160)
        with localcontext() as ctx:
            ctx.prec = 50
            price = Decimal(sqrt * sqrt) / Decimal(1 << 192)
            if not Decimal('1e-39') < price < Decimal('1e39'):
                raise Unavailable('pool')
            spot = format(price, '.12g')
        means, series = {}, []
        for span, task in averages.items():
            try:
                means[span] = consult(task.result())
            except ERRORS:
                pass
        try:
            raw = graph.result()
            series = shorter_history(key,head) if '[GNOSWAP-POOL-025]' in raw else observe(raw)
        except ERRORS:
            pass
    return {**head, 'id': pool_id(PATH), 'path': PATH, 'realm': POOL, 'spot': spot,
            'mean': means, 'window': BUCKET, 'history': series}


def curve(currency, days):
    if currency not in CURRENCIES or days not in ('1','7'):
        raise Invalid('range')
    url = 'https://api.coingecko.com/api/v3/coins/gno-land/market_chart?vs_currency='+currency+'&days='+days
    data = fetch(url,timeout=6,limit=180000)['prices']
    if not isinstance(data,list) or not 2<=len(data)<=600:
        raise Unavailable('chart')
    points = []
    for tick,value in data:
        if (type(tick) is not int or type(value) not in (int,float) or not 0<value<1e12
                or (points and tick//1000 < points[-1][0])):
            raise Unavailable('chart')
        if points and tick//1000 == points[-1][0]:
            points.pop()
        # Preserve sub-micro prices. Fixed decimal rounding can distort the
        # curve or even turn a positive provider observation into zero.
        points.append([tick//1000,value if value < 1e-6 else round(value,10)])
    if (len(points)<2 or not -60<=time.time()-points[-1][0]<=3600 or
            not int(days)*82800<=points[-1][0]-points[0][0]<=int(days)*90000):
        raise Unavailable('history')
    # Retain endpoints and real observations. No synthetic gaps or smoothed prices.
    step = max(1,(len(points)+129)//130)
    values = points[:-1:step]+[points[-1]]
    return {'provider':'CoinGecko','asset':'gno-land','currency':currency,'days':days,
            'points':values,'time':points[-1][0]}


def spot(key):
    head = chain.tip(key, strict=False)
    raw = _read(key,head['height'],'GetSlot0SqrtPriceX96')
    n = _positive(_scalar(raw),160)
    return {**head,'spot':format(Decimal(n*n)/Decimal(1<<192),'.12g')}


def board(cache, key):
    chain.network(key)
    with ThreadPoolExecutor(3) as executor:
        tasks = {'pool': executor.submit(cache.get, ('pool', key), lambda: pool(key), 55, 360),
                 'current': executor.submit(cache.get, ('spot', key), lambda: spot(key), 2, 90)}
        if key == 'main':
            tasks['fiat'] = executor.submit(cache.get, 'fiat', fiat, 180, 900, provider='coingecko')
        rows = {}
        for name, task in tasks.items():
            try:
                rows[name] = task.result()
            except ERRORS:
                rows[name] = None
    fast = rows.pop('current')
    base = rows['pool']
    if base:
        update = fast if fast and fast['height'] >= base['height'] else base
        rows['pool'] = live.timed(dict(
            base, observed=base['time'], observationHeight=base['height'],
            historyStale=live.timed(base,150)['delayed'], time=update['time'],
            height=update['height'], spot=update['spot'], cachedStale=update['cachedStale']))
    if rows.get('fiat'):
        rows['fiat'] = live.timed(rows['fiat'],300)
    return {'chain': chain.network(key)['id'], 'checked': int(time.time()), **rows}


def quote(key, asset, amount):
    result = chain.quote(key, asset, amount)
    # A same-height comparison includes pool fees and rounding. It is not slippage.
    try:
        raw = _read(key, result['height'], 'GetSlot0SqrtPriceX96')
        sqrt = _positive(_scalar(raw), 160)
        ratio = Decimal(sqrt * sqrt) / Decimal(1 << 192)
        ref = ratio if asset == 'WUGNOT' else 1 / ratio
        effective = Decimal(result['out']) / Decimal(result['in'])
        result['poolDifference'] = format((effective/ref-1)*100,'.8g')
    except ERRORS:
        pass
    return result


def alert_prices():
    """One dated observation for all saved thresholds, independent of language."""
    result = fiat()
    now = int(time.time())
    return {'rows':[{'ticker':'GNOT','currency':iso,'price':format(Decimal(str(item['price'])),'f'),
                     'stale':now-result['time']>300,'updated':result['time'],'heartbeat':300}
                    for iso,item in result['prices'].items()]}
