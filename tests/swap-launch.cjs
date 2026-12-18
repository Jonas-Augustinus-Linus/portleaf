// Offline component checks. Every request is intercepted, with no gateway or wallet.
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const dashboard=resolve(__dirname,'../dashboard')
const origin='http://127.0.0.1:8933'
const locales=['en','ko','fr','de','es']

async function fixture(browser,{lang='en',pool=false,preview=false,home=false,watch=false,scale=8}={}){
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:320,height:850}})
  page.setDefaultTimeout(8000)
  const errors=[],assets=[]
  page.on('pageerror',e=>errors.push(e.message))
  const dictionary={...require(dashboard+'/'+lang+'.json')}
  if(pool)Object.assign(dictionary,require(dashboard+'/exchange-'+lang+'.json'),require(dashboard+'/orders-'+lang+'.json'))
  await page.route('**/*',r=>{
    const url=new URL(r.request().url()),path=url.pathname
    if(url.origin===origin){
      if(path==='/')return r.fulfill({contentType:'text/html',body:
        '<!doctype html><html lang="'+lang+'" data-site="hub" data-saver="on"><title>Portleaf</title>'+
        '<link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/dashboard.css">'+
        (pool?'<link rel="stylesheet" href="/dex.css"><link rel="stylesheet" href="/pool-order.css">':'')+
        '<body class="hub"><main class="wrap"><h1>Portleaf</h1><div id="page"><div id="orderPane"></div></div></main>'+
        '<dialog id="sheet" aria-labelledby="sheetTitle"><div id="sheetBody"></div></dialog></body></html>'})
      if(path==='/base.css')return r.fulfill({path:resolve(dashboard,'../web/base.css')})
      if(/^\/[\w-]+\.(js|css)$/.test(path)&&path!=='/signer.js'){
        assets.push(path)
        return r.fulfill({path:dashboard+path})
      }
    }
    errors.push(url.href)
    return r.abort()
  })
  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')})
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
  await page.goto(origin+'/?lite=1')
  await page.evaluate(async({pool,preview,dictionary,watch,home,scale})=>{
    const {ui,$,sheet}=await import('/widgets.js')
    Object.assign(ui,{dictionary,preview,view:pool?'dex':home?'home':'swap'})
    const {poolId,wug,gns}=await import('/pool-amounts.js')
    const asset='gno.land/r/example/token.FERN'
    const path=asset+':'+wug+':500',id=await poolId(path),router='gno.land/r/gnoswap/router'
    window.model={ui,sheet,calls:[],out:'4975001',diff:'-4.1',age:7}
    window.fetch=async(url,opts)=>{
      if(pool&&url==='/live/pool-funds'&&ui.connected){
        model.costs=null
        return {ok:true,json:async()=>({id,chain:'gnoland-1',height:901,time:Math.floor(Date.now()/1000),
          token:wug,address:ui.address,available:'9223372036854775807',gnot:'5000000'})}
      }
      if(opts.method!=='POST'||url!==(pool?'/live/pool-quote':'/live/quote'))throw Error('Unexpected API '+url)
      const body=JSON.parse(opts.body)
      model.calls.push(body)
      const input=pool?body.amount:String((await import('/connect.js')).units(body.amount))
      const quote={chain:'gnoland-1',time:Math.floor(Date.now()/1000)-model.age,height:900,method:'DrySwapRoute',router,
        in:input,out:model.out}
      if(pool)Object.assign(quote,{id,side:'buy',fee:500,routerBps:15,implementation:router+'/v2',path:wug+':'+asset+':500',
        observedHead:true,alternatives:model.alternatives||[]})
      else Object.assign(quote,{asset:'WUGNOT',path:wug+':'+gns+':3000',poolDifference:model.diff,
        minimum:String((BigInt(model.out)*995n+999n)/1000n)})
      return {ok:true,json:async()=>quote}
    }
    if(pool){
      const {openOrder}=await import('/pool-order.js')
      const pair={path,id,fee:500,inverse:false,base:'FERN',quote:'WUGNOT',baseDecimals:scale,quoteDecimals:6}
      model.spot={id,chain:'gnoland-1',time:Math.floor(Date.now()/1000),spot:'1'}
      model.pair=pair
      model.open=opts=>openOrder({p:pair,key:'main',side:'buy',pane:$('orderPane'),mounted:()=>true,
        pairs:()=>[pair],spot:()=>model.spot,costs:()=>model.costs,...opts})
      await model.open()
    }else{
      if(watch){
        ui.address='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
        ui.account={chain:'gnoland-1',address:ui.address,wugnot:'9007199254740999',gnot:'100000'}
      }
      const market=await import('/market.js')
      model.reload=market.loadSwap
      $('page').innerHTML=market.swapPanel()
      market.loadSwap(false)
    }
    model.edit=value=>{
      const input=$(pool?'poolAmount':'sellAmount')
      input.value=value
      input.dispatchEvent(new Event('input'))
    }
    model.act=()=>$(pool?'poolSubmit':'getQuote').click()
  },{pool,preview,dictionary,watch,home,scale})
  const calls=()=>page.evaluate(()=>model.calls)
  const click=s=>page.locator(s).evaluate(button=>button.click())
  const wait=s=>page.locator(s).first().waitFor({state:'attached'})
  const done=async()=>{
    await page.context().close()
    assert.deepEqual(errors,[])
  }
  return {page,dictionary,calls,click,wait,done,assets}
}

async function estimate(browser,lang,pool){
  const preview=lang!=='en'
  const {page:p,dictionary:t,calls,click,wait,done,assets}=await fixture(browser,{lang,pool,preview})
  const field=pool?'#poolAmount':'#sellAmount',status=pool?'#orderFeedback':'#tradeError'
  const output=pool?'#poolReceive':'#result',symbol=pool?'FERN':'GNS',scale=pool?8:6
  const amount=n=>new Intl.NumberFormat(lang,{maximumFractionDigits:scale}).format(n/10**scale)+' '+symbol
  assert.match(await p.innerText(pool?'#orderContext':'#swapContext'),/gnoland-1/)
  if(!pool){
    assert(!assets.includes('/swap-review.js')&&!assets.includes('/swap-actions.js'))
    assert.match(await p.innerText('#trade a[href="#lab"]'),/dev · PORT ↔ TIDE/)
  }
  // Edit while a quote is in flight. Neither the stale reply nor the late
  // module import may bring the old amount back.
  await p.evaluate(()=>{model.edit('1');model.act();model.edit('2')})
  await p.locator(field).press('Enter')
  await wait('.swapLimits')
  assert.deepEqual((await calls()).map(row=>row.amount),pool?['1000000','2000000']:['1','2'])
  const values=selector=>p.locator(selector+' .swapLimits b').allTextContents()
  assert.deepEqual(await values('main'),[amount(4950126),amount(24875)])
  assert.equal(await p.innerText(status+' .warning'),t.wideDifference)
  assert.match(await p.innerText('.swapRate'),/^1 WUGNOT/)
  await p.locator('.swapRate').press('Space')
  assert((await p.innerText('.swapRate')).startsWith('1 '+symbol))
  assert(await p.locator('.swapRate').evaluate(el=>el===document.activeElement))
  if(pool)await p.evaluate(()=>{model.spot.delayed=true})
  const slip=pool?'[data-bps="10"]':'[data-slip="10"]'
  await p.locator(slip).press('Enter')
  assert.equal(await p.getAttribute(slip,'aria-pressed'),'true')
  assert(await p.locator(slip).evaluate(el=>el===document.activeElement))
  assert.deepEqual(await values('main'),[amount(4970026),amount(4975)])
  if(pool)assert.equal(await p.locator('.orderComparison .kv,#orderFeedback .warning').count(),0)
  assert((await p.innerText('.swapRate')).startsWith('1 '+symbol))
  assert.equal(await p.getAttribute(status,'aria-atomic'),'true')
  assert((await p.textContent(status)).includes(amount(4970026)))
  assert.equal((await calls()).length,2)
  await p.evaluate(()=>model.act())
  await wait('#sheet .swapSummary')
  assert.deepEqual(await values('#sheet'),await values('main'))
  assert.equal(await p.locator('#submitSwap,#signPool').count(),0)
  assert.equal(await p.locator('#connectTrade,#connectPool').count(),preview?0:1)
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
    document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1),true)
  await p.clock.runFor(38000) // 7 s old at arrival, still valid at +45 s.
  assert(await p.isVisible('#sheet .swapSummary'))
  await p.clock.runFor(1000)
  assert.equal(await p.innerText('#sheet .warning'),t.expired)
  assert.equal(await p.innerText(status),t.expired)
  assert.equal(await p.locator('#connectTrade,#connectPool,#submitSwap,#signPool,.swapLimits,.swapRate').count(),0)
  assert.equal(await p.textContent(output),'—')
  assert.equal((await calls()).length,2)
  assert.equal(await p.evaluate(()=>document.activeElement.id),'dismiss')
  await p.locator('#reloadQuote').press('Enter')
  await wait('.swapLimits')
  assert(await p.locator(field).evaluate(el=>el===document.activeElement))
  assert.equal(await p.getAttribute(slip,'aria-pressed'),'true')
  assert.deepEqual(await values('main'),[amount(4970026),amount(4975)])
  assert.equal((await calls()).length,3)
  assert(!await p.isVisible('#sheet'))
  if(!pool){
    await p.locator('#renew').press('Enter')
    await wait('.swapLimits')
    assert(await p.locator(field).evaluate(el=>el===document.activeElement))
  }
  await p.evaluate(()=>{model.edit('3')})
  assert.equal(await p.textContent(output),'—')
  assert.equal(await p.locator('.swapLimits').count(),0)
  await done()
}

async function boundaries(browser){
  const {page:p,click,wait,calls,done,assets}=await fixture(browser,{home:true,watch:true})
  await wait('#sellMax')
  await click('[data-share="25"]')
  assert.equal(await p.inputValue('#sellAmount'),'2251799813.685249')
  const update=balance=>p.evaluate(n=>{
    model.ui.account.wugnot=n
    document.getElementById('offered').dispatchEvent(new Event('balance-loaded'))
  },balance)
  await update('1')
  await wait('[data-share="25"]:disabled')
  await click('#sellMax')
  assert.equal(await p.inputValue('#sellAmount'),'0.000001')
  await update('1000000000000000000')
  await wait('#sellMax:disabled')
  await click('[data-share="75"]')
  assert.equal(await p.inputValue('#sellAmount'),'750000000000.000000')
  await click('#reverse')
  assert((await p.innerText('#chooseSell')).includes('GNS'))
  assert.equal(await p.inputValue('#sellAmount'),'')
  await click('#chooseSell')
  await click('[data-pick="WUGNOT"]')
  assert((await p.innerText('#chooseSell')).includes('WUGNOT'))
  await wait('#sellShares')
  await click('[data-share="25"]')
  await p.evaluate(()=>{
    const account=model.ui.account
    model.ui.address='g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'
    model.ui.account={...account,address:model.ui.address,wugnot:'1000000'}
    model.reload()
  })
  assert.equal(await p.inputValue('#sellAmount'),'')
  assert(await p.isDisabled('#getQuote'))
  await wait('#sellMax')
  await click('#sellMax')
  assert.equal(await p.inputValue('#sellAmount'),'1.000000')
  await p.evaluate(()=>{model.ui.key='onyx';model.ui.account=null;model.reload()})
  assert.equal(await p.inputValue('#sellAmount'),'')
  await p.evaluate(()=>{model.edit('1.2');model.ui.key='main';model.reload(false)})
  assert.equal(await p.inputValue('#sellAmount'),'1.2')
  assert.deepEqual(await calls(),[])
  assert(!assets.includes('/swap-review.js'))
  await done()
  const tiny=await fixture(browser,{pool:true,scale:18})
  await tiny.page.evaluate(()=>{model.edit('10');model.out='1';model.act()})
  await tiny.wait('.swapLimits')
  assert.match(await tiny.page.innerText('.swapRate'),/< 0\.000000000000000001 FERN/)
  assert.deepEqual(await tiny.page.locator('.swapLimits b').allTextContents(),['0.000000000000000001 FERN','0 FERN'])
  await tiny.done()
}

async function orderReview(browser){
  const {page:p,wait,click,done}=await fixture(browser,{pool:true})
  assert(await p.isVisible('#orderPane a[href="#swap"]'))
  assert.equal(await p.evaluate(async()=>{
    try{await model.open({bps:75});return false}catch(e){return e.message==='wrongData'}
  }),true)
  await p.evaluate(async()=>{
    const {poolId,wug}=await import('/pool-amounts.js')
    const p=model.pair,path=p.path.replace(/:500$/,':3000')
    const alt={...p,path,id:await poolId(path),fee:3000}
    model.alternatives=[{id:alt.id,fee:alt.fee,path:wug+':'+path.split(':')[0]+':3000',out:'5000000'}]
    model.costs={count:6,gas:['190608','195501'],locked:['1880400','2090300']}
    await model.open({amount:'2',bps:100,pairs:()=>[p,alt],switchTo:(...args)=>{model.selection=args}})
  })
  assert.equal(await p.getAttribute('[data-bps="100"]','aria-pressed'),'true')
  await click('[data-bps="10"]')
  await click('[data-tier]')
  assert.deepEqual(await p.evaluate(()=>model.selection.slice(1)),['2',10])
  assert.match(await p.innerText('#orderTerms'),/estimate includes pool and router fees/)
  await click('#poolSubmit')
  await wait('#sheet .orderCosts')
  assert.equal(await p.locator('.orderCosts').count(),2)
  await p.evaluate(()=>{model.costs=null;window.dispatchEvent(new Event('dex-clock'))})
  assert.equal(await p.locator('.orderCosts').count(),0)
  await p.evaluate(()=>{
    model.costs={count:3,gas:['1','2']}
    window.dispatchEvent(new Event('dex-clock'))
  })
  assert.equal(await p.locator('.orderCosts').count(),2)
  await p.keyboard.press('Escape')
  await p.evaluate(()=>{
    model.ui.address='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
    model.ui.connected=true
    model.act()
  })
  await wait('#signPool')
  assert(await p.isDisabled('#signPool'))
  assert.equal(await p.locator('#sheet .orderCosts').count(),0)
  assert.match(await p.innerText('#sheet'),/estimate includes pool and router fees/)
  assert.equal(await p.locator('#sheet .swapSummary').last().locator('.kv b').textContent(),'9,223,372,036,854.775807 WUGNOT')
  assert(await p.locator('#sheet').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await p.keyboard.press('Escape')
  await p.evaluate(async()=>{
    const {poolId}=await import('/pool-amounts.js')
    const path=model.pair.path.replace('FERN','WUGNOT')
    await model.open({p:{...model.pair,path,id:await poolId(path),base:'WUGNOT'},side:'sell'})
  })
  assert.equal(await p.locator('#orderPane a[href="#swap"]').count(),0)
  await done()
}

async function activityFilter(browser){
  const {page:p,wait,click,done}=await fixture(browser)
  await p.evaluate(async()=>{
    const {ui,$}=await import('/widgets.js')
    const {loadPulse,pulseCard}=await import('/market.js')
    Object.assign(ui,{view:'chain',metric:'failed'})
    const sample={chain:'gnoland-1',blocks:1440,height:1500,start:61,began:100,ended:200,
      bins:Array(24).fill(3),series:{failed:Array(24).fill(1)},failed:24,total:72}
    window.fetch=async(url,opts)=>{
      if(url.startsWith('/live/pulse?'))return {ok:true,json:async()=>sample}
      if(url!=='/live/detail')throw Error('Unexpected API '+url)
      const body=JSON.parse(opts.body)
      model.calls.push(body)
      return {ok:true,json:async()=>({...sample,slot:body.slot,page:0,count:0,end:120,size:3})}
    }
    $('page').innerHTML=pulseCard()
    await loadPulse()
  })
  for(const [slot,failed,dialog] of [[2,true,false],[3,true,true],[4,false,false]]){
    if(!failed)await p.selectOption('#chartMetric','tx')
    if(dialog)await click('#aChoose')
    await click('[data-'+(dialog?'period':'slot')+'="'+slot+'"]')
    await wait('#aFailed')
    const request=await p.evaluate(()=>model.calls.at(-1))
    assert.deepEqual([request.slot,request.failed],[slot,failed])
    assert.equal(await p.getAttribute('#aFailed','aria-pressed'),String(failed))
    await p.keyboard.press('Escape')
  }
  await done()
}

async function delayedReview(browser){
  const {page:p,wait,done}=await fixture(browser)
  let release
  const gate=new Promise(resolve=>{release=resolve})
  await p.route('**/swap-actions.js',async r=>{await gate;await r.fallback()})
  await p.evaluate(()=>{model.edit('1');model.act()})
  await wait('.swapLimits')
  const started=p.waitForRequest('**/swap-actions.js')
  await p.evaluate(()=>model.act())
  await started
  await p.evaluate(()=>model.edit('2'))
  release()
  await wait('#getQuote:not([aria-busy])')
  assert(!await p.isVisible('#sheet'))
  assert.equal(await p.textContent('#result'),'—')
  await done()
}

async function connectedReview(browser){
  const {page:p,wait,click,done,dictionary:t}=await fixture(browser,{watch:true})
  // The preflight check rejects the changed identity locally. The fixture
  // rejects any attempt to load a signer, even if the check regresses.
  await p.evaluate(()=>{model.ui.connected=true;model.edit('2.000001');model.act()})
  await wait('.swapLimits')
  await click('[data-slip="10"]')
  await p.evaluate(()=>model.act())
  await wait('#submitSwap')
  const [approval,swap]=JSON.parse(await p.textContent('#sheet pre'))
  assert.equal(approval.value.args[1],'2000001')
  assert.equal(swap.value.args[5],'4970026')
  assert.equal(await p.locator('#sheet .swapLimits b').first().textContent(),'4.970026 GNS')
  await p.evaluate(()=>{model.ui.address=''})
  await click('#submitSwap')
  assert.equal(await p.innerText('#sheet .warning'),t.walletChanged)
  assert(!await p.isVisible('#submitSwap'))
  await done()
}

async function unrelatedSheet(browser){
  const {page:p,wait,done}=await fixture(browser)
  await p.evaluate(()=>{model.edit('1');model.act()})
  await wait('.swapLimits')
  await p.evaluate(()=>model.act())
  await wait('#connectTrade')
  await p.evaluate(()=>model.sheet('Another page','<p id="unrelated">Still open</p>',true))
  await p.clock.runFor(39000)
  assert.equal(await p.innerText('#unrelated'),'Still open')
  assert.equal(await p.textContent('#result'),'—')
  await done()
}

;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    await boundaries(browser)
    await orderReview(browser)
    await activityFilter(browser)
    await delayedReview(browser)
    await connectedReview(browser)
    await unrelatedSheet(browser)
    for(const lang of locales)for(const pool of [false,true])await estimate(browser,lang,pool)
    console.log('PASS offline swaps · 5 languages, 2 routes, balance presets, tier and refresh limits, fees, expiry, focus and failed activity filters')
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
