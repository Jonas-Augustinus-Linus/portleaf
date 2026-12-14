"""Read the Gno/Solana bridge at fixed public contracts. No transfer or signing API.

Identifiers follow https://github.com/gnolang/bridges#deployment .
Route checks and quantities are read at a single gnoland-1 height. Solana's
finalized mint snapshot has its own clock and can be unavailable independently.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import time

from . import chain
from .transport import Unavailable, fetch

BASE = 'gno.land/r/g1zdaz6sypk5tdsjc2fzsqrrn4ttn8qzmnl4waqp/'
MAILBOX = BASE + 'hlmailbox'
SOL_RPC = 'https://api.mainnet-beta.solana.com'
SOL_MAINNET = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
DOMAIN = 1399811149
ROUTES = {
    'GNOT': (BASE+'hlgnot', '8wNfCVebn4rB5WDLQNnzpnSiY9v9FrG14rLXzETMAxn3',
             'BXpQkFcsHEsqVxvFQ2e4VSgfDSNBCKQsuKx9Qd2xtKj2'),
    'BUBBLE': (BASE+'hlbubble', 'CDrJ7eYvB5tsd82vxE3J6YnMyS3WoEtkQHeVXZyvw6a2',
               'ETqUXu1uJPj8qgmw8AJMqhgWuL5QW5ymgUMiCARbXYPA'),
}
STAGES = ('sends', 'credits', 'payouts')


def _require(value):
    if not value:
        raise Unavailable('bridge')


def _hex(program):
    n=0
    for c in program:
        n=n*58+'123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.index(c)
    return n.to_bytes(32,'big').hex()


def _read(raw, count, kind='int64', array=True):
    """Accept only the expected Gno typed scalar list, including arity and type tags."""
    raw=raw.strip()
    _require(len(raw)<768 and kind in ('bool','int64'))
    if array:
        suffix='] []'+kind+')'
        _require(raw.startswith('(slice[') and raw.endswith(suffix))
        items=raw[7:-len(suffix)].split(',')
    else:
        items=raw.splitlines()
    _require(len(items)==count)
    def parse(item):
        if kind=='bool':
            _require(item in ('(true bool)','(false bool)'))
            return item=='(true bool)'
        match=re.fullmatch(r'\((0|[1-9][0-9]{0,18}) int64\)',item)
        _require(match and int(match[1])<=2**63-1)
        return int(match[1])
    return [parse(item) for item in items]


def _expressions():
    # Literal expressions only. No user input is inserted in a VM query.
    flags=['Live()']
    expr={}
    for token,(route,_,program) in ROUTES.items():
        path=json.dumps(route)
        flags.append('IsRoute('+path+')')
        flags.extend('Paused('+path+',"'+name+'")' for name in STAGES)
        expr[token,'state']=route+'.[]int64{Locked(),Balance(),int64(Domain()),Fee(),Minimum(),Maximum(),Cap()}'
        expr[token,'identity']=route+'.[]bool{Router()=="'+_hex(program)+'",Migrated()==""}'
        expr[token,'counters']=route+'.Counters()'
    return {'flags':MAILBOX+'.[]bool{'+','.join(flags)+'}',**expr}


def _decode(answers):
    flags=_read(answers['flags'],1+4*len(ROUTES),'bool')
    _require(flags[0])
    result=[]
    for i,(token,(route,mint,_)) in enumerate(ROUTES.items()):
        start=1+i*4
        _require(flags[start] and all(_read(answers[token,'identity'],2,'bool')))
        locked,balance,domain,fee,minimum,maximum,cap=_read(answers[token,'state'],7)
        sent,paid,owed,voided,lost=_read(answers[token,'counters'],5,array=False)
        _require(domain==DOMAIN and minimum<=maximum and sent-paid==locked)
        # Gno's accounting identity, not a promise about the destination state.
        expected=locked-owed-voided+lost
        _require(0<=expected<=2**64-1)
        result.append(dict(token=token,route=route,mint=mint,
            paused=dict(zip(STAGES,flags[start+1:start+4])),
            locked=str(locked),balance=str(balance),fee=str(fee),minimum=str(minimum),
            maximum=str(maximum),cap=str(cap),sent=str(sent),paid=str(paid),owed=str(owed),
            voided=str(voided),lost=str(lost),expected=str(expected),supply=None))
    return result


def _sol_call(method,params):
    r=fetch(SOL_RPC,{'jsonrpc':'2.0','id':1,'method':method,'params':params},limit=32768,timeout=4)
    _require(isinstance(r,dict) and r.get('jsonrpc')=='2.0' and type(r.get('id')) is int and
             r['id']==1 and not r.get('error') and 'result' in r)
    return r['result']


def _mint_supply(row,mint):
    _require(row['owner']==TOKEN_2022 and row['executable'] is False)
    data=row['data']
    _require(data['program']=='spl-token-2022' and data['parsed']['type']=='mint')
    info=data['parsed']['info']
    _require(info['isInitialized'] is True and type(info['decimals']) is int and
             info['decimals']==6 and info['mintAuthority']==mint)
    metadata=[e['state']['mint'] for e in info['extensions'] if e['extension']=='tokenMetadata']
    _require(metadata==[mint])
    amount=info['supply']
    _require(isinstance(amount,str) and re.fullmatch(r'0|[1-9][0-9]{0,19}',amount) and int(amount)<2**64)
    return amount


def _supply():
    _require(_sol_call('getGenesisHash',[])==SOL_MAINNET)
    mints=[mint for _,mint,_ in ROUTES.values()]
    accounts=_sol_call('getMultipleAccounts',[mints,{'encoding':'jsonParsed','commitment':'finalized'}])
    slot=accounts['context']['slot']
    _require(type(slot) is int and 0<slot<2**53)
    values=accounts['value']
    _require(isinstance(values,list) and len(values)==len(mints))
    amounts=[_mint_supply(r,m) for r,m in zip(values,mints)]
    stamp=_sol_call('getBlockTime',[slot])
    _require(type(stamp) is int and -10<=time.time()-stamp<=90)
    return {'slot':slot,'time':stamp},amounts


def _optional_supply():
    try:
        return _supply()
    except (Unavailable,KeyError,TypeError,ValueError,IndexError,ArithmeticError):
        return None


def snapshot():
    head=chain.tip('main')
    _require(head['chain']=='gnoland-1')
    with ThreadPoolExecutor(5) as pool:
        sol=pool.submit(_optional_supply)
        pending={k:pool.submit(chain.query,'main','vm/qeval',src,head['height']) for k,src in _expressions().items()}
        rows=_decode({k:future.result() for k,future in pending.items()})
        other=sol.result()
    _require(-10<=time.time()-head['time']<=90)
    dest=None
    if other and abs(other[0]['time']-head['time'])<=90:
        dest,amounts=other
        for row,amount in zip(rows,amounts):
            row['supply']=amount
    return {**head,'routes':rows,'solana':dest}

