// Prices, vesting and receipts are recomputed locally. Intermediate products
// can exceed JS safe integers even though every public counter is below 2^53.
import {field} from './leaf-codec.js'
import {address} from './connect.js'
export {micros} from './leaf-codec.js'

const realm='gno.land/r/demo/portleaf/rewards',denom='/'+realm+':uleaf'
export const seed=10_000_000_000,ceiling=1_000_000_000_000,width=1_980_000_000_000
export const rates=Object.freeze({swap:5,limit:10,quick:15})
export const thanks=1000
const whole=n=>Number.isSafeInteger(n)&&n>=0
const check=ok=>{if(!ok)throw Error('mismatch')}
const div=(x,n,d)=>Number(BigInt(x)*BigInt(n)/BigInt(d))
const lp=f=>div(f,3,5)
const part=f=>div(f,1,5)
const counters=['x','y','fees','spent','burned','credits','swaps','last','limits','quick','limitFees','quickFees','tips']
const fields=['amount','output','reward','credit','fee','burn','liquidity','budget','minimum','after','expires','post','postBytes']
const personal=['gnot','leaf','earned','myFees','sent','received','fills']
export const tipFee=n=>{
  check(whole(n)&&n>0&&n<=4096)
  return 16000+12*n
}
export const issued=c=>projected(c,1)
export function projected(credits,k){
  check(whole(credits)&&[1,21,100].includes(k))
  const c=BigInt(credits),w=BigInt(width),era=c/w
  const unissued=BigInt((ceiling-seed)*k)>>era
  return ceiling*k-Number(unissued-(unissued-unissued/2n)*(c%w)/w)
}
function out(amount,x,y){
  const a=BigInt(amount)*997n
  return Number(a*BigInt(y)/(1000n*BigInt(x)+a))
}
function pool(s){
  check(counters.every(k=>whole(s[k]))&&s.x&&s.y&&s.x<=ceiling&&s.y<=issued(s.credits)-s.burned)
  check(s.credits<=s.fees&&s.spent<=part(s.fees)&&s.last<=s.swaps&&s.limits+s.quick<=s.swaps)
  check(s.limitFees+s.quickFees<=s.fees&&s.swaps+s.tips<1e12)
}
export function quote(s,mode,asset,amount){
  if(!whole(amount)||!amount||typeof mode!=='string'||!Object.hasOwn(rates,mode)||!['GNOT','LEAF'].includes(asset)||
    amount>(asset==='GNOT'?100e6:10000e6)||mode==='quick'&&asset!=='GNOT')return
  pool(s)
  const buy=asset==='GNOT',g=buy?amount:out(amount,s.y,s.x)
  const fee=div(g,rates[mode],10000),leaf=buy?out(g-fee,s.x,s.y):amount
  const output=buy?leaf:g-fee
  let x=s.x+(buy?g-fee:-g),y=s.y+(buy?-leaf:leaf)
  if(g<10000||!output||x<1||y<1||x>ceiling||y>issued(s.credits)-s.burned||s.fees>Number.MAX_SAFE_INTEGER-2e9)return
  const credit=Math.min(div(g,1,2000),div(leaf,1,1000)),credits=s.credits+credit
  const reward=issued(credits)-issued(s.credits)
  const fees=s.fees+fee,liquidity=lp(fees)-lp(s.fees)
  const swaps=s.swaps+1,pot=part(fees)-s.spent
  x+=liquidity
  if(x>ceiling)return
  const due=pot>=10000||swaps-s.last>=10
  if(due&&pot>10000e6)return
  const burn=due?out(pot,x,y):0,budget=burn?pot:0
  if(x+budget>ceiling||y<=burn)return
  return {asset,mode,amount,output,fee,liquidity,credit,reward,burn,budget,x:x+budget,y:y-burn,
    fees,swaps,credits,burned:s.burned+burn,last:burn?swaps:s.last,spent:s.spent+budget,
    limits:s.limits+Number(mode==='limit'),quick:s.quick+Number(mode==='quick'),
    limitFees:s.limitFees+(mode==='limit'?fee:0),quickFees:s.quickFees+(mode==='quick'?fee:0),
    tips:s.tips,post:0,postBytes:0,digest:'-',recipient:'-'}
}
function network(s){
  check(s.chain==='dev'&&s.realm===realm&&s.denom===denom&&[s.issuer,s.pool,s.vault].every(address))
  check(new Set([s.issuer,s.pool,s.vault]).size===3)
}
function entry(e,b,issuer){
  pool(e)
  check(whole(e.id)&&e.id===e.swaps+e.tips&&whole(e.height)&&e.height>0&&whole(e.time)&&e.time>0&&address(e.owner))
  check(fields.every(k=>whole(e[k])))
  if(!e.id){
    check(!b&&e.mode==='seed'&&e.owner===issuer&&e.asset==='GNOT'&&e.amount===seed&&e.output===seed)
    check(e.x===seed&&e.y===seed&&e.recipient==='-'&&e.digest==='-')
    check([...counters.slice(2),...fields.slice(2)].every(k=>e[k]===0))
    return
  }
  pool(b)
  check(b.id===e.id-1&&whole(b.height)&&b.height&&b.height<e.height)
  if(e.mode==='thanks'){
    check(e.post>0&&e.post<1e12&&e.postBytes>0&&e.postBytes<=4096&&address(e.recipient)&&e.recipient!==e.owner)
    check(e.asset==='LEAF'&&e.amount===thanks&&e.output===thanks&&/^[0-9a-f]{64}$/.test(e.digest))
    check(e.tips===b.tips+1&&counters.filter(k=>k!=='tips').every(k=>b[k]===e[k]))
    check(fields.slice(2,-2).every(k=>!e[k]))
    return
  }
  const expected=quote(b,e.mode,e.asset,e.amount)
  check(expected&&Object.keys(expected).every(k=>expected[k]===e[k]))
  if(e.mode==='swap')check(!e.minimum&&!e.after&&!e.expires)
  else check(e.minimum>0&&e.output>=e.minimum&&e.after<=b.swaps&&e.time<e.expires&&e.expires<=e.time+600&&
    (e.mode!=='quick'||e.after<b.swaps))
}
export function validate(s){
  network(s)
  pool(s)
  check(['count','supply','pending','operations','reinvested','now','vaultGnot'].every(k=>whole(s[k])))
  check(s.count===s.swaps+s.tips&&s.issued===issued(s.credits)&&s.issued===s.supply+s.burned)
  check(s.initial===seed&&s.ceiling===ceiling&&s.width===width&&s.era===Math.floor(s.credits/width))
  check(s.bankGnot===s.x&&s.bankLeaf===s.y&&s.vaultLeaf===0&&s.reinvested===lp(s.fees))
  check(s.pending===part(s.fees)-s.spent&&s.vaultGnot===s.operations+s.pending&&s.vaultGnot+s.spent+s.reinvested===s.fees)
  check(s.thanks===thanks&&s.gasFee===18000&&s.depositLimit===400000&&s.target===10000&&s.timeout===10)
  check(Object.keys(rates).every(k=>s.rates[k]===rates[k])&&s.max.GNOT===100e6&&s.max.LEAF===10000e6)
  check(s.address===null||address(s.address)&&personal.every(k=>whole(s[k]))&&s.leaf<=s.supply-s.y&&
    s.earned<=s.issued-seed&&s.fills<=s.swaps&&s.myFees<=s.fees&&s.sent<=s.tips*thanks&&s.received<=s.tips*thanks)
  check(s.recent.length===Math.min(s.count+1,8)&&s.recent[0].id===s.count&&counters.every(k=>s.recent[0][k]===s[k]))
  historyRows(s,s.recent,s.count)
  return s
}
export function historyRows(s,rows,tail){
  check(whole(tail)&&tail<=s.count&&rows.length===Math.min(tail+1,8))
  for(const [i,e] of rows.entries()){
    check(e.id===tail-i&&address(e.owner)&&whole(e.time)&&whole(e.height)&&fields.every(k=>whole(e[k])))
    check(['seed','swap','limit','quick','thanks'].includes(e.mode)&&['GNOT','LEAF'].includes(e.asset))
    if(i<rows.length-1||!e.id)entry(e,rows[i+1],s.issuer)
  }
  return rows
}

// The server checks chain inclusion. Here the signed call bytes, hash, events,
// fees, pool transition and cumulative issuance must all agree.
export async function verify(p,s,id){
  network(p)
  check(p.pool===s.pool&&p.vault===s.vault&&p.issuer===s.issuer)
  const e=p.entry,b=p.before
  check(e.id===id&&id<=s.count&&(id||b===null))
  entry(e,b,p.issuer)
  if(id===s.count)check(counters.every(k=>s[k]===e[k]))
  const tip=e.mode==='thanks',gas=tip?tipFee(e.postBytes):s.gasFee
  check(p.gasFee===gas&&p.depositLimit===s.depositLimit&&whole(p.gasUsed)&&p.gasUsed>0&&p.gasUsed<=gas*1000)
  const paid=e.amount+(e.asset==='LEAF'?denom:'ugnot')
  const args=tip?[e.post,e.postBytes,e.digest,e.recipient,id-1]:
    id?[e.mode,e.asset,e.amount,e.output,e.reward,id-1,e.minimum,e.after,e.expires]:[]
  const payload=[...field(1,e.owner),...field(2,paid),...field(3,p.depositLimit+'ugnot'),...field(4,realm),
    ...field(5,tip?'Thank':id?'Swap':'Seed'),...args.flatMap(v=>field(6,String(v)))]
  const prefix=[...field(1,[...field(1,'/vm.m_call'),...field(2,payload)]),
    ...field(2,[...field(1,p.gasFee*1000),...field(2,p.gasFee+'ugnot')]),26]
  const bytes=Uint8Array.from(atob(p.raw),c=>c.charCodeAt(0))
  check(bytes.length>prefix.length+64&&prefix.every((v,i)=>bytes[i]===v))
  const digest=globalThis.crypto?.subtle?new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)):(await import('./sha256.js')).sha256(bytes)
  check(Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===p.hash)
  const events=p.events.filter(x=>x['@type']!=='/tm.StorageDepositEvent')
  const move=(from,to,coins)=>{
    const x=events.shift()
    check(x?.['@type']==='/bank.TransferEvent'&&x.from===from&&x.to===to&&x.coins===coins)
  }
  const event=(name,values)=>{
    const x=events.shift()
    const pairs=Object.entries(values)
    check(x?.['@type']==='/tm.Event'&&x.pkg_path===realm&&x.type==='Rewards'+name&&x.attrs.length===pairs.length&&
      pairs.every(([key,v],i)=>x.attrs[i].key===key&&x.attrs[i].value===String(v)))
  }
  move(e.owner,p.pool,paid)
  if(tip){
    move(p.pool,e.recipient,e.amount+denom)
    event('Thanks',{post:e.post,bytes:e.postBytes,recipient:e.recipient,digest:e.digest,amount:e.amount})
  }else if(id){
    move(p.pool,e.owner,e.output+(e.asset==='GNOT'?denom:'ugnot'))
    move(p.pool,p.vault,e.fee+'ugnot')
    event('Fill',{id,route:e.mode,asset:e.asset,in:e.amount,out:e.output,fee:e.fee})
    move(p.vault,p.pool,e.liquidity+'ugnot')
    event('Liquidity',{added:e.liquidity,total:lp(e.fees)})
    if(e.budget){
      move(p.vault,p.pool,e.budget+'ugnot')
      move(p.pool,p.vault,e.burn+denom)
      event('Burn',{spent:e.budget,burned:e.burn})
    }
    const gross=issued(e.credits)
    event('Credit',{weight:e.credit,reward:e.reward,issued:gross,supply:gross-e.burned})
  }else event('Seed',{amount:seed,cap:ceiling,unit:denom})
  let locked=0
  for(const x of p.events.filter(x=>x['@type']==='/tm.StorageDepositEvent')){
    check(x.pkg_path===realm&&/^\d+ugnot$/.test(x.fee_delta)&&/^[1-9]\d*$/.test(x.bytes_delta))
    locked+=Number(x.fee_delta.slice(0,-5))
  }
  check(!events.length&&locked>0&&locked===p.locked&&locked<=p.depositLimit)
  return p
}
