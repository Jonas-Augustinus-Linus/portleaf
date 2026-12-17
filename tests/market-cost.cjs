// One visible client, 20 consecutive empty four-second blocks, then a busy block.
// All remote data is mocked, and application timers run only on explicit ticks.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const url=new URL(process.env.DASHBOARD||process.argv[2]||'http://127.0.0.1:8188')
assert.equal(url.hostname,'127.0.0.1')
const path='gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000'
const id=createHash('sha256').update(path).digest('hex').slice(0,16)
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 const p=await b.newPage({locale:'en-US'})
 p.setDefaultTimeout(6000)
 const base=1800000000,initial=2000000,errors=[]
 let h=initial,clock=base,tx=0,oldest=base-900,reads=[],lost=false
 p.on('pageerror',e=>errors.push(e.message))
 await p.addInitScript(ts=>{
   window.ts=ts
   Date.now=()=>window.ts*1000
   const timer=window.setInterval.bind(window)
   window.setInterval=(fn,n,...args)=>n===3500?(window.advance=fn,0):timer(fn,n,...args)
 },base)
 await p.route('**/live/**',r=>{
   const u=new URL(r.request().url())
   const key=u.pathname.slice(6)
   reads.push(key)
   const head={chain:'gnoland-1',height:h,time:clock}
   const data={base:'6000000',quote:'1000000',spot:'0.2'}
   const send=json=>r.fulfill({json})
   if(key==='head')return send({...head,indexed:h,lag:0,blocks:lost?[]:[[h,clock,tx]]})
   if(key==='valuations')return send({chain:head.chain})
   if(key==='pair')return send({...head,id,...data})
   if(key==='dex'){
     const fills=[{time:base-900,base:'5000000',quote:'1000000',price:'0.20',buy:true,height:initial-225}]
     const row={id,path,base:'GNS',quote:'WUGNOT',inverse:true,baseDecimals:6,quoteDecimals:6,fee:3000,high:'0.2',low:'0.2',
       last:'0.2',change:null,time:base-900,volume:'1000000',count:1,buys:1,trades:fills,inventory:data}
     return send({...head,version:'a',directory:true,directoryHeight:h,directoryTime:clock,start:clock-86400,oldest,
       pairs:u.searchParams.has('version')?undefined:[row]})
   }
   errors.push(key)
   return r.abort()
 })
 const tick=async()=>{
   h++
   clock+=4
   await p.evaluate(async now=>{window.ts=now;await window.advance()},clock)
   await p.waitForFunction(needle=>document.getElementById('dexTime').textContent.includes(needle),new Intl.NumberFormat('en').format(h))
 }
 try{
   await p.goto(url.origin+'/?lang=en&lite=1#dex')
   await p.waitForSelector('#candlePoint')
   await p.waitForLoadState('networkidle')
   reads=[]
   for(let i=1;i<=20;i++){
      await tick()
      if(i%5===0)await p.waitForFunction(needle=>document.getElementById('reserveTime').textContent.includes(needle),new Intl.NumberFormat('en').format(h))
   }
   assert.equal(reads.filter(k=>k==='head').length,20)
   assert.equal(reads.filter(k=>k==='dex').length,0)
   assert.equal(reads.filter(k=>k==='pair').length,4)
   reads=[]
   tx=1
   await tick()
   assert.equal(reads.filter(k=>k==='dex').length,1)
   tx=0
   lost=true
   oldest=clock-86400+4
   await tick()
   assert.equal(reads.filter(k=>k==='dex').length,2)
   lost=false
   oldest=base-900
   await tick()
   assert.equal(reads.filter(k=>k==='dex').length,3)
   assert.deepEqual(errors,[])
   console.log('PASS 20 empty blocks, 20 shared heads, 4 pool checks, 0 market reloads. Busy, missing and expiring blocks refetched.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
