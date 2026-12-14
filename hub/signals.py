"""Fixed Ethereum mainnet Chainlink feeds and read-only CCIP lookups."""
from concurrent.futures import ThreadPoolExecutor
import re
import time
from .transport import fetch, Invalid, Unavailable
from .chain import moment

# Public proxies and heartbeat reference from the Ethereum feed directory. Read contract decimals at runtime.
PROXIES = {
    'BTC':('0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c',3600),
    'ETH':('0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',3600),
    'LINK':('0x2c1d072e956AFFC0D435Cb7AC38EF18d24d9127c',3600),
    'USDC':('0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6',82800),
}
PROVIDERS=('https://ethereum-rpc.publicnode.com','https://rpc.mevblocker.io')
BACKUP='https://1rpc.io/eth'
CHAINS={
    '1':('Ethereum','5009297550715157269'),
    '8453':('Base','15971525489660198786'),
    '42161':('Arbitrum One','4949039107694359620'),
    '10':('OP','3734403246176062136'),
    '137':('Polygon','4051577828743386545'),
    '56':('BNB Chain','11344663589394136015'),
}
CCIP='https://api.ccip.chain.link/v2'


def batch(host, calls):
    requests=[{'id':i+1,'jsonrpc':'2.0','method':method,'params':args} for i,(method,args) in enumerate(calls)]
    result=fetch(host,requests,limit=1024*1024,timeout=5)
    if not isinstance(result,list) or len(result)!=len(calls):
        raise Unavailable('batch')
    rows={row['id']:row['result'] for row in result if not row.get('error')}
    if len(rows)!=len(calls) or set(rows)!=set(range(1,len(calls)+1)):
        raise Unavailable('batch')
    return [rows[i] for i in range(1,len(calls)+1)]


def decode(ticker, raw, timestamp, now):
    if not isinstance(raw,str) or not re.fullmatch(r'0x[0-9a-fA-F]{320}',raw):
        raise Unavailable('abi')
    seq,value,start,update,answered=(int(raw[i:i+64],16) for i in range(2,len(raw),64))
    if not 0<seq<1<<80 or not 0<value<1<<255 or not 0<start<=update<=timestamp or update>now+15:
        raise Unavailable('round')
    proxy,heartbeat=PROXIES[ticker]
    return {'ticker':ticker,'price':'%d.%08d'%divmod(value,10**8),'updated':update,'round':str(seq),
            'stale':now-update>heartbeat,'heartbeat':heartbeat,'proxy':proxy}


def headers(host):
    chain,top=batch(host,[('eth_chainId',[]),('eth_blockNumber',[])])
    if chain!='0x1':
        raise Unavailable('eth_chain')
    return int(top,16)


def rounds(host, block):
    tag=hex(block)
    calls=[('eth_getBlockByNumber',[tag,False])]
    for proxy,_ in PROXIES.values():
        # Chainlink AggregatorV3Interface.decimals() and .latestRoundData()
        for selector in ('0x313ce567','0xfeaf968c'):
            calls.append(('eth_call',[{'data':selector,'to':proxy},tag]))
    data=batch(host,calls)
    head=data[0]
    if int(head['number'],16)!=block or not re.fullmatch(r'0x[0-9a-fA-F]{64}',head['hash']):
        raise Unavailable('eth_block')
    stamp=int(head['timestamp'],16)
    if not -15<=time.time()-stamp<=180:
        raise Unavailable('eth_time')
    values=[]
    for i,symbol in enumerate(PROXIES):
        if int(data[2*i+1],16)!=8:
            raise Unavailable('decimals')
        values.append(decode(symbol,data[2*i+2],stamp,int(time.time())))
    return head['hash'],stamp,values


def available(fn,host,*args):
    try:
        return fn(host,*args)
    except (Unavailable,KeyError,ValueError,TypeError,IndexError):
        return None


def feeds():
    # A reserve provider can replace a missing response. Disagreement between
    # two valid responses is never resolved by ignoring either response.
    with ThreadPoolExecutor(2) as pool:
        first,second=list(pool.map(lambda host:available(headers,host),PROVIDERS))
        healthy=[(p,h) for p,h in zip(PROVIDERS,(first,second)) if h]
        if not healthy:raise Unavailable('eth_unavailable')
        if len(healthy)==1:
            backup=available(headers,BACKUP)
            if not backup:raise Unavailable('eth_unavailable')
            healthy.append((BACKUP,backup))
        heights=[height for _,height in healthy]
        if max(heights)-min(heights)>8:raise Unavailable('eth_lag')
        h=min(heights)-2
        providers=[host for host,_ in healthy]
        answers=list(pool.map(lambda host:available(rounds,host,h),providers))
        if answers.count(None)==1 and BACKUP not in providers:
            j=answers.index(None)
            answers[j]=available(rounds,BACKUP,h)
            providers[j]=BACKUP
        if None in answers:raise Unavailable('eth_unavailable')
    now=int(time.time())
    for _,_,rows in answers:
        for row in rows:row['stale']=now-row['updated']>row['heartbeat']
    if answers[0]!=answers[1]:raise Unavailable('eth_disagree')
    block_id,stamp,rows=answers[0]
    return {'network':'ethereum','height':h,'blockHash':block_id,'time':stamp,
            'source':'Chainlink Data Feeds','providers':len(answers),'rows':rows,
            'sources':[v.split('/')[2] for v in providers]}


def directory():
    result=fetch('https://docs.chain.link/api/ccip/v1/chains?environment=mainnet')
    data=result['data']
    if result['metadata']['environment']!='mainnet' or not data.get('evm'):
        raise Unavailable('directory')
    supported=[]
    found=False
    for family in data.values():
        for entry in family.values():
            if entry.get('supported') is not True:continue
            if any(re.sub('[^a-z0-9]','',str(entry.get(name,'')).lower()) in ('gnoland','gnoland1','gnolandmainnet')
                   for name in ('chainId','internalId','displayName')):
                found=True
    for k,(label,selector) in CHAINS.items():
        entry=data['evm'].get(k,{})
        if entry.get('supported') is True and entry.get('selector')==selector:
            supported.append({'id':k,'name':label})
    return {'chains':supported,'gnoListed':found,'checked':moment(result['metadata']['timestamp'])}


def lane(src,dst):
    if not isinstance(src,str) or not isinstance(dst,str) or src not in CHAINS or dst not in CHAINS or src==dst:
        raise Invalid('lane')
    a=CHAINS[src][1]
    b=CHAINS[dst][1]
    result=fetch(CCIP+'/lanes/latency?sourceChainSelector='+a+'&destChainSelector='+b)
    for k,selector in [('sourceNetworkInfo',a),('destNetworkInfo',b)]:
        info=result['lane'][k]
        if info.get('chainSelector')!=selector or info.get('environment')!='mainnet' or \
           info.get('deprecated') is not False or info.get('isPrivate') is not False:
            raise Unavailable('lane')
    ms=result.get('totalMs')
    if type(ms) is not int or ms<=0:
        raise Unavailable('latency')
    return {'source':src,'destination':dst,'milliseconds':ms}


def message(value):
    if not isinstance(value,str) or not re.fullmatch('0x[0-9a-fA-F]{64}',value):
        raise Invalid('message')
    key=value.lower()
    row=fetch(CCIP+'/messages/'+key,limit=512*1024)
    if row.get('messageId','').lower()!=key:
        raise Unavailable('message')
    src,dst=row['sourceNetworkInfo'],row['destNetworkInfo']
    environment=src.get('environment')
    if environment not in ('mainnet','testnet') or environment!=dst.get('environment'):
        raise Unavailable('environment')
    if not re.fullmatch(r'[A-Z_]{1,40}',row.get('status','')):
        raise Unavailable('status')
    return {'id':key,'source':src['displayName'][:70],'destination':dst['displayName'][:70],
            'network':environment,'status':row['status'],'sent':moment(row['sendTimestamp']),
            'received':moment(row['receiptTimestamp']) if row.get('receiptTimestamp') else None}
