// Browser -> fixed public RPC. No wallet secret, signed bytes or broadcast
// method cross this adapter. The only non-RPC read is an optional receipt.
import {address,demand,origins,router,spender,now} from './chain-data.js'
import {checkId} from './pool-math.js'
import {main,assets,asset,makeOrder,fresh,review,hashHex,wrapper} from './trade-core.js'

const registry='gno.land/r/nt/grc20reg/v0', market='gno.land/r/gnoswap/pool'
const files={
  WUGNOT:['wugnot.gno','c8c23da9f01b7bb7c5daf2766e7cb726143df03eac0e532b628c05135fd125ec'],
  GNS:['gns.gno','f375140318372cba1d640b4cf2f52f19e62dd17a991fce3814e147134785511f'],
  GNOMIC:['token.gno','a8f5605d51eb5d2022509a3a9fb6b3f82c329fb9859e656dd7676a8b5158bc6f'],
  BUBBLE:['wbubble.gno','8aa548beae9762ec42f304866b96249b018380d284984d08a7cdb633a2873681'],
  PERUN:['grc20factory.gno','0a66477889e272bee762233c94bc4b25c807356a3e3c769b7dc5b7faa53e1404']
}
const entrypoints=[
  [router+'/proxy.gno','d531a774bab206cc4f248502c9dd251aa844a49442d46642aed09a9a1af70975'],
  [router+'/v2/exact_in.gno','0d8f8952a1831482b8025c49e28902226012c7d9ed5533e47d043d5586e58115']
]
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const utf8=new TextEncoder()
const problem=why=>{throw Error(why)}
const scalar=s=>s==='0'||(typeof s==='string'&&/^[1-9][0-9]{0,18}$/.test(s)&&BigInt(s)<(1n<<63n))

async function request(url,options={},signal){
  const controller=new AbortController(),cancel=()=>controller.abort()
  if(signal?.aborted)problem('offline')
  signal?.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(cancel,15000)
  try{
    const r=await fetch(url,{...options,signal:controller.signal,credentials:'omit',
      referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'})
    if(!r.ok)problem('offline')
    const body=await r.text()
    if(body.length>131072)problem('offline')
    return JSON.parse(body)
  }catch{problem('offline')}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
}
export async function head(signal){
  const r=(await request(origins.main+'/status',{},signal))?.result
  const sync=r?.sync_info
  demand(r?.node_info?.network===main&&sync?.catching_up===false,'wrongChain')
  const h={chain:main,height:Number(sync.latest_block_height),time:Math.floor(Date.parse(sync.latest_block_time)/1000)}
  fresh(h)
  return h
}
async function query(h,path,expression,signal,reason='offline'){
  const url=origins.main+'/abci_query?path='+encodeURIComponent(JSON.stringify(path))+
    '&data=0x'+hex(utf8.encode(expression))+'&height='+h.height
  const r=(await request(url,{},signal))?.result?.response
  const base=r?.ResponseBase
  demand(base&&base.Error===null&&typeof base.Data==='string'&&[0,h.height].includes(Number(r.Height)),reason)
  try{return Uint8Array.from(atob(base.Data),c=>c.charCodeAt(0))}
  catch{problem(reason)}
}
async function read(h,path,expr,signal,why){
  return new TextDecoder('utf-8',{fatal:true}).decode(await query(h,path,expr,signal,why)).trim()
}
async function dry(h,order,signal){
  const expr=router+'.func()(string,uint64,string){a,b,e:=DrySwapRoute("'+order.src+'","'+order.dst+
    '","'+order.size+'","EXACT_IN","'+order.path+'","100","1");if e!=nil{panic("quote")};return a+","+b,GetSwapFee(),GetImplementationPackagePath()}()'
  const raw=await read(h,'vm/qeval',expr,signal,'noQuote')
  const m=/^\("([1-9]\d{0,18}),([1-9]\d{0,18})" string\)\s+\((\d{1,5}) uint64\)\s+\("([^"]+)" string\)$/.exec(raw)
  demand(m&&m[1]===order.size&&scalar(m[2]),'noQuote')
  demand(m[4]===router+'/v2'&&Number(m[3])<=100,'changed')
  return {in:m[1],out:m[2],routerBps:Number(m[3]),implementation:m[4]}
}
async function price(h,p,signal){
  const data=await read(h,'vm/qeval',market+'.GetSlot0SqrtPriceX96("'+p.path+'")',signal,'noQuote')
  const m=/^\("([1-9]\d{0,48})" string\)\s+\(undefined\)$/.exec(data)
  demand(m,'noQuote')
  return m[1]
}

export async function getQuote(draft,signal){
  const order=makeOrder(draft)
  const h=await head(signal)
  if(order.conversion)return Object.freeze({...h,id:'wrap',from:order.from,to:order.to,
    method:'conversion',in:order.size,out:order.size})
  await checkId(order.p)
  const [result,sqrt]=await Promise.all([dry(h,order,signal),price(h,order.p,signal)])
  const q=Object.freeze({...h,...result,id:order.id,side:order.side,path:order.path,fee:order.p.fee,
    method:'DrySwapRoute',router,sqrt})
  review(order,q)
  return q
}

// Repeat the simulation against the last balance block before prompting.
// This can veto a request but cannot change the user's reviewed minimum.
export async function recheckQuote(checked,h,signal){
  const {order,q,min,impact}=checked
  if(order.conversion||q.height===h.height)return
  const [result,sqrt]=await Promise.all([dry(h,order,signal),price(h,order.p,signal)])
  const current={...q,...result,height:h.height,time:h.time,sqrt}
  const latest=review(order,current)
  demand(result.routerBps===q.routerBps&&BigInt(result.out)>=BigInt(min)&&
    (latest.impact<3||impact>=3),'reviewAgain')
}

async function bank(h,who,signal){
  const values=JSON.parse(await read(h,'bank/balances/'+who,'',signal))
  demand(typeof values==='string')
  const m=values.split(',').filter(s=>s.endsWith('ugnot'))
  const value=m.length?m[0].slice(0,-5):'0'
  demand(m.length<=1&&scalar(value))
  return value
}
async function grc(h,who,token,signal){
  const expr=registry+'.func()(int64,int64){t:=MustGet("'+assets[token]+'");a:=address("'+who+
    '");return t.BalanceOf(a),t.Allowance(a,address("'+spender+'"))}()'
  const raw=await read(h,'vm/qeval',expr,signal)
  const m=/^\((\d{1,19}) int64\)\s+\((\d{1,19}) int64\)$/.exec(raw)
  demand(m&&scalar(m[1])&&scalar(m[2]))
  return {tokens:m[1],allowance:m[2]}
}
export async function getFunds(who,from,signal){
  demand(address(who),'badAddress')
  const token=asset(from)
  demand(Object.hasOwn(assets,token))
  const h=await head(signal)
  const [gnot,grc20]=await Promise.all([bank(h,who,signal),grc(h,who,token,signal)])
  fresh(h)
  return Object.freeze({...h,address:who,token,gnot,...grc20})
}

// Only on review. Compare the exact entry-point files to the versions
// checked in this release. This is a change detector, not an audit of every
// dependency. User-controlled text is never interpreted as Gno source.
export async function verifyCode(draft,h,signal){
  const order=makeOrder(draft)
  fresh(h)
  const tokenFiles=[...new Set([asset(order.from),asset(order.to)])].map(k=>{
    const [name,expected]=files[k],path=assets[k]
    return [path.slice(0,path.lastIndexOf('.'))+'/'+name,expected]
  })
  if(!order.conversion)tokenFiles.push(...entrypoints)
  await Promise.all(tokenFiles.map(async([path,expected])=>{
    const bytes=await query(h,'vm/qfile',path,signal,'changed')
    const actual=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
    demand(actual===expected,'changed')
  }))
  fresh(h)
}

export function confirmRecord(data,tx){
  const row=data?.record,checks=row?.checks
  demand(row?.format==='portleaf.gno.v3'&&row.chain===main&&hashHex(row.hash)===tx.hash&&
    row.signer===tx.address&&row.messages===tx.messages&&Number.isSafeInteger(row.height)&&
    row.height>0&&typeof row.ok==='boolean'&&checks?.txHashMatch===true&&
    checks.executionMatch===true&&checks.gasMatch===true,'noMatch')
  const order=makeOrder(tx.order)
  if(order.conversion){
    const deposit=order.from==='GNOT'
    demand(row.app===wrapper&&row.action===(deposit?'Deposit':'Withdraw')&&
      (!deposit||row.coins===order.size+'ugnot'),'noMatch')
    return {height:row.height,ok:row.ok}
  }
  demand(row.app===router&&row.action==='ExactInSwapRoute','noMatch')
  if(!row.ok)return {height:row.height,ok:false}
  const route=data.route
  demand(route?.paid?.path===order.src&&route.received?.path===order.dst&&route.paid.amount===order.size&&
    scalar(route.received.amount)&&BigInt(route.received.amount)>=BigInt(tx.min),'noMatch')
  return {height:row.height,ok:true,received:route.received.amount}
}
export async function checkReceipt(tx,signal){
  demand(/^[a-f0-9]{64}$/.test(tx.hash),'badHash')
  const data=await request('/live/record',{method:'POST',headers:{'Content-Type':'application/json','X-Portleaf':'dashboard'},
    body:JSON.stringify({chain:'main',hash:tx.hash,view:'pool'})},signal)
  return confirmRecord(data,tx)
}
