// Offline receipts, five locales and the direct link from Transparency.
const {chromium}=require('playwright')
const fs=require('node:fs/promises')
const assert=require('node:assert/strict')
const base='http://127.0.0.1:8188'
const errors=[]
async function scan(p){
 const data=await p.evaluate(async()=>{
  await document.fonts.ready
  const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
  const overflow=document.body.scrollWidth>window.innerWidth
  return {overflow,issues:result.violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target.join(' '))])}
 })
 assert.deepEqual(data,{overflow:false,issues:[]})
}
async function visit(b,lang,width){
 const p=await b.newPage({locale:lang,viewport:{width,height:920},serviceWorkers:'block'})
 p.setDefaultTimeout(12000)
 await p.addInitScript({path:require.resolve('axe-core/axe.min.js')})
 const paths=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{
  const u=new URL(r.url())
  if(u.origin!==base||r.method()!=='GET')errors.push(r.method()+' '+u.pathname)
  paths.push(u.pathname)
 })
 await p.goto(base+'/?lang='+lang+'&lite=1#leaf/compare')
 await p.waitForSelector('#studyStep')
 assert.equal(await p.locator('#studyTarget').inputValue(),'10000-10')
 assert.deepEqual(await p.locator('#cp-burnCount td').allTextContents(),['130','32'])
 assert.equal(await p.locator('#studyGraph .cpBurn').count(),32)
 assert.equal(await p.locator('#studyGraph .cpHold').count(),98)
 assert.equal(await p.locator('#studyIndex').textContent(),'130 / 130')
 assert.equal(await p.locator('.cpStudy').innerText().then(t=>/\bcp[A-Z]|undefined|NaN/.test(t)),false)
 assert(paths.includes('/compare-'+lang+'.json'))
 assert(!paths.some(v=>v.startsWith('/journal/')||v.startsWith('/live/')||v==='/leaf.js'||v==='/signer.js'))
 await p.locator('details summary').first().click()
 await scan(p)
 if(lang==='en'){
  assert.deepEqual(await p.locator('#cp-network td').allTextContents(),['1.95','1.95'])
  assert.deepEqual(await p.locator('#cp-sized td').allTextContents(),['1.3','1.202'])
  assert.deepEqual(await p.locator('#cp-burn td').allTextContents(),['36.827171','36.788424'])
  assert.equal(await p.locator('#studyDelta').innerText(),'-7.54%')
  await p.selectOption('#studyTarget','25000-0')
  assert.equal(await p.locator('#studyGraph .cpBurn').count(),14)
  assert.equal(await p.locator('#cp-wait td:last-child').innerText(),'12')
  await p.selectOption('#studyProfile','ten')
  await p.selectOption('#studyTarget','10000-0')
  assert.equal(await p.locator('#studyGraph .cpBurn').count(),10)
  await p.locator('#studyStep').press('Home')
  assert.equal(await p.locator('#studyBalance').innerText(),'0.001 TEST GNOT')
  assert.equal(await p.locator('#studyBurn').innerText(),'0 LEAF')
  for(let i=0;i<9;i++)await p.locator('#studyStep').press('ArrowRight')
  assert.equal(await p.locator('#studyBalance').innerText(),'0.01 TEST GNOT')
  assert.match(await p.locator('#studyStep').getAttribute('aria-valuetext'),/Buyback spend/)
  assert.notEqual(await p.locator('#studyBurn').innerText(),'0 LEAF')
  await p.selectOption('#studyProfile','one')
  assert.equal(await p.locator('#studyGraph .cpBurn').count(),1)
  await p.selectOption('#studyProfile','dust')
  assert.equal(await p.locator('#studyGraph .cpBurn').count(),0)
  assert.equal(await p.locator('#cp-pending td:last-child').innerText(),'0.0001')
  await p.selectOption('#studyTarget','10000-10')
  assert.equal(await p.locator('#studyGraph .cpBurn').count(),10)
  assert.equal(await p.locator('#cp-pending td:last-child').innerText(),'0')
  await p.locator('#studyGraph').click({position:{x:1,y:7}})
  assert.equal(await p.locator('#studyIndex').textContent(),'1 / 100')
  const [file]=await Promise.all([p.waitForEvent('download'),p.click('#studySave')])
  const csv=(await fs.readFile(await file.path(),'utf8')).trim().split('\r\n')
  assert.equal(csv.length,34)
  assert(csv.every(row=>row.split(',').length===14))
  const record=csv.find(r=>r.startsWith('mixed,130,0.010000,10,'))
  assert.match(record,/^mixed,130,0\.010000,10,32,1\.932137,0\.386427,0\.000000,36\.788424,6,1\.950000,1\.202000,3\.327200,[0-9]+$/)
  assert.deepEqual(await p.context().cookies().then(list=>list.filter(v=>v.name!=='leaf_lang')),[])
  await p.click('.cpBar a')
  await p.waitForSelector('#leafRefresh')
  await p.click('.lfActions a')
  await p.waitForSelector('#studyStep')
  assert.equal(await p.locator('#studyProfile').inputValue(),'mixed')
 }
 await p.close()
}
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  for(const [lang,width] of [['en',1240],['ko',375],['de',320],['fr',860],['es',920]])await visit(b,lang,width)
  assert.deepEqual(errors,[])
  console.log('PASS dev study · 33 comparisons · slider, cap, pending funds, CSV and 5 locale scans')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
