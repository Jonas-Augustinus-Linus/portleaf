"""Bounded GnoSwap pool discovery. Neither tickers nor HTTP input select a realm."""
import json
import re
import time

from . import chain, markets
from .transport import Invalid, Unavailable, RetryLater

ORIGINS = frozenset((markets.POOL, markets.POOL + '/v1'))
TIERS = frozenset(('100', '500', '3000', '10000'))
REGISTRY = 'gno.land/r/nt/grc20reg/v0'
FACTORY = 'gno.land/r/demo/defi/grc20factory'
LIMIT = 64
DEPTH = 16
TOKEN = re.compile(r'gno\.land/r/[A-Za-z0-9_][A-Za-z0-9_-]{0,62}(?:/[A-Za-z0-9_][A-Za-z0-9_-]{0,62}){1,8}\.[a-zA-Z0-9_]{1,24}')
# Only established identities determine the quote side or a reference valuation.
ANCHORS = (chain.TOKENS['WUGNOT'], chain.TOKENS['GNS'],
           'gno.land/r/g1leu8d2vsplhehcfkjg50mwgdpxdkt8tztu95wr/wbubble.BUBBLE')


def token_path(value):
    return type(value) is str and len(value) <= 220 and TOKEN.fullmatch(value) is not None


def split(path):
    if type(path) is not str or len(path) > 448:
        return None
    parts = path.split(':')
    if (len(parts) != 3 or parts[2] not in TIERS or parts[0] >= parts[1] or
            not all(map(token_path, parts[:2]))):
        return None
    return parts


def created(event):
    if event.get('type') != 'CreatePool' or event.get('pkg_path') not in ORIGINS:
        return None
    attrs = event['attrs']
    fields = {a['key']: a['value'] for a in attrs}
    path = fields.get('poolPath')
    parts = split(path)
    if (len(fields) != len(attrs) or not parts or
            parts != [fields.get(k) for k in ('token0Path', 'token1Path', 'fee')]):
        return None
    return path


def _paths(raw):
    items = raw.split('|')
    if items.pop():
        raise Unavailable('directory')
    return items


def directory_expression(balances=True):
    """Shared by the gateway and the downloadable read-only client."""
    pools = 'for i:=0;i<t.Size() && i<%d;i++ { k,_:=t.GetByIndex(i);s+=k+"|";' % LIMIT
    if balances:
        expr = (markets.POOL + '.func()(int,string,[]int64){t:=GetPools();s:="";v:=[]int64{};'+pools+
                'if i<%d {a,b,e:=GetBalances(k);p,f:=GetSlot0SqrtPriceX96(k);'
                'if e==nil&&f==nil{v=append(v,a,b);s+=p};s+="|"}};return t.Size(),s,v}()' % DEPTH)
    else:
        expr = (markets.POOL + '.func()(int,string){t:=GetPools();s:="";'+pools+'};return t.Size(),s}()')
    return expr


def directory(key, height, *, balances=True):
    """One tree read. Request reserves for a bounded prefix with the same block pin."""
    raw = chain.query(key,'vm/qeval',directory_expression(balances),height).strip()
    pattern = r'\(([0-9]{1,10}) int\)\s+\("([^"\\]*)" string\)'
    if balances:
        pattern += r'\s+\(slice\[(.*)\] \[\]int64\)'
    match = re.fullmatch(pattern,raw)
    if not match:
        raise Unavailable('directory')
    total = int(match[1])
    items = _paths(match[2])
    count = min(total,LIMIT)
    depth = min(count,DEPTH) if balances else 0
    if len(items)!=count+depth:
        raise Unavailable('directory')
    values = match[3].split(',') if balances and match[3] else []
    if any(not re.fullmatch(r'\([0-9]{1,19} int64\)',v) or int(v[1:-7])>=1<<63 for v in values):
        raise Unavailable('liquidity')
    paths = items[:2*depth:2]+items[2*depth:]
    if len(set(paths)) != count:
        raise Unavailable('directory')
    spots, cursor = {}, 0
    for i in range(depth):
        raw_price = items[2*i+1]
        if not raw_price:
            continue
        if cursor+2 > len(values):
            raise Unavailable('liquidity')
        if raw_price!='0':
            spots[paths[i]] = (values[cursor][1:-7],values[cursor+1][1:-7],markets._positive(raw_price,160))
        cursor += 2
    if cursor!=len(values):
        raise Unavailable('liquidity')
    return tuple(p for p in paths if split(p)),total,spots


def precisions(key, tokens, height):
    """One small registry read. Missing or unsupported precisions never default to six."""
    if not 1 <= len(tokens) <= 6 or not all(map(token_path, tokens)):
        raise Invalid('token')
    raw = chain.query(key,'vm/qeval',precision_expression(','.join(map(json.dumps,tokens))),height).strip()
    match = re.fullmatch(r'\(slice\[(.+)\] \[\]int\)',raw)
    vals = match[1].split(',') if match else []
    if len(vals) != len(tokens) or not all(re.fullmatch(r'\((-1|[0-9]{1,10}) int\)',v) for v in vals):
        raise Unavailable('metadata')
    return {t:(t.rsplit('.',1)[1], d) for t,v in zip(tokens, vals) if 0 <= (d := int(v[1:-5])) <= 18}


def precision_expression(quoted):
    return (REGISTRY + '.func() []int {d:=[]int{};for _,key:=range []string{'
            + quoted +
            '}{t:=Get(key);if t==nil{d=append(d,-1)}else{d=append(d,t.GetDecimals())}};return d}()')


class Catalog:
    """Bounded per network, under the reader lock. Idle sites do no work."""
    def __init__(self):
        self.created = {}
        self.paths = ()
        self.spots = {}
        self.stamp = 0
        self.tokens = {}
        self.failures = {}
        self.ready = False
        self.bounded = False
        self.retry = 0
        self.registry_retry = 0
        self.height = 0
        self.checked = 0

    def refresh(self, key, height, stamp, *, gap=False):
        if height and height < self.height:
            self.__init__()
        now = time.monotonic()
        if not height or now < self.retry or (self.ready and not gap and now-self.checked < 60):
            return
        try:
            try:
                paths, total, spots = directory(key,height)
            except RetryLater:
                raise
            except Unavailable as err:
                if str(err) not in ('query','directory','liquidity','pool'):
                    raise
                paths,total,spots = directory(key,height,balances=False)
        except markets.ERRORS as err:
            self.ready = False
            self.retry = now+max(45, getattr(err, 'delay', 0))
            return
        self.paths = paths
        self.spots = spots
        self.stamp = stamp
        self.bounded = total > len(paths)
        self.ready = True
        self.checked = now
        self.height = height

    def update(self, key, entries, static, height):
        # Merge new CreatePool events immediately while the directory is cached.
        order = lambda x: (x['height'], x['index'], x['event'])
        recent = sorted((r for r in entries if 'created' in r),key=order,reverse=True)
        self.created = {r['created']:r for r in recent[:LIMIT]}
        paths = [*self.created, *(r['path'] for r in entries if 'path' in r), *self.paths]
        needed = dict.fromkeys(t for p in paths if (parts := split(p)) for t in parts[:2] if t not in static)
        keep = set(list(needed)[:LIMIT*2])
        self.tokens = {k:v for k,v in self.tokens.items() if k in keep}
        self.failures = {k:v for k,v in self.failures.items() if k in keep and v > time.monotonic()}
        new = [k for k in needed if k in keep and k not in self.tokens and k not in self.failures][:6]
        if not new or not height or time.monotonic() < self.registry_retry:
            return
        try:
            self.tokens.update(precisions(key, new, height))
        except RetryLater as err:
            self.registry_retry = time.monotonic()+err.delay
        except markets.ERRORS:
            pass
        for path in new:
            if path not in self.tokens:
                self.failures[path] = time.monotonic()+90
