// Use the local gateway for UI resources only. Every account and transaction read is intercepted.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const origin=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.equal(origin.hostname,'127.0.0.1')
const who='g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr'
const other='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const tx='9FA50ECCAE3D993AF7CEC7B724B47091485180D26FBD36FCF4AF3DD9F421D0B9'
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const lang of ['en','fr','es','de','ko']){
      const ctx=await browser.newContext({viewport:{width:320,height:760},reducedMotion:'reduce'})
      const page=await ctx.newPage(),issues=[],reads=[],assets=[]
      page.setDefaultTimeout(7000)
      await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
      await page.addInitScript(who=>{localStorage.setItem('leaf.address.onyx',who)},other)
      page.on('pageerror',e=>issues.push(e.message))
      await page.route('**/*',r=>{
        const req=r.request(),u=new URL(req.url())
        if(u.origin!==origin.origin||u.href.includes(who)){issues.push('unexpected URL '+u.pathname);return r.abort()}
        if(req.method()==='GET'&&!u.pathname.startsWith('/live/')){assets.push(u.pathname);return r.continue()}
        if(req.method()==='POST'&&u.pathname==='/live/account'){
          const data=req.postDataJSON()
          reads.push(data)
          return r.fulfill({json:{address:data.address,chain:'onyx-1',gnot:'9000210',wugnot:'0',gns:null,height:130,time:Math.floor(Date.now()/1000),activity:{entries:[]}}})
        }
        if(req.method()==='POST'&&u.pathname==='/live/record'){
          reads.push(req.postDataJSON())
          return r.fulfill({status:503,json:{error:'missing'}})
        }
        issues.push('unexpected '+u.pathname)
        return r.abort()
      })
      await page.goto(origin.origin+'/?lite=1&chain=onyx&lang='+lang+'#about')
      await page.waitForSelector('.guideBody')
      assert(!assets.some(a=>a.includes('finder.')))
      const input=page.locator('#findInput')
      await page.click('#tools')
      await input.waitFor()
      assert(await input.evaluate(el=>el===document.activeElement))
      await input.fill('DEX')
      assert.equal(await page.locator('#findResults a').first().getAttribute('href'),'#dex')
      await input.fill('')
      await page.waitForSelector('#style-finder',{state:'attached'})
      const report=await page.evaluate(async()=>{
        const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']},resultTypes:['violations']})
        return result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])
      })
      assert.deepEqual(report,[])
      for(const width of [320,390,768,1400]){
        await page.setViewportSize({width,height:760})
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('#sheet').scrollWidth<=document.querySelector('#sheet').clientWidth+1))
      }
      await page.keyboard.press('Escape')
      await page.waitForSelector('#sheet',{state:'hidden'})
      assert.equal(await page.evaluate(()=>document.activeElement.id),'tools')
      await page.keyboard.press('Control+k')
      await input.fill(who.slice(0,-1)+'j')
      assert.equal(await page.locator('#openFind').count(),0)
      await input.fill(who)
      await input.press('Enter')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'openFind')
      assert.deepEqual(reads,[])
      await page.click('#openFind')
      await page.waitForSelector('#findFollow')
      assert.match(await page.innerText('#findAccount'),/9[,.]00021/)
      assert.equal(await page.evaluate(()=>localStorage.getItem('leaf.address.onyx')),other)
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('leaf.address.onyx')),null)
      const backLabel=await page.innerText('#finderBack')
      await page.click('#finderBack')
      assert.equal(await input.inputValue(),who)
      await input.fill('0x'+tx)
      await input.press('Enter')
      assert.equal(reads.length,1)
      await page.click('#openFind')
      await page.waitForSelector('#again')
      assert.equal(await page.innerText('#toDetail'),backLabel)
      assert.deepEqual(reads,[{chain:'onyx',address:who,times:true},{chain:'onyx',hash:Buffer.from(tx,'hex').toString('base64')}])
      await page.keyboard.press('Escape')
      await page.click('#tools')
      await input.fill('about')
      await page.click('#findResults a[href="#about"]')
      await page.waitForSelector('#sheet',{state:'hidden'})
      assert.equal(await page.evaluate(()=>localStorage.getItem('leaf.address.onyx')),other)
      assert.deepEqual(issues,[])
      await ctx.close()
    }
    console.log('PASS local tool finder, 5 languages × 4 widths, keyboard, axe, isolated one-time lookups, unchanged watched address')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
