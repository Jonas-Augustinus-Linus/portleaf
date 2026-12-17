// No live market data required. Verify the first navigation, the JS state
// and the plain HTML fallback agree without downloading the wrong dictionary.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const root='http://127.0.0.1:8188/'
;(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const [locale,initial] of [['de-AT','de'],['fr-CA','fr'],['es-MX','es'],['ko-KR','ko'],['it-IT','en'],['en-GB','en']]){
      const context=await b.newContext({locale,viewport:{width:360,height:800}})
      const p=await context.newPage(),seen=[],errors=[]
      p.setDefaultTimeout(14000)
      p.on('pageerror',e=>errors.push(e.message))
      p.on('request',r=>seen.push(new URL(r.url()).pathname))
      await p.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{effectiveType:'3g'}}))
      const verify=async lang=>{
        await p.waitForSelector('html[lang="'+lang+'"] .boardRows .board')
        assert.equal(await p.inputValue('#lang'),lang)
        assert.equal(await p.locator('.boardRows .board').count(),5)
        assert.equal(await p.getAttribute('html','data-saver'),'on')
      }
      const r=await p.goto(root+'#forum')
      assert.equal(r.headers()['content-language'],initial)
      await verify(initial)
      assert.equal(await p.locator('#bootDict').count(),1)
      assert.equal(await p.getAttribute('#bootDict','data-source'),'/hub-'+initial+'.json')
      assert.deepEqual(seen.filter(f=>f.startsWith('/hub-')),[])
      assert.equal((await context.cookies()).filter(x=>x.name==='leaf_lang').length,0)
      if(initial==='ko'){
        await p.selectOption('#lang','fr')
        await verify('fr')
        assert.deepEqual(seen.filter(f=>f.startsWith('/hub-')),['/hub-fr.json'])
        await p.waitForURL(root+'?lang=fr#forum')
        await p.goto(root+'?lite=1#forum')
        await verify('fr')
        await p.goto(root+'?lite=1&lang=es#forum')
        await verify('es')
        assert.equal((await context.cookies()).find(x=>x.name==='leaf_lang').value,'fr')
        await p.selectOption('#lang','auto')
        await verify('ko')
        await p.waitForURL(root+'?lite=1#forum')
        assert(!(await context.cookies()).some(x=>x.name==='leaf_lang'))
        await p.reload()
        await verify('ko')
      }
      assert(!seen.some(f=>f.startsWith('/live/')||f.endsWith('.woff2')))
      const label={en:'Market cap',de:'Marktkapitalisierung',fr:'Capitalisation',ko:'시가총액',es:'Capitalización'}[initial]
      await p.goto(root+'?lite=1#about')
      await p.fill('#guideSearch',label)
      await p.press('#guideSearch','Enter')
      await p.waitForURL(root+'?lite=1#about/prices')
      // The opening chapter also links to DEX. Wait for the selected chapter
      // to render before looking for its translated copy.
      await p.waitForSelector('a[href="#about/prices"][aria-current="page"]')
      await p.waitForSelector('.guideBody a[href="#dex"]')
      assert.ok((await p.innerText('.guideBody')).toLocaleLowerCase(initial).includes(label.toLocaleLowerCase(initial)))
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
      assert(!seen.some(f=>f.startsWith('/live/')||f.endsWith('.woff2')))
      assert.deepEqual(errors,[])
      await context.close()
    }
    console.log('PASS 6 browser preferences, 3G savings, embedded translation, manual preference, link override, reset and market cap guide search')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
