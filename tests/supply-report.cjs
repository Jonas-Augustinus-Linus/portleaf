const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
;(async()=>{
 assert.ok(process.argv[2], 'Supply the output directory of tools/supply_report.py')
 const dir=path.resolve(process.argv[2])
 const app=pathToFileURL(dir+'/Portleaf-LEAF-caps.ko.html').href
 const browser=await chromium.launch({channel:'chrome'})
 try {
  const issues=[]
  for(const width of [1330,820,390,320]){
   const page=await browser.newPage({locale:'ko',viewport:{width,height:935},offline:true})
   await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
   page.on('request',r=>{if(r.url()!==app)issues.push(r.url())})
   page.on('pageerror',e=>issues.push(e.message))
   page.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,120))})
   await page.goto(app)
   const text=sel=>page.locator('#'+sel).innerText()
   assert.equal(await text('b21'),'0.02625')
   assert.equal(await text('b100'),'0.125')
   assert.match(await text('time'),/3,960/)
   assert.match(await text('flowNote'),/0\.631075 LEAF/)
   for(const [unit,last] of [['1','0.006311'],['21','0.132526'],['100','0.631075']]){
     await page.selectOption('#pathUnits',unit)
     await page.selectOption('#pathN','2')
     assert.match(await text('flowNote'),/처음과 같은/)
     await page.selectOption('#pathN','100000')
     assert.ok((await text('flowNote')).includes(last+' LEAF'))
   }
   const test=async()=>{
     const condition=await page.evaluate(async()=>{
      const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
      return {overflow:document.documentElement.scrollWidth-window.innerWidth,issues:result.violations.map(x=>[x.id,x.nodes.map(y=>y.target).slice(0,3)])}
     })
     console.log(width,JSON.stringify(condition))
     if(condition.overflow||condition.issues.length)issues.push(condition)
   }
   await test()
   await page.check('#same')
   assert.equal(await text('c21'),'0회');assert.equal(await text('c100'),'1회')
   await page.selectOption('#mode','15')
   assert.equal(await text('service'),'0.015 TEST GNOT')
   assert.equal(await text('b100'),'0.125')
   await page.selectOption('#era','1')
   assert.equal(await text('b100'),'0.0625')
   await page.selectOption('#amount','100000000')
   assert.equal(await text('b21'),'0.13125')
   await page.selectOption('#era','47')
   assert.equal(await text('b1'),'0')
   await page.selectOption('#daily','0')
   assert.match(await text('time'),/오지/)
   await page.click('summary')
   const hashes=new Set()
   for(const tag of ['1M','21M','100M','accelerated']){
    await page.selectOption('#book',tag)
    const values=await page.locator('#receipt option').evaluateAll(rows=>rows.map(el=>el.value))
    for(const v of values){
     await page.selectOption('#receipt',v)
     hashes.add(await text('hash'))
     assert.match(await text('hash'),/^[0-9a-f]{64}$/)
    }
   }
   assert.equal(hashes.size,37)
   await test()
   await page.click('#reset')
   assert.equal(await text('b21'),'0.02625')
   await page.close()
  }
  assert.deepEqual(issues,[])
  console.log('PASS offline, exact ratios, 4 widths, all receipts and resets')
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
