// Cold browser contexts. Count encoded HTTP body bytes, excluding headers, TLS, redirects and SW cache.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const target=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.ok(target.origin==='http://127.0.0.1:8188'||(target.protocol==='https:'&&target.hostname.endsWith('.ts.net')))
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  for(const lite of [true,false]){
   const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})
   const p=await ctx.newPage()
   const requests=[],problems=[]
   p.on('pageerror',e=>problems.push(e.message))
   p.on('request',r=>{
    if(r.url().startsWith(target.origin+'/'))requests.push(new URL(r.url()).pathname)
    else if(!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))problems.push(r.url())
   })
   const session=await ctx.newCDPSession(p)
   await session.send('Network.enable')
   if(process.env.THROTTLE==='1')await session.send('Network.emulateNetworkConditions',{offline:false,
      latency:350,downloadThroughput:64000,uploadThroughput:32000,connectionType:'cellular3g'})
   const url=target.origin+'/?lang=ko&lite='+Number(lite)
   await p.goto(url,{waitUntil:'domcontentloaded',timeout:50000})
   await p.waitForSelector('.rank',{timeout:40000})
   if(!lite)await p.waitForSelector('#renew',{timeout:35000})
   await p.waitForLoadState('networkidle')
   const result=await p.evaluate(()=>{
     const arr=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
     const bytes=arr.reduce((sum,e)=>sum+e.encodedBodySize,0)
     const staticBytes=arr.filter(e=>!/\/live\//.test(e.name)).reduce((sum,e)=>sum+e.encodedBodySize,0)
     const fcp=performance.getEntriesByName('first-contentful-paint')[0]
     const pulse=arr.find(e=>e.name.includes('/live/pulse'))
     return {requests:arr.length,bytes,staticBytes,paintMs:Math.round(fcp?.startTime||0),pulseMs:Math.round(pulse.responseEnd)}
   })
   console.log(JSON.stringify({lite,throttled:process.env.THROTTLE==='1',...result}))
   assert.ok(result.staticBytes>18000&&result.staticBytes<(lite?49000:78000))
   assert.ok(requests.includes('/live/pulse'))
   if(lite){
     assert.ok(requests.every(s=>!s.endsWith('.woff2')&&!['/live/quote','/live/news','/live/chains'].includes(s)))
     assert.ok(requests.includes('/live/head')&&requests.includes('/live/prices'))
     assert.ok(!requests.includes('/style.css')&&!requests.includes('/bills.css'))
     await p.waitForSelector('.priceRow',{timeout:35000})
     await p.goto(url+'#drive',{waitUntil:'networkidle'})
     await p.waitForSelector('#items')
     await p.waitForLoadState('networkidle')
     assert.ok(!requests.some(s=>s.startsWith('/api/content/')))
     assert.ok(!requests.some(s=>['/zip.js','/backup.js','/backup-ui.js','/archive.js'].includes(s)))
   }else assert.ok(requests.includes('/live/quote')&&requests.includes('/live/prices')&&requests.includes('/ubuntu.woff2'))
   assert.deepEqual(problems,[])
   await ctx.close()
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
