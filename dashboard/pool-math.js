// Quote data never supplies wallet messages, an approval target, or an RPC endpoint.
import {address,chains,minimum,networkInfo,router,spender} from './chain-data.js'

import {wug,gns,bubble,symbol,integer,validScale,requireThat,toUnits,canonical,poolId} from './pool-amounts.js'
export {toUnits} from './pool-amounts.js'

const factory='gno.land/r/demo/defi/grc20factory'
const checked={
  main:new Set([wug,gns,bubble,'gno.land/r/nym-thegnomic001/gnomic.GNOMIC','gno.land/r/nym-wizards001/drop.WIZ',factory+'.PERUN']),
  onyx:new Set([wug,gns,'gno.land/r/nym-bobkit001/bricks/v0.BRICK',
    'gno.land/r/g14czcnuxrsl9erkuwzh406rc73629rg7swqymqs/tusd.tUSD',
    'gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astro_token.ASTRO',
    'gno.land/r/g1t8yrksdm32y64qltyfsccj4xxw53dm7elmvwdh/imara/v2.IMD',
    'gno.land/r/g1wsvjgk5q9le7hmu6pfncde0x3ps9z5ssuxca54/vpts.VPTS',
    'gno.land/r/g1zascal5l8qyq6a3nsxgh3mms8s39t74yy0fchh/dxv.DXV'])
}
const now=()=>Math.floor(Date.now()/1000)
const protectedNames=new Set(['GNOT','UGNOT',...Object.values(checked).flatMap(paths=>[...paths].map(p=>symbol(p).toUpperCase()))])

export async function checkId(p){
  requireThat(p.id===await poolId(p.path))
}

export function route(p,key,side){
  requireThat(Object.hasOwn(checked,key)&&['buy','sell'].includes(side),'wrongChain')
  const check=canonical(p.path)
  requireThat(check&&check.fee===p.fee&&check.inverse===p.inverse&&/^[0-9a-f]{16}$/.test(p.id))
  const {a,b,fee}=check
  function asset(path,label,d){
    const known=checked[key].has(path)
    requireThat(symbol(path)===label&&validScale(d)&&(!known||d===6))
    const pkg=path.slice(0,path.lastIndexOf('.'))
    const collision=!known&&protectedNames.has(label.toUpperCase())
    const spend=known||(key==='main'&&pkg===factory&&!collision)
    return {path,label,d,pkg,known,collision,spend}
  }
  const base=asset(p.inverse?b:a,p.base,p.baseDecimals)
  const quote=asset(p.inverse?a:b,p.quote,p.quoteDecimals)
  const [src,dst]=side==='buy'?[quote,base]:[base,quote]
  return {src,dst,path:src.path+':'+dst.path+':'+fee,unreviewed:!src.known||!dst.known,
    enabled:src.spend&&!dst.collision&&src.label.toUpperCase()!==dst.label.toUpperCase()}
}

export function verifyPoolQuote(p,key,side,raw,q,when=now()){
  const path=route(p,key,side)
  requireThat(q.chain===chains[key],'wrongChain')
  requireThat(q.id===p.id&&q.side===side&&q.path===path.path&&q.fee===p.fee&&
    q.method==='DrySwapRoute'&&q.router===router&&q.implementation===router+'/v2'&&
    q.in===toUnits(raw,path.src.d)&&integer(q.out)&&Number.isInteger(q.routerBps)&&q.routerBps>=0&&q.routerBps<=10000)
  requireThat(Number.isSafeInteger(q.time)&&q.time>0&&when>=q.time-10&&when<=q.time+45&&
    Number.isSafeInteger(q.height)&&q.height>0,'expired')
  return path
}

export function options(p,pairs,key,side,q){
  const {src,dst}=route(p,key,side)
  if(!Array.isArray(q.alternatives)||q.alternatives.length>3)return []
  return q.alternatives.filter(r=>{
    const alt=pairs.find(a=>a.id===r?.id)
    if(!alt||alt.id===p.id||alt.fee!==r.fee||!integer(r.out))return false
    const check=route(alt,key,side)
    return check.src.path===src.path&&check.dst.path===dst.path&&check.src.d===src.d&&check.dst.d===dst.d&&check.path===r.path
  }).sort((a,b)=>BigInt(b.out)>BigInt(a.out)?1:BigInt(b.out)<BigInt(a.out)?-1:0)
}

export function verifyFunds(funds,who,key,p,src,q,when=now()){
  requireThat(funds.address===who&&funds.chain===chains[key]&&funds.id===p.id&&funds.token===src.path&&
    Number.isSafeInteger(funds.time)&&funds.time>=when-45&&funds.time<=when+10&&
    Number.isSafeInteger(funds.height)&&funds.height>=q.height)
  requireThat(integer(funds.gnot)&&integer(funds.available)&&BigInt(funds.available)>=BigInt(q.in),'shortBalance')
}

export function poolPlan({p,key,side,raw,q,who,bps,accepted=false},when=now()){
  requireThat(address(who),'badAddress')
  const path=verifyPoolQuote(p,key,side,raw,q,when)
  requireThat(path.enabled&&(!path.unreviewed||accepted===true))
  const {src,dst}=path
  const call=(pkg_path,func,args)=>({type:'/vm.m_call',value:{caller:who,send:'',pkg_path,func,args}})
  const approval=src.pkg===factory?[src.label,spender,q.in]:[spender,q.in]
  return {networkInfo:networkInfo(key),messages:[
    call(src.pkg,'Approve',approval),
    call(router,'ExactInSwapRoute',[src.path,dst.path,q.in,path.path,'100',minimum(q.out,bps),String(q.time+120),''])
  ]}
}
