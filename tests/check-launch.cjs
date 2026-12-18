// Only public assets on an isolated preview. No transaction endpoint is called.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const sample=readFileSync(join(__dirname,'../examples/Orbit.mp4'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const base=process.env.DASHBOARD||'http://127.0.0.1:8188'
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)

async function test(browser){
  const page=await browser.newPage({locale:'de-AT',viewport:{width:390,height:844},reducedMotion:'reduce'})
  const allowed=['/check','/check.css','/check.js','/check-data.js','/reference.js','/chain-data.js']
  const issues=[],requests=[]
  let videos=0,mode='ok',release
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,170))})
  await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url())
    if(req.method()==='GET'&&u.origin===base){
      if(allowed.includes(u.pathname)){
        requests.push(u.pathname)
        return route.continue()
      }
      if(u.pathname==='/Orbit.mp4'){
        videos++
        if(mode==='wait'){
          await new Promise(resolve=>{release=resolve})
          return route.fulfill({body:sample,contentType:'video/mp4'}).catch(()=>{})
        }
        if(mode==='bad'){
          const wrong=Buffer.from(sample)
          wrong[wrong.length-1]^=1
          return route.fulfill({body:wrong,contentType:'video/mp4'})
        }
        return route.continue()
      }
    }
    issues.push(req.method()+' '+u.pathname)
    return route.abort()
  })
  const state=s=>page.waitForSelector('#result[data-state="'+s+'"]')
  const open=async query=>{await page.goto(base+'/check'+query);await state('empty')}
  const value=id=>page.textContent('#'+id)
  const audit=async()=>{
    const errors=await page.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.map(v=>[v.id,v.nodes[0].target]))
    assert.deepEqual(errors,[])
  }
  await open('')
  assert.equal(await page.getAttribute('html','lang'),'de')
  assert.deepEqual([...requests].sort(),[...allowed].sort())
  assert.equal(videos,0)
  const total=await page.evaluate(()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].reduce((n,item)=>n+item.encodedBodySize,0))
  assert(total>0&&total<15000,'initial encoded bytes '+total)
  assert(sample.length>total)
  await open('?lang=ko')
  assert.equal(await page.getAttribute('html','lang'),'ko')
  await page.focus('#second')
  await page.keyboard.press('Enter')
  await state('no')
  const second=await value('computed')
  assert.notEqual(second,await value('receiptHash'))
  await page.click('#first')
  await state('ok')
  assert.equal(await value('computed'),await value('receiptHash'))
  assert.equal(videos,0)
  for(const view of ['orders','videoMode']){
    if(view==='videoMode'){
      await page.click('#videoMode')
      await state('empty')
      assert.equal(videos,1)
      await page.click('#first')
      await state('ok')
      const marker=JSON.stringify({format:'portleaf.sha256.v1',bytes:sample.length,sha256:sha(sample)},null,2)
      assert.equal(await value('computed'),sha(marker))
      assert.equal(await page.evaluate(()=>document.querySelector('video').paused),true)
    }
    await page.click('summary')
    for(const lang of ['en','fr','de','es','ko']){
      await page.selectOption('#language',lang)
      await state('ok')
      assert.equal(await page.getAttribute('#back','href'),'/start?lang='+lang)
      assert.equal(await page.getAttribute('#create','href'),'/?lang='+lang+'#native')
      for(const width of [320,390,760,1280]){
        await page.setViewportSize({width,height:844})
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
      }
      await audit()
      await page.click('#second')
      await state('no')
      await page.click('#first')
      await state('ok')
    }
    assert.equal(videos,view==='orders'?0:1)
  }
  await page.click('#reset')
  await state('empty')
  assert.equal(await value('computed'),'—')
  mode='bad'
  await open('?lang=en')
  await page.click('#videoMode')
  await state('error')
  assert.equal(await page.getAttribute('#clip','src'),null)
  assert.equal(await value('computed'),'—')
  mode='ok'
  await page.click('#first')
  await state('ok')
  assert.equal(videos,3)
  mode='wait'
  await open('')
  const start=page.waitForRequest(r=>r.url()===base+'/Orbit.mp4')
  await page.click('#videoMode')
  await start
  await page.click('#orders')
  await state('empty')
  release()
  await page.click('#second')
  await state('no')
  assert.equal(await value('computed'),second)
  assert.equal(await page.getAttribute('#clip','src'),null)
  assert.equal(videos,4)
  assert.deepEqual(await page.context().cookies(),[])
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0])
  assert.deepEqual(issues,[])
  console.log('PASS two receipt examples, '+total+' initial bytes, lazy video, invalid/late sample, five locales, 10 axe checks, 40 layouts, no wallet requests')
}

;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{await test(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
