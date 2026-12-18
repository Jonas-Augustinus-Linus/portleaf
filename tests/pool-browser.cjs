// Isolated gateway only. Every market read is mocked. The wallet stub refuses all signing.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const engine=process.env.PORTLEAF_ENGINE||'chromium'
const playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const root=new URL(process.env.DASHBOARD||process.argv[2]||'http://127.0.0.1:8188')
assert.equal(root.hostname,'127.0.0.1')
const W='gno.land/r/gnoland/wugnot.wugnot'
const F='gno.land/r/demo/defi/grc20factory.PERUN'
const U='gno.land/r/example/token.FERN'
const user='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const spender='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const router='gno.land/r/gnoswap/router'
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,16)
function pair(a,fee=3000,d=6){
  const path=[a,W].sort().join(':')+':'+fee
  return {id:digest(path),path,fee,base:a.split('.').at(-1),quote:'WUGNOT',baseDecimals:d,quoteDecimals:6,
    unlisted:a!==F,inverse:W<a,time:null,last:null,high:null,low:null,change:null,count:0,buys:0,volume:'0',
    inventory:{base:'1000000000',quote:'10000000',spot:'0.2'},trades:[],tapeKey:'abc'}
}
const first=pair(F),second=pair(F,10000),newcomer=pair(U,500,8),pending=pair('gno.land/r/new/brand.BRAND',100,null)
const ts=()=>Math.trunc(Date.now()/1000)
const hash='A'.repeat(43)+'='
const orderFor=(p,side)=>[p.path.split(':')[p.inverse?1:0],W][side==='buy'?1:0]

;(async()=>{
 const b=await playwright[engine].launch(engine==='chromium'?{channel:process.env.BROWSER_CHANNEL||'chrome'}:{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH})
 const page=await b.newPage({viewport:{width:1300,height:980}})
 const problems=[],calls=[]
 page.on('pageerror',e=>problems.push(e.message))
 page.setDefaultTimeout(12000)
 await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
 await page.addInitScript(who=>{
   window.orders=[]
   window.mockAccount=who
   window.adena={
     AddEstablish:async()=>({status:'success'}),
     GetAccount:async()=>({status:'success',data:{address:window.mockAccount,chainId:'gnoland-1'}}),
     DoContract:async req=>{window.orders.push(req);return {status:'failure'}}
   }
 },user)
 let lag=false,tamper=false,empty=false,age=0
 let scans=0
 async function access(tag){
   const issues=await page.evaluate(async()=>{
     const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
     return r.violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>[n.target,n.failureSummary])])
   })
   if(issues.length)problems.push({tag,issues})
   scans++
 }
 try{
   await page.route('**/*',async intercepted=>{
     const request=intercepted.request(),url=new URL(request.url()),name=url.pathname
     if(url.origin!==root.origin){problems.push(name);return intercepted.abort()}
     if(!name.startsWith('/live/'))return intercepted.continue()
     const body=request.method()==='POST'?request.postDataJSON():null
     calls.push([name,body])
     const head={chain:'gnoland-1',time:ts(),height:500}
     const send=json=>intercepted.fulfill({json})
     const pools=[first,second,newcomer,pending]
     const p=pools.find(p=>p.id===(body?.pool||url.searchParams.get('pool')))
     if(name==='/live/head')return send({...head,blocks:[[500,head.time,0]],indexed:500,lag:0})
     if(name==='/live/valuations')return intercepted.fulfill({status:503,json:{error:'unavailable'}})
     if(name==='/live/dex'){
       const tail={time:ts()-32,height:492,price:'0.2',base:'5000000',quote:'1000000',buy:true,hash}
       return send({...head,start:ts()-86400,version:'1',directCosts:{count:6,gas:['190608','195501'],locked:['1880400','2090300']},directory:true,directoryTime:ts(),directoryHeight:500,
         pairs:[{...first,time:tail.time,last:'0.20',high:'0.2',low:'0.2',count:1,buys:1,volume:tail.quote,trades:[tail]},
           second,{...newcomer,created:{height:490,time:ts()-40,hash}},pending]})
     }
     if(name==='/live/pair')return send({...head,id:p.id,...p.inventory})
     if(name==='/live/pool-quote'){
       assert.deepEqual(Object.keys(body).sort(),['amount','chain','pool','side'])
       const {side,amount}=body
       const option=item=>{
         const asset=item.path.split(':')[item.inverse?1:0]
         const path=(side==='buy'?[W,asset]:[asset,W]).join(':')+':'+item.fee
         return {id:item.id,path,fee:item.fee,out:String(item===second?5200000:5000000)}
       }
       if(lag)await new Promise(done=>setTimeout(done,450))
       return send({...head,time:head.time-age,...option(p),in:amount,side,router:tamper?'bad':router,implementation:router+'/v2',
         method:'DrySwapRoute',routerBps:15,alternatives:p===first?[option(second)]:[]})
     }
     if(name==='/live/record'){
       assert.deepEqual(body,{chain:'main',hash,view:'pool'})
       const record={chain:'gnoland-1',hash,blockTime:'2026-12-16T02:10:14Z',ok:true,height:492,index:0,
         app:router,action:'ExactInSwapRoute',format:'portleaf.gno.v3',gas:100000,fee:1200,messages:2,
         checks:{txHashMatch:true,executionMatch:true,gasMatch:true,storage:null}}
       return send({record,route:{legs:2,fee:'3000',paid:{label:'PERUN',path:F,decimals:6,amount:'8000000'},
          received:{label:'FERN',path:U,decimals:null,amount:'1997000'}}})
     }
     if(name==='/live/pool-funds')
       return send({...head,id:p.id,token:orderFor(p,body.side),address:body.address,available:empty?'0':'9000000000',gnot:'5000000'})
     if(name==='/live/alerts/status')return send({ready:false,linked:false,bills:[]})
     problems.push(name)
     return intercepted.abort()
   })
   const click=s=>page.locator(s).first().click()
   const wait=s=>page.waitForSelector(s)
   const escape=()=>page.keyboard.press('Escape')
   const goto=async(lang,id=first.id)=>{
     await page.goto(root.origin+'/?lang='+lang+'&lite=1#dex/'+id)
     await wait('#balances .poolStats')
   }
   const quote=async(side='buy',raw='1')=>{
     await click('#'+side+'Pool')
     await page.fill('#poolAmount',raw)
     await click('#poolSubmit')
     await wait('#orderTerms .kv')
   }
   const preview=await (async()=>{await goto('en');return await page.getAttribute('html','data-mode')==='preview'})()
   assert.equal(await page.locator('[data-pair]').count(),4)
   await click('[data-scan="new"]')
   assert.equal(await page.locator('[data-pair]').count(),1)
   await click('[data-pair]')
   assert.match(await page.innerText('#pairName'),/FERN/)
   assert.match(await page.innerText('#createPool'),/490/)
   assert.doesNotMatch(await page.innerText('#poolLast'),/1970|0\.00/)
   await click('[data-scan=depth]')
   assert.match(await page.innerText('#depthNote'),/500/)
   await page.fill('#dexSearch',pending.path)
   await click('[data-pair]')
   assert(!await page.isVisible('#buyPool'))
   assert.match(await page.innerText('#balances'),/decimals/)
   await page.fill('#dexSearch',first.id)
   await click('[data-pair]')
   await click('#buyPool')
   await page.fill('#poolAmount','0.0000001')
   assert(await page.isDisabled('#poolSubmit'))
   await page.fill('#poolAmount','0.123456')
   lag=true
   const started=page.waitForRequest('**/live/pool-quote')
   await click('#poolSubmit')
   await started
   await page.fill('#poolAmount','2')
   await page.waitForTimeout(550)
   assert.equal(await page.innerText('#poolReceive'),'—')
   assert.equal(await page.locator('#orderTerms .kv').count(),0)
   lag=false
   tamper=true
   await click('#poolSubmit')
   await wait('#orderFeedback .warning')
   assert.equal(await page.innerText('#poolReceive'),'—')
   tamper=false
   await click('#poolSubmit')
   await wait('#orderOptions .prefer')
   await click('[data-bps="10"]')
   assert.match(await page.innerText('#orderTerms'),/4\.995/)
   assert.match(await page.innerText('#orderTerms .orderCosts'),/0\.190608 – 0\.195501 GNOT/)
   assert.match(await page.innerText('#orderTerms .orderCosts'),/1\.8804 – 2\.0903 GNOT/)
   await click('#orderOptions .prefer')
   await wait('#orderTerms .kv')
   assert.equal(await page.inputValue('#poolAmount'),'2')
   const switched=calls.filter(([name])=>name==='/live/pool-quote').at(-1)[1]
   assert.equal(switched.pool,second.id)
   assert.equal(switched.amount,'2000000')
   assert.equal(await page.innerText('#poolReceive'),'5.2')
   assert.equal(await page.getAttribute('[data-bps="10"]','aria-pressed'),'true')
   assert.match(await page.innerText('#orderTerms'),/5\.1948/)
   assert.equal(new URL(page.url()).hash,'#dex/'+second.id)
   await click('#poolSubmit')
   await wait('#sheet .orderPaths')
   assert.match(await page.innerText('#sheet'),/5\.1948/)
   assert.equal(await page.locator('#signPool').count(),0)
   await escape()
   assert(!calls.some(([k])=>k==='/live/pool-funds'))
   for(const lang of ['en','ko','fr','de','es']){
     await goto(lang)
     await click('[data-receipt]')
     await wait('#settledRoute')
     const summary=await page.innerText('#settledRoute')
     assert(summary.includes('PERUN')&&summary.includes('FERN')&&summary.includes(U))
     assert(!/oFeePaid|oLegs|oTxScope|oAtomic/.test(summary))
     assert(await page.evaluate(()=>document.getElementById('sheet').scrollWidth<=document.getElementById('sheet').clientWidth+1))
     await access(lang+' settlement')
     if(lang==='en'){
       const [doc]=await Promise.all([page.waitForEvent('download'),click('#downloadReceipt')])
       const saved=JSON.parse(require('node:fs').readFileSync(await doc.path(),'utf8'))
       assert(!('route' in saved)&&saved.format==='portleaf.gno.v3')
     }
     await escape()
     await quote()
     assert(!/oPool|oBetter|oOther|oApp|oRouter|dActive/.test(await page.innerText('#page')))
     await access(lang+' quote')
     for(const width of [320,360,390,600,768,1120,1132,1380]){
       await page.setViewportSize({width,height:900})
       const bad=await page.evaluate(()=>{
         const hits=[]
         if(document.documentElement.scrollWidth>innerWidth+1)hits.push('document')
         for(const el of document.querySelectorAll('#orderPane button,#orderPane output,#orderPane input,#orderPane b,#poolActions button,#marketScan button')){
           const r=el.getBoundingClientRect()
           if(r.width&&(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+3))hits.push(el.id||el.textContent)
         }
         return hits
       })
       if(bad.length)problems.push({lang,width,bad})
     }
     await page.setViewportSize({width:360,height:800})
     await click('#poolSubmit')
     await wait('#sheet .orderPaths')
     assert.match(await page.innerText('#sheet .orderCosts'),/GNOT/)
     await access(lang+' review')
     await escape()
   }
   // An expired review must stop offering actions even without another click.
   await goto('en')
   age=41
   await quote()
   age=0
   await click('#poolSubmit')
   await wait('#sheet .orderPaths')
   await wait('#sheet .warning')
   await page.waitForSelector('#sheet .orderPaths',{state:'detached'})
   assert.equal(await page.locator('#connectPool,#signPool').count(),0)
   assert.equal(await page.innerText('#poolReceive'),'—')
   await escape()
   if(!preview){
     await goto('en')
     await click('#identity')
     await click('#connectAdena')
     await page.waitForFunction(()=>document.getElementById('identity')?.innerText.includes('…'))
     await wait('#balances .poolStats')
     await quote('sell')
     empty=true
     await click('#poolSubmit')
     await wait('#sheet .warning')
     assert.equal(await page.locator('#signPool').count(),0)
     await escape()
     empty=false
     await click('#poolSubmit')
     await wait('#signPool')
     assert.deepEqual(await page.evaluate(()=>window.orders),[])
     await click('#signPool')
     await wait('#sheet .warning')
     const requests=await page.evaluate(()=>window.orders)
     assert.equal(requests.length,1)
     const [approve,swap]=requests[0].messages.map(m=>m.value)
     assert.equal(approve.pkg_path,F.slice(0,-6))
     assert.deepEqual(approve.args,['PERUN',spender,'1000000'])
     assert.equal(swap.pkg_path,router)
     assert.equal(swap.args[3],F+':'+W+':3000')
     assert.equal(swap.args[5],'4975000')
     await escape()
     await click('[data-scan=new]')
     await click('[data-pair]')
     await quote()
     await click('#poolSubmit')
     await wait('#orderConsent')
     assert.match(await page.innerText('#sheet'),/reverse direction supports quotes only/)
     assert(await page.isDisabled('#signPool'))
     await page.check('#orderConsent')
     assert(!await page.isDisabled('#signPool'))
     await page.evaluate(()=>{window.mockAccount='g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'})
     await click('#signPool')
     await wait('#sheet .warning')
     assert.equal(await page.evaluate(()=>window.orders.length),1)
     await escape()
     await quote('sell')
     await click('#poolSubmit')
     await wait('#sheet .orderPaths')
     assert.equal(await page.locator('#signPool').count(),0)
   }else{
     assert.deepEqual(await page.evaluate(()=>window.orders),[])
     assert(!calls.some(([k])=>k==='/live/pool-funds'))
   }
   assert.deepEqual(problems,[])
   console.log('PASS',engine,preview?'read-only':'mock wallet','new pool, route switch, stale quote, balances, 40 widths and',scans,'accessibility checks')
 }catch(e){
   console.error(problems.slice(0,3),await page.evaluate(()=>document.querySelector('dialog[open]')?.innerText?.slice(-250)))
   throw e
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
