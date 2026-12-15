// Public contract reads only. Browser fixtures introduce out-of-date or inconsistent data.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const target=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.ok(target.origin==='http://127.0.0.1:8188'||(target.protocol==='https:'&&target.hostname.endsWith('.ts.net')))
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:320,height:760}})
  page.setDefaultTimeout(28000)
  const issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  page.on('request',r=>{
   if(r.method()!=='GET'||!r.url().startsWith(target.origin+'/'))issues.push('outside read-only scope')
  })
  const wait=s=>page.waitForSelector(s)
  const url=target.origin+'/?lang=en&chain=main#bridgeView'
  const [reply]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/live/solana')),page.goto(url)])
  assert.equal(reply.status(),200)
  const source=await reply.json()
  assert.equal(source.chain,'gnoland-1')
  assert.deepEqual(source.routes.map(r=>r.token),['GNOT','BUBBLE'])
  await wait('#sbReport[data-asset=GNOT]')
  for(const lang of ['en','de','es','ko','fr']){
   if(lang!=='en'){
    await page.selectOption('#lang',lang)
    await wait('html[lang='+lang+'] #sbReport[data-asset=GNOT]')
   }
   for(const [i,r] of source.routes.entries()){
    await page.click('.sbSwitch [data-token="'+i+'"]')
    await wait('#sbReport[data-asset='+r.token+']')
    for(const [stage,paused] of Object.entries(r.paused)){
      assert.equal(await page.locator('#sbReport [data-stage='+stage+'] b').getAttribute('class'),paused?'sbStop':'sbNeutral')
    }
    for(const selector of ['#sbReport','#solana','main'])assert.ok(await page.locator(selector).evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    await page.click('#sbDetail')
    await wait('#sheetBody .sbFlags')
    assert.ok((await page.innerText('#sheetBody')).includes(r.mint))
    assert.ok(await page.locator('#sheet').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    await page.keyboard.press('Escape')
   }
  }
  let calls=0
  let fixture=null
  await page.route('**/live/solana',async route=>{
   calls++
   await route.fulfill({json:fixture})
  })
  await page.selectOption('#chainSelect','onyx')
  await wait('#solana .hint')
  assert.equal(calls,0)
  assert.equal(await page.locator('#sbReport').count(),0)
  const now=Math.floor(Date.now()/1000)
  let scenario=0
  const test=async(change,selector)=>{
   fixture=structuredClone(source)
   fixture.time=now
   fixture.cachedStale=false
   fixture.solana={time:now,slot:100}
   fixture.routes.forEach(r=>r.supply=r.expected)
   change(fixture)
   await page.goto(url.replace('#bridgeView','&case='+(++scenario)+'#bridgeView'))
   await wait(selector)
  }
  await test(d=>{d.solana=null;d.routes.forEach(r=>r.supply=null)},'#sbReport .warning')
  assert.equal(await page.locator('.sbValues b').nth(1).textContent(),'—')
  assert.ok((await page.locator('#sbReport .warning').innerText()).includes('unavailable'))
  await test(d=>{d.routes[0].supply=(BigInt(d.routes[0].expected)+1n).toString()},'#sbReport .warning')
  assert.ok((await page.locator('#sbReport .warning').innerText()).includes('differ'))
  await test(d=>{d.cachedStale=true},'#sbReport .warning')
  assert.ok((await page.locator('#sbReport .warning').innerText()).includes('Earlier'))
  await test(d=>{d.routes[0].mint='untrusted'},'#sbIssue')
  await test(d=>{d.routes[1].paused.sends=1},'#sbIssue')
  await test(d=>{d.chain='onyx-1'},'#sbIssue')
  assert.equal(calls,6)
  assert.deepEqual(issues,[])
  console.log('PASS Gno ↔ Solana · fixed routes, both assets, 5 languages, 320px, stale, missing supply, amount gap, changed mint or chain, no writes')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
