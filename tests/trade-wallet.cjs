// Isolated component test. Every request is fulfilled locally and the only
// extension is a test double. The hostname exercises the production guard.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const dir=path.resolve(__dirname,'../dashboard')
const base='https://portleaf.pages.dev',rpc='https://rpc.gno.land'
const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct',spender='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const tx='1b'.repeat(32),wug='gno.land/r/gnoland/wugnot.wugnot',gns='gno.land/r/gnoswap/gns.GNS'
const fakeSource='offline test source, no Gno program'
const fixtureDigest=createHash('sha256').update(fakeSource).digest('hex')
const seen=[],errors=[]
async function fixture(browser,{host=base,lang='en',fragment='',ext=true}={}){
  const page=await browser.newPage({serviceWorkers:'block',locale:lang,viewport:{width:360,height:820},reducedMotion:'reduce'})
  page.setDefaultTimeout(6500)
  const model={height:'900',allowance:'0',native:'50000000',out:'3990000',chain:'gnoland-1',reads:[],lookups:[]}
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  await page.addInitScript(({who,hash,ext})=>{
    const state=window.stub={address:who,chainId:'gnoland-1',events:{},requested:[],connections:[],accounts:0,mode:'success'}
    if(ext)window.adena={
      AddEstablish:async(name,keys)=>{
        state.connections.push([name,keys])
        return {status:state.mode==='decline'?'failure':'success'}
      },
      GetAccount:async()=>{
        state.accounts++
        return {status:'success',data:{address:state.address,chainId:state.chainId}}
      },
      On:(event,callback)=>{state.events[event]=callback},
      DoContract:async data=>{
        state.requested.push(data)
        if(state.mode==='reject')return {status:'failure',type:'TRANSACTION_REJECTED'}
        if(state.mode==='unclear')throw Error('no response')
        if(state.mode==='pending')await new Promise(resolve=>state.resume=resolve)
        return {status:'success',data:{hash}}
      }
    }
  },{who,hash:Buffer.from(tx,'hex').toString('base64'),ext})
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname
    const fail=()=>{errors.push(request.method()+' '+url.origin+p);return route.abort()}
    if(url.origin===host&&p==='/live/record'&&request.method()==='POST'){
      const body=request.postDataJSON()
      model.lookups.push(body)
      const record={hash:tx,signer:who,messages:3,format:'portleaf.gno.v3',chain:'gnoland-1',app:'gno.land/r/gnoswap/router',
        action:'ExactInSwapRoute',height:901,ok:true,checks:{txHashMatch:true,gasMatch:true,executionMatch:true}}
      const settled={paid:{path:wug,amount:'1000000'},received:{path:gns,amount:model.mismatch?'2':model.out}}
      return route.fulfill({json:{record,route:settled}})
    }
    if(request.method()!=='GET')return fail()
    if(url.origin===host&&/^\/(?:trade(?:\.js|\.css|-[a-z]+\.(?:js|json))?|chain-data\.js|pool-(?:amounts|math)\.js)$/.test(p)){
      const name=p==='/trade'?'/trade.html':p
      seen.push(name)
      // Only the offline fixture substitutes digests, in memory. A changed
      // source must still block the request before the wallet opens.
      if(p==='/trade-rpc.js'){
        const source=fs.readFileSync(dir+p,'utf8')
        const body=source.replace(/'[0-9a-f]{64}'/g,"'"+fixtureDigest+"'")
        return route.fulfill({contentType:'text/javascript',body})
      }
      return route.fulfill({path:dir+name})
    }
    if(url.origin!==rpc||request.headers()['cookie']||request.headers()['referer'])return fail()
    model.reads.push(p)
    const json=result=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{result}})
    if(model.off)return route.abort()
    if(p==='/status')return json({node_info:{network:model.chain},sync_info:{catching_up:false,latest_block_height:model.height,
      latest_block_time:new Date(Date.now()-(model.age||0)*1000).toISOString()}})
    if(p!=='/abci_query'||url.searchParams.get('height')!==model.height)return fail()
    const type=JSON.parse(url.searchParams.get('path')),expr=Buffer.from(url.searchParams.get('data').slice(2),'hex').toString()
    const send=s=>json({response:{ResponseBase:{Error:null,Data:Buffer.from(s).toString('base64')},Height:'0'}})
    if(type==='vm/qfile')return send(model.changed?'new contract':fakeSource)
    if(type==='bank/balances/'+who)return send('"'+model.native+'ugnot"')
    if(type!=='vm/qeval')return fail()
    if(expr.includes('t.Allowance(')&&expr.includes(who)&&expr.includes(spender))return send('(31000000 int64)\n('+model.allowance+' int64)')
    if(expr.includes('GetSlot0SqrtPriceX96('))return send('("158456325028528675187087900672" string)\n(undefined)')
    const amount=expr.match(/"(\d+)","EXACT_IN"/)?.[1]
    if(amount&&expr.includes('DrySwapRoute('))return send('("'+amount+','+model.out+'" string)\n(15 uint64)\n("gno.land/r/gnoswap/router/v2" string)')
    return fail()
  })
  await page.goto(host+'/trade?lang='+lang+fragment)
  await page.waitForSelector('#app')
  assert.equal(page.url(),host+'/trade?lang='+lang)
  const requests=()=>page.evaluate(()=>stub.requested)
  const click=s=>page.click(s)
  const feedback=key=>page.waitForFunction(text=>document.querySelector('#feedback').textContent.includes(text),require(dir+'/trade-'+lang+'.json')[key])
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#next').disabled)
  const quote=async()=>{
    await page.fill('#amount','1')
    await click('#next')
    await page.waitForSelector('#terms')
    await ready()
  }
  const review=async()=>{
    await click('#next')
    await page.waitForSelector('#review[open]')
  }
  const connect=async()=>{
    await click('#connect')
    await page.waitForSelector('#connected')
    await page.waitForFunction(()=>document.querySelector('#balance').textContent.length>0)
  }
  const audit=async label=>{
    const problems=await page.evaluate(async()=>{
      const res=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
      return res.violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>[n.target,n.failureSummary])])
    })
    assert.deepEqual(problems,[],label+': '+JSON.stringify(problems))
  }
  assert.deepEqual(model.reads,[])
  assert.deepEqual(await requests(),[])
  assert.equal(await page.evaluate(()=>stub.accounts+stub.connections.length),0)
  return {page,model,click,ready,quote,connect,review,requests,audit,feedback}
}

async function happy(browser){
  const {page:p,model,click,quote,review,requests,audit}=await fixture(browser)
  await audit('form')
  await quote()
  assert.equal(model.reads.length,3)
  assert.equal(await p.textContent('#minimum'),'3.97005 GNS')
  await click('[data-bps="10"]')
  assert.equal(await p.textContent('#minimum'),'3.98601 GNS')
  assert.equal(await p.evaluate(()=>stub.accounts),0)
  await click('#next')
  await p.waitForSelector('#balance:not(:empty)')
  assert.deepEqual(await p.evaluate(()=>stub.connections),[['Portleaf',['gnoland-1']]])
  assert.equal(await p.isVisible('[data-share="100"]'),false)
  await review()
  assert.equal(await p.isVisible('#extra'),false)
  const reviewed=JSON.parse(await p.textContent('#json'))
  assert.deepEqual(reviewed.messages.map(m=>m.value.func),['Deposit','Approve','ExactInSwapRoute'])
  assert.deepEqual(reviewed.messages[1].value.args,[spender,'1000000'])
  assert.equal(reviewed.messages[2].value.args[5],'3986010')
  await audit('review')
  await p.keyboard.press('Escape')
  assert.equal(await p.isVisible('#review'),false)
  assert.deepEqual(await requests(),[])
  await review()
  await p.evaluate(()=>{stub.mode='pending';document.querySelector('#approve').click();document.querySelector('#approve').click()})
  await p.waitForFunction(()=>stub.resume)
  assert.deepEqual(await requests(),[reviewed])
  await p.evaluate(()=>{stub.events.changedAccount();stub.resume()})
  await p.waitForSelector('#result')
  assert.equal(await p.textContent('#hash'),tx)
  assert.equal(await p.getAttribute('#outcome','data-ok'),'false')
  assert.equal(await p.getAttribute('#receipt','href'),'/?lang=en&chain=main#tx/'+tx)
  assert.deepEqual(model.lookups,[])
  model.mismatch=true
  await click('#recheck')
  await p.waitForFunction(()=>document.querySelector('#resultInfo').textContent.includes('does not match'))
  assert.equal(await p.getAttribute('#outcome','data-ok'),'false')
  model.mismatch=false
  await click('#recheck')
  await p.waitForSelector('#outcome[data-ok=true]')
  assert.match(await p.textContent('#resultInfo'),/3.99 GNS/)
  assert.deepEqual(model.lookups,[0,1].map(()=>({chain:'main',hash:tx,view:'pool'})))
  assert.equal((await requests()).length,1)
  assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0)
  await audit('receipt')
  await p.close()
}

async function blockChanges(browser){
  const {page:p,model,click,quote,connect,review,requests,feedback}=await fixture(browser)
  await p.fill('#amount','0.000001')
  await feedback('minDeposit')
  await p.fill('#amount','0')
  await feedback('badAmount')
  assert.deepEqual(model.reads,[])
  await p.evaluate(()=>stub.mode='decline')
  await click('#connect');await feedback('notConnected')
  await p.evaluate(()=>{stub.mode='success';stub.chainId='onyx-1'})
  await click('#connect');await feedback('wrongChain')
  assert.deepEqual(model.reads,[])
  await p.evaluate(()=>stub.chainId='gnoland-1')
  model.chain='onyx-1'
  await p.fill('#amount','1')
  await click('#next');await feedback('wrongChain')
  model.chain='gnoland-1'
  model.age=50
  await click('#next');await feedback('expired')
  model.age=0;model.off=true
  await click('#next');await feedback('offline')
  model.off=false
  await connect()
  await quote()
  model.native='1000000'
  await click('#next');await feedback('needGas')
  model.native='2000'
  await click('#next');await feedback('shortBalance')
  model.native='50000000';model.changed=true
  await click('#next');await feedback('changed')
  assert.equal(await p.isVisible('#review'),false)
  model.changed=false
  await quote();await review()
  await p.evaluate(()=>stub.events.changedNetwork())
  await feedback('walletChanged')
  assert.equal(await p.isVisible('#connected'),false)
  assert.equal(await p.isVisible('#review'),false)
  await connect();await quote();await review()
  await p.evaluate(address=>stub.address=address,spender)
  await click('#approve');await feedback('walletChanged')
  assert.deepEqual(await requests(),[])
  await p.evaluate(address=>stub.address=address,who)
  await connect();await quote();await review()
  model.height='901';model.out='3400000'
  await click('#approve');await feedback('reviewAgain')
  assert.deepEqual(await requests(),[])
  model.out='3990000'
  await quote();await review()
  model.allowance='1000000'
  await click('#approve');await feedback('reviewAgain')
  assert.deepEqual(await requests(),[])
  await quote();await review()
  const plan=JSON.parse(await p.textContent('#json'))
  assert.deepEqual(plan.messages.map(m=>m.value.func),['Deposit','ExactInSwapRoute'])
  await p.evaluate(()=>stub.mode='reject')
  await click('#approve')
  await feedback('rejected')
  assert.equal(await p.isVisible('#terms'),false)
  assert.equal(await p.isVisible('#result'),false)
  assert.deepEqual(await requests(),[plan])
  await quote();await review()
  await p.evaluate(()=>stub.mode='unclear')
  await click('#approve')
  await p.waitForSelector('#result')
  assert.equal(await p.isVisible('#hash'),false)
  assert.equal(await p.isVisible('#recheck'),false)
  assert.equal(await p.isVisible('#editor'),false)
  assert.equal((await requests()).length,2)
  await p.close()

  for(const [host,ext,reason] of [[base,false,'install'],['https://preview.example',true,'usePublic']]){
    const f=await fixture(browser,{host,ext})
    await f.click('#connect')
    await f.feedback(reason)
    assert.equal(await f.page.evaluate(()=>stub.connections.length),0)
    await f.page.close()
  }
}

async function tokenRisk(browser){
  const {page:p,model,click,connect,review,requests,audit}=await fixture(browser,
    {fragment:'#fc22d906a6e522c7-GNOT-1-100'})
  assert.equal(await p.inputValue('#to'),'GNOMIC')
  assert.equal(await p.inputValue('#fee'),'fc22d906a6e522c7')
  assert.equal(await p.getAttribute('[data-bps="100"]','aria-pressed'),'true')
  model.out='2800000'
  await click('#next')
  await p.waitForSelector('#high')
  await connect()
  await review()
  assert.equal(await p.isDisabled('#approve'),true)
  assert.match(await p.textContent('#risk'),/price/)
  assert.match(await p.textContent('#summary'),/gnomic.GNOMIC/)
  await audit('community review')
  await p.check('#accept')
  assert.equal(await p.isDisabled('#approve'),false)
  await p.evaluate(()=>{
    const current=Date.now()
    Date.now=()=>current+47000
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(await p.isVisible('#review'),false)
  assert.equal(await p.isVisible('#terms'),false)
  assert.equal(await p.isChecked('#accept'),false)
  assert.deepEqual(await requests(),[])
  await p.close()
}

async function conversions(browser){
  const f=await fixture(browser,{fragment:'#0000000000000000-GNS-100'})
  const p=f.page
  await f.feedback('badLink')
  assert.equal(await p.inputValue('#amount'),'')
  await f.click('#wrap')
  await f.click('#flip')
  await f.connect()
  await f.click('[data-share="100"]')
  assert.equal(await p.inputValue('#amount'),'31')
  await f.click('#next')
  await p.waitForSelector('#terms')
  await f.review()
  const req=JSON.parse(await p.textContent('#json'))
  assert.deepEqual(req.messages.map(m=>m.value.func),['Withdraw'])
  assert.deepEqual(req.messages[0].value.args,['31000000'])
  assert.equal(await p.isVisible('#extra'),false)
  await f.click('#close')
  await f.click('#swap')
  assert.equal(await p.inputValue('#from'),'GNOT')
  assert.equal(await p.inputValue('#amount'),'')
  assert.equal(await p.isVisible('#terms'),false)
  await p.selectOption('#from','WUGNOT')
  await f.quote()
  await f.review()
  assert.deepEqual(JSON.parse(await p.textContent('#json')).messages.map(m=>m.value.func),['Approve','ExactInSwapRoute'])
  await f.click('#close')
  await p.click('#connected summary')
  await f.click('#disconnect')
  assert.equal(await p.textContent('#address'),'')
  assert.equal(await p.textContent('#balance'),'')
  assert.deepEqual(await f.requests(),[])
  await p.close()
}

async function catalogue(browser){
  const {page:p,model,quote,requests}=await fixture(browser)
  await quote()
  // Switching from the default GNOT → GNS must not retain GNS as a
  // destination for BUBBLE or keep a quote for the previous pair.
  await p.selectOption('#from','BUBBLE')
  assert.equal(await p.inputValue('#to'),'WUGNOT')
  assert.equal(await p.isVisible('#terms'),false)
  assert.equal(await p.textContent('#out'),'—')
  const options=s=>p.locator(s+' option').evaluateAll(all=>all.map(o=>o.value))
  const inputs=await options('#from')
  assert.deepEqual(inputs,['GNOT','WUGNOT','GNS','BUBBLE','GNOMIC','PERUN'])
  const routes=[]
  for(const from of inputs){
    await p.selectOption('#from',from)
    const matches=await options('#to')
    assert.deepEqual(matches,inputs.slice(1).filter(k=>k!==(from==='GNOT'?'WUGNOT':from)&&
      !((k==='GNS'&&from==='BUBBLE')||(k==='BUBBLE'&&from==='GNS'))))
    for(const to of matches){
      await p.selectOption('#to',to)
      const tiers=await options('#fee')
      assert(tiers.length>=1)
      for(const pool of tiers){
        if(tiers.length>1)await p.selectOption('#fee',pool)
        assert.equal(await p.getAttribute('#pool','href'),'/?lang=en#dex/'+pool)
        routes.push([from,to,pool])
      }
    }
  }
  assert.equal(routes.length,25)
  assert.equal(new Set(routes.map(x=>x[2])).size,10)
  assert.equal(model.reads.length,3)
  assert.deepEqual(await requests(),[])
  await p.close()
}

async function locales(browser){
  const {page:p,model,click,requests}=await fixture(browser)
  const checks=async()=>{
    const bad=await p.evaluate(()=>{
      const doc=document.documentElement
      return [doc,...document.querySelectorAll('header,.bar,main,.card,.fields,.review,dialog,button,.entry,.tabs,.header,.amountbox,code,pre')]
        .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.className||n.tagName)
    })
    assert.deepEqual(bad,[])
  }
  for(const code of ['ko','de','es','fr','en']){
    await p.selectOption('#language',code)
    await p.waitForFunction(lang=>document.documentElement.lang===lang&&!document.querySelector('#language').disabled,code)
    assert.equal(await p.textContent('h1'),require(dir+'/trade-'+code+'.json').title)
    for(const width of [320,360,390,768,1440]){
      await p.setViewportSize({width,height:800})
      await checks()
    }
    await p.setViewportSize({width:320,height:800})
    await p.selectOption('#to','GNOMIC')
    await p.fill('#amount','1,0')
    await click('#next');await p.waitForSelector('#terms')
    await checks()
    await click('#flip');await checks()
    await click('#wrap');await checks()
    await click('#swap')
  }
  assert.equal(model.reads.length,15)
  assert.deepEqual(await requests(),[])
  await p.close()
}

;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const scenario of [happy,blockChanges,tokenRisk,conversions,catalogue,locales]){
      await scenario(browser)
      console.log('PASS isolated wallet',scenario.name)
    }
    assert.deepEqual(errors,[])
    assert(!seen.includes('/signer.js')&&!seen.includes('/transfer-form.js'))
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
