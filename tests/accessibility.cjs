// Run with a new Chrome profile. The audit engine runs only during this test.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const origin=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.ok(origin.origin==='http://127.0.0.1:8188'||(origin.protocol==='https:'&&origin.hostname.endsWith('.ts.net')))
const routes={home:'.rank',wallet:'#history',swap:'#getQuote',chain:'.hits button',prices:'.priceRow',news:'.story',dex:'#marketTable',leaf:'#leafAmount',forum:'.boardRows',record:'#jSource',transfer:'#enrolBook',about:'.guideBody',bridgeView:'#track',drive:'#upload',lab:'#amount',alerts:'#botView',native:'#nStart'}
const urls=['en','de','fr','ko','es']
const sizes=[320,360,640,1280]
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 const results=[],failures=[]
 try{
  const page=await browser.newPage({viewport:{width:1280,height:860},reducedMotion:'reduce'})
  page.setDefaultTimeout(25000)
  await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  page.on('pageerror',e=>failures.push(e.message))
  const wait=s=>page.waitForSelector(s),press=s=>page.keyboard.press(s)
  const scan=async tag=>{
    const info=await page.evaluate(async()=>{
      const report=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
      const violations=report.violations.map(v=>({id:v.id,impact:v.impact,count:v.nodes.length,
        nodes:v.nodes.slice(0,8).map(n=>({target:n.target.join(','),problem:n.failureSummary?.slice(0,260)}))}))
      return {passes:report.passes.length,needsReview:report.incomplete.map(v=>v.id),violations}
    })
    results.push({tag,...info})
  }
  const reflow=async tag=>{
    for(const width of sizes){
      await page.setViewportSize({width,height:840})
      const problems=await page.evaluate(w=>{
        const root=document.documentElement,modal=document.querySelector('dialog[open]')
        const names=[]
        if(root.scrollWidth>w+1)names.push('page '+root.scrollWidth)
        const nav=document.querySelector('#nav')
        if(nav&&w<=500&&nav.scrollWidth>nav.clientWidth+2){
          const menu=document.querySelector('#tools')
          if(!menu?.offsetWidth||getComputedStyle(nav).overflowX!=='auto')names.push('unreachable navigation')
        }
        for(const el of document.querySelectorAll('#nav a,.stats small')){
          if(el.scrollWidth>el.clientWidth+2)names.push('text '+el.innerText)
        }
        if(modal&&modal.scrollWidth>modal.clientWidth+2)names.push('dialog '+modal.scrollWidth)
        for(const e of document.querySelectorAll('main button,main input,main select,main a,dialog[open] input,dialog[open] button')){
          const r=e.getBoundingClientRect()
          if(r.width>0&&(r.left< -2||r.right>w+2)&&!e.closest('nav,.dScroll,#chapters'))names.push((e.id||e.className||e.tagName)+' '+Math.round(r.left)+','+Math.round(r.right))
        }
        return [...new Set(names)].slice(0,8)
      },width)
      if(problems.length)failures.push([tag,width,problems.join(';')])
    }
  }
  for(const lang of urls){
    await page.goto(origin.origin+'/?lang='+lang+'&lite=1',{waitUntil:'domcontentloaded'})
    await wait('.rank')
    if(lang==='en'){
      await press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'skip')
      await press('Enter')
      assert.equal(await page.evaluate(()=>document.activeElement.tagName),'MAIN')
      assert.equal(await page.evaluate(()=>location.hash),'')
      await page.focus('#identity')
      await press('Enter')
      await wait('#address')
      await scan('address')
      await press('Escape')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'identity')
      await page.focus('#pasteHash')
      await press('Enter')
      await wait('#hashBox')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'hashBox')
      await scan('receipt-file')
      await press('Escape')
      assert.equal(await page.locator('.hits [tabindex="0"]').count(),1)
      await page.focus('.hits [tabindex="0"]')
      for(const [key,slot] of [['ArrowRight',1],['End',23],['ArrowRight',0],['ArrowLeft',23],['Home',0]]){
        await press(key)
        assert.equal(await page.evaluate(()=>document.activeElement.dataset.slot),String(slot))
      }
      await press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'aChoose')
      await press('Space')
      await wait('#periodList')
      assert.equal(await page.locator('#periodList button').count(),24)
      await scan('chart-list')
      await page.focus('#periodList button:first-child')
      await press('Enter')
      await wait('#aAllTx')
      await scan('chart-detail')
      await press('Escape')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'aChoose')
    }
    for(const [route,ready] of Object.entries(routes)){
      const tag=lang+'-'+route
      if(route!=='home')await page.evaluate(h=>{location.hash='#'+h},route)
      await wait('.view-'+route)
      await wait(ready)
      if(route==='bridgeView'){
        await wait('#laneOptions select,#laneOptions .load-error')
        await wait('#sbReport,#sbIssue')
        if(lang==='en'&&await page.isVisible('#sbReport')){
          await page.focus('[data-token="1"]')
          await press('Space')
          await wait('#sbReport[data-asset="BUBBLE"]')
          await page.focus('#sbDetail')
          await press('Enter')
          await wait('#sheetBody .sbFlags')
          await scan('bridge-detail')
          await press('Escape')
          assert.equal(await page.evaluate(()=>document.activeElement.id),'sbDetail')
        }
      }
      if(route==='drive')await wait('#items')
      if(route==='swap')await wait('#renew,#tradeError .warning,#tradeError .load-error')
      if(route==='alerts')await wait('#botView .warning,#botView .statusTag,#botView .load-error')
      await reflow(tag)
      if(lang==='en'||lang==='ko'){
        if(lang==='ko')await page.setViewportSize({width:360,height:800})
        await scan(tag)
      }
    }
  }
  await page.goto(origin.origin+'/r/demo/portleaf/v1:ko')
  await wait('main')
  await reflow('gnoweb')
  await scan('gnoweb')
  const failed=results.filter(r=>r.violations.length)
  console.log(JSON.stringify({scans:results.length,violations:failed.map(s=>[s.tag,s.violations.map(v=>v.id+' '+v.count)]),
    failures:failures.length,examples:failures.slice(0,4)}))
  if(process.env.AUDIT_FILE)fs.writeFileSync(process.env.AUDIT_FILE,JSON.stringify({results,failures},null,2)+'\n')
  if(failed.length||failures.length)process.exitCode=1
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
