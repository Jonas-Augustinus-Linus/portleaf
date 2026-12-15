import {test} from 'node:test'
import assert from 'node:assert/strict'
import {address,units,minimum,wrapPlan,plan,checkQuote,submit,connect,sendPlan,unpackHash,receiptVersion} from '../dashboard/connect.js'
const user='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const other='g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'
const path='gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000'
const quote={chain:'onyx-1',asset:'WUGNOT',in:'1000000',out:'4000000',minimum:'3980000',height:450,time:20000,path,router:'gno.land/r/gnoswap/router',method:'DrySwapRoute'}
const hash=Buffer.alloc(32,21).toString('base64')
function fake(){
 const calls=[]
 const ext={AddEstablish:async(...a)=>({status:'success'}), GetAccount:async()=>({status:'success',data:{address:user,chainId:'onyx-1'}}),DoContract:async req=>{
 calls.push(req)
 return {status:'success',data:{hash,height:'83'}}
 }}
 return {calls,ext}
}
test('addresses and decimals',()=>{
 assert.ok(address(user)&&address(other))
 assert.ok(!address(user.slice(0,-1)+'u'))
 assert.equal(units('452.000043'),452000043n)
 for(const a of ['0','1e4','2.0010000','-0.02','1,3','2 ','0x1',null])assert.throws(()=>units(a))
})
test('reject a different quote or stale data',()=>{
 assert.ok(checkQuote(quote,'onyx','WUGNOT','1',20000))
 for(const patch of [{in:'79'},{minimum:'1'},{asset:'GNS'},{chain:'gnoland-1'},{height:0},{time:19800},{time:20100},{router:'gno.land/r/other'},{path:'any'},{out:'1234'},{method:'Swap'}]){
  assert.throws(()=>checkQuote({...quote,...patch},'onyx','WUGNOT','1',20000))
 }
})
test('only exact approvals and fixed router',()=>{
 const tx=plan(quote,user,'onyx','WUGNOT','1',20000)
 assert.equal(tx.messages.length,2)
 assert.equal(tx.messages[0].value.func,'Approve')
 assert.equal(tx.messages[0].value.args[1],'1000000')
 assert.equal(tx.messages[0].value.args[0],'g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp')
 assert.equal(tx.messages[1].value.func,'ExactInSwapRoute')
 assert.equal(tx.messages[1].value.args[5],'3980000')
 assert.equal(tx.messages[1].value.args[6],'20120')
 assert.deepEqual(tx.messages.map(m=>m.value.send),['',''])
})
test('bank send uses exact base units and rejects self transfers',()=>{
 const tx=sendPlan(user,other,'0.12','onyx')
 assert.equal(tx.messages[0].value.amount,'120000ugnot')
 assert.throws(()=>sendPlan(user,user,'1','onyx'))
 assert.throws(()=>sendPlan(user,other,'1','unknown'))
})
test('no submission on account or chain change',async()=>{
 const {calls,ext}=fake()
 assert.equal(await connect(ext,'onyx'),user)
 await assert.rejects(()=>connect(ext,'main'))
 await assert.rejects(()=>submit(ext,'main',user,()=>sendPlan(user,other,'0.1','main')))
 await assert.rejects(()=>submit(ext,'onyx',other,()=>sendPlan(other,user,'0.1','onyx')))
 assert.equal(calls.length,0)
})
test('wallet response is not a final receipt',async()=>{
 const {calls,ext}=fake()
 const r=await submit(ext,'onyx',user,()=>sendPlan(user,other,'0.1','onyx'))
 assert.deepEqual(r,{hash,chain:'onyx-1'})
 assert.equal(calls.length,1)
 assert.equal(calls[0].networkInfo.chainId,'onyx-1')
 ext.DoContract=async()=>({status:'failure',data:{hash}})
 await assert.rejects(()=>submit(ext,'onyx',user,()=>sendPlan(user,other,'0.1','onyx')))
 assert.equal(unpackHash(hash),hash)
 assert.equal(unpackHash(Buffer.from(hash,'base64').toString('hex')),hash)
 assert.throws(()=>unpackHash('bad'))
})

test('wrapper source, amount, method and freshness are pinned',()=>{
 const d={chain:'onyx-1',height:11,time:312,realm:'gno.land/r/gnoland/wugnot',
   source:'c8c23da9f01b7bb7c5daf2766e7cb726143df03eac0e532b628c05135fd125ec'}
 const deposit=wrapPlan(d,user,'onyx','GNOT','0.001',319)
 assert.equal(deposit.messages.length,1)
 assert.deepEqual(deposit.messages[0].value,{caller:user,pkg_path:d.realm,func:'Deposit',args:[],send:'1000ugnot'})
 assert.throws(()=>wrapPlan(d,user,'onyx','GNOT','0.000999',319))
 assert.throws(()=>wrapPlan(d,user,'onyx','GNS','1',319))
 assert.throws(()=>wrapPlan(d,user,'onyx','WUGNOT','1',359))
 assert.throws(()=>wrapPlan({...d,realm:'other'},user,'onyx','GNOT','1',320))
 assert.throws(()=>wrapPlan({...d,source:'changed'},user,'onyx','GNOT','1',320))
 assert.throws(()=>wrapPlan(d,user,'main','WUGNOT','1',317))
 const withdrawal=wrapPlan(d,user,'onyx','WUGNOT','0.000001',323)
 assert.deepEqual(withdrawal.messages[0].value,{caller:user,pkg_path:d.realm,func:'Withdraw',args:['1'],send:''})
})

test('v3 storage amounts and byte counts survive legacy formatting without changing the reference',()=>{
  const live={format:'portleaf.gno.v3',checks:{txHashMatch:true,executionMatch:true,gasMatch:true,
      storage:{locked:'158400',unlocked:'2200',withheld:'100',addedBytes:'1584',removedBytes:'22'}}}
  assert.equal(receiptVersion(live,'portleaf.gno.v3'),live)
  assert.ok(!('checks' in receiptVersion(live,'portleaf.gno.v1')))
  assert.ok(!('storage' in receiptVersion(live,'portleaf.gno.v2').checks))
  for(const v of ['-14','1.23',21,undefined,'2201','001','2e10']){
    const obj=structuredClone(live)
    obj.checks.storage.withheld=v
    assert.throws(()=>receiptVersion(obj,'portleaf.gno.v3'))
  }
  const missing=structuredClone(live)
  delete missing.checks.storage
  assert.throws(()=>receiptVersion(missing,'portleaf.gno.v3'))
  assert.equal(live.checks.storage.locked,'158400')
})

test('the selected tolerance is rounded up in base units and rechecked at review',()=>{
 for(const [bps,limit] of [[10,'3996000'],[50,'3980000'],[100,'3960000']]){
  const tx=plan(quote,user,'onyx','WUGNOT','1',20045,bps)
  assert.equal(tx.messages[1].value.args[5],limit)
  assert.equal(minimum('1',bps),'1')
  assert.equal(minimum('4000001',bps),String(BigInt(limit)+1n))
 }
 for(const bps of ['10',0,-1,51,1000,10000,null]){
  assert.throws(()=>plan(quote,user,'onyx','WUGNOT','1',20001,bps))
 }
 assert.throws(()=>plan(quote,user,'onyx','WUGNOT','1',20046,100))
})
