// Browser locale and the chosen display currency are independent.
// Serve all market responses locally. No wallet connections or writes.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const base='http://127.0.0.1:8188'
const currencies='usd eur jpy gbp krw cny chf cad aud hkd sgd inr brl twd mxn'.split(' ')
const asset='gno-land',chain='gnoland-1'
const prices=Object.fromEntries(currencies.map((iso,i)=>{
  const price=({usd:.04,eur:.036,jpy:6,krw:59})[iso]??(i+1)*.11
  return [iso,{price,marketCap:price*300000000,change:i-2}]
}))
const id='0123456789abcdef',token='gno.land/r/gnoswap/gns.GNS'
const errors=[]
const part=(p,id)=>p.locator(id).innerText()
async function setup(b,lang,width=390,missing=false){
  const p=await b.newPage({locale:lang,viewport:{width,height:860},serviceWorkers:'block'})
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>errors.push(e.message))
  const calls=[]
  p.on('request',r=>{
    if(r.method()!=='GET'||!r.url().startsWith(base+'/'))errors.push(r.method()+' '+r.url())
  })
  await p.route('**/live/**',async r=>{
    const url=new URL(r.request().url()),path=url.pathname.slice(6)
    const send=json=>r.fulfill({json})
    const time=Math.floor(Date.now()/1000),height=2300800,head={chain,time,height}
    const available=missing?{usd:prices.usd}:prices
    const fiat={time,prices:available,asset,provider:'CoinGecko'}
    calls.push(path)
    switch(path){
      case 'head':return send({...head,indexed:height,lag:0,blocks:[[height,time,1]]})
      case 'prices':return send({chain,fiat,pool:{...head,path:'pool',observed:time,observationHeight:height,
        window:300,history:['3.9','4'],mean:{},spot:'4.00'}})
      case 'chart':{
        const unit=url.searchParams.get('currency'),days=url.searchParams.get('days')
        const rate=prices[unit].price
        if(unit==='eur')await new Promise(done=>setTimeout(done,250))
        return send({currency:unit,days,asset,time,points:[[time-86400*Number(days),rate*.9],[time,rate]]})
      }
      case 'valuations':return send({chain,gnot:{...fiat,usd:prices.usd.marketCap},
        tokens:{asOf:time,tokens:{GNS:{path:token,basis:'issued',usd:'100000',price:'0.01'}}}})
      case 'dex':return send({...head,start:time-86400,version:'abcdef',pairs:[{id,path:'pool:'+token+':3000',
        inverse:true,base:'GNS',quote:'WUGNOT',baseDecimals:6,quoteDecimals:6,
        fee:3000,last:'0.25',high:'0.25',low:'0.25',volume:'250000',time,count:1,buys:1,
        trades:[{buy:true,base:'1000000',quote:'250000',price:'0.25',time,height}]}]})
      case 'pair':return send({...head,id,spot:'.25',base:'1000000',quote:'250000'})
      case 'fiat':return send(fiat)
      case 'news':
      case 'pulse':return r.fulfill({status:503,json:{error:'unavailable'}})
      default:errors.push(path);return r.fulfill({status:404})
    }
  })
  return {p,calls}
}
async function checkWidth(p){
  assert.deepEqual(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
    '#currency,#gnotValue,#poolValue,#marketCap,#money,.cursorPrice,.dexCurrency,.postCost'
  )].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.className||'body')),[])
}
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
   for(const lang of ['ko-KR','de-AT','en-GB','fr-CA','es-ES']){
     const {p}=await setup(b,lang,320)
     await p.goto(base+'/?lite=1#prices')
     await p.waitForSelector('#priceCursor')
     assert.equal(await p.inputValue('#currency'),'usd')
     assert.deepEqual(await p.locator('#currency option').evaluateAll(a=>a.map(x=>x.value)),currencies)
     assert.match(await part(p,'#marketCap'),/USD/)
     await checkWidth(p)
     await p.selectOption('#currency','jpy')
     await p.waitForSelector('#priceCursor')
     assert.match(await part(p,'#marketCap'),/JPY/)
     await checkWidth(p)
     await p.close()
   }
   const {p,calls}=await setup(b,'en-US')
   await p.goto(base+'/?lite=1#prices')
   await p.waitForSelector('#priceCursor')
   for(const iso of currencies){
     await p.selectOption('#currency',iso)
     await p.waitForSelector('#priceCursor')
     const price=prices[iso].price
     const expected=new Intl.NumberFormat('en',{style:'currency',currency:iso,minimumFractionDigits:2,
       maximumFractionDigits:iso==='krw'?3:6}).format(price)
     assert.equal((await part(p,'#money strong')).replaceAll(/\s/g,''),expected.replaceAll(/\s/g,''))
     assert.ok((await part(p,'#plot output')).replaceAll(/\s/g,'').includes(expected.replaceAll(/\s/g,'')))
     assert.ok((await part(p,'#marketCap')).includes(iso.toUpperCase()))
     await checkWidth(p)
   }
   assert.equal(calls.filter(k=>k==='prices').length,1)
   await p.selectOption('#currency','eur')
   await p.selectOption('#currency','jpy')
   await p.click('[data-days="7"]')
   await p.waitForSelector('#priceCursor')
   await p.waitForTimeout(350)
   assert.match(await part(p,'#plot output'),/¥6\.00/)
   await p.click('#recordPrice')
   await p.waitForSelector('#jDetails .entryText')
   const raw=await part(p,'#jDetails .entryText')
   const data=JSON.parse(raw.slice(raw.indexOf('{')))
   assert.deepEqual([data.unit,data.price,data.marketCap],['jpy',6,1800000000])
   await p.goto(base+'/?lite=1#dex')
   await p.waitForSelector('#marketBody td.dValue')
   assert.equal(await p.inputValue('#currency'),'jpy')
   assert.match(await part(p,'#dexFiat'),/¥6\.00/)
   assert.match(await part(p,'#poolValue'),/≈ ¥15,000,000/)
   assert.match(await part(p,'#gnotValue'),/JPY/)
   await p.selectOption('#currency','usd')
   assert.match(await part(p,'#poolValue'),/\$100,000/)
   assert.doesNotMatch(await part(p,'#poolValue'),/≈/)
   await p.selectOption('#currency','eur')
   assert.match(await part(p,'#poolValue'),/≈ €90,000/)
   assert.equal(calls.filter(k=>k==='valuations').length,1)
   for(const width of [320,480,715,891,1090,1270]){
     await p.setViewportSize({width,height:920})
     await checkWidth(p)
   }
   await p.goto(base+'/?lang=ko&lite=1#home')
   await p.waitForSelector('#money strong')
   assert.equal(await p.inputValue('#currency'),'eur')
   assert.match(await part(p,'#marketCap'),/EUR/)
   await p.selectOption('#currency','krw')
   await p.goto(base+'/?lang=ko&lite=1#forum/general')
   await p.click('#newTopic')
   await p.fill('#fTitle','비용 확인')
   await p.fill('#fText','가'.repeat(100))
   await p.waitForSelector('.postRate:not(:empty)')
   assert.match(await part(p,'.postRate'),/KRW/)
   assert.match(await part(p,'.postFiat'),/₩/)
   await p.close()
   const {p:q}=await setup(b,'de-DE',360,true)
   await q.addInitScript(()=>localStorage.setItem('leaf.currency','bogus'))
   await q.goto(base+'/?lite=1#prices')
   await q.waitForSelector('#money strong')
   assert.equal(await q.inputValue('#currency'),'usd')
   await q.selectOption('#currency','jpy')
   assert.doesNotMatch(await part(q,'#money'),/\$|0,04/)
   assert.equal(await part(q,'#marketCap b'),'—')
   await q.goto(base+'/?lite=1#dex')
   await q.waitForSelector('#marketBody td.dValue')
   assert.equal(await part(q,'#dexFiat'),'—')
   assert.equal(await part(q,'#gnotValue strong'),'—')
   assert.equal(await part(q,'#poolValue b'),'—')
   assert.match(await part(q,'#poolLast'),/WUGNOT/)
   await q.close()
   const {p:z}=await setup(b,'fr-CA',375)
   await z.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('storage disabled')}}))
   await z.goto(base+'/?lite=1#prices')
   await z.waitForSelector('#money strong')
   assert.equal(await z.inputValue('#currency'),'usd')
   await z.selectOption('#currency','chf')
   await z.goto(base+'/?lite=1#dex')
   await z.waitForSelector('#marketBody td.dValue')
   assert.equal(await z.inputValue('#currency'),'chf')
   await z.close()
   assert.deepEqual(errors,[])
   console.log('PASS USD in 5 locales, 15 selected currencies, 7d race, snapshot, shared choice, DEX, forum and missing rate')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
