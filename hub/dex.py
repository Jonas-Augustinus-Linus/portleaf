"""GnoSwap pool fills. One row is one successful Swap event, including individual legs of a route."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import hashlib
import json
import re
import threading
import time

from . import chain, markets, listings
from .transport import Invalid, Unavailable, fetch

# Exact identities and decimal scales checked against onbloc/gno-token-resource.
# Do not infer a ticker, decimals or safety from arbitrary event text.
COMMON = {chain.TOKENS['WUGNOT']: ('WUGNOT',6), chain.TOKENS['GNS']: ('GNS',6),
          'gno.land/r/gnoswap/gov/xgns.xGNS': ('xGNS',6)}
TOKENS = {
    'main': {**COMMON,
             'gno.land/r/g1leu8d2vsplhehcfkjg50mwgdpxdkt8tztu95wr/wbubble.BUBBLE': ('BUBBLE',6),
             'gno.land/r/nym-thegnomic001/gnomic.GNOMIC': ('GNOMIC',6),
             'gno.land/r/demo/defi/grc20factory.PERUN': ('PERUN',6),
             'gno.land/r/g1n4pl5uc4yt5r96m9w6fmdznx3x0jyg8l6arhmt/gnomi/padv3.GNOMI': ('GNOMI',0),
             'gno.land/r/nym-wizards001/drop.WIZ': ('WIZ',6)},
    'onyx': {**COMMON,'gno.land/r/nym-bobkit001/bricks/v0.BRICK': ('BRICK',6)}
}
TIERS, POOLS = listings.TIERS, listings.ORIGINS
LIMIT = 100
WINDOW = 32000
DAY = 86400
TOKEN_PRICES = 'https://gnoswap.io/api/v1/tokens/prices'

# GnoSwap calls this field marketCap even for total issuance. Only the
# GNOMIC and wrapped BUBBLE realms describe their count as circulating.
# Never substitute the wrapped balance or the full genesis value for GNOT.
CAP_BASIS = {
    'gno.land/r/nym-thegnomic001/gnomic.GNOMIC': 'circulating',
    'gno.land/r/g1leu8d2vsplhehcfkjg50mwgdpxdkt8tztu95wr/wbubble.BUBBLE': 'wrapped',
    chain.TOKENS['GNS']: 'issued',
    'gno.land/r/demo/defi/grc20factory.PERUN': 'issued',
}


def _dollars(value):
    if isinstance(value, str) and re.fullmatch(r'(?:0|[1-9][0-9]{0,20})(?:\.[0-9]{1,36})?',value):
        return Decimal(value)
    return Decimal(0)


def token_values():
    """One public read across pools. Only show known assets with an unambiguous path."""
    data=fetch(TOKEN_PRICES, timeout=5, limit=512000)
    rows=data.get('data') if isinstance(data,dict) else None
    if not isinstance(rows,list) or len(rows)>1000:
        raise Unavailable('values')
    values,seen={},set()
    for row in rows:
        path=row.get('path') if isinstance(row,dict) else None
        if not isinstance(path,str) or path not in CAP_BASIS:
            continue
        token,decimals=TOKENS['main'][path]
        if token in seen:
            values.pop(token,None)
            continue
        seen.add(token)
        price=_dollars(row.get('usd'))
        total=_dollars(row.get('marketCap'))
        if not price or not total or total/price*10**decimals >= 1<<63:
            continue
        values[token]=dict(path=path,usd=str(total),price=str(price),basis=CAP_BASIS[path])
    if not values:
        raise Unavailable('values')
    return {'tokens':values}


def valuations(cache):
    """Do not block the live block/fills endpoint on either external service."""
    with ThreadPoolExecutor(2) as pool:
        tasks={'gnot':pool.submit(cache.get,'fiat',markets.fiat,180,900,provider='coingecko'),
               'tokens':pool.submit(cache.get,'tokenvalues',token_values,90,450)}
        result={'chain':chain.network('main')['id']}
        for name,task in tasks.items():
            try:
                row=task.result()
                if name=='gnot':
                    # Keep the original USD field for older dashboards. All local
                    # display values must refer to the same observation.
                    result[name]=dict(usd=row['prices'].get('usd',{}).get('marketCap'),
                                      prices=row['prices'],time=row['time'],cachedStale=row['cachedStale'])
                else:
                    # The token endpoint does not provide a quote timestamp.
                    result[name]=row
            except markets.ERRORS:
                result[name]=None
    return result


def pair(key, path, extra=None, *, pending=False):
    parts = listings.split(path)
    if not parts:
        return None
    a, b, fee = parts
    assets = TOKENS[key]
    registered = extra or {}
    def identify(token):
        return assets.get(token) or registered.get(token) or (token.rsplit('.', 1)[1], None)
    def priority(token):
        return listings.ANCHORS.index(token) if token in listings.ANCHORS else len(listings.ANCHORS)
    inverse = priority(a) < priority(b)
    base, quote = map(identify, (b, a) if inverse else (a, b))
    if not pending and None in (base[1], quote[1]):
        return None
    return dict(id=hashlib.sha256(path.encode()).hexdigest()[:16], path=path, fee=int(fee),
                base=base[0], quote=quote[0], baseDecimals=base[1], quoteDecimals=quote[1],
                inverse=inverse, unlisted=a not in assets or b not in assets)


def price(meta, base, quote):
    rate = Decimal(quote)/Decimal(base) * Decimal(10)**(meta['baseDecimals']-meta['quoteDecimals'])
    return format(rate, '.12g')


def decode(key, event, *, pending=False):
    attrs = event['attrs']
    values = {x['key']:x['value'] for x in attrs}
    if len(values) != len(attrs):
        raise Unavailable('ambiguous')
    path = values['poolPath']
    meta = pair(key, path, pending=pending)
    if not meta:
        return None
    x, y = values['token0Amount'], values['token1Amount']
    if (values.get('zeroForOne') not in ('true','false') or
            any(not re.fullmatch(r'-?[1-9][0-9]{0,18}',v) or abs(int(v))>2**63-1 for v in (x,y))
            or (int(x)>0)==(int(y)>0) or (values['zeroForOne']=='true')!=(int(x)>0)):
        raise Unavailable('amount')
    a, b = (int(y), int(x)) if meta['inverse'] else (int(x), int(y))
    fill = dict(path=path, buy=a<0, base=str(abs(a)), quote=str(abs(b)))
    if not meta['unlisted']:
        fill['price'] = price(meta, abs(a), abs(b))
    return fill


def comparable_cost(tx):
    """Keep only successful two-call Approve + single-pool ExactInSwapRoute samples."""
    try:
        if tx['success'] is not True or len(tx['messages']) != 2:
            return None
        approve,swap = (m['value'] for m in tx['messages'])
        if (approve.get('func') != 'Approve' or swap.get('pkg_path') != chain.ROUTER
                or swap.get('func') != 'ExactInSwapRoute'):
            return None
        events = tx['response']['events']
        legs = [e for e in events if e and e.get('type') == 'Swap' and e.get('pkg_path') in POOLS]
        if len(legs) != 1:
            return None
        fields = {item['key']:item['value'] for item in legs[0]['attrs']}
        if fields.get('prevRealm') != chain.ROUTER or fields.get('zeroForOne') not in ('true','false'):
            return None
        parts = listings.split(fields['poolPath'])
        src = parts[0 if fields['zeroForOne']=='true' else 1]
        if approve.get('pkg_path') != src.rsplit('.',1)[0]:
            return None
        fee = chain.fee(tx)
        if not 0 < fee < 1<<63:
            return None
        deposits = [e['fee_delta'] for e in events if e and 'fee_delta' in e]
        locked = None
        if deposits and all(d['denom']=='ugnot' for d in deposits):
            value = sum(chain.integer(d['amount']) for d in deposits)
            if value < 1<<63:
                locked = value
        return fee,locked
    except markets.ERRORS + (AttributeError,):
        return None


def cost_range(samples):
    if not samples:
        return None
    # A missing storage event cannot establish a zero deposit. Omit that range.
    gas,locked = zip(*samples)
    limits = lambda values: [str(min(values)),str(max(values))]
    return dict(count=len(samples),gas=limits(gas),locked=limits(locked) if None not in locked else None)


def query_events(key, low, high):
    q = ('{getTransactions(where:{block_height:{gt:%d lt:%d} success:{eq:true} '
         'response:{events:{GnoEvent:{_or:[{type:{eq:"Swap"}},{type:{eq:"CreatePool"}}]}}}} '
         'order:{heightAndIndex:DESC} limit:%d)'
         '{block_height index hash success gas_fee{amount denom} messages{value{... on MsgCall{pkg_path func}}} '
         'response{events{... on StorageDepositEvent{fee_delta{amount denom}} '
         '... on GnoEvent{pkg_path type attrs{key value}}}}}}'
         %(low-1,high+1,LIMIT))
    result = chain.graph(key,q,timeout=8)['getTransactions']
    if result is None:
        return []
    if not isinstance(result,list) or len(result)>LIMIT:
        raise Unavailable('index')
    return result


def block_times(key, heights):
    stamps = {}
    ordered = sorted(heights)
    for i in range(0,len(ordered),64):
        batch = ordered[i:i+64]
        parts = ','.join('{height:{eq:%d}}'%n for n in batch)
        q = '{getBlocks(where:{_or:['+parts+']},limit:'+str(len(batch))+'){height time chain_id num_txs}}'
        data = chain.graph(key,q,timeout=7)['getBlocks']
        if not data or len(data)!=len(batch):
            raise Unavailable('index')
        for block in data:
            h = chain.integer(block['height'])
            if h not in batch or h in stamps or block['chain_id']!=chain.network(key)['id']:
                raise Unavailable('block')
            stamps[h] = chain.moment(block['time']),chain.integer(block['num_txs'])
    dates = [stamps[n][0] for n in ordered]
    if sorted(dates)!=dates:
        raise Unavailable('clock')
    return stamps


def events(key, low, high, known=None):
    """Page by closed height intervals so a shared block is never double-counted."""
    entries, heights, seen = [], {low,high}, set()
    end = high
    # Explicitly shorten coverage instead of presenting a capped query as a full day.
    for _ in range(4):
        rows = query_events(key,low,end)
        cut = min(chain.integer(r['block_height']) for r in rows) if len(rows)==LIMIT else low-1
        if cut >= end:
            raise Unavailable('dense')
        for tx in rows:
            h, i = chain.integer(tx['block_height']), chain.integer(tx['index'])
            if not low<=h<=end or tx.get('success') is not True:
                raise Unavailable('index')
            if h==cut:
                continue
            txid = chain.txhash(tx['hash'])
            if txid in seen or (h,i) in seen:
                raise Unavailable('duplicate')
            seen.update((txid,(h,i)))
            cost = comparable_cost(tx)
            for n, event in enumerate(tx['response']['events']):
                if not event or event.get('pkg_path') not in POOLS:
                    continue
                if event.get('type') == 'Swap':
                    fill = decode(key,event,pending=True)
                    if fill and cost:
                        fill['cost'] = cost
                elif (path := listings.created(event)):
                    fill = dict(created=path)
                else:
                    continue
                heights.add(h)
                entries.append(dict(fill or {},height=h,index=i,event=n,hash=txid))
        if cut<low:
            break
        end = cut
    else:
        low = end+1
        heights.add(low)
    stamps = dict(known or {})
    if missing := heights-stamps.keys():
        stamps.update(block_times(key,missing))
    for entry in entries:
        t,count = stamps[entry['height']]
        if entry['index']>=count:
            raise Unavailable('index')
        entry['time'] = t
    return low,stamps[low][0],stamps[high][0],entries


def balances_for(p, balances):
    a,b,sqrt = balances
    ratio = Decimal(sqrt*sqrt)/Decimal(1<<192)
    if p['inverse']:
        ratio = 1/ratio
        a,b = b,a
    spot = ratio * Decimal(10)**(p['baseDecimals']-p['quoteDecimals'])
    return dict(base=a,quote=b,spot=format(spot,'.12g'))


def summarize(key, top, start, end, entries, catalog=None):
    grouped = defaultdict(list)
    samples = []
    omitted = 0
    for ev in sorted(entries,key=lambda e:(e['height'],e['index'],e['event']),reverse=True):
        if 'created' in ev or not start<=ev['time']<=end:
            continue
        if 'path' not in ev:
            omitted += 1
            continue
        if ev.get('cost'):
            samples.append(ev['cost'])
        grouped[ev['path']].append({k:v for k,v in ev.items() if k not in ('path','cost')})
    rows = []
    origins = catalog.created if catalog else {}
    paths = catalog.paths if catalog else ()
    for path in dict.fromkeys([*grouped, *origins, *paths]):
        p = pair(key, path, catalog.tokens if catalog else {}, pending=True)
        trades = grouped[path]
        if not p:
            omitted += len(trades)
            continue
        source = origins.get(path)
        if source:
            p['created'] = {k:source[k] for k in ('height','time','hash')}
        pending = None in (p['baseDecimals'], p['quoteDecimals'])
        if not pending and catalog and catalog.ready and path in catalog.spots:
            p['inventory'] = balances_for(p,catalog.spots[path])
        if pending:
            omitted += len(trades)
            trades = []
        for trade in trades:
            if 'price' not in trade:
                trade['price'] = price(p, trade['base'], trade['quote'])
        volume = sum(int(t['quote']) for t in trades)
        prices = [Decimal(t['price']) for t in trades]
        change = None
        if len(prices)>1:
            change = format(100*(prices[0]/prices[-1]-1),'.7g')
        rows.append(dict(p, last=trades[0]['price'] if trades else None,
                         time=trades[0]['time'] if trades else None, change=change,
                         high=str(max(prices)) if prices else None, low=str(min(prices)) if prices else None,
                         volume=str(volume), count=len(trades), buys=sum(t['buy'] for t in trades), trades=trades,
                         tapeKey=hashlib.sha256(json.dumps(trades,sort_keys=True).encode()).hexdigest()[:16]))
    rows.sort(key=lambda p:(-p['count'],-(p['time'] or p.get('created',{}).get('time',0)),p['id']))
    version = hashlib.sha256(json.dumps(rows, separators=(',',':'), sort_keys=True).encode()).hexdigest()[:24]
    return {'chain':top['chain'],'version':version,'height':top['indexed'],'time':end,'start':start,
            'partial':end-start<DAY,'omitted':omitted,'pairs':rows,'directCosts':cost_range(samples),
            'oldest':min((r['time'] for r in entries if r['time']>=start), default=None),
            'directoryTime':catalog.stamp if catalog else None,
            'directory':bool(catalog and catalog.ready), 'directoryHeight':catalog.height if catalog else None,
            'bounded':bool(catalog and catalog.bounded) or len(origins)>=listings.LIMIT}


def board(data, focus=None):
    """Lightweight view. The visible pool gets a tape. All other tapes stay in shared memory."""
    pairs = data['pairs']
    if not any(p['id'] == focus for p in pairs):
        focus = pairs[0]['id'] if pairs else None
    return dict(data, pairs=[p if p['id'] == focus else {k:v for k,v in p.items() if k != 'trades'}
                            for p in pairs])


class Markets:
    def __init__(self, *, discover=False):
        self.locks = {k:threading.Lock() for k in chain.NETWORKS}
        self.recent = {}
        self.listed = {}
        self.pause = {}
        self.catalogs = {k:listings.Catalog() for k in chain.NETWORKS} if discover else {}

    def opening(self,key,top):
        """Cold start can show the native directory before fetching trade history."""
        if (key in self.recent or key in self.pause or not top.get('height') or
                top.get('cachedStale') or top.get('indexOnly') or not top.get('indexed')):
            return
        with self.locks[key]:
            if key in self.recent or key not in self.catalogs:
                return
            catalog = self.catalogs[key]
            catalog.refresh(key,top['height'],top['time'])
            if not catalog.ready or not catalog.paths:
                return
            catalog.update(key,[],TOKENS[key],top['height'])
            end = top['blocks'][0][1]
            result = summarize(key,top,end,end,[],catalog)
            result.update(loadingTape=True,noTape=True)
            return self.publish(key,result)

    def read(self,key,top):
        if top.get('cachedStale') or top['chain'] != chain.network(key)['id']:
            raise Unavailable('stale')
        with self.locks[key]:
            previous = self.recent.get(key)
            high, rpc = top.get('indexed'), top.get('height')
            if previous and previous[0] == high:
                return self.publish(key,previous[3])
            catalog = self.catalogs.get(key)
            incremental = previous and high and 0 < high-previous[0] < 1200 and len(previous[2]) < 500
            height,stamp = rpc,top.get('time')
            try:
                if not high or time.monotonic() < self.pause.get(key,0):
                    raise Unavailable('index')
                if incremental:
                    start, end, rows = self.advance(key, previous, high, top)
                    if catalog:
                        catalog.refresh(key,height,stamp,gap=any(row['height']>previous[0] and
                                ('path' in row or 'created' in row) for row in rows))
                elif catalog:
                    with ThreadPoolExecutor(2) as jobs:
                        init = jobs.submit(catalog.refresh,key,height,stamp,gap=bool(previous))
                        _,start,end,rows = events(key,max(1,high-WINDOW+1),high)
                        init.result()
                else:
                    _,start,end,rows = events(key,max(1,high-WINDOW+1),high)
                if abs(top['blocks'][0][1]-end)>1 or start>end:
                    raise Unavailable('clock')
            except markets.ERRORS as err:
                # Preserve a good cache on a transient upstream failure. With no
                # usable index, still expose the native pool tree and dry quotes.
                if not catalog or not rpc:
                    raise
                if high and key not in self.pause:
                    self.pause[key] = time.monotonic()+max(30, getattr(err, 'delay', 0))
                if previous and 0 <= top['time']-previous[3]['time'] <= 90:
                    raise Unavailable('stale') from None
                catalog.refresh(key,rpc,top['time'])
                if not catalog.ready:
                    raise Unavailable('directory') from None
                catalog.update(key,[],TOKENS[key],rpc)
                result = summarize(key,dict(top,indexed=rpc),top['time'],top['time'],[],catalog)
                result['noTape'] = True
                return self.publish(key,result)
            finally:
                if self.pause.get(key,0) <= time.monotonic():
                    self.pause.pop(key,None)
            start = max(start,end-DAY)
            rows = [v for v in rows if v['time']>=start]
            if catalog:
                catalog.update(key,rows,TOKENS[key],height)
            result = self.publish(key,summarize(key,top,start,end,rows,catalog))
            self.recent[key] = high,start,rows,result
            return result

    @staticmethod
    def advance(key, previous, high, top):
        first_height, start, saved, old = previous
        span = high-first_height
        fresh = top['blocks'][:span]
        if len(fresh)==span and all(h==high-i and count==0 for i,(h,_,count) in enumerate(fresh)):
            end,rows = fresh[0][1], []
        else:
            stamps = {h:(t, n) for h,t,n in fresh}
            first,since,end,rows = events(key,first_height+1,high,stamps)
            if since > end or since < old['time']:
                raise Unavailable('clock')
            if first != first_height+1:
                return since,end,rows
        if end < old['time']:
            raise Unavailable('clock')
        return start,end,rows+saved

    def publish(self,key,result):
        listed = {p['id']:p for p in result['pairs']}
        if len(listed)!=len(result['pairs']):
            raise Unavailable('ambiguous')
        self.listed[key] = listed
        return result

    def selected(self,key,ident):
        chain.network(key)
        if type(ident) is not str:
            raise Invalid('pair')
        p = self.listed.get(key,{}).get(ident)
        if not p:
            raise Invalid('pair')
        return p

    def tape(self,key,ident):
        p = self.selected(key,ident)
        return dict(chain=chain.network(key)['id'], id=p['id'], path=p['path'], tapeKey=p['tapeKey'], trades=p['trades'])


def reserves(key,p,head=None):
    """One VM call for both balances and the spot. The head is an observation."""
    if (not p or not listings.split(p['path']) or
            p['id'] != hashlib.sha256(p['path'].encode()).hexdigest()[:16] or
            None in (p['baseDecimals'],p['quoteDecimals'])):
        raise Invalid('pair')
    head = head or chain.tip(key, strict=False)
    if head['chain'] != chain.network(key)['id'] or not head['height']:
        raise Unavailable('network')
    expr = (markets.POOL + '.func()(int64,int64,string){p:="'+p['path']+'";'
            'a,b,e:=GetBalances(p);s,f:=GetSlot0SqrtPriceX96(p);'
            'if e!=nil||f!=nil{panic("pool")};return a,b,s}()')
    raw = chain.query(key,'vm/qeval',expr,head['height']).strip()
    m = re.fullmatch(r'\(([0-9]{1,19}) int64\)\s+\(([0-9]{1,19}) int64\)\s+\("([0-9]{1,49})" string\)',raw)
    if not m or any(int(v)>=1<<63 for v in m.groups()[:2]):
        raise Unavailable('liquidity')
    balances = balances_for(p,(m[1],m[2],markets._positive(m[3],160)))
    return dict(chain=head['chain'],time=head['time'],height=head['height'],id=p['id'],**balances)
