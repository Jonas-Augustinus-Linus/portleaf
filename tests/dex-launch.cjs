// Run against a local static gateway. All network data is synthetic and no writes are permitted.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const engine=process.env.PORTLEAF_ENGINE||'chromium'
const playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.env.DASHBOARD||process.argv[2]||'http://127.0.0.1:8188')
assert.equal(url.hostname,'127.0.0.1')
const now=1800000000,w='gno.land/r/gnoland/wugnot.wugnot',g='gno.land/r/gnoswap/gns.GNS'
function pool(fee,quote='0',token=g){
  const path=w+':'+token+':'+fee
  const id=createHash('sha256').update(path).digest('hex').slice(0,16)
  return {id,path,fee,inverse:true,unlisted:token!==g,base:'GNS',quote:'WUGNOT',baseDecimals:6,quoteDecimals:6,
    inventory:quote===null?null:{base:'10',quote,spot:'1.00000000001'},time:null,count:0,buys:0,volume:'0',
    trades:[],last:null,change:null,tapeKey:'empty'}
}
const active=pool(500,'9007199254740992'),tier=pool(3000,'9007199254740993'),quiet=pool(100),noSpot=pool(10000,null)
const other=pool(500,'25','gno.land/r/other/gns.GNS')
const pending={...pool(100,null,'gno.land/r/pending/gns.GNS'),baseDecimals:null}
const trade={height:998,time:now-9,price:'1.1',buy:true,base:'1000000',quote:'1100000'}
Object.assign(active,{trades:[trade],count:1,buys:1,volume:trade.quote,last:trade.price,time:trade.time,tapeKey:'one'})
const fixtures=[active,tier,other,pending,noSpot,quiet]
const ids=[quiet.id,active.id,tier.id,noSpot.id]

;(async()=>{
 const browser=await playwright[engine].launch(engine==='chromium'?{channel:process.env.BROWSER_CHANNEL||'chrome'}:{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH})
 const page=await browser.newPage({viewport:{width:1280,height:930}})
 const errors=[],reads=[],markets=[]
 let revision=1,pairs=fixtures,noTape=false,failed=false,directory=true,cold=false,complete=false,releaseHead
 const headGate=new Promise(resolve=>{releaseHead=resolve})
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(8000)
 await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
 await page.addInitScript(t=>{
   window.clock=t
   Date.now=()=>window.clock*1000
   const interval=window.setInterval.bind(window)
   window.setInterval=(f,n,...args)=>n===3500?0:interval(f,n,...args)
 },now)
 try{
   await page.route('**/*',r=>{
     const req=r.request(),u=new URL(req.url()),name=u.pathname
     if(u.origin!==url.origin||req.method()!=='GET'){errors.push(req.method()+' '+name);return r.abort()}
     if(!name.startsWith('/live/'))return r.continue()
     const chain=u.searchParams.get('chain')==='onyx'?'onyx-1':'gnoland-1'
     const head={chain,height:1000+revision,time:now},send=json=>r.fulfill({json})
     reads.push(name)
     if(name==='/live/head'){
       const state={...head,indexed:head.height,lag:0,blocks:[[head.height,now,0]]}
       return complete?headGate.then(()=>send(state)):send(state)
     }
     if(name==='/live/valuations')return send({chain})
     if(name==='/live/alerts/status')return send({ready:false,linked:false,bills:[]})
     if(name==='/live/dex'){
       markets.push(u.search)
       if(failed||cold&&u.searchParams.get('layout')==='board')return r.fulfill({status:503,json:{error:'unavailable'}})
       return send({...head,version:String(revision),start:now-86400,directory,directoryHeight:999,directoryTime:now-2,
         noTape:cold||noTape,loadingTape:cold,...(complete?{oldest:trade.time}:{}),
         pairs:u.searchParams.get('version')===String(revision)?undefined:pairs})
     }
     if(name==='/live/pair'){
       const id=u.searchParams.get('pool')
       return send({...head,id,...fixtures.find(p=>p.id===id)?.inventory})
     }
     errors.push(name)
     return r.abort()
   })
   // Exercise the lazy result module independently of tool and wallet search.
   const openFinder=()=>page.evaluate(async()=>{
     const {sheet,closeSheet,ui,featureCSS}=await import('/widgets.js')
     const {findPools}=await import('/find-pools.js')
     featureCSS('finder')
     sheet('DEX','<div class="finder"><input id="findInput" aria-label="Search"><div id="findMarket"></div></div>')
     const box=document.getElementById('findMarket')
     window.findMarketRows=term=>findPools(box,term,ui.key,closeSheet)
     document.getElementById('findInput').focus()
   })
   const query=term=>page.evaluate(q=>window.findMarketRows(q),term)
   const matches=()=>page.locator('#findMarket a').evaluateAll(links=>links.map(a=>a.hash.slice(5)))
   await page.setViewportSize({width:320,height:760})
   for(const lang of ['en','de','fr','es','ko']){
     const count=markets.length
     await page.goto(url.origin+'/?lite=1&chain=onyx&lang='+lang+'#about')
     await page.waitForSelector('.guideBody')
     await openFinder()
     await query('a'.repeat(513))
     assert.equal(markets.length,count)
     // The last edit wins even when two queries share an unfinished response.
     await page.evaluate(id=>Promise.all([window.findMarketRows('GNS'),window.findMarketRows('#dex/'+id)]),tier.id.toUpperCase())
     assert.deepEqual(await matches(),[tier.id])
     await query('GNOT')
     assert.deepEqual(await matches(),fixtures.map(p=>p.id))
     assert.match(await page.innerText('#findMarket [role=status] strong'),/WUGNOT.*GNOT/)
     await query('GNS/GNOT 0.30%')
     assert.deepEqual(await matches(),[tier.id])
     assert.equal(new URL(page.url()).hash,'#about')
     await query('WUGNOT / GNS · 0,050%')
     assert.deepEqual(await matches(),[active.id,other.id])
     assert.match(await page.innerText('#findMarket'),/onyx-1/)
     assert.equal(await page.locator('#findMarket a b').count(),1)
     assert.deepEqual(await page.locator('#findMarket a small').allTextContents(),[active.path,other.path])
     assert.deepEqual(await page.evaluate(async()=>{
       const box=document.getElementById('findMarket')
       const result=await axe.run(box,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
       return result.violations.map(v=>v.id)
     }),[],lang)
     assert(await page.evaluate(()=>document.getElementById('sheet').scrollWidth<=document.getElementById('sheet').clientWidth+1))
     for(const [text,ids] of [[g,[active.id,tier.id,noSpot.id,quiet.id]],[g.toLowerCase(),[]],[quiet.path,[quiet.id]],
       ['GNS/WUGNOT 3000',[tier.id]],['GNS WUGNOT 0.3%',[tier.id]],[other.path,[other.id]],[pending.path,[pending.id]]]){
       await query(text)
       assert.deepEqual(await matches(),ids,text)
     }
     assert.deepEqual(markets.slice(count),['?chain=onyx&layout=open'])
     if(lang!=='ko')continue
     await page.locator('#findMarket a').press('Enter')
     await page.waitForSelector('#pairName:focus')
     assert.equal(new URL(page.url()).hash,'#dex/'+pending.id)
     assert.equal(new URL(page.url()).searchParams.get('chain'),'onyx')
     assert.equal(await page.textContent('#poolScope'),pending.path)
     assert(!await page.isVisible('#poolActions'))
     assert(!await page.isVisible('#orderPane'))
     await page.goBack()
     await page.waitForSelector('.guideBody')
     await page.evaluate(()=>{window.clock+=26})
     pairs=[{...active,id:tier.id}]
     await openFinder()
     await query('GNS')
     assert.deepEqual(await matches(),[])
     const long=pool(10000,'21','gno.land/r/other/'+'x'.repeat(60)+'/'+'q'.repeat(55)+'/gns.GNS')
     pairs=[...fixtures,long]
     await page.click('#findMarket button')
     await page.waitForSelector('#findMarket a')
     assert((await page.innerText('#findMarket')).includes(require('../dashboard/ko.json').delayed))
     const beforeEdit=markets.length
     await page.locator('#findMarket button:visible').first().click()
     assert.equal(await page.getAttribute('#findMarket a:focus','href'),'#dex/'+long.id)
     await query(long.path)
     assert.deepEqual(await matches(),[long.id])
     assert(await page.evaluate(()=>document.getElementById('sheet').scrollWidth<=document.getElementById('sheet').clientWidth+1))
     assert.equal(markets.length,beforeEdit)
     await page.keyboard.press('Escape')
     pairs=fixtures
   }
   await page.setViewportSize({width:1280,height:930})
   const goto=async lang=>{
     await page.goto(url.origin+'/?lite=1&lang='+lang+'#dex/'+active.id)
     await page.waitForSelector('#balances .poolStats')
   }
   const picked=()=>page.locator('[data-compared]').evaluateAll(a=>a.map(el=>el.dataset.compared))
   const add=async id=>{await page.selectOption('#comparePicker',id);await page.click('#addCompare')}
   const tick=async()=>{
     const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/live/dex')
     await page.evaluate(()=>window.dispatchEvent(new Event('dex-tick')))
     const response=await done
     await response.finished()
     if(response.ok())await page.waitForFunction(h=>document.getElementById('dexTime')?.textContent.includes(
       new Intl.NumberFormat(document.documentElement.lang).format(h)),1000+revision)
   }
   const values=row=>page.locator('#compareScroll tbody tr').nth(row).locator('td').allTextContents()
   for(const lang of ['en','ko','fr','de','es']){
     await goto(lang)
     await page.locator('#compareToggle').press('Space')
     await page.waitForSelector('#compareScroll table')
     assert.deepEqual(await picked(),ids)
     assert.equal(await page.locator('#compareScroll th[scope=col]').count(),5)
     assert.equal(await page.locator('#compareScroll tbody th[scope=row]').count(),6)
     assert(!await page.isVisible('#compareUnits'))
     assert.equal(await page.getAttribute('#compareScroll [aria-current=true]','data-open-pool'),active.id)
     assert(!/dCompare|undefined|NaN/.test(await page.innerText('#dexCompare')))
     for(const width of [320,390,625,1131,1280]){
       await page.setViewportSize({width,height:930})
       const layout=await page.evaluate(()=>{
         const overflows=[...document.querySelectorAll('#dexCompare :is(button,th,td),#compareToggle')].filter(el=>el.scrollWidth>el.clientWidth+2)
         return document.documentElement.scrollWidth<=innerWidth+1&&!overflows.length
       })
       assert(layout,lang+' '+width)
       if(width===320&&['de','es'].includes(lang)){
         await page.focus('#compareScroll')
         await page.keyboard.press('Tab')
         await page.keyboard.press('Tab')
         pairs=fixtures.map(p=>p===quiet?{...p,inventory:{...p.inventory,quote:'9007199254740992'}}:p)
         revision++
         await tick()
         const visible=await page.evaluate(id=>{
           const el=document.activeElement,rect=el.getBoundingClientRect()
           return el.dataset.openPool===id&&rect.left>=document.querySelector('#compareScroll th').getBoundingClientRect().right-1&&
             rect.right<=document.getElementById('compareScroll').getBoundingClientRect().right+1
         },active.id)
         assert(visible,lang+' focus after widening a preceding column')
         pairs=fixtures
         revision++
         await tick()
       }
       if(width===320&&lang==='en'){
         await page.focus('#compareScroll')
         for(const id of [...ids,...ids]){
           await page.keyboard.press('Tab')
           const [actual,visible]=await page.evaluate(()=>{
             const el=document.activeElement,rect=el.getBoundingClientRect()
             const left=document.querySelector('#compareScroll th').getBoundingClientRect().right
             const right=document.getElementById('compareScroll').getBoundingClientRect().right
             return [el.dataset.openPool||el.dataset.removePool,rect.left>=left-1&&rect.right<=right+1]
           })
           assert.equal(actual,id)
           assert(visible,'Keyboard focus obscured in scrollable comparison')
         }
       }
     }
     const violations=await page.evaluate(async()=>{
       const result=await axe.run(document.getElementById('dexCompare'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
       return result.violations.map(r=>[r.id,r.nodes.map(n=>n.target)])
     })
     assert.deepEqual(violations,[],lang)
   }
   await goto('en')
   await page.click('#buyPool')
   await page.waitForSelector('#poolAmount')
   const before=reads.length
   await page.click('#compareToggle')
   assert.deepEqual(await values(1),['0 WUGNOT','9,007,199,254.740992 WUGNOT','9,007,199,254.740993 WUGNOT','—'])
   assert.equal((await values(0))[1],'1.00000000001 WUGNOT')
   assert.match((await values(2))[1],/^1\.1 WUGNOT/)
   assert.deepEqual(await values(4),['0 WUGNOT','1.1 WUGNOT','0 WUGNOT','0 WUGNOT'])
   assert.deepEqual(await values(5),['0','1','0','0'])
   assert(await page.isDisabled('#comparePicker'))
   await page.click('[data-sort=count]')
   assert.equal(await page.locator('[data-pair]').last().getAttribute('data-pair'),active.id)
   await page.click('[data-sort=count]')
   assert.equal(await page.locator('[data-pair]').first().getAttribute('data-pair'),active.id)
   await page.click('[data-scan=depth]')
   await page.fill('#dexSearch',quiet.path)
   assert.equal(await page.locator('[data-pair]').count(),1)
   await page.locator('#dexSearch').press('ArrowDown')
   assert.equal(await page.getAttribute('[data-pair]:focus','data-pair'),quiet.id)
   await page.fill('#dexSearch',other.id)
   assert.equal(await page.locator('[data-pair]').count(),1)
   assert.deepEqual(await picked(),ids)
   await page.click('[data-remove-pool="'+noSpot.id+'"]')
   await add(other.id)
   assert(await page.isVisible('#compareUnits'))
   assert.equal(new URL(page.url()).hash,'#dex/'+active.id)
   assert.equal(await page.locator('[data-star][aria-pressed=true]').count(),0)
   assert.deepEqual(reads.slice(before),[])
   // Sorting, scanning and comparing must never invalidate the active order pane's close token.
   await page.click('#hideOrder')
   assert(!await page.isVisible('#orderPane'))
   await page.click('#clearCompare')
   assert.deepEqual(await picked(),[])
   assert.equal(await page.inputValue('#dexSearch'),other.id)
   assert(await page.locator('#comparePicker:focus').count())
   await page.click('#compareToggle')
   await page.click('#compareToggle')
   assert.deepEqual(await picked(),[])
   // Losing a candidate while Add is focused moves focus to a usable control.
   await page.selectOption('#comparePicker',other.id)
   await page.focus('#addCompare')
   pairs=fixtures.filter(p=>p!==other)
   revision++
   await tick()
   assert(await page.locator('#comparePicker:focus').count())
   await add(tier.id)
   assert.equal(await page.locator('#compareScroll tbody tr').count(),0)
   await add(pending.id)
   assert((await page.innerText('#dexCompare')).includes('decimals'))
   assert.deepEqual(await values(4),['0 WUGNOT','—'])
   assert.deepEqual(await values(5),['0','—'])
   await page.selectOption('#comparePicker',active.id)
   await page.focus('#addCompare')
   pairs=[tier,pending]
   revision++
   await tick()
   assert(await page.locator('#compareToggle:focus').count())
   await page.focus('#dexSearch')
   pairs=fixtures
   revision++
   await tick()
   assert(await page.locator('#dexSearch:focus').count())
   // Holdings may disappear while the event index continues reporting trades.
   await page.fill('#dexSearch','')
   await page.click('[data-scan=depth]')
   directory=false
   pairs=fixtures.map(p=>({...p,inventory:null}))
   revision++
   await tick()
   assert(await page.isDisabled('[data-scan=depth]'))
   assert.equal(await page.getAttribute('[data-scan=active]','aria-pressed'),'true')
   assert.equal(await page.getAttribute('[data-summary=prices]','aria-pressed'),'true')
   assert(!await page.isVisible('#depthNote'))
   assert.match(await page.innerText('[data-market="'+active.id+'"]'),/1\.1/)
   directory=true
   pairs=fixtures
   revision++
   await page.selectOption('#lang','ko')
   await page.waitForSelector('html[lang=ko] [data-compared]')
   assert.deepEqual(await picked(),[tier.id,pending.id])
   await page.selectOption('#chainSelect','onyx')
   await page.waitForFunction(()=>document.getElementById('dexStats')?.innerText.includes('onyx-1'))
   assert(!await page.isVisible('#dexCompare'))
   await page.selectOption('#chainSelect','main')
   await page.waitForSelector('[data-compared]')
   assert.deepEqual(await picked(),[tier.id,pending.id])
   await page.selectOption('#lang','en')
   await page.waitForSelector('html[lang=en] [data-compared]')
   await page.focus('[data-remove-pool="'+tier.id+'"]')
   await tick()
   assert.equal(await page.getAttribute('button:focus','data-remove-pool'),tier.id)
   pairs=fixtures.filter(p=>p!==tier)
   revision++
   await tick()
   await page.waitForFunction(label=>document.getElementById('compareStatus').innerText.includes(label),require('../dashboard/exchange-en.json').dCompareMissing)
   assert.deepEqual(await values(1),['—','—'])
   assert.equal(await page.getAttribute('button:focus','data-remove-pool'),tier.id)
   pairs=fixtures
   revision++
   noTape=true
   await tick()
   await page.waitForSelector('[data-open-pool="'+tier.id+'"]')
   assert.deepEqual(await values(4),['—','—'])
   assert.deepEqual(await values(5),['—','—'])
   assert.match(await page.innerText('#compareStamp'),/unavailable/)
   noTape=false
   revision++
   await tick()
   await page.waitForFunction(()=>document.getElementById('compareStamp').innerText.includes('24 hours'))
   await page.evaluate(()=>{window.clock+=24;window.dispatchEvent(new Event('dex-clock'))})
   assert(await page.isVisible('#compareStamp.dLate'))
   await page.evaluate(()=>{window.clock-=24})
   failed=true
   await tick()
   await page.waitForSelector('#dexTime .dLate')
   assert(await page.isVisible('#compareStamp.dLate'))
   await page.click('[data-open-pool="'+tier.id+'"]')
   assert.equal(new URL(page.url()).hash,'#dex/'+tier.id)
   assert(await page.isVisible('#pairName:focus'))
   // An explicitly selected pool may disappear temporarily from a bounded directory.
   await page.click('#buyPool')
   await page.focus('#poolAmount')
   failed=false
   pairs=fixtures.filter(p=>p!==tier)
   revision++
   await tick()
   await page.waitForSelector('#missingPool:focus')
   assert(!await page.isVisible('#detailPool'))
   assert.equal(await page.locator('#poolAmount').count(),0)
   assert.equal(new URL(page.url()).hash,'#dex/'+tier.id)
   await tick()
   assert(!await page.isVisible('#buyPool'))
   pairs=fixtures
   revision++
   await tick()
   await page.waitForSelector('#pairName:focus')
   assert.equal(await page.textContent('#marketId'),tier.id)
   // The first directory omits a deep link. Its history follow-up then fails.
   pairs=fixtures.filter(p=>p!==active)
   cold=true
   await page.goto(url.origin+'/?lang=en&lite=1#dex/'+active.id)
   await page.waitForSelector('#dexTime .dLate')
   await page.waitForSelector('#missingPool')
   assert.match(await page.innerText('#missingPool'),/missing from the current list/)
   cold=false
   noTape=true
   await tick()
   assert.match(await page.innerText('#missingPool'),/missing from the current list/)
   assert(!await page.isVisible('#buyPool'))
   await page.fill('#dexSearch',tier.path)
   await page.locator('#dexSearch').press('Enter')
   assert(await page.isVisible('#pairName:focus'))
   assert(await page.isVisible('#buyPool'))
   assert.equal(await page.textContent('#marketId'),tier.id)
   assert(!await page.isVisible('#missingPool'))
   // A delayed first head matching the complete board costs no additional read.
   complete=true
   noTape=false
   pairs=fixtures.filter(p=>p!==pending)
   revision++
   const count=()=>reads.filter(name=>name==='/live/dex').length,prior=count()
   await goto('en')
   releaseHead()
   await page.waitForSelector('#headStatus.synced')
   await page.waitForLoadState('networkidle')
   assert.equal(count(),prior+1)
   await page.click('#sync')
   await page.waitForSelector('#balances .poolStats')
   assert.equal(count(),prior+2)
   await page.evaluate(()=>{window.clock+=26})
   await tick()
   assert.equal(count(),prior+3)
   assert.deepEqual(errors,[])
   console.log('PASS',engine,'DEX Finder, fee tiers, exact amounts, shortlist, sorting, refresh, 5 locales and 25 layouts')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
