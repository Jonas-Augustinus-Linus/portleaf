// Offline browser checks. All requests are intercepted, with no server or wallet.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const file=path=>join(__dirname,'..',path)
const read=name=>readFileSync(file('dashboard/'+name),'utf8')
const origin='https://portleaf.invalid'
const now=1800000000
function fixture(revision=1){
  const source=(items,extra={})=>({asOf:now,cachedStale:false,items,...extra})
  const release='https://github.com/gnolang/gno/releases/tag/v1'
  return {checked:now,asOf:now,cachedStale:false,sources:{
    status:source([],{state:'operational'}),
    upgrades:source([{title:'v1',url:release,state:'genesis'}]),
    releases:source([{title:'v1',url:release,state:'release',time:now}]),
    development:source([{title:'Skipped row',url:'https://example.invalid/'}]),
    governance:source([{title:'GovDAO #1',url:'https://gno.land/r/gov/dao:1',state:'active'}]),
    blog:source([
      {title:'Café '+revision,url:'https://gno.land/r/gnoland/blog:p/t-'+revision,time:1799971200,dateOnly:true},
      {title:'새해 소식 '+revision,url:'https://gno.land/r/gnoland/blog:p/u-'+revision}
    ],{cachedStale:true,asOf:now-7200}),
    videos:null
  }}
}
function nodeReport(){
  const hash='6a'.repeat(32)
  const rows=['gno','nodely','nodeshub'].map(name=>({name,hash,height:52,time:now,syncing:false}))
  rows[1].time-=100
  return {chain:'gnoland-1',asOf:now,matched:true,common:52,checked:3,rows}
}
function bridgeReport(){
  const mints=['8wNfCVebn4rB5WDLQNnzpnSiY9v9FrG14rLXzETMAxn3','CDrJ7eYvB5tsd82vxE3J6YnMyS3WoEtkQHeVXZyvw6a2']
  const routes=['GNOT','BUBBLE'].map((token,i)=>({
    token,mint:mints[i],route:'gno.land/r/g1zdaz6sypk5tdsjc2fzsqrrn4ttn8qzmnl4waqp/hl'+token.toLowerCase(),
    paused:{sends:false,credits:false,payouts:false},locked:'2000000',balance:'1999999',expected:'2000000',
    sent:'2000000',paid:'0',lost:'0',voided:'0',fee:'1',minimum:'1',maximum:'2',cap:'3',owed:'0',supply:null
  }))
  return {chain:'gnoland-1',asOf:now,height:500,time:now,cachedStale:false,solana:null,routes}
}
async function diagnostics(p,nodes,bridge,lang){
  const labels=JSON.parse(read('extras-'+lang+'.json'))
  const fits=()=>p.locator('#sheet').evaluate(e=>e.scrollWidth<=e.clientWidth+1)
  await p.setViewportSize({width:320,height:780})
  await p.evaluate(async now=>{
    window.clock=now
    const {ui,sheet}=await import('/widgets.js')
    ui.version++
    Object.defineProperty(navigator,'onLine',{value:false,configurable:true})
    const ticket=sheet('Gno','<div id="nodeReport"></div>')
    await (await import('/nodes.js')).compare(ticket)
    delete navigator.onLine
  },now)
  assert.equal(await p.locator('#nodeResult').count(),0)
  await p.click('#retryNodes')
  await p.waitForSelector('#nodeResult.warning')
  assert.ok(await p.locator('#retryNodes').evaluate(e=>e===document.activeElement))
  assert.match(await p.innerText('#nodeRecent'),/2\/3/)
  Object.assign(nodes.rows[1],{height:53,hash:null,time:now})
  nodes.checked=2
  await p.click('#retryNodes')
  await p.waitForSelector('#nodeResult:not(.warning)')
  assert.match(await p.innerText('#nodeRecent'),/3\/3/)
  assert.match(await p.innerText('#at-nodely'),lang==='en'?/Hash unavailable.*52/:/52/)
  assert.match(await p.innerText('#at-gno'),/ · 1$/)
  assert.ok(await fits())
  const selected=await p.evaluate(()=>{
    const selection=getSelection(),box=document.querySelector('#nodeReport')
    selection.selectAllChildren(document.querySelector('#nodeRecent'))
    const before=selection.toString()
    window.clock+=21
    box.dispatchEvent(new Event('node-tick'))
    const after=selection.toString()
    selection.removeAllRanges()
    box.querySelector('details').open=true
    box.dispatchEvent(new Event('node-tick'))
    return [before,after]
  })
  assert.match(selected[0],/3\/3/)
  assert.equal(selected[1],selected[0])
  assert.match(await p.innerText('#nodeRecent'),/0\/3/)
  await p.evaluate(async()=>{
    const {closeSheet}=await import('/widgets.js')
    closeSheet()
    const {show}=await import('/explore.js')
    const apps=[4,1,1,1,1,1].map((count,key)=>({name:'Example '+key,count,key:key+1}))
    show({size:26,count:10,failed:10,start:1,end:10,apps,first:1,last:4,fees:'0',gas:'0',bankSent:'0',entries:[]},
      {key:'main',app:-1,slot:0,page:1,failed:true,step:arg=>{window.app=arg.app},stat:()=>''})
  })
  assert.match(await p.innerText('.aLeaders [data-filter="1"]'),/4 · 40\s*%/)
  assert.match(await p.innerText('.aLeaders>div'),/1 · 10\s*%/)
  assert.equal(await p.locator('.aLeaders meter[max="10"]').count(),6)
  assert.ok(await fits())
  await p.click('[data-filter="1"]')
  assert.equal(await p.evaluate(()=>window.app),1)
  await p.evaluate(async()=>{
    const {closeSheet}=await import('/widgets.js')
    closeSheet()
    document.querySelector('#page').innerHTML='<section class="panel" id="solana"></section>'
    await (await import('/solana.js')).loadSolana()
  })
  const warning=()=>p.innerText('#sbReport .warning')
  assert.ok((await warning()).includes(labels.bUnavailable))
  assert.match(await warning(),/0[,.]000001 GNOT/)
  await p.click('#sbDetail')
  assert.match(await p.innerText('#sheetBody'),/1[,.]999999 GNOT/)
  assert.ok(await fits())
  bridge.solana={time:now,slot:555}
  bridge.routes.forEach(r=>r.supply='1999999')
  await p.clock.install({time:new Date(now*1000)})
  await p.evaluate(async()=>{
    const {closeSheet}=await import('/widgets.js')
    closeSheet()
    await (await import('/solana.js')).loadSolana()
  })
  assert.ok((await warning()).includes(labels.bGap))
  assert.match(await warning(),/0[,.]000001 GNOT/)
  await p.click('#sbDetail')
  await p.clock.fastForward(122000)
  assert.equal(await warning(),labels.bOutdated)
  assert.equal(await p.innerText('#sbDetailWarning'),labels.bOutdated)
}
async function check(browser,lang){
  const p=await browser.newPage({locale:lang,viewport:{width:320,height:800},serviceWorkers:'block'})
  p.setDefaultTimeout(7000)
  const requests=[],errors=[],dict=JSON.parse(read(lang+'.json')),labels=JSON.parse(read('bulletin-'+lang+'.json'))
  const nodes=nodeReport(),bridge=bridgeReport()
  let response=fixture()
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname.slice(1)
    requests.push(req.method()+' '+url.href)
    if(req.method()==='GET'&&url.origin===origin){
      if(!path)return route.fulfill({contentType:'text/html',body:`<!doctype html>
        <html lang="${lang}" data-mode="preview"><title>Portleaf</title>
        <meta charset="utf-8"><link rel="icon" href="data:,">
        <link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/dashboard.css">
        <body class="hub"><main class="wrap" tabindex="-1"><h1>Portleaf</h1><div id="page" class="view-news"></div></main>
        <dialog id="sheet" aria-labelledby="sheetTitle"><div id="sheetBody"></div></dialog></body></html>`})
      if(path==='ubuntu.woff2'||path==='base.css')return route.fulfill({path:file('web/'+path)})
      if(/^[a-z-]+\.(js|css|json)$/.test(path))return route.fulfill({path:file('dashboard/'+path)})
      if(path==='live/news'&&!url.search)return response?route.fulfill({json:response}):
        route.fulfill({status:503,json:{error:'unavailable'}})
      if(path==='live/nodes'&&!url.search)return route.fulfill({json:nodes})
      if(path==='live/solana'&&!url.search)return route.fulfill({json:bridge})
    }
    errors.push(req.method()+' '+url.href)
    return route.abort()
  })
  const render=home=>p.evaluate(async home=>(await import('/news.js')).news(home),!!home)
  const active=selector=>p.locator(selector).evaluate(e=>document.activeElement===e)
  const titles=()=>p.locator('.story a').allTextContents()
  const status=()=>p.innerText('#newsCount')
  const ok=()=>p.locator('.serviceStatus.ok').count()
  const select=async key=>{
    await p.focus('#newsSource')
    await p.selectOption('#newsSource',key)
    assert.ok(await active('#newsSource'))
    assert.deepEqual(await p.locator('.newsSection').evaluateAll(list=>list.map(el=>el.id)),['news-'+key])
  }
  try{
    await p.goto(origin+'/?lite=1#news')
    await p.evaluate(async({dict,now})=>{
      const {ui}=await import('/widgets.js')
      ui.view='news'
      ui.dictionary=dict
      window.clock=now
      Date.now=()=>window.clock*1000
    },{dict,now})
    await render()
    await p.waitForSelector('#newsCount[role=status]')
    await p.evaluate(()=>document.fonts.ready)
    const initial=requests.slice()
    assert.equal(await ok(),1)
    assert.equal((await titles()).length,5)
    assert.equal(await p.locator('#newsCards .newsSection').count(),7)
    assert.equal(await p.innerText('#news-upgrades .sourceFlag'),labels.u_genesis)
    assert.ok((await p.innerText('#news-status')).includes(labels.uClear))
    assert.ok((await p.innerText('#news-blog')).includes(dict.delayed))
    assert.ok((await p.innerText('#news-videos')).includes(dict.unavailable))
    assert.equal(await p.getByRole('searchbox',{name:labels.uSearch}).count(),1)
    assert.equal(await p.getByRole('combobox',{name:labels.uSource}).count(),1)
    for(const width of [320,360,640,1280]){
      await p.setViewportSize({width,height:790})
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' overflow '+width)
    }
    await p.focus('[data-feed=people]')
    await p.keyboard.press('Space')
    assert.ok(await active('[data-feed=people]'))
    assert.deepEqual(await titles(),['GovDAO #1','Café 1','새해 소식 1'])
    await select('videos')
    assert.ok((await status()).includes(dict.unavailable))
    await select('blog')
    await p.fill('#newsQuery','CAFE')
    assert.ok(await active('#newsQuery'))
    assert.deepEqual(await titles(),['Café 1'])
    assert.match(await p.getAttribute('.story time','datetime'),/^\d{4}-\d\d-\d\d$/)
    assert.ok((await status()).includes(labels.uShowing.replace('{n}','1').replace('{m}','5')))
    await p.fill('#newsQuery','absent')
    assert.deepEqual(await titles(),[])
    assert.ok((await status()).includes(labels.uNoMatch))
    await p.evaluate(()=>{
      const input=document.querySelector('#newsQuery')
      input.value='새해   소식'
      input.dispatchEvent(new InputEvent('input',{isComposing:true}))
    })
    assert.deepEqual(await titles(),[])
    await p.dispatchEvent('#newsQuery','compositionend')
    assert.deepEqual(await titles(),['새해 소식 1'])
    await p.click('#newsReset')
    assert.ok(await active('#newsQuery'))
    assert.equal((await titles()).length,5)
    assert.equal(await p.inputValue('#newsSource'),'')
    assert.deepEqual(requests,initial,'Filtering should not send any requests')

    await select('blog')
    await p.fill('#newsQuery','cafe')
    response=fixture(2)
    await render()
    assert.ok(await active('#newsQuery'))
    assert.deepEqual(await titles(),['Café 2'])
    const delayed=await status()
    response=null
    await render()
    assert.equal(await ok(),0)
    assert.ok((await status()).includes(labels.uRefreshFailed))
    assert.notEqual(await status(),delayed)
    assert.ok(await active('#newsQuery'))
    assert.deepEqual(await titles(),['Café 2'])
    response=fixture(3)
    await p.click('#reloadNews')
    await p.waitForSelector('.serviceStatus.ok')
    assert.ok(await active('#reloadNews'))
    assert.equal(await status(),delayed)
    assert.deepEqual(await titles(),['Café 3'])
    await p.click('.story [data-linkid]')
    const draft=await p.evaluate(async()=>(await import('/widgets.js')).ui.recordDraft)
    assert.deepEqual(draft,{kind:'link',title:'Café 3',text:response.sources.blog.items[0].url})
    assert.equal(requests.filter(r=>r.endsWith('/live/news')).length,4)

    if(lang==='en'){
      response={sources:Object.fromEntries(Object.keys(fixture().sources).map(k=>[k,null]))}
      await p.click('#newsReset')
      await render()
      assert.ok((await status()).includes(dict.unavailable))
      assert.equal(await p.locator('.newsSection').count(),7)
      await p.fill('#newsQuery','absent')
      assert.ok((await status()).includes(dict.unavailable))
      assert.ok(!(await status()).includes(labels.uNoMatch))
      await p.click('#newsReset')
      response=fixture()
      await render()
      assert.equal(await ok(),1)
      await p.evaluate(()=>{window.clock+=120;document.dispatchEvent(new Event('visibilitychange'))})
      assert.equal(await ok(),0)
      assert.ok(!(await p.innerText('#news-status')).includes(labels.uClear))
      response.sources.status.asOf=now+120
      response.sources.status.state='degraded'
      await render()
      assert.ok((await p.innerText('.serviceStatus')).includes(labels.u_degraded))
      response.sources.status.state='operational'
      response.cachedStale=true
      await render()
      assert.equal(await ok(),0)
      assert.ok((await p.innerText('#news-governance')).includes(dict.delayed))
      await p.evaluate(async()=>{
        const {ui}=await import('/widgets.js')
        ui.version++
        document.querySelector('#page').innerHTML='<div id="topNews"></div>'
      })
      await render(true)
      assert.ok((await p.locator('.bulletin small').allTextContents()).every(text=>text.includes(dict.delayed)))
      const checked=await p.evaluate(async tm=>(await import('/widgets.js')).formatTime(tm,true),now-7200)
      assert.ok((await p.textContent('.bulletin [data-checked=blog]')).includes(checked))
      response.cachedStale=false
      await render(true)
      assert.equal(await ok(),1)
      await p.evaluate(()=>window.dispatchEvent(new Event('offline')))
      assert.equal(await ok(),0)
      await p.evaluate(async()=>{
        const {ui}=await import('/widgets.js')
        ui.version++
        document.querySelector('#page').replaceChildren()
      })
      response=null
      await render()
      response=fixture()
      await p.focus('.load-error button')
      await p.keyboard.press('Enter')
      await p.waitForSelector('#newsSource')
      assert.ok(await active('[data-feed=all]'))
    }
    await diagnostics(p,nodes,bridge,lang)
    assert.equal(requests.filter(r=>r.endsWith('/live/nodes')).length,2)
    assert.deepEqual(errors,[])
    console.log('PASS',lang,'news filters, timestamps, focus, saved links, nodes, transaction shares and bridge warnings')
  }finally{await p.close()}
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{for(const lang of ['en','fr','de','es','ko'])await check(browser,lang)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
