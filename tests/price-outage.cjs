// Do not contact the network. Pool observations must survive missing fiat history.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const base='http://127.0.0.1:8188'
;(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const page=await b.newPage({viewport:{width:320,height:770}})
    page.setDefaultTimeout(14000)
    const errors=[],chain='gnoland-1',time=Math.floor(Date.now()/1000)
    let enabled=false,height=90
    const attempts=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/live/**',async route=>{
      const req=route.request(),u=new URL(req.url())
      assert.equal(req.method(),'GET')
      if(u.pathname==='/live/head'){
        height++
        return route.fulfill({json:{chain,time,height,indexed:height,lag:0,blocks:[[height,time,1]]}})
      }
      if(u.pathname==='/live/chart'){
        if(!enabled)return route.fulfill({status:503,json:{error:'unavailable'}})
        const currency=u.searchParams.get('currency')
        if(currency==='eur'){
          attempts.push(Date.now())
          if(attempts.length===1)return route.fulfill({status:503,headers:{'Retry-After':'2'},json:{error:'unavailable'}})
        }
        return route.fulfill({json:{currency,days:'1',time,asset:'gno-land',cachedStale:true,
          points:[[time-86400,0.03],[time-100,0.05],[time,0.06]]}})
      }
      assert.equal(u.pathname,'/live/prices')
      return route.fulfill({json:{chain,pool:{path:'pool',time,height,observed:time,observationHeight:90,
        window:300,mean:{1800:'4.01',3600:'4.11'},history:Array.from({length:12},(_,i)=>String(4+i/100)),spot:'4.12'},
        fiat:null}})
    })
    await page.goto(base+'/?lang=en&lite=1#prices')
    await page.waitForSelector('#poolCursor')
    await page.waitForSelector('#plotAgain')
    assert.equal(await page.locator('#priceCursor').count(),0)
    assert.match(await page.innerText('#poolTrend output'),/4.11 GNS/)
    await page.focus('#poolCursor')
    await page.keyboard.press('Home')
    assert.match(await page.innerText('#poolTrend output'),/^4 GNS/)
    enabled=true
    await page.click('#plotAgain')
    await page.waitForSelector('#priceCursor')
    assert.match(await page.innerText('#plot output'),/Delayed/)
    await page.focus('#priceCursor')
    await page.keyboard.press('Home')
    assert.match(await page.innerText('#plot output'),/Delayed.*0\.03/)
    assert.doesNotMatch(await page.innerText('#poolTrend output'),/Delayed|\$/)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    assert(await page.evaluate(()=>{
      const ids=[...document.querySelectorAll('[id]')].map(el=>el.id)
      return new Set(ids).size===ids.length
    }))
    await page.selectOption('#currency','eur')
    await page.waitForSelector('#chartResume')
    assert.match(await page.innerText('#chartResume'),/Retrying/)
    assert.equal(await page.locator('#priceCursor').count(),0)
    assert.match(await page.innerText('#poolTrend output'),/GNS/)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    await page.waitForSelector('#priceCursor')
    assert.equal(attempts.length,2)
    assert(attempts[1]-attempts[0]>=2000)
    assert.match(await page.innerText('#plot output'),/€/)
    assert.equal(await page.locator('#chartResume').count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS Retry-After and automatic recovery on a different currency')
    console.log('PASS independent pool history, delayed fiat label and recovery on mobile')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
