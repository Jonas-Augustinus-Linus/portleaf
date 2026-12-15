"""Read-only CCIP tracker. No wallet or price feeds."""
import re
from .transport import fetch, Invalid, Unavailable
from .chain import moment

CHAINS={
    '1':('Ethereum','5009297550715157269'),
    '8453':('Base','15971525489660198786'),
    '42161':('Arbitrum One','4949039107694359620'),
    '10':('OP','3734403246176062136'),
    '137':('Polygon','4051577828743386545'),
    '56':('BNB Chain','11344663589394136015'),
}
CCIP='https://api.ccip.chain.link/v2'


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
