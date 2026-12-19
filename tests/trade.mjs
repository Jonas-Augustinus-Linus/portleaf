import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {router,spender} from '../dashboard/chain-data.js'
import {checkId} from '../dashboard/pool-math.js'
import {asset,assets,buildPlan,decimal,inputUnits,makeOrder,main,pairs,parseHandoff,pools,review,wrapper} from '../dashboard/trade-core.js'
import {confirmRecord} from '../dashboard/trade-rpc.js'
import {requireWallet} from '../dashboard/trade-wallet.js'

const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const block={chain:'gnoland-1',time:1800000000,height:900}
const when=block.time, id='f4c29cb54a5328d7'
const standard={from:'GNOT',to:'GNS',id,amount:'1',bps:50}
function setup(changes={}){
  const order=makeOrder({...standard,...changes})
  const q={...block,id:order.id,in:order.size,out:order.size}
  if(order.conversion)Object.assign(q,{from:order.from,to:order.to,method:'conversion'})
  else Object.assign(q,{side:order.side,path:order.path,fee:order.p.fee,method:'DrySwapRoute',
    router,implementation:router+'/v2',routerBps:15,sqrt:String(1n<<96n)})
  const funds={...block,address:who,gnot:'1123000',tokens:'1000000',allowance:'0',token:asset(order.from)}
  const plan=(o={},price={},f={})=>buildPlan({...order,...o},{...q,...price},{...funds,...f},who,when)
  return {order,q,funds,plan}
}

test('ten fixed pools can only use matching paths, scale and exact native or GRC20 amounts',async()=>{
  assert.equal(pools.length,10)
  assert.equal(new Set(pools.map(p=>p.id)).size,10)
  let count=0
  for(const p of pools){
    await checkId(p)
    const routes=[[p.base,p.quote],[p.quote,p.base]]
    if(p.quote==='WUGNOT')routes.push(['GNOT',p.base])
    for(const [from,to] of routes){
      const handoff=parseHandoff('#'+p.id+'-'+from+'-1-10')
      assert.deepEqual(handoff,{from,to,id:p.id,amount:'1',bps:10})
      assert(pairs(from,to).includes(p))
      const {plan}=setup(handoff)
      const {networkInfo,messages}=plan()
      assert.deepEqual(networkInfo,{chainId:main,rpcUrl:'https://rpc.gno.land'})
      assert(messages.every(m=>m.type==='/vm.m_call'&&m.value.caller===who))
      assert.deepEqual(messages.map(m=>m.value.func),[...(from==='GNOT'?['Deposit']:[]),'Approve','ExactInSwapRoute'])
      if(from==='GNOT')assert.deepEqual(messages[0].value,{caller:who,pkg_path:wrapper,send:'1000000ugnot',func:'Deposit',args:[]})
      const grant=messages.at(-2).value,swap=messages.at(-1).value
      assert.equal(grant.pkg_path,assets[asset(from)].slice(0,assets[asset(from)].lastIndexOf('.')))
      assert.deepEqual(grant.args,[...(from==='PERUN'?['PERUN']:[]),spender,'1000000'])
      assert.equal(grant.send+swap.send,'')
      assert.equal(swap.pkg_path,router)
      const src=assets[asset(from)],dst=assets[to]
      assert.deepEqual(swap.args,[src,dst,'1000000',[src,dst,p.fee].join(':'),'100','999000',String(when+120),''])
      const covered=plan({},{},{allowance:'1000000'}).messages
      assert.deepEqual(covered,messages.filter(m=>m.value.func!=='Approve'))
      assert.deepEqual(plan({},{},{allowance:'999999'}).messages,messages)
      count++
    }
  }
  assert.equal(count,25)
})

test('wrapping and unwrapping require one call, no router and no allowance',()=>{
  for(const [from,to,amount,func,size] of [['GNOT','WUGNOT','0.001','Deposit','1000'],['WUGNOT','GNOT','0.000001','Withdraw','1']]){
    const {plan}=setup({from,to,id:'wrap',amount})
    assert.deepEqual(plan().messages,[{type:'/vm.m_call',value:{caller:who,func,pkg_path:wrapper,
      send:func==='Deposit'?size+'ugnot':'',args:func==='Deposit'?[]:[size]}}])
    assert.throws(()=>plan({},{out:'2'}))
    assert.throws(()=>plan({},{to:from}))
  }
})

test('exact decimal and slippage bounds, maximum signed amount, handoff only prefills',()=>{
  assert.equal(decimal(inputUnits('9223372036854,775807')),'9223372036854.775807')
  assert.equal(decimal('0'),'0')
  for(const amount of ['0','0.0000001','1e6','1 2','01','-1','1.','9223372036854.775808',NaN,{},null]){
    assert.throws(()=>inputUnits(amount))
  }
  assert.throws(()=>setup({amount:'0.000999'}),/minDeposit/)
  for(const o of [{from:'LEAF'},{id:'wrap'},{id:'1122334455667788'},{bps:0},{bps:'10'},{bps:500},{from:'WUGNOT',to:'WUGNOT'}]){
    assert.throws(()=>setup(o))
  }
  assert.equal(parseHandoff(''),null)
  assert.deepEqual(parseHandoff('#'+id+'-GNS'),{id,from:'GNS',to:'WUGNOT',bps:50,amount:''})
  for(const link of ['#'+id+'-GNS-0','#'+id+'-GNOT-3-0','#'+id+'-GNS-7-200','#'+id+'-PERUN-1',
    '#'+id+'-GNOT-3-50-'+who,'#'+id+'-GNOT-1?send=1','#'+id+'-GNOT-1-50-1','#1111111111111111-GNS-1']){
    assert.throws(()=>parseHandoff(link))
  }
  const {order,q}=setup()
  assert.deepEqual(review(order,{...q,out:'970000'},when),{impact:3,min:'965150'})
  assert.equal(review(order,{...q,out:'1'},when).min,'1')
  assert.equal(review(order,{...q,out:'1000001'},when).min,'995001')
  assert.equal(review(order,{...q,out:'4000000',sqrt:String(1n<<97n)},when).impact,0)
  const back=setup({from:'GNS',to:'WUGNOT'})
  assert.equal(review(back.order,{...back.q,out:'250000',sqrt:String(1n<<97n)},when).impact,0)
})

test('chain, age, funds and quote identity are required, never trust a remote transaction',()=>{
  const {plan}=setup()
  for(const fail of [{chain:'onyx-1'},{time:when-46},{time:when+11},{height:0},{routerBps:101},{routerBps:-1},
    {fee:100},{id:pools[1].id},{side:'sell'},{sqrt:'0'},{sqrt:String(1n<<160n)},{out:'-1'},{out:'0'},
    {in:'900000'},{router:wrapper},{method:'DrySwap'},{implementation:router+'/v3'},{path:'unexpected'}]){
    assert.throws(()=>plan({},fail))
  }
  for(const f of [{height:899},{address:spender},{token:'GNS'},{time:when-46},{chain:'onyx-1'},{allowance:'-1'},
    {gnot:'999999'},{gnot:'1000000'}])assert.throws(()=>plan({},{},f))
  assert.throws(()=>setup({from:'WUGNOT'}).plan({},{},{tokens:'999999'}),/shortBalance/)
  assert.throws(()=>setup({from:'WUGNOT'}).plan({},{},{gnot:'0'}),/needGas/)
  assert.deepEqual(plan({spender,src:'other',size:'8',path:'bad'},{messages:['ignored'],spender:who}),plan())
  assert.throws(()=>requireWallet({}),/usePublic/)
})

test('a transaction ID is never a successful receipt without a matching block and fill',()=>{
  const {order}=setup()
  const hash='ab'.repeat(32)
  const tx={hash,order,address:who,messages:3,min:'995000'}
  const record={format:'portleaf.gno.v3',chain:main,hash:Buffer.from(hash,'hex').toString('base64'),height:931,
    signer:who,messages:3,app:router,action:'ExactInSwapRoute',ok:true,checks:{txHashMatch:true,executionMatch:true,gasMatch:true}}
  const route={paid:{path:order.src,amount:'1000000'},received:{path:order.dst,amount:'995000'}}
  assert.deepEqual(confirmRecord({record,route},tx),{ok:true,height:931,received:'995000'})
  for(const patch of [{signer:spender},{hash:'aa'.repeat(32)},{messages:2},{chain:'onyx-1'},
    {app:wrapper},{action:'Approve'},{checks:{}},{height:0},{ok:null}]){
    assert.throws(()=>confirmRecord({record:{...record,...patch},route},tx))
  }
  for(const change of [{received:{path:order.dst,amount:'994999'}},{received:{path:order.src,amount:'1000000'}},
    {paid:{path:order.src,amount:'1'}}])assert.throws(()=>confirmRecord({record,route:{...route,...change}},tx))
  assert.throws(()=>confirmRecord({record},tx))
  assert.deepEqual(confirmRecord({record:{...record,ok:false}},tx),{ok:false,height:931})
  const wrap=setup({to:'WUGNOT',id:'wrap'}).order
  const w={...record,app:wrapper,messages:1,action:'Deposit',coins:'1000000ugnot'}
  assert.deepEqual(confirmRecord({record:w},{...tx,order:wrap,messages:1}),{ok:true,height:931})
  assert.throws(()=>confirmRecord({record:{...w,coins:'1ugnot'}},{...tx,order:wrap,messages:1}))
})

test('trade translations use identical keys and placeholders in five languages',async()=>{
  const load=async code=>JSON.parse(await readFile(new URL('../dashboard/trade-'+code+'.json',import.meta.url)))
  const en=await load('en')
  const fields=s=>(s.match(/\{\w+\}/g)||[]).sort()
  const page=await readFile(new URL('../dashboard/trade.html',import.meta.url),'utf8')
  for(const [,k] of page.matchAll(/data-t="(\w+)"/g))assert(en[k])
  for(const c of ['ko','es','fr','de']){
    const d=await load(c)
    assert.deepEqual(Object.keys(d).sort(),Object.keys(en).sort())
    for(const [k,v] of Object.entries(d)){
      assert(v.trim().length>0)
      assert.deepEqual(fields(v),fields(en[k]))
    }
  }
})
