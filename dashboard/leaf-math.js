// All amounts are integer micro-units. Only the products need wider than 53 bits.
const realm='gno.land/r/demo/portleaf/leaf',denom='/'+realm+':uleaf'
const initial=1_000_000_000_000,deposit=10_000_000_000
const whole=v=>Number.isSafeInteger(v)&&v>=0
const address=v=>typeof v==='string'&&/^g1[a-z0-9]{38}$/.test(v)
const check=v=>{if(!v)throw Error('mismatch')}
const out=(a,x,y)=>{
  const n=997n*BigInt(a)
  return Number(n*BigInt(y)/(1000n*BigInt(x)+n))
}
export function micros(v){
  if(!/^(?:0|[1-9][0-9]{0,4})(?:[.,][0-9]{0,6})?$/.test(v))return 0
  const [units,fraction='']=v.split(/[.,]/)
  return 1e6*Number(units)+Number(fraction.padEnd(6,'0'))
}
export function quote(s,asset,amount){
  if(!whole(amount)||!amount||!['GNOT','LEAF'].includes(asset)||amount>(asset==='GNOT'?100e6:10000e6))return
  let {x,y,fees,burned}=s
  check([x,y,fees,burned].every(whole)&&x&&y&&x<=initial&&y+burned<=initial)
  let fee,output
  if(asset==='GNOT'){
    fee=Math.floor(amount/2000)
    output=out(amount-fee,x,y)
    x+=amount-fee
    y-=output
  }else{
    const gross=out(amount,y,x)
    fee=Math.floor(gross/2000)
    output=gross-fee
    x-=gross
    y+=amount
  }
  const budget=Math.floor((fees+fee)/5)-Math.floor(fees/5)
  const burn=out(budget,x,y)
  if(fee<5||!output||!burn||y<=burn||x+budget>initial||y>initial)return
  return {amount,asset,fee,output,budget,burn,x:x+budget,y:y-burn,fees:fees+fee,burned:burned+burn}
}
function network(s){
  check(s.chain==='dev'&&s.realm===realm&&s.denom===denom&&[s.issuer,s.pool,s.vault].every(address))
}
export function validate(s){
  network(s)
  check(['supply','count','fees','burned','x','y','spent','vaultGnot','operations','liquidity'].every(k=>whole(s[k])))
  check(s.initial===initial&&s.supply+s.burned===initial&&s.y>0&&s.x>0&&s.bankGnot===s.x&&s.bankLeaf===s.y&&s.y<=s.supply)
  check(s.vaultLeaf===0&&s.vaultGnot+s.spent===s.fees&&s.spent===Math.floor(s.fees/5))
  check(s.operations===Math.floor(s.fees/2)&&s.liquidity+s.operations===s.vaultGnot)
  check(s.address===null||(address(s.address)&&whole(s.leaf)&&whole(s.gnot)&&s.leaf<=s.supply-s.y))
  check(s.gasFee===15000&&s.depositLimit===200000&&s.faucet===1e9)
  check(s.recent.length===Math.min(s.count+1,8)&&s.recent[0].id===s.count)
  check(['x','y','fees','burned'].every(k=>s.recent[0][k]===s[k]))
  return s
}

// Rebuild the exact Amino message and fee prefix from the displayed values.
// The remainder is the signature field. Only the dev node authenticates it.
function field(index,value){
  const bytes=[]
  const put=n=>{while(n>=128){bytes.push(n%128+128);n=Math.floor(n/128)}bytes.push(n)}
  if(typeof value==='number'){put(index*8);put(value*2)}
  else{
    const raw=typeof value==='string'?new TextEncoder().encode(value):value
    put(index*8+2);put(raw.length);bytes.push(...raw)
  }
  return bytes
}
export async function verify(p,s,id){
  network(p)
  check(p.pool===s.pool&&p.vault===s.vault&&p.issuer===s.issuer)
  const e=p.entry,b=p.before
  check(e.id===id&&whole(id)&&address(e.owner)&&whole(e.height)&&whole(e.time))
  if(id){
    check(b.id===id-1&&b.height<e.height)
    const expected=quote(b,e.asset,e.amount)
    check(expected&&Object.keys(expected).every(k=>expected[k]===e[k]))
  }else{
    check(!b&&e.asset==='seed'&&e.owner===s.issuer&&e.x===deposit&&e.amount===deposit&&e.output===initial&&e.y===initial)
    check(['burn','budget','fee','fees','burned'].every(k=>e[k]===0))
  }
  check(p.gasFee===s.gasFee&&p.depositLimit===s.depositLimit&&whole(p.gasUsed)&&p.gasUsed>0&&p.gasUsed<=s.gasFee*1000)
  const paid=e.amount+(e.asset==='LEAF'?denom:'ugnot')
  const args=id?[e.asset,e.amount,e.output,id-1]:[]
  const payload=[...field(1,e.owner),...field(2,paid),...field(3,p.depositLimit+'ugnot'),...field(4,realm),
    ...field(5,id?'Swap':'Seed'),...args.flatMap(v=>field(6,String(v)))]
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
    check(x?.['@type']==='/tm.Event'&&x.pkg_path===realm&&x.type==='Leaf'+name&&x.attrs.length===pairs.length&&
      pairs.every(([key,v],i)=>x.attrs[i].key===key&&x.attrs[i].value===String(v)))
  }
  move(e.owner,p.pool,paid)
  if(id){
    move(p.pool,e.owner,e.output+(e.asset==='GNOT'?denom:'ugnot'))
    move(p.pool,p.vault,e.fee+'ugnot')
    event('Swap',{id,input:e.asset,amount:e.amount,output:e.output,fee:e.fee})
    move(p.vault,p.pool,e.budget+'ugnot')
    move(p.pool,p.vault,e.burn+denom)
    event('Buyback',{spent:e.budget,bought:e.burn})
    event('Burn',{burned:e.burn,supply:initial-e.burned})
  }else event('Mint',{amount:initial,unit:denom})
  let locked=0
  for(const x of p.events.filter(x=>x['@type']==='/tm.StorageDepositEvent')){
    check(x.pkg_path===realm&&/^\d+ugnot$/.test(x.fee_delta))
    locked+=Number(x.fee_delta.slice(0,-5))
  }
  check(!events.length&&locked===p.locked&&locked<=p.depositLimit)
  return p
}
