"""GnoSwap pool fills. One row is one successful Swap event, including individual legs of a route."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import hashlib
import json
import re
import threading

from . import chain, markets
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
TIERS = {'100', '500', '3000', '10000'}
POOLS = {markets.POOL, markets.POOL+'/v1'}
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


def pair(key,path):
    parts = path.split(':')
    if (len(parts)!=3 or parts[0]>=parts[1] or parts[2] not in TIERS or
            parts[0] not in TOKENS[key] or parts[1] not in TOKENS[key]):
        return None
    a,b = [TOKENS[key][item] for item in parts[:2]]
    preference = ('WUGNOT','GNS','BUBBLE')
    priority = lambda ticker: preference.index(ticker) if ticker in preference else len(preference)
    inverse = priority(a[0])<priority(b[0])
    base, quote = (b,a) if inverse else (a,b)
    return {'id':hashlib.sha256(path.encode()).hexdigest()[:16], 'path':path, 'fee':int(parts[2]),
            'base':base[0], 'quote':quote[0], 'baseDecimals':base[1], 'quoteDecimals':quote[1],
            'inverse':inverse}


def decode(key, event):
    attrs = event['attrs']
    values = {x['key']:x['value'] for x in attrs}
    if len(values)!=len(attrs):
        raise Unavailable('ambiguous')
    path = values['poolPath']
    meta = pair(key,path)
    if not meta:
        return None
    x,y = values['token0Amount'],values['token1Amount']
    if (values.get('zeroForOne') not in ('true','false') or
            any(not re.fullmatch(r'-?[1-9][0-9]{0,18}',v) or abs(int(v))>2**63-1 for v in (x,y))
            or (int(x)>0)==(int(y)>0) or (values['zeroForOne']=='true')!=(int(x)>0)):
        raise Unavailable('amount')
    a,b = (int(y),int(x)) if meta['inverse'] else (int(x),int(y))
    price = Decimal(abs(b))/Decimal(abs(a)) * Decimal(10)**(meta['baseDecimals']-meta['quoteDecimals'])
    return dict(path=path, buy=a<0, base=str(abs(a)), quote=str(abs(b)), price=format(price,'.12g'))


def query_events(key, low, high):
    q = ('{getTransactions(where:{block_height:{gt:%d lt:%d} success:{eq:true} '
         'response:{events:{GnoEvent:{type:{eq:"Swap"}}}}} order:{heightAndIndex:DESC} limit:%d)'
         '{block_height index hash success response{events{... on GnoEvent{pkg_path type attrs{key value}}}}}}'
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


def events(key, low, high):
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
            for n, event in enumerate(tx['response']['events']):
                if not event or event.get('type')!='Swap' or event.get('pkg_path') not in POOLS:
                    continue
                fill = decode(key,event)
                heights.add(h)
                entries.append(dict(fill or {},height=h,index=i,event=n,hash=txid))
        if cut<low:
            break
        end = cut
    else:
        low = end+1
        heights.add(low)
    stamps = block_times(key,heights)
    for entry in entries:
        t,count = stamps[entry['height']]
        if entry['index']>=count:
            raise Unavailable('index')
        entry['time'] = t
    return low,stamps[low][0],stamps[high][0],entries


def summarize(key, top, start, end, entries):
    grouped = defaultdict(list)
    omitted = 0
    for ev in sorted(entries,key=lambda e:(e['height'],e['index'],e['event']),reverse=True):
        if not start<=ev['time']<=end:
            continue
        if 'path' not in ev:
            omitted += 1
            continue
        grouped[ev['path']].append({k:v for k,v in ev.items() if k!='path'})
    rows = []
    for path, trades in grouped.items():
        p = pair(key,path)
        volume = sum(int(t['quote']) for t in trades)
        high, low = max(Decimal(t['price']) for t in trades), min(Decimal(t['price']) for t in trades)
        change = None
        if len(trades)>1:
            change = format(100*(Decimal(trades[0]['price'])/Decimal(trades[-1]['price'])-1),'.7g')
        rows.append(dict(p, last=trades[0]['price'], time=trades[0]['time'], change=change,
                         high=str(high), low=str(low), volume=str(volume), count=len(trades),
                         buys=sum(t['buy'] for t in trades), trades=trades))
    rows.sort(key=lambda p:(-p['count'],-p['time'],p['id']))
    version = hashlib.sha256(json.dumps(rows, separators=(',',':'), sort_keys=True).encode()).hexdigest()[:24]
    return {'chain':top['chain'],'version':version,'height':top['indexed'],'time':end,'start':start,
            'partial':end-start<DAY,'omitted':omitted,'pairs':rows}


class Markets:
    def __init__(self):
        self.locks = {k:threading.Lock() for k in chain.NETWORKS}
        self.recent = {}
        self.listed = {}

    def read(self,key,top):
        high = top.get('indexed')
        if not high or top.get('cachedStale') or top['chain']!=chain.network(key)['id']:
            raise Unavailable('stale')
        with self.locks[key]:
            previous = self.recent.get(key)
            if previous and previous[0]==high:
                return previous[3]
            if previous and 0<high-previous[0]<1200 and len(previous[2])<500:
                # The shared head includes transaction counts. An uninterrupted run
                # of empty blocks advances time without re-querying event history.
                start = previous[1]
                join = True
                span = high-previous[0]
                fresh = top['blocks'][:span]
                if (len(fresh)==span and all(h==high-i and count==0 for i,(h,_,count) in enumerate(fresh))):
                    end,rows = fresh[0][1], []
                else:
                    first,since,end,rows = events(key,previous[0]+1,high)
                    if since > end or since < previous[3]['time']:
                        raise Unavailable('clock')
                    if first != previous[0]+1:
                        # An incremental query that hit the page cap left a gap.
                        # Drop the older fills so coverage is never overstated.
                        start,join = since,False
                if join:
                    if end < previous[3]['time']:
                        raise Unavailable('clock')
                    rows += previous[2]
            else:
                _,start,end,rows = events(key,max(1,high-WINDOW+1),high)
            if abs(top['blocks'][0][1]-end)>1 or start>end:
                raise Unavailable('clock')
            start = max(start,end-DAY)
            rows = [v for v in rows if v['time']>=start]
            result = summarize(key,top,start,end,rows)
            self.listed[key] = {pair['id']:pair for pair in result['pairs']}
            self.recent[key] = high,start,rows,result
            return result

    def selected(self,key,ident):
        chain.network(key)
        p = self.listed.get(key,{}).get(ident)
        if not p:
            raise Invalid('pair')
        return p


def reserves(key,p):
    """Current on-chain holdings. These are pool token balances, not dollar liquidity or TVL."""
    if not p or p['id']!=pair(key,p['path'])['id']:
        raise Invalid('pair')
    head = chain.tip(key, strict=False)  # Historical balances for display at this specific block.
    def scalar(method):
        return chain.query(key,'vm/qeval',f'{markets.POOL}.{method}("{p["path"]}")',head['height']).strip()
    def balance(which):
        match = re.fullmatch(r'\(([0-9]{1,19}) int64\)\s+\(undefined\)',scalar('GetBalanceToken'+which))
        if not match or int(match[1])>=1<<63:
            raise Unavailable('liquidity')
        return match[1]
    with ThreadPoolExecutor(3) as pool:
        a,b = [pool.submit(balance,i) for i in ('0','1')]
        sqrt = markets._positive(markets._scalar(scalar('GetSlot0SqrtPriceX96')),160)
        ratio = Decimal(sqrt*sqrt)/Decimal(1<<192)
        if p['inverse']:
            ratio = 1/ratio
            a,b = b,a
        spot = ratio * Decimal(10)**(p['baseDecimals']-p['quoteDecimals'])
        return {**head,'id':p['id'],'base':a.result(),'quote':b.result(),'spot':format(spot,'.12g')}
