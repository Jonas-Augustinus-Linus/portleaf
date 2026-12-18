// Run on the local preview. Even with JS off the entry page must explain the two chains.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const origin=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188').origin
assert.equal(new URL(origin).hostname,'127.0.0.1')
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const locale of ['en-GB','fr-CA','de-AT','ko-KR','es-MX','ja-JP']){
      const lang=locale==='ja-JP'?'en':locale.slice(0,2)
      const ctx=await browser.newContext({locale,javaScriptEnabled:false,viewport:{width:390,height:844}})
      const requests=[]
      await ctx.route('**/*',route=>{
        const u=new URL(route.request().url())
        requests.push([u.origin,u.pathname])
        return u.origin===origin?route.continue():route.abort()
      })
      const page=await ctx.newPage()
      const res=await page.goto(origin+'/start')
      assert.equal(res.status(),200)
      assert.equal(res.headers()['content-language'],lang)
      assert.equal(await page.locator('html').getAttribute('lang'),lang)
      assert.equal(await page.locator('nav [aria-current]').getAttribute('lang'),lang)
      assert.deepEqual(requests,[[origin,'/start'],[origin,'/start.css']])
      assert.equal(await page.locator('script').count(),0)
      assert.equal(await page.getAttribute('.sample-link','href'),'/check?lang='+lang)
      assert.equal(await page.locator('noscript p').isVisible(),true)
      const hashes=await page.locator('#proof a[href*="chain=onyx"]').evaluateAll(links=>links.map(a=>a.hash))
      assert.equal(new Set(hashes).size,2)
      for(const hash of hashes)assert.match(hash,/^#tx\/[a-f0-9]{64}$/)
      const savings=await page.locator('.actions a').last().getAttribute('href')
      assert.equal(savings,'/?lang='+lang+'&lite=1#home')
      const first=await res.body(),css=await (await ctx.request.get(origin+'/start.css')).body()
      const size=bytes=>require('node:zlib').gzipSync(bytes,{level:9}).byteLength
      assert(size(first)+size(css)<6500)
      assert.doesNotMatch(first.toString(),/\$[a-z]+/)
      for(const width of [320,390,700,768,1024,1440]){
        await page.setViewportSize({width,height:width<600?844:900})
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,lang+' '+width)
        if(process.env.CAPTURE && [320,390,1440].includes(width)&&locale!=='ja-JP')
          await page.screenshot({fullPage:true,path:path.join(process.env.CAPTURE,'noscript-'+lang+'-'+width+'.png')})
      }
      await ctx.addCookies([{name:'leaf_lang',value:'de',url:origin}])
      await page.goto(origin+'/start?lang=bad')
      assert.equal(await page.locator('html').getAttribute('lang'),'de')
      await page.click('nav [lang=es]')
      assert.equal(await page.locator('html').getAttribute('lang'),'es')
      await ctx.close()
    }
    const ctx=await browser.newContext()
    const page=await ctx.newPage()
    await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
    for(const lang of ['en','ko','de','fr','es']){
      await page.goto(origin+'/start?lang='+lang)
      for(const width of [1440,390]){
        await page.setViewportSize({width,height:900})
        const fails=await page.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']},resultTypes:['violations']})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]))
        assert.deepEqual(fails,[],lang+' '+width)
        if(process.env.CAPTURE)
          await page.screenshot({fullPage:true,path:path.join(process.env.CAPTURE,'start-'+lang+'-'+width+'.png')})
      }
    }
    await ctx.close()
    console.log('PASS /start, JS off, 2 same-origin requests, <6.5 kB gzip, language priority and fallback, 36 geometry checks, 10 axe scans')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
