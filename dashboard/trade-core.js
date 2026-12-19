// Only this fixed catalogue can select a mainnet message. A DEX listing,
// ticker, URL or quote provider cannot add an asset, contract or recipient.
import {address,chains,demand,minimum,networkInfo,now,router,spender,unpackHash} from './chain-data.js'
import {poolPlan,route,verifyPoolQuote} from './pool-math.js'
import {wug,gns,bubble,integer,toUnits,canonical} from './pool-amounts.js'

export const main=chains.main
export const wrapper='gno.land/r/gnoland/wugnot'
export const assets=Object.freeze({
  WUGNOT:wug,GNS:gns,BUBBLE:bubble,
  GNOMIC:'gno.land/r/nym-thegnomic001/gnomic.GNOMIC',
  PERUN:'gno.land/r/demo/defi/grc20factory.PERUN'
})
export const asset=k=>k==='GNOT'?'WUGNOT':k
export const community=k=>!['GNOT','WUGNOT','GNS'].includes(k)
const pathFor=(a,b,fee)=>[assets[a],assets[b]].sort().join(':')+':'+fee
export const pools=Object.freeze([
  ['f4c29cb54a5328d7','GNS','WUGNOT',3000],
  ['96c1ae2afd7eec65','BUBBLE','WUGNOT',3000],
  ['52be8152ac66c1b3','GNOMIC','WUGNOT',3000],
  ['fc22d906a6e522c7','GNOMIC','WUGNOT',10000],
  ['769ade396df1998a','GNOMIC','GNS',10000],
  ['fc20d9c1740fd1e8','GNOMIC','BUBBLE',10000],
  ['933111666f1f8ba4','PERUN','WUGNOT',10000],
  ['1a325bd6e6b3a325','PERUN','GNS',10000],
  ['a167549d3e466def','PERUN','GNOMIC',10000],
  ['c89c00f953e8cb9e','PERUN','BUBBLE',10000]
].map(([id,base,quote,fee])=>{
  const path=pathFor(base,quote,fee)
  return Object.freeze({id,base,quote,fee,path,baseDecimals:6,quoteDecimals:6,inverse:canonical(path).inverse})
}))
export const pairs=(from,to)=>pools.filter(p=>
  (p.base===asset(from)&&p.quote===to)||(p.quote===asset(from)&&p.base===to))
export const tolerances=Object.freeze([10,50,100])

export function decimal(value){
  demand(value==='0'||integer(value),'badAmount')
  const digits=value.padStart(7,'0')
  const fraction=digits.slice(-6).replace(/0+$/,'')
  return digits.slice(0,-6)+(fraction?'.'+fraction:'')
}
export function inputUnits(raw){
  demand(typeof raw==='string'&&/^(0|[1-9]\d{0,12})([.,]\d{1,6})?$/.test(raw),'badAmount')
  return toUnits(raw.replace(',','.'),6)
}

export function makeOrder({from,to,id,amount,bps}){
  const size=inputUnits(amount)
  demand(tolerances.includes(bps))
  if(from==='GNOT')demand(BigInt(size)>=1000n,'minDeposit')
  const draft={from,to,id,amount:decimal(size),size,bps}
  if(id==='wrap'){
    demand((from==='GNOT'&&to==='WUGNOT')||(from==='WUGNOT'&&to==='GNOT'))
    return Object.freeze({...draft,conversion:true})
  }
  const p=pairs(from,to).find(pool=>pool.id===id)
  demand(p,'unknownPool')
  const side=p.base===asset(from)?'sell':'buy'
  const {src,dst,path,enabled,unreviewed}=route(p,'main',side)
  demand(enabled&&!unreviewed&&src.path===assets[asset(from)]&&dst.path===assets[to])
  return Object.freeze({...draft,conversion:false,p,side,src:src.path,dst:dst.path,path})
}

// A handoff can ONLY prefill a form. No caller, approval, deadline or network
// is accepted. Malformed handoffs are not silently turned into other trades.
export function parseHandoff(hash){
  if(!hash)return null
  demand(typeof hash==='string'&&hash.length<=76,'badLink')
  const m=/^#([a-f0-9]{16})-(GNOT|WUGNOT|GNS|BUBBLE|GNOMIC|PERUN)(?:-(\d{1,13}(?:\.\d{1,6})?)(?:-(10|50|100))?)?$/.exec(hash)
  demand(m,'badLink')
  const [,id,from,amount='',slip='50']=m
  const p=pools.find(v=>v.id===id)
  demand(p&&(p.base===asset(from)||p.quote===asset(from)),'badLink')
  if(amount)inputUnits(amount)
  return {id,from,to:p.base===asset(from)?p.quote:p.base,amount,bps:Number(slip)}
}

export function fresh(data,when=now()){
  demand(data?.chain===main&&Number.isSafeInteger(data.height)&&data.height>0,'wrongChain')
  demand(Number.isSafeInteger(data.time)&&data.time>0&&when>=data.time-10&&when<=data.time+45,'expired')
}
export function review(order,q,when=now()){
  fresh(q,when)
  demand(q.in===order.size&&q.id===order.id&&integer(q.out))
  if(order.conversion){
    demand(q.method==='conversion'&&q.from===order.from&&q.to===order.to&&q.in===q.out)
    return {min:q.out,impact:0}
  }
  verifyPoolQuote(order.p,'main',order.side,order.amount,q,when)
  demand(q.routerBps<=100&&q.router===router&&q.path===order.path,'changed')
  demand(typeof q.sqrt==='string'&&/^[1-9]\d{0,48}$/.test(q.sqrt)&&BigInt(q.sqrt)<(1n<<160n))
  // Compare effective output against the last pool tick. All eligible
  // assets have six display decimals. Use integers for every contract limit.
  const ratio=BigInt(q.sqrt)**2n, scale=1n<<192n
  const forward=order.path===order.p.path
  const ref=BigInt(q.in)*(forward?ratio:scale)
  const actual=BigInt(q.out)*(forward?scale:ratio)
  const impact=Number((ref-actual)*10000n/ref)/100
  return {min:minimum(q.out,order.bps),impact}
}

export function enough(order,q,funds,who,when=now()){
  fresh(funds,when)
  demand(address(who)&&funds.address===who,'walletChanged')
  demand(funds.height>=q.height&&funds.token===asset(order.from),'expired')
  for(const v of [funds.gnot,funds.tokens,funds.allowance])demand(v==='0'||integer(v))
  const native=order.from==='GNOT'
  demand(BigInt(native?funds.gnot:funds.tokens)>=BigInt(order.size),'shortBalance')
  demand(BigInt(funds.gnot)>(native?BigInt(order.size):0n),'needGas')
}

// Build from the reviewed values again immediately before calling Adena.
// One transaction, one sender, no MsgRun, bank transfers or remote code.
export function buildPlan(draft,q,funds,who,when=now()){
  const order=makeOrder(draft)
  review(order,q,when)
  enough(order,q,funds,who,when)
  const deposit=order.from==='GNOT'
  const convert=()=>({type:'/vm.m_call',value:{caller:who,pkg_path:wrapper,
    func:deposit?'Deposit':'Withdraw',send:deposit?order.size+'ugnot':'',args:deposit?[]:[order.size]}})
  const messages=[]
  if(deposit||order.conversion)messages.push(convert())
  if(!order.conversion){
    const [grant,swap]=poolPlan({p:order.p,key:'main',side:order.side,raw:order.amount,q,who,bps:order.bps},when).messages
    demand(grant.value.args.at(-2)===spender&&grant.value.args.at(-1)===order.size)
    if(BigInt(funds.allowance)<BigInt(order.size))messages.push(grant)
    messages.push(swap)
  }
  return {networkInfo:networkInfo('main'),messages}
}

export function hashHex(input){
  return Array.from(atob(unpackHash(input)),x=>x.charCodeAt(0).toString(16).padStart(2,'0')).join('')
}
