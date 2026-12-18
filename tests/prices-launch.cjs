// Standalone offline test. Every request is fulfilled from this checkout or
// a synthetic response, including deliberate disagreement between sources.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync,existsSync}=require('node:fs')
const {join}=require('node:path')
const root=join(__dirname,'..'),base='https://portleaf.invalid'
const time=1800000000,asset='gno-land',height=9001
const read=name=>readFileSync(join(root,'dashboard',name),'utf8')
const prefs={viewport:{width:320,height:860},serviceWorkers:'block',reducedMotion:'reduce'}

async function check(browser,lang){
  const p=await browser.newPage({...prefs,locale:lang})
  p.setDefaultTimeout(10000)
  const errors=[],calls=[]
  const prices={usd:{price:.04,marketCap:40000},eur:{price:.036,marketCap:32000},krw:{price:59}}
  const original={asset,time,provider:'CoinGecko',prices}
  let fiat=original,fail=false,missingPool=false,chart=[6,7]
  const html=read('index.html').replaceAll('__LANG__',lang).replaceAll('__BROWSER__',lang)
    .replace('__MODE__','preview').replace('__DICTIONARY__',()=>read(lang+'.json').replaceAll('<','\\u003c'))
  p.on('pageerror',e=>errors.push(e.message))
  await p.addInitScript(t=>{
    window.clock=t
    Date.now=()=>window.clock*1000
    // Inspect the one-shot intent before the receiving route can consume it.
    const stop=e=>{if(window.captureIntent&&location.hash==='#swap')e.stopImmediatePropagation()}
    for(const type of ['popstate','hashchange'])window.addEventListener(type,stop,true)
  },time)
  await p.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    const reject=()=>{errors.push(req.method()+' '+req.url());return route.abort()}
    if(req.method()!=='GET'||url.origin!==base)return reject()
    if(path==='/')return route.fulfill({body:html,contentType:'text/html; charset=utf-8'})
    if(path==='/journal/state/0')return route.fulfill({json:{
      chain:'dev',realm:'gno.land/r/demo/portleaf/journal',height,limit:32768,actor:0,active:false,
      fees:{threshold:2048,small:1500,large:4000,baseCap:5000,byteCap:5}
    }})
    if(!path.startsWith('/live/')){
      if(!/^\/[\w-]+\.(css|js|json|woff2)$/.test(path))return reject()
      const name=path.slice(1).replace(/^hub-/,'')
      const folder=['base.css','ubuntu.woff2','lock.js','lock-ui.js'].includes(name)?'web':'dashboard'
      const file=join(root,folder,name)
      return existsSync(file)?route.fulfill({path:file}):reject()
    }
    calls.push(path)
    const chain=url.searchParams.get('chain')==='onyx'?'onyx-1':'gnoland-1'
    const head={chain,time,height,indexed:height,lag:0,blocks:[[height,time,1]]}
    if(path==='/live/head')return route.fulfill({json:head})
    if(path==='/live/pulse'||path==='/live/news')return route.fulfill({status:503,json:{error:'unavailable'}})
    if(path==='/live/chart'){
      const {currency,days}=Object.fromEntries(url.searchParams)
      return route.fulfill({json:{currency,days,time,asset,points:[[time-600,chart[0]],[time,chart[1]]]}})
    }
    if(path!=='/live/prices')return reject()
    if(fail)return route.fulfill({status:503,json:{error:'unavailable'}})
    const pool=missingPool?null:{...head,id:'f4c29cb54a5328d7',path:'gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000',observed:time,observationHeight:height,
      window:300,history:['3.9','4'],mean:{},spot:'4.00'}
    return route.fulfill({json:{chain,pool,fiat:chain==='gnoland-1'?fiat:null}})
  })

  const amount=p.locator('#convertAmount'),unit=p.locator('#convertUnit')
  const result=p.locator('#convertResult'),status=p.locator('#convertStatus')
  const offer=p.locator('#convertQuote')
  const blocked=async()=>assert.ok(await offer.isHidden()&&await offer.isDisabled())
  const offered=async value=>{
    assert.ok(await offer.isVisible()&&await offer.isEnabled())
    assert.ok((await offer.textContent()).includes(value+' WUGNOT → GNS'))
    assert.match(await p.innerText('#convertQuoteNote'),/WUGNOT.*GNOT/)
  }
  const local=n=>new Intl.NumberFormat(lang,{useGrouping:false,maximumFractionDigits:18}).format(n)
  const expect=async(value,code='USD')=>assert.equal(await result.textContent(),'≈ '+local(value)+' '+code)
  const unavailable=async()=>{
    assert.equal(await result.textContent(),'')
    assert.ok((await status.textContent()).length)
  }
  const refresh=async data=>{
    fiat=data
    await p.evaluate(async()=>{await (await import('/prices.js')).loadPrices(true)})
  }
  const setPrice=price=>refresh({...original,prices:{usd:{price}}})
  const rates=()=>calls.filter(path=>path!=='/live/head').length
  await p.goto(base+'/?lang='+lang+'&lite=1#prices')
  for(const hook of ['#money strong','#priceCursor','#poolCursor','#recordPrice','#convertAmount'])
    await p.locator(hook).waitFor()
  for(const field of [unit,amount])assert.equal(await field.and(p.getByLabel(/\S/)).count(),1)
  assert.equal(await p.inputValue('#currency'),'usd')
  assert.equal(await p.locator('#feedRows a.priceRow[href="#dex/f4c29cb54a5328d7"]').count(),2)
  assert.ok((await p.innerText('#convertHint')).includes(local(1234.56)))
  const before=rates()
  for(const raw of ['', '0','-1','1e2','1,',local(.0000001),'1000000000000',local(1.2)==='1.2'?'1,234':'1.234']){
    await amount.fill(raw)
    await blocked()
  }
  await amount.fill(local(1.25))
  await expect(.05)
  await offered(local(1.25))
  await p.keyboard.press('Tab')
  assert.ok(await unit.evaluate(el=>el===document.activeElement))
  await p.keyboard.press('Tab')
  assert.ok(await offer.evaluate(el=>el===document.activeElement))
  await p.keyboard.press('Shift+Tab')
  await p.keyboard.press('ArrowDown')
  assert.equal(await unit.inputValue(),'ugnot')
  await amount.fill('1000000000000000000')
  await blocked()
  await amount.fill('999999999999999999')
  await offered('999999999999'+local(1.5)[1]+'999999')
  assert.ok(await offer.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await amount.fill('1')
  await offered(local(.000001))
  assert.equal(await amount.getAttribute('inputmode'),'numeric')
  await expect(.00000004)
  await unit.selectOption('fiat')
  await blocked()
  assert.equal(await amount.getAttribute('inputmode'),'decimal')
  await amount.fill(local(.00000004))
  await expect(.000001,'GNOT')
  await amount.fill(local(.1))
  await expect(2.5,'GNOT')
  await blocked()
  // Copy only the numeric part, as a user might do in the wallet or pool.
  await amount.fill(local(49.36))
  await expect(1234,'GNOT')
  await amount.fill(await result.evaluate(el=>el.textContent.split(' ')[1]))
  assert.equal(await amount.inputValue(),'1234')
  await unit.selectOption('gnot')
  await expect(49.36)
  await blocked()
  await amount.fill(local(1234.5))
  await offered(local(1234.5))
  assert.equal(await p.innerText('#convertUnits'),local(1234.5)+' GNOT = 1234500000 µGNOT')
  const roundtrip=await p.evaluate(async()=>{
    const {units}=await import('/connect.js')
    const {toUnits}=await import('/pool-amounts.js')
    const raw=document.getElementById('convertUnits').textContent.split(' ')[0].replace(',','.')
    return [String(units(raw)),toUnits(raw,6)]
  })
  assert.deepEqual(roundtrip,['1234500000','1234500000'])
  await unit.selectOption('fiat')
  for(const invalid of ['-1','1e6','1.234,50','1 234',local(1.2)==='1.2'?'1,234':'1.234']){
    await amount.fill(invalid)
    await unavailable()
    assert.equal(await amount.getAttribute('aria-invalid'),'true')
  }
  assert.equal(rates(),before,'typing and reversing should not fetch prices')

  await amount.fill(local(.9))
  await p.selectOption('#currency','eur')
  await p.waitForSelector('#priceCursor')
  await expect(25,'GNOT')
  assert.equal(await unit.locator(':checked').textContent(),'EUR → GNOT')
  await unit.selectOption('gnot')
  await amount.fill('25')
  await expect(.9,'EUR')
  await p.selectOption('#currency','jpy')
  await p.waitForSelector('#priceCursor')
  await unavailable()
  assert.match(await status.textContent(),/JPY/)
  assert.equal(await p.innerText('#marketCap b'),'—')
  assert.match(await p.innerText('#poolTrend output'),/GNS/)
  await p.selectOption('#currency','krw')
  await amount.fill(local(.000001))
  await expect(.000059,'KRW')
  await p.selectOption('#currency','usd')
  await p.waitForSelector('#priceCursor')
  assert.equal(calls.filter(path=>path==='/live/prices').length,1)
  await amount.fill(local(1.25))
  await amount.evaluate(el=>el.setSelectionRange(1,3))
  await setPrice(.12)
  assert.deepEqual(await amount.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd,el.value]),
    [true,1,3,local(1.25)])
  await expect(.15)
  await offer.focus()
  await setPrice(.12)
  assert.ok(await offer.evaluate(el=>el===document.activeElement))
  await offer.click({modifiers:['Control']})
  await p.evaluate(()=>{
    document.getElementById('convertAmount').value='2'
    document.getElementById('convertQuote').click()
  })
  assert.equal(new URL(p.url()).hash,'#prices')
  assert.ok(!await p.evaluate(async()=>(await import('/widgets.js')).ui.quoteIntent))
  await offered('2')
  await amount.fill(local(1.25))
  await p.evaluate(()=>document.fonts.ready)
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))

  if(lang==='en'){
    await unit.selectOption('fiat')
    await p.selectOption('#lang','de')
    await p.waitForSelector('html[lang="de"] #money strong')
    assert.equal(await unit.inputValue(),'fiat')
    await blocked()
    assert.equal(await amount.inputValue(),'1,25')
    assert.equal(await result.textContent(),'≈ 10,416667 GNOT')
    await p.selectOption('#lang','en')
    await p.waitForSelector('html[lang="en"] #money strong')
    assert.equal(await amount.inputValue(),'1.25')
    await expect(10.416667,'GNOT')
    await unit.selectOption('ugnot')
    await blocked()
    await amount.fill('1.5')
    await unavailable()
    await amount.fill('1')
    await setPrice(1.23e-8)
    assert.equal(await p.innerText('#money strong'),'$0.0000000123')
    await expect(.0000000000000123)
    chart=[2e-12,1e-12]
    await p.click('[data-days="7"]')
    await p.waitForSelector('#priceCursor')
    assert.match(await p.innerText('#plot output'),/E-12/)
    chart=[0,0]
    await p.click('[data-days="1"]')
    await p.waitForSelector('#plotAgain')
    chart=[6,7]
    await p.click('#plotAgain')
    await p.waitForSelector('#priceCursor')
    const source=await p.$('#priceSource a')
    await source.focus()
    await setPrice(Number.MIN_VALUE)
    assert.ok(await source.evaluate(el=>el.isConnected&&document.activeElement===el))
    assert.match(await p.innerText('#money strong'),/E-324$/)
    assert.equal(await result.textContent(),'Less than 0.000000000000000001 USD')
    await setPrice(1)
    await amount.fill('9007199254740993')
    assert.equal(await result.textContent(),'≈ 9007199254.740993 USD')
    await amount.fill('9223372036854775808')
    await unavailable()
    await unit.selectOption('fiat')
    await setPrice(2)
    await amount.fill('0.00000199')
    assert.equal(await result.textContent(),'Less than 0.000001 GNOT')
    await amount.fill('0.000003')
    await expect(.000002,'GNOT')
    await unit.selectOption('gnot')
    await amount.fill('0.0000001')
    await unavailable()
    await amount.fill('1')
    await p.focus('#poolCursor')
    for(const patch of [{cachedStale:true},{delayed:true},{time:time-301}]){
      await refresh({...original,...patch})
      await unavailable()
      assert.equal(await p.locator('#priceSource .late').count(),1)
    }
    for(const patch of [{provider:'other'},{asset:'other'},{time:time+61},{time:null},
      {prices:{usd:{price:'1'}}},{prices:{usd:{price:0}}},{prices:{usd:{price:-1}}}]){
      await refresh({...original,...patch})
      await unavailable()
      assert.equal(await p.locator('#money strong').count(),0)
      assert.equal(await p.innerText('#marketCap b'),'—')
    }
    await refresh(original)
    await p.focus('#recordPrice')
    await refresh(null)
    await unavailable()
    assert.equal(await p.evaluate(()=>document.activeElement.id),'recordPrice')
    await p.keyboard.press('Enter')
    await p.waitForSelector('#jDetails .entryText')
    const draft=await p.innerText('#jDetails .entryText')
    const recorded=JSON.parse(draft.slice(draft.indexOf('{')))
    assert.equal(recorded.rate,'4.00')
    assert.ok(!('price' in recorded)&&!('unit' in recorded))
    await p.goto(base+'/?lang=en&lite=1#prices')
    await p.waitForSelector('#recordPrice')
    await p.focus('#recordPrice')
    missingPool=true
    await refresh(null)
    assert.ok(await p.isDisabled('#recordPrice'))
    await unit.selectOption('ugnot')
    await amount.fill('0')
    await unavailable()
    assert.equal(await p.innerText('#convertUnits'),'0 µGNOT = 0 GNOT')
    assert.equal(await amount.getAttribute('aria-invalid'),null)
    await amount.fill('175')
    await unavailable()
    await offered('0.000175')
    assert.equal(await p.innerText('#convertUnits'),'175 µGNOT = 0.000175 GNOT')
    await unit.selectOption('gnot')
    await amount.fill('1')
    await refresh(original)
    await expect(.04)
    await amount.fill('0')
    assert.equal(await result.textContent(),'0 USD')
    await amount.fill('1')
    await p.focus('#priceRetry')
    missingPool=false
    await refresh(original)
    assert.equal(await p.locator('#priceRetry').count(),0)
    assert.ok(await p.locator('#feedRows .priceRow:focus').count())
    fail=true
    await refresh(original)
    await unavailable()
    // A first-load outage still leaves editable fields and working retry.
    await p.reload()
    await p.waitForSelector('#feedRows .load-error')
    await amount.fill('25')
    await unavailable()
    missingPool=fail=false
    await p.focus('#feedRows .load-error button')
    await p.keyboard.press('Enter')
    await p.waitForSelector('#money strong')
    await expect(1)
    assert.equal(await p.locator('#feedRows .load-error,#poolRates .load-error').count(),0)
    assert.ok(await p.locator('#feedRows .priceRow:focus').count())
    fail=true
    await p.reload()
    await p.waitForSelector('#poolRates .load-error button')
    await amount.fill('25')
    fail=false
    await p.focus('#poolRates .load-error button')
    await p.keyboard.press('Enter')
    await p.waitForSelector('#money strong')
    assert.equal(await p.locator('#feedRows .load-error,#poolRates .load-error').count(),0)
    assert.equal(await p.evaluate(()=>document.activeElement.id),'recordPrice')
    const charts=calls.filter(x=>x==='/live/chart').length
    await p.selectOption('#currency','eur')
    await p.waitForSelector('#priceCursor')
    assert.equal(calls.filter(x=>x==='/live/chart').length,charts+1)
    await expect(.9,'EUR')
  }
  // Expire without receiving a new quote, even when the editor is focused.
  await amount.focus()
  const advance=seconds=>p.evaluate(async s=>{
    window.clock+=s
    ;(await import('/prices.js')).priceClock()
  },seconds)
  await advance(300)
  assert.match(await result.textContent(),/^≈/)
  await advance(1)
  await p.locator('#priceSource .late').waitFor()
  await unavailable()
  assert.ok(await amount.evaluate(el=>el===document.activeElement))
  await offered(await amount.inputValue())
  if(lang==='en'){
    await p.goto(base+'/?lang=en&lite=1&chain=onyx#prices')
    await p.waitForSelector('#priceCursor')
    assert.equal(await p.locator('#currency,#gnotConvert').count(),0)
    missingPool=true
    await p.goto(base+'/?lang=en&lite=1#home')
    await p.waitForSelector('#priceRetry')
    assert.equal(await p.locator('#gnotConvert').count(),0)
    assert.match(await p.innerText('#feedRows'),/GnoSwap/)
    await p.click('#feedRows a[href="#prices"]')
    await p.waitForSelector('#money strong')
    await expect(.036,'EUR')
  }
  // Keep the same input exact in both native denominations and all locales.
  const micro=lang==='en'||lang==='ko'
  await unit.selectOption(micro?'ugnot':'gnot')
  await amount.fill(micro?'1234567':local(1.234567))
  await offered(local(1.234567))
  const storage=()=>p.evaluate(()=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage)])
  const stored=await storage(),url=p.url().split('#')[0]
  const at=await p.evaluate(()=>{window.captureIntent=true;return Date.now()})
  await offer.focus()
  await p.keyboard.press('Enter')
  await p.waitForURL(target=>target.hash==='#swap')
  assert.equal(p.url(),url+'#swap')
  assert.deepEqual(await p.evaluate(async()=>(await import('/widgets.js')).ui.quoteIntent),
    {key:'main',units:'1234567',at})
  assert.deepEqual(await storage(),stored)
  // Up to this point every POST was blocked. Now let Swap consume the
  // one-time intent. Only its first read-only quote is allowed.
  assert.deepEqual(errors,[])
  const orders=[]
  await p.route('**/live/quote',route=>{
    orders.push(route.request().postDataJSON())
    return route.fulfill({json:{chain:'gnoland-1',time:at/1000,height,asset:'WUGNOT',method:'DrySwapRoute',
      router:'gno.land/r/gnoswap/router',path:'gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000',
      in:'1234567',out:'4000000',minimum:'3980000'}})
  },{times:1})
  await p.evaluate(()=>{
    window.captureIntent=false
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  await p.waitForSelector('#swapSource')
  await p.waitForSelector('.swapLimits')
  assert.equal(await p.inputValue('#sellAmount'),local(1.234567))
  assert.deepEqual(orders,[{chain:'main',asset:'WUGNOT',amount:'1.234567'}])
  await p.goBack()
  await offer.waitFor()
  assert.equal(await amount.inputValue(),micro?'1234567':local(1.234567))
  assert.equal(await unit.inputValue(),micro?'ugnot':'gnot')
  await p.goForward()
  await p.waitForSelector('#sellAmount')
  assert.equal(await p.inputValue('#sellAmount'),'')
  await p.goBack()
  await offer.waitFor()
  assert.equal(await amount.inputValue(),'1')
  assert.equal(await unit.inputValue(),'gnot')
  assert.equal(orders.length,1)
  assert.deepEqual(await storage(),stored)
  assert.deepEqual(errors,[])
  await p.close()
}

;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const lang of ['en','fr','de','es','ko'])await check(browser,lang)
    console.log('PASS local GNOT, µGNOT, fiat, decimal precision, focus, missing rates, stale data, retry, Onyx, one quote, converter return and no replay')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
