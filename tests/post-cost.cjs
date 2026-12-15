// All writes here are to a disposable loopback development chain.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const base='http://127.0.0.1:8188'
const rate={asset:'gno-land',provider:'CoinGecko',prices:{krw:{price:58.17},usd:{price:0.043},eur:{price:0.04}}}
const sample='가'.repeat(100)
const title='첫 질문'
const errors=[]
let scans=0

async function audit(page){
  const found=await page.evaluate(async()=>{
    const modal=document.querySelector('dialog[open]')
    const result=await axe.run(modal,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
    return {overflow:modal.scrollWidth-modal.clientWidth,issues:result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])}
  })
  assert.deepEqual(found,{overflow:0,issues:[]})
  scans++
}
async function editor(browser,lang,width=390,mode='fresh'){
  const p=await browser.newPage({viewport:{width,height:800},locale:lang})
  const requests=[],quotes=[],writes=[]
  await p.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{
    const u=new URL(r.url())
    if(u.origin!==base)errors.push(u.origin)
    requests.push(decodeURIComponent(r.url()))
    if(r.method()!=='GET')writes.push(u.pathname)
    if(u.pathname.startsWith('/journal/estimate/'))quotes.push(u.pathname)
  })
  await p.route('**/live/fiat',r=>r.fulfill({json:{...rate,time:Math.floor(Date.now()/1000)-(mode==='stale'?7200:0)}}))
  await p.goto(base+'/?lite=1&lang='+lang+'#forum/general',{waitUntil:'domcontentloaded'})
  await p.waitForSelector('#newTopic')
  assert(!requests.some(s=>s.includes('/live/fiat')||s.includes('/journal/estimate')))
  await p.click('#newTopic')
  await p.fill('#fTitle',title)
  await p.fill('#fText',sample)
  return {p,quotes,writes,requests}
}
async function preview(app){
  const {p,writes,requests}=app
  await p.click('#previewPost')
  await p.waitForSelector('#reviewCost .postCost')
  assert(await p.isDisabled('#commitBook'))
  assert.equal(await p.textContent('#sheetBody .entryText'),sample)
  assert(!requests.some(s=>s.includes(title)||s.includes(sample)||s.includes(Buffer.from(sample).toString('base64'))))
  assert.deepEqual(writes,[])
  assert(!/NaN|undefined|fCostDetails|fDeposit|fMaximum/.test(await p.innerText('#reviewCost')))
  return p.locator('#reviewCost .postCost').getAttribute('data-slot')
}
async function submit(p){
  assert.equal(await p.getAttribute('html','lang'),'ko')
  await p.check('#consent')
  const response=p.waitForResponse(r=>r.url()===base+'/journal/post',{timeout:60000})
  await p.click('#commitBook')
  return (await response).json()
}
;(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const a=await editor(b,'ko')
    const p=a.p
    await p.waitForSelector('#draftCost .postFiat')
    const initial=await p.innerText('#draftCost')
    assert.match(initial,/₩/)
    assert.deepEqual(a.quotes,['/journal/estimate/general/0/10/300'])
    await audit(p)
    await p.fill('#fText','a')
    await p.fill('#fText','가'.repeat(1366))
    assert(await p.isDisabled('#previewPost'))
    assert.equal(await p.locator('#draftCost .postCost').count(),0)
    await p.fill('#fText',sample)
    const slot=await preview(a)
    await audit(p)
    const reviewed=await p.locator('#reviewCost [data-cost]').allTextContents()
    assert.equal(reviewed.length,4)
    assert.equal(reviewed[0],initial.split('\n').find(s=>s.includes('TEST GNOT')))
    const total=Math.round(parseFloat(reviewed[0])*1e6)
    const other=await editor(b,'ko')
    assert.equal(await preview(other),slot)
    const v=await submit(p)
    assert.equal(v.format,'portleaf.forum.v1')
    assert.equal(v.sourceId,Number(slot)+1)
    assert.equal(+v.gasFee + +v.locked,total)
    assert.equal(+v.maxDeposit + +v.gasFee,Math.round(parseFloat(reviewed[3])*1e6))
    await p.waitForSelector('.forumNotify a')
    await p.click('.forumNotify a')
    await p.waitForSelector('#bookReceipt')
    assert.match(await p.innerText('#bookReceipt'),/실제 사용·예치 합계/)
    assert.deepEqual(a.writes,['/journal/start','/journal/post'])
    const stale=await submit(other.p)
    assert.equal(stale.error,'reprice')
    await other.p.click('#backBook')
    assert.equal(await other.p.inputValue('#fText'),sample)
    await other.p.waitForSelector('#draftCost .postCost')
    assert.equal(Number(await other.p.getAttribute('#draftCost .postCost','data-slot')),v.sourceId)
    assert.deepEqual(other.writes,['/journal/start','/journal/post'])
    await other.p.close()
    await p.close()
    console.log('PASS private preview, consent, charged fee, capped deposit, stale quote and recovered draft')
    for(const [lang,w,mode] of [['en',320,'fresh'],['fr',360,'stale'],['de',390,'fresh'],['es',760,'fresh']]){
      const d=await editor(b,lang,w,mode)
      await d.p.waitForSelector('#draftCost .postCost')
      await audit(d.p)
      await preview(d)
      await audit(d.p)
      const fiat=d.p.locator('#reviewCost .postFiat')
      if(mode==='stale')assert.equal(await fiat.textContent(),'')
      else{
        await fiat.waitFor()
        assert.match(await fiat.textContent(),lang==='en'?/\$/:/€/)
      }
      assert.equal(d.quotes.length,1)
      await d.p.close()
    }
    const offline=await editor(b,'en')
    await offline.p.route('**/journal/estimate/**',r=>r.fulfill({status:503,json:{error:'estimate'}}))
    await offline.p.click('#previewPost')
    await offline.p.waitForFunction(()=>document.querySelector('#draftCost')?.innerText.includes('Couldn’t estimate'))
    assert.equal(await offline.p.locator('#commitBook').count(),0)
    assert.equal(await offline.p.inputValue('#fText'),sample)
    await offline.p.unroute('**/journal/estimate/**')
    await preview(offline)
    assert.deepEqual(errors,[])
    console.log('PASS five languages, fresh / stale fiat, quote outage / retry, '+scans+' accessibility and width checks')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
