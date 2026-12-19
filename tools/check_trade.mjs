// Optional mainnet read checks. Only predefined public queries and the
// router's own public address are used. No wallet or user data is required.
import assert from 'node:assert/strict'
import {getQuote,getFunds,verifyCode} from '../dashboard/trade-rpc.js'
import {makeOrder,review,pools,assets} from '../dashboard/trade-core.js'
import {spender} from '../dashboard/chain-data.js'

const paths=[]
for(const p of pools){
  paths.push([p,p.base,p.quote],[p,p.quote,p.base])
  if(p.quote==='WUGNOT')paths.push([p,'GNOT',p.base])
}
paths.push([null,'GNOT','WUGNOT'],[null,'WUGNOT','GNOT'])
let done=0
for(const [p,from,to] of paths){
  const order=makeOrder({from,to,id:p?.id||'wrap',amount:'1',bps:50})
  const quote=await getQuote(order)
  const {min,impact}=review(order,quote)
  assert(BigInt(min)>0n&&BigInt(min)<=BigInt(quote.out))
  assert(Number.isFinite(impact))
  console.log('quote',quote.height,order.id,from,to,quote.out,min,impact)
  done++
}
assert.equal(done,27)
console.log('PASS live public reads',done)
for(const from of Object.keys(assets)){
  const funds=await getFunds(spender,from)
  const pool=pools.find(p=>[p.base,p.quote].includes(from))
  const to=from===pool.base?pool.quote:pool.base
  const order=makeOrder({from,to,id:pool.id,amount:'1',bps:50})
  await verifyCode(order,funds)
  console.log('PASS source and public router balance format',from)
}
