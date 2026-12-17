// Open the actual file:// download. Every Gno request terminates in this test.
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {pathToFileURL}=require('node:url')
const engine=process.env.PORTLEAF_ENGINE||'chromium'
const playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const W='gno.land/r/gnoland/wugnot.wugnot',G='gno.land/r/gnoswap/gns.GNS'
const U='gno.land/r/sample/fresh.FERN'
const data=[W+':'+G+':3000',W+':'+G+':10000']
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'portleaf-file-'))
const output=path.join(tmp,'Portleaf-Markets.html')
const url=pathToFileURL(output).href+'?lite=1'
const now=()=>Math.floor(Date.now()/1000)
const market=paths=>{
 const v=paths.map(path=>path+'|'+String(2n**96n)+'|').join('')
 const balances=paths.map(()=>'(5000000 int64),(50000000 int64)').join(',')
 return '('+paths.length+' int)\n("'+v+'" string)\n(slice['+balances+'] []int64)'
}
;(async()=>{
 execFileSync('python3',['-B',path.resolve(__dirname,'../tools/build_market.py'),output])
 const b=await playwright[engine].launch(engine==='chromium'?{channel:process.env.BROWSER_CHANNEL||'chrome'}:
   {executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH})
 const p=await b.newPage({locale:'de-DE',viewport:{width:1240,height:820}})
 const failures=[],hits=[]
 let height=48902,paths=[...data],partial=false,down=false,wrongHeight=false,delay=false
 p.setDefaultTimeout(11000)
 p.on('pageerror',e=>failures.push(e.message))
 p.on('console',e=>{if(e.type()==='error'&&!down)failures.push(e.text().slice(0,140))})
 await p.addInitScript(()=>{Object.defineProperty(window,'adena',{get(){throw Error('wallet access')}})})
 await p.route('https://**/*',async r=>{
   const req=r.request(),u=new URL(req.url())
   const host=u.hostname
   assert(['rpc.gno.land','rpc.onyx.testnets.gno.land','onyx.rpc.onbloc.xyz'].includes(host))
   assert.equal(req.method(),'GET')
   if(down)return r.abort('internetdisconnected')
   assert(!req.headers().cookie&&!req.headers().referer)
   const send=result=>r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{result}})
   if(u.pathname==='/status'){
     hits.push('height')
     return send({node_info:{network:host==='rpc.gno.land'?'gnoland-1':'onyx-1'},
       sync_info:{latest_block_height:String(height),latest_block_time:new Date(now()*1000).toISOString(),catching_up:false}})
   }
   assert.equal(u.pathname,'/abci_query')
   assert.equal(u.searchParams.get('path'),'"vm/qeval"')
   const expr=Buffer.from(u.searchParams.get('data').slice(2),'hex').toString()
   assert(!/Approve|ExactInSwapRoute|Transfer|private/.test(expr))
   const scalar=s=>send({response:{Height:wrongHeight?'100':'0',ResponseBase:{Data:Buffer.from(s).toString('base64'),Error:null}}})
   if(expr.includes('GetPools()')){
     hits.push('pools')
     return scalar(market(paths))
   }
   if(expr.includes('GetDecimals()')){
     hits.push('decimals')
     return scalar('(slice[(8 int)] []int)')
   }
   hits.push('quote')
   assert(expr.startsWith('gno.land/r/gnoswap/router.func()')&&expr.includes('DrySwapRoute('))
   if(delay)await new Promise(f=>setTimeout(f,400))
   const prices=expr.includes(U)?'1000000,875000000|':partial?'123,3000000|1000000,5000000|':'1000000,3000000|1000000,5000000|'
   return scalar('("'+prices+'" string)\n(15 uint64)\n("gno.land/r/gnoswap/router/v2" string)')
 })
 const click=s=>p.locator(s).first().click()
 const wait=s=>p.waitForSelector(s)
 try{
   await p.goto(url)
   await wait('#observed.live')
   assert.equal(await p.getAttribute('html','lang'),'de')
   assert.deepEqual(hits,['height','pools'])
   await click('[data-star]')
   await click('#stars')
   assert.equal(await p.locator('[data-pool]').count(),1)
   await click('#stars')
   await p.fill('#amount','1,0')
   await click('#quote')
   await wait('#alternatives .prefer')
   assert.equal(await p.textContent('#out'),'3')
   assert.match(await p.innerText('#quoteInfo'),/2,985 GNS/)
   await click('#alternatives .prefer')
   await wait('#quoteInfo b')
   assert.equal(await p.inputValue('#amount'),'1,0')
   partial=true
   await click('#quote')
   await p.waitForFunction(()=>document.getElementById('notice').textContent.length>0)
   assert.equal(await p.textContent('#out'),'—')
   partial=false
   delay=true
   await click('#quote')
   await p.fill('#amount','2')
   await p.waitForTimeout(520)
   assert.equal(await p.textContent('#out'),'—')
   delay=false
   paths.push(W+':'+U+':500')
   height++
   await click('#reload')
   await p.locator('[data-pool]').filter({hasText:'FERN'}).click()
   assert.equal(hits.filter(k=>k==='decimals').length,1)
   await p.fill('#amount','1')
   await click('#quote')
   await wait('#quoteInfo b')
   assert.equal(await p.innerText('#out'),'8,75')
   for(const lang of ['en','ko','fr','de','es']){
     await p.selectOption('#language',lang)
     for(const width of [320,360,390,720,872,1350]){
       await p.setViewportSize({width,height:825})
       const bad=await p.evaluate(()=>{
         const list=[]
         if(document.documentElement.scrollWidth>innerWidth+1)list.push('page')
         for(const el of document.querySelectorAll('input,button,output,code,b')){
           const rect=el.getBoundingClientRect()
           if(rect.width&&(rect.right>innerWidth+1||rect.left<0||el.scrollWidth>el.clientWidth+4))list.push(el.id||el.innerText)
         }
         return list
       })
       if(bad.length)failures.push({lang,width,bad})
     }
   }
   await p.selectOption('#language','en')
   await p.fill('#amount','1')
   wrongHeight=true
   await click('#quote')
   await p.waitForFunction(()=>document.getElementById('notice').textContent.length>0)
   assert.equal(await p.textContent('#out'),'—')
   wrongHeight=false
   await p.selectOption('#net','onyx')
   await wait('#observed.live')
   assert.equal(await p.textContent('#chain'),'· onyx-1')
   assert.equal(await p.inputValue('#amount'),'')
   await p.selectOption('#net','main')
   await wait('#observed.live')
   down=true
   await p.reload()
   await wait('[data-pool]')
   await p.fill('#amount','1')
   assert(await p.isDisabled('#quote'))
   assert.equal(await p.locator('[data-pool]').count(),3)
   assert.equal(await p.locator('[data-star][aria-pressed=true]').count(),1)
   assert.deepEqual(failures,[])
   console.log('PASS',engine,'standalone market, 2 initial reads, no wallet, 5 languages, 30 widths, offline, new pool, wrong height, partial and stale estimates')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}))
