"""Read-only Gno network adapter. No secret keys, automatic signatures or user-supplied RPC hosts."""
from base64 import b64decode, b64encode
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
import re
import time
from urllib.parse import quote as urlencode

from .transport import Invalid, Unavailable, fetch

NETWORKS = {
    'main': {'id':'gnoland-1','rpc':['https://rpc.gno.land'],
             'index':'https://indexer.gno.land/graphql/query'},
    'onyx': {'id':'onyx-1','rpc':['https://onyx.rpc.onbloc.xyz','https://rpc.onyx.testnets.gno.land'],
             'index':'https://indexer.onyx.testnets.gno.land/graphql/query'}
}
CHARSET='qpzry9x8gf2tvdw0s3jn54khce6mua7l'
BECH=(0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3)
ROUTER='gno.land/r/gnoswap/router'
WUG='gno.land/r/gnoland/wugnot'
GNS='gno.land/r/gnoswap/gns'
TOKENS={'WUGNOT':WUG+'.wugnot','GNS':GNS+'.GNS'}
SWAPS=('ExactInSwapRoute','ExactOutSwapRoute','ExactInSingleSwapRoute','ExactOutSingleSwapRoute')
FIELDS="""hash success block_height index gas_used gas_fee{amount denom}
messages{value{__typename ... on MsgCall{caller pkg_path func send}
 ... on MsgAddPackage{creator package{path}} ... on BankMsgSend{from_address to_address amount}
 ... on MsgRun{caller} ... on MsgEnablePackage{approver pkg_path} ... on MsgRejectPackage{sender pkg_path}}}"""


def network(key):
    if not isinstance(key,str) or key not in NETWORKS:
        raise Invalid('network')
    return NETWORKS[key]


def address(value):
    if not isinstance(value,str) or len(value)!=40 or not value.startswith('g1'):
        return False
    if any(c not in CHARSET for c in value[2:]):
        return False
    checksum=1
    for word in [3,0,7]+[CHARSET.index(c) for c in value[2:]]:
        high=checksum>>25
        checksum=((checksum&0x1ffffff)<<5)^word
        for bit,gen in enumerate(BECH):
            if high>>bit & 1:
                checksum^=gen
    return checksum==1


def txhash(value):
    if isinstance(value,str):
        if re.fullmatch(r'[a-fA-F0-9]{64}',value):
            return b64encode(bytes.fromhex(value)).decode()
        if re.fullmatch(r'[a-zA-Z0-9+/]{43}=',value) and b64encode(b64decode(value)).decode()==value:
            return value
    raise Invalid('hash')


def units(amount):
    if not isinstance(amount,str) or not re.fullmatch(r'(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?',amount):
        raise Invalid('amount')
    left,_,right=amount.partition('.')
    n=int(left)*1000000+int(right.ljust(6,'0'))
    if n<=0 or n>2**63-1:
        raise Invalid('amount')
    return n


def integer(v):
    if type(v) is not int or v<0:
        raise Unavailable('value')
    return v


def moment(value):
    t=datetime.fromisoformat(value.replace('Z','+00:00'))
    if t.tzinfo is None:
        raise Unavailable('time')
    return int(t.timestamp())


def rpc(key, path):
    for origin in network(key)['rpc']:
        try:
            result=fetch(origin+path, timeout=6)
            if result.get('result') is not None and not result.get('error'):
                return result['result']
        except Unavailable:
            continue
    raise Unavailable('rpc')


def graph(key, query, *, timeout=12):
    data=fetch(network(key)['index'],{'query':query},timeout=timeout)
    if data.get('errors') or not isinstance(data.get('data'),dict):
        raise Unavailable('index')
    return data['data']


def tip(key, *, strict=True):
    r=rpc(key,'/status')
    s=r['sync_info']
    if r['node_info']['network']!=network(key)['id'] or s.get('catching_up') is not False:
        raise Unavailable('network')
    height=int(s['latest_block_height'])
    stamp=moment(s['latest_block_time'])
    if height<1 or time.time()-stamp < -10 or (strict and time.time()-stamp>60):
        raise Unavailable('stale')
    return {'height':height,'time':stamp,'chain':network(key)['id']}


def query(key, path, data='', height=None):
    url='/abci_query?path='+urlencode('"'+path+'"',safe='')+'&data=0x'+data.encode().hex()
    if height is not None:
        url+='&height='+str(integer(height))
    response=rpc(key,url)['response']
    base=response['ResponseBase']
    if base.get('Error') is not None or not isinstance(base.get('Data'),str):
        raise Unavailable('query')
    if height is not None and int(response.get('Height') or 0) not in (0,height):
        raise Unavailable('height')
    return b64decode(base['Data'],validate=True).decode()


def classify(tx):
    """Assign one primary action per tx. Prefer the router and substantive calls over token approvals."""
    actions=[]
    for msg in tx.get('messages') or []:
        v=msg.get('value') or {}
        kind=v.get('__typename')
        if kind=='MsgCall':
            path=v['pkg_path']
            fn=v['func']
            rank=100 if path==ROUTER and fn in SWAPS else 10 if fn in ('Approve','Withdraw','Deposit','IncreaseAllowance','DecreaseAllowance') else 60
            value={'app':path,'action':fn,'signer':v['caller']}
            if v.get('send'):value['coins']=v['send']
        elif kind=='BankMsgSend':
            rank=40
            value={'app':'bank.send','action':'Send','signer':v['from_address'],'to':v['to_address'],'coins':v['amount']}
        elif kind=='MsgAddPackage':
            rank=50
            value={'app':'vm.publish','action':'AddPackage','signer':v['creator'],'package':(v.get('package') or {}).get('path','')}
        elif kind in ('MsgEnablePackage','MsgRejectPackage'):
            rank=50
            value={'app':'vm.review','action':kind[3:],'signer':v.get('approver',v.get('sender','')),'package':v.get('pkg_path','')}
        elif kind=='MsgRun':
            rank=55
            value={'app':'vm.run','action':'Run','signer':v['caller']}
        else:
            rank=0
            value={'app':'other','action':'Other','signer':''}
        actions.append((rank,value))
    return max(actions,key=lambda item:item[0])[1] if actions else {'app':'other','action':'Other','signer':''}


def fee(tx):
    f=tx.get('gas_fee')
    if f is None:return 0
    if f['denom']!='ugnot':
        raise Unavailable('denom')
    return integer(f['amount'])


def summary(tx):
    if type(tx['success']) is not bool:
        raise Unavailable('outcome')
    return dict(classify(tx),hash=txhash(tx['hash']),height=integer(tx['block_height']),
                index=integer(tx['index']),ok=tx['success'],fee=str(fee(tx)),
                gas=integer(tx['gas_used']),messages=len(tx.get('messages') or []))


def aggregate(key, blocks, txs, *, keep=False):
    """Count blocks and transactions in a closed interval. Reject gaps, duplicates and partial index pages."""
    chain=network(key)['id']
    if not blocks:
        raise Unavailable('empty_blocks')
    rows=sorted(blocks,key=lambda b:b['height'])
    start=integer(rows[0]['height'])
    height=integer(rows[-1]['height'])
    previous=0
    counts={}
    bins=[0]*24
    for i,b in enumerate(rows):
        when=moment(b['time'])
        if b['chain_id']!=chain or b['height']!=start+i or when<previous:
            raise Unavailable('coverage')
        previous=when
        n=integer(b['num_txs'])
        counts[b['height']]=n
        bins[i*24//len(rows)]+=n
    if sum(counts.values())!=len(txs):
        raise Unavailable('incomplete')
    totals=Counter()
    wallets=set()
    seen=set()
    positions=set()
    groups=defaultdict(list)
    recent=[]
    records=[]
    intervals=[{'gas':0,'failed':0,'fees':0,'send':0,'signers':set()} for _ in range(24)]
    for tx in sorted(txs,key=lambda t:(t['block_height'],t['index']),reverse=True):
        entry=summary(tx)
        ix=(entry['height'],entry['index'])
        if ix in positions or ix[1]>=counts.get(ix[0],0) or entry['hash'] in seen:
            raise Unavailable('transaction')
        positions.add(ix)
        seen.add(entry['hash'])
        if entry['signer']:wallets.add(entry['signer'])
        slot=(entry['height']-start)*24//len(rows)
        interval=intervals[slot]
        interval['gas']+=entry['gas']
        interval['fees']+=int(entry['fee'])
        interval['failed']+=int(not entry['ok'])
        if entry['signer']:interval['signers'].add(entry['signer'])
        # Count only successful native bank sends. Contract sends, GRC-20
        # events, fees and deposits have different semantics.
        sent=0
        if entry['ok']:
            for message in tx.get('messages') or []:
                v=message.get('value') or {}
                if v.get('__typename')=='BankMsgSend':
                    for coin in (v.get('amount') or '').split(','):
                        if re.fullmatch('[0-9]{1,19}ugnot',coin):sent+=int(coin[:-5])
        interval['send']+=sent
        if keep:
            records.append(dict(entry,slot=slot,send=str(sent),time=moment(rows[entry['height']-start]['time'])))
        groups[entry['app']].append(entry)
        totals['success']+=int(entry['ok'])
        totals['fees']+=int(entry['fee'])
        if len(recent)<8:recent.append(entry)
    apps=[]
    for k,entries in groups.items():
        method=Counter(e['action'] for e in entries).most_common(1)[0][0]
        apps.append({'app':k,'count':len(entries),'wallets':len({e['signer'] for e in entries if e['signer']}),
                     'failed':sum(1 for e in entries if not e['ok']),'action':method,
                     'hash':entries[0]['hash'],'height':entries[0]['height']})
    apps.sort(key=lambda a:(-a['count'],a['app']))
    peak=max(counts,key=counts.get) if txs else None
    response={'chain':chain,'height':height,'start':start,'blocks':len(rows),'began':moment(rows[0]['time']),
            'ended':previous,'total':len(txs),'successful':totals['success'],'failed':len(txs)-totals['success'],
            'fees':str(totals['fees']),'wallets':len(wallets),'bins':bins,'apps':apps,'recent':recent,
            'peakHeight':peak,'peak':counts.get(peak,0),'busyBlocks':sum(int(n>0) for n in counts.values()),
            'gasUsed':str(sum(d['gas'] for d in intervals)),'bankSent':str(sum(d['send'] for d in intervals)),
            'series':{k:[str(d[k]) for d in intervals] for k in ('gas','fees','send','failed')}}
    response['series']['wallets']=[str(len(d['signers'])) for d in intervals]
    if keep:response['_records']=records
    return response


def window(key, start, end):
    limits='gt:%d lt:%d'%(start-1,end+1)
    q=('{getBlocks(where:{height:{%s}},order:{height:DESC},limit:%d){height time num_txs chain_id} '
       'getTransactions(where:{block_height:{%s}},order:{heightAndIndex:DESC},limit:751){%s}}'
       %(limits,end-start+1,limits,FIELDS))
    data=graph(key,q)
    blocks=data['getBlocks']
    if len(blocks)!=end-start+1 or blocks[0]['height']!=end or blocks[-1]['height']!=start:
        raise Unavailable('blocks')
    txs=data['getTransactions']
    total=sum(b['num_txs'] for b in blocks)
    # The indexer returns null for a window of empty blocks.
    if txs is None and total==0:txs=[]
    if not isinstance(txs,list):raise Unavailable('transactions')
    if total>len(txs):
        if end-start<120:
            raise Unavailable('window_limit')
        mid=(start+end)//2
        left=window(key,start,mid)
        right=window(key,mid+1,end)
        return right[0]+left[0],right[1]+left[1]
    return blocks,txs


def pulse(key, count=1440, *, details=False):
    if count not in (240,1440):
        raise Invalid('range')
    with ThreadPoolExecutor(2) as pool:
        live=pool.submit(tip,key)
        indexed=integer(graph(key,'{latestBlockHeight}')['latestBlockHeight'])
        top=live.result()
    end=min(top['height'],indexed)
    if end<count:
        raise Unavailable('index')
    start=end-count+1
    blocks,txs=window(key,start,end)
    data=aggregate(key,blocks,txs,keep=details)
    data.update(tip=top['height'],tipTime=top['time'],lag=top['height']-end,appCount=len(data['apps']))
    if not details:data['apps']=data['apps'][:12]
    return data


def balances(key, who, h):
    raw=json.loads(query(key,'bank/balances/'+who,height=h))
    if not isinstance(raw,str):
        raise Unavailable('balance')
    parts=[v for v in raw.split(',') if v.endswith('ugnot')]
    if not parts:
        return '0'
    if len(parts)!=1 or not re.fullmatch('[0-9]+ugnot',parts[0]):
        raise Unavailable('balance')
    return str(int(parts[0][:-5]))


def grc(key, who, token, h):
    if not address(who) or token not in (GNS,WUG):
        raise Invalid('address')
    raw=query(key,'vm/qeval',token+'.BalanceOf("'+who+'")',h)
    match=re.fullmatch(r'\(([0-9]+) int64\)',raw.strip())
    if not match:
        raise Unavailable('token')
    return str(int(match[1]))


def direct_flow(who, values, ok):
    """Amounts are successful direct bank messages involving this address only.

    No fees, failed calls, internal movements, contract sends or token events.
    A single multi-message transaction can have amounts on both sides.
    """
    amounts={'incoming':0,'outgoing':0}
    for v in values:
        if not ok or v.get('__typename')!='BankMsgSend':continue
        sender,recipient=v.get('from_address'),v.get('to_address')
        if who not in (sender,recipient) or sender==recipient:continue
        if not address(sender) or not address(recipient):raise Unavailable('participant')
        coins=v.get('amount')
        if not isinstance(coins,str) or not coins:raise Unavailable('amount')
        for coin in coins.split(','):
            pair=re.fullmatch('([0-9]{1,19})([a-zA-Z][a-zA-Z0-9:._/-]*)',coin)
            if not pair or int(pair[1])>2**63-1:raise Unavailable('amount')
            if pair[2]=='ugnot':amounts['incoming' if recipient==who else 'outgoing']+=int(pair[1])
    return {k:str(n) for k,n in amounts.items()}


def add_block_times(key, entries):
    """One bounded header query on the wallet page. Omit the entire column on any inconsistency."""
    if not entries or len(entries)>20:return
    try:
        heights=sorted({integer(e['height']) for e in entries})
        parts=','.join('{height:{eq:%d}}'%h for h in heights)
        query='{getBlocks(where:{_or:['+parts+']},limit:'+str(len(heights))+'){height time chain_id}}'
        blocks=graph(key,query,timeout=4)['getBlocks']
        if type(blocks) is not list or len(blocks)!=len(heights):return
        by_height={}
        for b in blocks:
            h=integer(b['height'])
            if h not in heights or h in by_height or b['chain_id']!=network(key)['id']:return
            ts=moment(b['time'])
            if not 0<ts<=time.time()+30:return
            by_height[h]=ts
        stamps=[by_height[h] for h in heights]
        if stamps!=sorted(stamps):return
        for entry in entries:entry['blockTimeUtc']=by_height[entry['height']]
    except (Unavailable,KeyError,TypeError,AttributeError,ValueError,OverflowError,OSError):
        return


def activity(key, who, limit=20, *, since=0, before=None, times=False):
    """A bounded descending page of direct account actions. A cursor excludes its own transaction."""
    if not address(who) or type(limit) is not int or not 1<=limit<=60:
        raise Invalid('address')
    if type(since) is not int or since<0:raise Invalid('height')
    if before is not None and (type(before) is not list or len(before)!=2 or
            any(type(x) is not int or not 0<=x<2**31 for x in before) or before[0]<1):
        raise Invalid('cursor')
    latest=integer(graph(key,'{latestBlockHeight}')['latestBlockHeight'])
    upper=latest
    cutoff=''
    if before:
        if before[0]>latest:raise Invalid('cursor')
        upper=before[0]
        if before[1]:
            cutoff='_not:{block_height:{eq:%d},index:{gt:%d}},'%(upper,before[1]-1)
        else:upper-=1
    start=max(1,upper-29999,since+1)
    if start>upper:return {'height':upper,'start':upper,'entries':[],'before':None}
    clauses=[]
    for kind,field in [('MsgCall','caller'),('BankMsgSend','from_address'),('BankMsgSend','to_address'),
                       ('MsgRun','caller'),('MsgAddPackage','creator'),('MsgEnablePackage','approver'),('MsgRejectPackage','sender')]:
        clauses.append('{%s:{%s:{eq:"%s"}}}'%(kind,field,who))
    # Unknown auth/session messages can pass an unqualified union predicate on
    # the indexer. Restrict message types, then check participation ourselves.
    types=','.join('{typeUrl:{eq:"'+name+'"}}' for name in
                   ('send','exec','add_package','run','enable_package','reject_package'))
    bounds='block_height:{gt:%d,lt:%d},'%(start-1,upper+1)
    r=graph(key,'{latestBlockHeight getTransactions(where:{'+bounds+cutoff+
               'messages:{_or:['+types+'],value:{_or:['+','.join(clauses)+
               ']}}},order:{heightAndIndex:DESC},limit:'+str(limit)+'){'+FIELDS+'}}')
    if integer(r['latestBlockHeight'])<upper:raise Unavailable('activity')
    rows=r['getTransactions']
    if rows is None:rows=[]
    if type(rows) is not list or len(rows)>limit:raise Unavailable('activity')
    entries=[]
    last=tuple(before) if before else None
    seen=set()
    for tx in rows:
        entry=summary(tx)
        pos=(entry['height'],entry['index'])
        if not start<=pos[0]<=upper or (last is not None and pos>=last) or entry['hash'] in seen:
            raise Unavailable('activity')
        seen.add(entry['hash'])
        last=pos
        # A transaction may have several messages with different participants.
        values=[m.get('value') or {} for m in tx.get('messages') or []]
        if not any(any(v.get(field)==who for field in ('caller','from_address','to_address','creator','approver','sender')) for v in values):
            raise Unavailable('participant')
        entry['received']=any(v.get('to_address')==who for v in values)
        entry['direct']=direct_flow(who,values,entry['ok'])
        entry['swap']=any(v.get('__typename')=='MsgCall' and v.get('caller')==who and
            v.get('pkg_path')==ROUTER and v.get('func') in SWAPS for v in values)
        entries.append(entry)
    if times:add_block_times(key,entries)
    cursor=[entries[-1]['height'],entries[-1]['index']] if len(entries)==limit else [start,0]
    return {'height':upper,'start':start,'entries':entries,'before':cursor if cursor!=[1,0] else None}


def account(key, who, *, times=False):
    if not address(who):
        raise Invalid('address')
    head=tip(key)
    h=head['height']
    result={'chain':head['chain'],'height':h,'time':head['time'],'address':who}
    with ThreadPoolExecutor(4) as pool:
        tasks={'gnot':pool.submit(balances,key,who,h),'gns':pool.submit(grc,key,who,GNS,h),
               'wugnot':pool.submit(grc,key,who,WUG,h),'activity':pool.submit(activity,key,who,times=times)}
        for field,task in tasks.items():
            try:result[field]=task.result()
            except (Unavailable,KeyError,ValueError,TypeError):result[field]=None
    if result['gnot'] is None and result['activity'] is None:
        raise Unavailable('account')
    return result


def included(key, tx, block):
    hdr=block['header']
    if hdr['chain_id']!=network(key)['id'] or int(hdr['height'])!=tx['block_height']:
        return False
    raw=block['data']['txs']
    if not 0<=tx['index']<len(raw):
        return False
    body=b64decode(raw[tx['index']],validate=True)
    return b64encode(hashlib.sha256(body).digest()).decode()==txhash(tx['hash'])


def canonical(key, tx, stamp):
    return {'format':'portleaf.gno.v1','chain':network(key)['id'],'blockTime':stamp,**summary(tx)}


def router_fill(entry, events):
    """A single actual router fill, with the original full token paths."""
    if not entry['ok'] or entry['app']!=ROUTER or entry['action'] not in SWAPS:
        return None
    fills=[]
    expected='ExactInSwap' if entry['action'].startswith('ExactIn') else 'ExactOutSwap'
    for event in events:
        if event.get('pkg_path') not in (ROUTER,ROUTER+'/v1',ROUTER+'/v2') or event.get('type')!=expected:
            continue
        fields=event.get('attrs') or []
        e={a['key']:a['value'] for a in fields}
        if len(e)!=len(fields) or e.get('prevAddr')!=entry['signer']:
            return None
        src,dst=e.get('input'),e.get('output')
        if not isinstance(src,str) or not isinstance(dst,str) or src==dst:return None
        given,received=e.get('resultInputAmount'),e.get('resultOutputAmount')
        if any(not isinstance(v,str) or not re.fullmatch('[1-9][0-9]{0,18}',v) or int(v)>2**63-1 for v in (given,received)):
            return None
        if e.get('exactAmount')!=(given if expected=='ExactInSwap' else received):return None
        fills.append({'from':src,'to':dst,'in':given,'out':received,'event':expected,'source':event['pkg_path']})
    return fills[0] if len(fills)==1 else None


def swap_fill(entry, events):
    """Keep the original v2/v3 receipt format and its exact asset set."""
    fill=router_fill(entry,events)
    known={v:k for k,v in TOKENS.items()}
    if fill and fill['from'] in known and fill['to'] in known:
        fill['from']=known[fill['from']]
        fill['to']=known[fill['to']]
        return fill


def storage_events(base):
    """Gross native lock and release events. A withheld refund is a subset of unlocked value."""
    if 'Events' not in base:return None
    events=base['Events']
    if events is None:events=[]
    if type(events) is not list:return None
    sums=dict(locked=0,unlocked=0,withheld=0,addedBytes=0,removedBytes=0)
    for event in events:
        if type(event) is not dict:return None
        kind=event.get('@type')
        if kind not in ('/tm.StorageDepositEvent','/tm.StorageUnlockEvent'):continue
        if base.get('Error') is not None:return None
        lock=kind=='/tm.StorageDepositEvent'
        delta=event.get('bytes_delta')
        amount=event.get('fee_delta' if lock else 'fee_refund')
        path=event.get('pkg_path')
        if not isinstance(path,str) or not path:return None
        if not isinstance(delta,str) or not re.fullmatch(('' if lock else '-')+'[1-9][0-9]{0,18}',delta):return None
        if not isinstance(amount,str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,18})ugnot',amount):return None
        units=int(amount[:-5])
        size=abs(int(delta))
        if max(units,size)>2**63-1:return None
        if lock:
            sums['locked']+=units
            sums['addedBytes']+=size
        else:
            flag=event.get('refund_withheld')
            if type(flag) is not bool:return None
            sums['unlocked']+=units
            sums['removedBytes']+=size
            if flag:sums['withheld']+=units
    if max(sums.values())>2**63-1:return None
    return {k:str(v) for k,v in sums.items()}


def check_execution(entry,result):
    if int(result['height'])!=entry['height']:
        raise Unavailable('mismatch')
    rows=result['results']['deliver_tx']
    if not 0<=entry['index']<len(rows):
        raise Unavailable('mismatch')
    row=rows[entry['index']]
    base=row['ResponseBase']
    if 'Error' not in base or (base['Error'] is None)!=entry['ok'] or int(row['GasUsed'])!=entry['gas']:
        raise Unavailable('mismatch')
    checks={'txHashMatch':True,'executionMatch':True,'gasMatch':True}
    fill=swap_fill(entry,base.get('Events') or [])
    if fill:checks['swap']=fill
    checks['storage']=storage_events(base)
    return checks


def receipt(key, value, *, execution_view=None):
    h=txhash(value)
    results=graph(key,'{getTransactions(where:{hash:{eq:"'+h+'"}},limit:2){'+FIELDS+'}}')['getTransactions']
    if len(results)!=1 or results[0]['hash']!=h:
        raise Unavailable('missing')
    tx=results[0]
    height=str(integer(tx['block_height']))
    with ThreadPoolExecutor(2) as pool:
        final=pool.submit(rpc,key,'/block_results?height='+height)
        block=rpc(key,'/block?height='+height)['block']
        if not included(key,tx,block):
            raise Unavailable('mismatch')
        row=canonical(key,tx,block['header']['time'])
        row['format']='portleaf.gno.v3'
        result=final.result()
        row['checks']=check_execution(row,result)
        if execution_view:
            events=result['results']['deliver_tx'][row['index']]['ResponseBase'].get('Events') or []
            return dict(record=row,route=execution_view(key,row,events))
        return row


def route(asset):
    if asset not in ('WUGNOT','GNS'):
        raise Invalid('asset')
    src=TOKENS[asset]
    dst=TOKENS['GNS' if asset=='WUGNOT' else 'WUGNOT']
    return src,dst,src+':'+dst+':3000'


def parse_quote(raw, amount):
    m=re.fullmatch(r'\("([0-9]+)" string\)\s+\("([0-9]+)" string\)\s+\(undefined\)',raw.strip())
    if m is None or int(m[1])!=amount or not 0<int(m[2])<=2**63-1:
        raise Unavailable('quote')
    return int(m[2])


def quote(key, asset, amount):
    given=units(amount)
    src,dst,path=route(asset)
    head=tip(key)
    args=(src,dst,str(given),'EXACT_IN',path,'100','1')
    expr=ROUTER+'.DrySwapRoute('+','.join(map(json.dumps,args))+')'
    raw=query(key,'vm/qeval',expr,head['height'])
    out=parse_quote(raw,given)
    return {**head,'asset':asset,'in':str(given),'out':str(out),'path':path,
            'minimum':str((out*995+999)//1000),'router':ROUTER,'method':'DrySwapRoute'}

# The wrapper must be the known package. Stop offering a conversion if its
# implementation changes until its interface and limits have been re-checked.
WRAPPER_DIGEST="c8c23da9f01b7bb7c5daf2766e7cb726143df03eac0e532b628c05135fd125ec"
WRAPPER_CREATOR="g1edq4dugw0sgat4zxcw9xardvuydqf6cgleuc8p"


def wrapper(key):
    head=tip(key)
    with ThreadPoolExecutor(2) as pool:
        code=pool.submit(query,key,"vm/qfile",WUG+"/wugnot.gno",head['height'])
        meta=json.loads(query(key,"vm/qpkgmeta_json",WUG,head['height']))
        checksum=hashlib.sha256(code.result().encode()).hexdigest()
    if meta.get('path')!=WUG or meta.get('creator')!=WRAPPER_CREATOR or meta.get('status')!='live' or \
        meta.get('pending') or checksum!=WRAPPER_DIGEST:
        raise Unavailable("mismatch")
    return {**head,'realm':WUG,'source':checksum}
