"""Read-only direct GnoSwap routes. HTTP never selects executable code."""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import time

from . import chain, dex, listings
from .transport import Invalid, Unavailable, RetryLater

IMPLEMENTATION = chain.ROUTER+'/v2'
MAX = 2**63-1
AMOUNT = re.compile(r'[1-9][0-9]{0,18}')
RESULT = re.compile(r'\("([0-9,|]+)" string\)\s+\(([0-9]{1,5}) uint64\)\s+\("([^"]+)" string\)')


def direction(key, p, side):
    parts = listings.split(p['path'])
    if not parts or side not in ('buy','sell'):
        raise Invalid('side')
    a,b,fee = parts
    extra = {}
    for prefix,path in zip(('base','quote'),(b,a) if p['inverse'] else (a,b)):
        decimals = p[prefix+'Decimals']
        if type(decimals) is not int or not 0 <= decimals <= 18:
            raise Invalid('precision')
        extra[path] = (path.rsplit('.',1)[1], decimals)
    canonical = dex.pair(key,p['path'],extra)
    if not canonical or any(p[k]!=v for k,v in canonical.items()):
        raise Invalid('pair')
    if (side == 'buy') != p['inverse']:
        a,b = b,a
    return a,b,fee


def route_expression(src,dst,amount,fees):
    return (chain.ROUTER+'.func()(string,uint64,string){s:="";a:="'+src+'";b:="'+dst+'";'
            'for _,f:=range []string{'+fees+'}{x,y,e:=DrySwapRoute(a,b,"'+amount+
            '","EXACT_IN",a+":"+b+":"+f,"100","1");if e==nil{s+=x+","+y};s+="|"};'
            'return s,GetSwapFee(),GetImplementationPackagePath()}()')


def _simulate(key, height, src, dst, amount, pools):
    # Group at most two fee tiers to fit the Gno query execution budget.
    fees = ','.join(json.dumps(str(p['fee'])) for p in pools)
    expr = route_expression(src,dst,amount,fees)
    raw = chain.query(key,'vm/qeval',expr,height).strip()
    m = RESULT.fullmatch(raw)
    if not m or int(m[2]) > 10000 or m[3] != IMPLEMENTATION:
        raise Unavailable('mismatch')
    values = m[1].split('|')
    if values.pop() or len(values) != len(pools):
        raise Unavailable('quote')
    quotes = []
    for p,value in zip(pools,values):
        used,sep,out = value.partition(',')
        if not sep or used != amount or not AMOUNT.fullmatch(out) or int(out)>MAX:
            continue
        quotes.append(dict(id=p['id'], fee=p['fee'], out=out, path=src+':'+dst+':'+str(p['fee'])))
    return int(m[2]), quotes


def quote(reader, body):
    if set(body) != {'chain','pool','side','amount'}:
        raise Invalid('params')
    key,side,amount = body['chain'],body['side'],body['amount']
    p = reader.selected(key,body['pool'])
    src,dst,_ = direction(key,p,side)
    if type(amount) is not str or not AMOUNT.fullmatch(amount) or int(amount)>MAX:
        raise Invalid('amount')
    group = [p]
    pair_key = p['path'].rsplit(':',1)[0]
    for row in reader.listed[key].values():
        if row['id'] != p['id'] and row['path'].rsplit(':',1)[0] == pair_key:
            if direction(key,row,side)[:2] != (src,dst):
                raise Invalid('pair')
            group.append(row)
    if len(group)>len(listings.TIERS):
        raise Invalid('pair')
    head = chain.tip(key)
    height = head['height']
    def read(items):
        return _simulate(key,height,src,dst,amount,items)
    # Public qeval can report Height 0. Separate evaluations may cross a block.
    # Compare only the selected tier and one active alternative in one VM call.
    try:
        rate, rows = read(group[:2])
    except RetryLater:
        raise
    except Unavailable as exc:
        if len(group)==1 or str(exc)!='query':
            if str(exc)=='query':
                raise Unavailable('quote') from None
            raise
        try:
            rate, rows = read([p])
        except Unavailable as fallback:
            if str(fallback)=='query':
                raise Unavailable('quote') from None
            raise
    if not rows or rows[0]['id']!=p['id']:
        raise Unavailable('quote')
    if abs(time.time()-head['time'])>45:
        raise Unavailable('stale')
    return {**head,**rows[0], 'in':amount,'side':side,'method':'DrySwapRoute',
            'router':chain.ROUTER,'implementation':IMPLEMENTATION,'routerBps':rate,
            'observedHead':True, 'alternatives':rows[1:]}


def funds(reader,body):
    if set(body) != {'chain','pool','side','address'}:
        raise Invalid('params')
    key,who = body['chain'],body['address']
    if not chain.address(who):
        raise Invalid('address')
    p = reader.selected(key,body['pool'])
    src,_,_ = direction(key,p,body['side'])
    head = chain.tip(key)
    expr = listings.REGISTRY+'.MustGet("'+src+'").BalanceOf(address("'+who+'"))'
    with ThreadPoolExecutor(1) as jobs:
        gas = jobs.submit(chain.balances,key,who,head['height'])
        raw = chain.query(key,'vm/qeval',expr,head['height']).strip()
        match = re.fullmatch(r'\((0|[1-9][0-9]{0,18}) int64\)',raw)
        if not match or int(match[1])>MAX:
            raise Unavailable('balance')
        return dict(head,id=p['id'],address=who,token=src,available=match[1],gnot=gas.result())


def settlement(key, entry, events):
    """Optional display only. Reconcile the whole route using the same block results."""
    try:
        fill = chain.router_fill(entry, events)
        if not fill or fill['source'] != IMPLEMENTATION:
            return None
        src, dst = fill['from'], fill['to']
        if not all(map(listings.token_path, (src, dst))):
            return None
        fee = None
        legs = routes = 0
        changes = {}
        for event in events:
            pkg, kind = event.get('pkg_path'), event.get('type')
            if pkg == IMPLEMENTATION and kind in ('ExactInSwap','ExactOutSwap'):
                routes += 1
            if pkg == IMPLEMENTATION and kind == 'SwapRouteFee':
                fields = {a['key']:a['value'] for a in event['attrs']}
                raw = fields.get('amount')
                if (fee is not None or len(fields) != len(event['attrs']) or fields.get('tokenPath') != dst
                        or not AMOUNT.fullmatch(raw) or int(raw)>MAX):
                    return None
                fee = int(raw)
            if pkg in listings.ORIGINS and kind == 'Swap':
                fields = {a['key']:a['value'] for a in event['attrs']}
                if fields.get('prevRealm') != chain.ROUTER or not dex.decode(key,event,pending=True):
                    return None
                a, b, _ = listings.split(fields['poolPath'])
                changes[a] = changes.get(a,0)+int(fields['token0Amount'])
                changes[b] = changes.get(b,0)+int(fields['token1Amount'])
                legs += 1
        # A hop, split, unrelated receipt or partial event cannot become the net transfer.
        totals = {k:v for k,v in changes.items() if v}
        expected = {src:int(fill['in']), dst:-int(fill['out'])-(fee or 0)}
        if routes != 1 or not legs or totals != expected:
            return None
        def token(path, amount):
            # Historical views must never apply a new token's current decimal scale.
            name, d = dex.TOKENS[key].get(path,(path.rsplit('.',1)[1],None))
            return dict(path=path,label=name,decimals=d,amount=amount)
        return dict(paid=token(src,fill['in']),received=token(dst,fill['out']),
                    fee=str(fee) if fee is not None else None,legs=legs)
    except (KeyError, ValueError, TypeError, AttributeError, ArithmeticError, Unavailable):
        return None
