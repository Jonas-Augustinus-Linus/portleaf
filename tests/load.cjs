// Read-only check. PORTLEAF_URL can select a private demo URL.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const base=process.env.PORTLEAF_URL||'http://127.0.0.1:8186'
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL})
  try{
    for(const saver of [true,false]){
      const page=await browser.newPage({viewport:{width:1300,height:840}})
      const issues=[]
      page.on('pageerror',e=>issues.push(e.message))
      if(saver)await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}))
      await page.goto(base,{waitUntil:'networkidle'})
      await page.waitForSelector('[data-file]')
      const rows=await page.evaluate(()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(row=>row.name.startsWith('http')).map(row=>({name:row.name,bytes:row.encodedBodySize})))
      assert.ok(rows.every(r=>r.name.startsWith(base+'/')))
      const total=rows.reduce((sum,r)=>sum+r.bytes,0)
      const reads=rows.filter(r=>r.name.includes('/api/content/')).length
      console.log({saver,total,reads})
      if(saver){
        assert.equal(reads,0)
        assert.ok(total<56000)
        await page.click('[data-file]:has-text("Horizon.webp")')
        await page.waitForSelector('dialog img')
        await page.keyboard.press('Escape')
      }
      if(!saver){
        await page.selectOption('#lang','ko')
        await page.waitForSelector('html[lang=ko]')
        await page.waitForTimeout(250)
        if(process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE,fullPage:true})
      }
      for(const lang of ['fr','de','ko','es','en']){
        await page.selectOption('#lang',lang)
        await page.waitForSelector('html[lang='+lang+']')
        for(const width of [320,360,390,625,821,991,1150,1300]){
          await page.setViewportSize({width,height:840})
          const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)
          if(!fits)issues.push([lang,width])
        }
      }
      assert.deepEqual(issues,[])
      await page.close()
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
