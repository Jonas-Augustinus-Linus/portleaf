// Check text bounds near the wallet illustration and the active navigation underline.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const target=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.ok(target.origin==='http://127.0.0.1:8188'||(target.protocol==='https:'&&target.hostname.endsWith('.ts.net')))
;(async()=>{
 const base=target.origin
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage()
  const overlaps=[],wait=sel=>page.waitForSelector(sel)
  page.on('pageerror',e=>overlaps.push(e.message))
  for(const lang of ['ko','en','de','fr','es']){
   await page.goto(base+'/?lang='+lang+'&lite=1#wallet')
   await wait('.portfolio .sail')
   for(const width of [320,330,350,360,375,390,410,425,449,456,480,500,510,550,568,590,600,619,620,621,640,641,750,794,824,900,991,1080,1170,1380]){
    await page.setViewportSize({width,height:890})
    const found=await page.evaluate(()=>{
     const b=document.querySelector('.portfolio .sail').getBoundingClientRect(),bad=[]
     for(const el of document.querySelectorAll('.portfolio h2,.portfolio p,.portfolio small,#watchNow')){
      const r=document.createRange()
      r.selectNodeContents(el)
      for(const a of r.getClientRects())if(a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)bad.push([el.tagName,Math.round(a.right-b.left)])
     }
     const nav=document.querySelector('nav .active')
     const n=nav.querySelector('span').getBoundingClientRect()
     if(n.bottom>nav.getBoundingClientRect().bottom-3)bad.push('nav')
     return bad
    })
    if(found.length)overlaps.push({lang,width,found})
   }
  }
  assert.deepEqual(overlaps,[])
  console.log('PASS wallet text clears illustration and nav underline · 30 widths × 5 languages')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
