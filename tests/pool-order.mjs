import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {router,spender} from '../dashboard/connect.js'
import {checkId,options,poolPlan,route,toUnits,verifyFunds,verifyPoolQuote} from '../dashboard/pool-math.js'

const W='gno.land/r/gnoland/wugnot.wugnot'
const G='gno.land/r/gnoswap/gns.GNS'
const factory='gno.land/r/demo/defi/grc20factory'
const unknown='gno.land/r/example/project.FERN'
const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,16)
const now=1800000000

function pair(asset=G,fee=3000,decimals=6){
  const path=[asset,W].sort().join(':')+':'+fee
  return {id:hash(path),path,inverse:W<asset,base:asset.split('.').at(-1),quote:'WUGNOT',fee,baseDecimals:decimals,quoteDecimals:6}
}
function order(asset=G,side='buy',fee=3000,decimals=6){
  const p=pair(asset,fee,decimals)
  return {p,key:'main',side,raw:'1',who,bps:50,q:{chain:'gnoland-1',height:500,time:now,id:p.id,side,fee,
    method:'DrySwapRoute',router,implementation:router+'/v2',routerBps:15,
    path:(side==='buy'?[W,asset]:[asset,W]).join(':')+':'+fee,in:'1'+'0'.repeat(side==='buy'?6:decimals),out:'1000001'}}
}

test('base units are exact for 0–18 decimals and bounded by signed 64-bit amounts',()=>{
  for(let d=0;d<=18;d++){
    const unit=d?'0.'+'0'.repeat(d-1)+'1':'1'
    assert.equal(toUnits(unit,d),'1')
    assert.equal(toUnits('1',d),String(10n**BigInt(d)))
    assert.throws(()=>toUnits('0.'+'0'.repeat(d)+'1',d))
  }
  assert.equal(toUnits('9.223372036854775807',18),'9223372036854775807')
  for(const x of ['9.223372036854775808','01','1e6','-1','',true,' 1','1,2','0','0.0','1.','0x1']){
    assert.throws(()=>toUnits(x,18))
  }
  for(const d of [-1,1.5,19,null,undefined])assert.throws(()=>toUnits('1',d))
})
test('buy and sell exact approval follow the selected direction at every tier',async()=>{
  for(const fee of [100,500,3000,10000])for(const side of ['buy','sell']){
    const o=order(factory+'.PERUN',side,fee)
    await checkId(o.p)
    const tx=poolPlan(o,now)
    assert.deepEqual(tx.networkInfo,{chainId:'gnoland-1',rpcUrl:'https://rpc.gno.land'})
    assert.equal(tx.messages.length,2)
    const [approve,swap]=tx.messages.map(v=>v.value)
    assert.equal(approve.pkg_path,side==='buy'?W.slice(0,-7):factory)
    assert.deepEqual(approve.args,side==='buy'?[spender,'1000000']:['PERUN',spender,'1000000'])
    assert.equal(approve.func,'Approve')
    assert.equal(swap.pkg_path,router)
    assert.equal(swap.func,'ExactInSwapRoute')
    assert.deepEqual(swap.args,[...o.q.path.split(':').slice(0,2),o.q.in,o.q.path,'100','995001',String(now+120),''])
    assert.ok(tx.messages.every(m=>m.type==='/vm.m_call'&&m.value.caller===who&&m.value.send===''))
  }
})
test('quote verification fails on network, time, route, amount or signer changes',async()=>{
  const o=order()
  assert.ok(poolPlan(o,now+45))
  await assert.rejects(checkId({...o.p,id:'0'.repeat(16)}))
  for(const when of [now+46,now-11])assert.throws(()=>poolPlan(o,when))
  for(const [k,bad] of Object.entries({id:'x',path:o.q.path+'0',method:'Fake',chain:'onyx-1',side:'sell',
    router:'x',implementation:router+'/v3',height:-1,fee:500,time:'1',in:'1',out:'0',routerBps:10001})){
    assert.throws(()=>poolPlan({...o,q:{...o.q,[k]:bad}},now))
  }
  for(const patch of [{who:who+'x'},{side:'sell'},{bps:0},{raw:'2'},{key:'__proto__'}])
    assert.throws(()=>poolPlan({...o,...patch},now))
  for(const patch of [{inverse:false},{base:'MIMIC'},{baseDecimals:0},{quoteDecimals:8},{path:o.p.path+'"'},{fee:100}])
    assert.throws(()=>poolPlan({...o,p:{...o.p,...patch}},now))
})
test('arbitrary token realms cannot receive spending approval or impersonate a known asset',()=>{
  const buy=order(unknown,'buy',500,8)
  assert.ok(verifyPoolQuote(buy.p,buy.key,buy.side,buy.raw,buy.q,now).unreviewed)
  assert.throws(()=>poolPlan(buy,now))
  const good=poolPlan({...buy,accepted:true},now)
  assert.equal(good.messages[0].value.pkg_path,'gno.land/r/gnoland/wugnot')
  assert.throws(()=>poolPlan({...order(unknown,'sell',500,8),accepted:true},now))
  for(const ticker of ['gns','WUGNOT','GNOT','PeRuN']){
    assert.throws(()=>poolPlan({...order(unknown.split('.FERN')[0]+'.'+ticker),accepted:true},now))
  }
  const fresh=order(factory+'.NEW','sell',10000,8)
  const tx=poolPlan({...fresh,accepted:true},now)
  assert.deepEqual(tx.messages[0].value.args,['NEW',spender,'100000000'])
})
test('only same-token, same-direction alternatives are shown',()=>{
  const o=order(),good=order(G,'buy',10000),different=order(factory+'.PERUN')
  const {p,key,side,q}=o
  const pairs=[p,good.p,different.p]
  const alt={id:good.p.id,path:good.q.path,fee:good.p.fee,out:'1000002'}
  q.alternatives=[alt,different.q,{...alt,path:q.path}]
  assert.deepEqual(options(p,pairs,key,side,q),[alt])
  assert.deepEqual(options(p,pairs,key,'sell',q),[])
  assert.equal(route(p,key,side).path,q.path)
})
test('review requires fresh, matching balances and gas',()=>{
  const {p,key,q,side}=order()
  const {src}=route(p,key,side)
  const funds={id:p.id,address:who,chain:q.chain,token:W,available:q.in,gnot:'1',time:now,height:q.height}
  verifyFunds(funds,who,key,p,src,q,now)
  for(const patch of [{id:'x'},{address:'x'},{chain:'onyx-1'},{token:G},{available:'1'},{gnot:'0'},{time:now-46},{height:499}]){
    assert.throws(()=>verifyFunds({...funds,...patch},who,key,p,src,q,now))
  }
})
