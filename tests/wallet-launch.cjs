// Offline browser regression. Serve the real dashboard from disk and intercept
// every request. No local server, wallet extension or external RPC is used.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const origin='http://127.0.0.1:8938'
const A='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct',B='g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'
const names=['LocalOrchid <West>','LocalMaple','LocalNorth','LocalOnyx']
const key='leaf.watch.v1.main',pointer='leaf.address.main'
const chains={main:'gnoland-1',onyx:'onyx-1'}
const file=(dir,name)=>resolve(__dirname,'..',dir,name)

;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const context=await browser.newContext({viewport:{width:320,height:740},serviceWorkers:'block'})
  const p=await context.newPage()
  p.setDefaultTimeout(8000)
  const errors=[],requests=[],reads=[]
  let active='',chain='main',mode='preview',snapshot=null,testingReset=false
  const click=s=>p.locator(s).click(),focus=()=>p.evaluate(()=>document.activeElement.id)
  const stored=k=>p.evaluate(k=>localStorage.getItem(k),k)
  const list=async()=>JSON.parse(await stored(key))
  const open=async()=>{
    await click('#identity')
    await p.waitForSelector('#watchBook',{state:'attached'})
  }
  const expand=async()=>{await open();await click('#watchBook summary')}
  const balance=async who=>{
    await p.waitForSelector('#sheet',{state:'hidden'})
    await p.waitForFunction(n=>document.querySelector('#balance')?.textContent===n,who===A?'11':'22')
    assert.equal(await p.locator('#pay').count(),0)
  }
  const watch=async(who,name)=>{
    await open()
    assert.equal(await p.isChecked('#remember'),false)
    await p.fill('#address',who)
    if(name){
      await p.check('#remember')
      await p.fill('#watchLabel',name)
    }
    active=who
    await p.keyboard.press('Enter')
    await balance(who)
  }
  const clear=async selector=>{
    active=''
    await click(selector)
    await p.waitForSelector('#watchNow')
    assert.equal(await stored(pointer),null)
  }
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname
    assert.equal(url.origin,origin)
    assert(![A,B,...names].some(v=>decodeURIComponent(req.url()).includes(v)))
    assert(!names.some(v=>(req.postData()||'').includes(v)))
    if(path==='/signer.js'){
      assert(testingReset&&mode==='private')
      return r.fulfill({body:'export const sign=()=>window.mockDecision()',contentType:'text/javascript'})
    }
    requests.push(path)
    const head={height:500,indexed:500,time:Math.floor(Date.now()/1000),lag:0,blocks:[]}
    if(path==='/live/account'){
      assert.equal(req.method(),'POST')
      assert(active,'Only an explicitly selected address may be queried')
      assert.deepEqual(req.postDataJSON(),{chain,address:active,times:true})
      reads.push([chain,active])
      return r.fulfill({json:{...head,chain:chains[chain],address:active,gnot:active===A?'11000000':'22000000',
        wugnot:'0',gns:'0',activity:{height:500,start:1,entries:[],before:null},...snapshot}})
    }
    assert.equal(req.method(),'GET')
    if(path==='/live/head')return r.fulfill({json:{...head,chain:chains[url.searchParams.get('chain')]}})
    if(path==='/'){
      const lang=url.searchParams.get('lang')
      const body=readFileSync(file('dashboard','index.html'),'utf8').replaceAll('__LANG__',lang)
        .replace('__BROWSER__','en').replace('__MODE__',mode)
        .replace('__DICTIONARY__',()=>readFileSync(file('dashboard',lang+'.json'),'utf8').replaceAll('<','\\u003c'))
      return r.fulfill({body,contentType:'text/html; charset=utf-8'})
    }
    assert.match(path,/^\/[\w-]+\.(js|css|json|woff2)$/)
    const folder=['/base.css','/ubuntu.woff2'].includes(path)?'web':'dashboard'
    return r.fulfill({path:file(folder,path.slice(1))})
  })

  const visit=lang=>p.goto(origin+'/?lang='+lang+'&lite=1#wallet')
  await visit('en')
  await p.waitForSelector('#watchNow')
  assert(!requests.some(s=>s.startsWith('/wallet-watch')))
  await click('#watchNow')
  assert.equal(await focus(),'address')
  await p.fill('#address','g1')
  await click('#watch')
  assert.equal(await p.getAttribute('#address','aria-invalid'),'true')
  await p.fill('#address',A)
  active=A
  await p.keyboard.press('Enter')
  await balance(A)
  assert.equal(await stored(key),null)
  assert.equal(await stored(pointer),null)
  await open()
  await clear('#forget')
  await watch(A,names[0])
  assert.equal(await p.getAttribute('#identity','data-mode'),'watch')
  await click('#receive')
  assert.match(await p.innerText('#sheetTitle'),/Watch only/)
  await p.keyboard.press('Escape')

  // The RPC height can advance while the activity index falls behind. A
  // lower activity snapshot must not overwrite either a visible or offered page.
  await p.waitForSelector('#hRange')
  const tick=async(height,indexed,entry)=>{
    const row={height:entry,index:0,ok:true,fee:'10000',app:'bank.send',action:'Send',messages:1,received:false,
      hash:Buffer.alloc(32,entry).toString('base64'),direct:{incoming:'0',outgoing:'1'},swap:false}
    snapshot={height,gnot:String(height*1000000),activity:{height:indexed,start:1,entries:[row],before:null}}
    await p.evaluate(async h=>{
      const {ui}=await import('/widgets.js'),now=Date.now
      Date.now=()=>now()+(h-500)*50000
      try{ui.watchHead({chain:'gnoland-1',indexed:h,blocks:[[h,0,1]]})}
      finally{Date.now=now}
    },height)
    await p.waitForFunction(n=>document.querySelector('#balance').textContent===String(n),height)
  }
  await tick(502,501,500)
  await p.waitForSelector('#hLag')
  await tick(503,502,500)
  assert.match(await p.innerText('#hLag'),/#503/)
  assert.equal(await p.innerText('#newActivity'),'')
  await tick(510,490,490)
  assert.match(await p.innerText('#hTransactions'),/#500/)
  assert.equal(await p.evaluate(async()=>(await import('/widgets.js')).ui.account.activity.height),502)
  await click('[data-activity="hOut"]')
  await tick(511,510,510)
  await p.waitForSelector('#refreshActivity')
  await tick(512,499,499)
  await click('#refreshActivity')
  await p.waitForFunction(()=>document.querySelector('#hTransactions')?.textContent.includes('#510'))
  if(await p.locator('#hSearch').count())assert.equal(await focus(),'hSearch')
  snapshot=null

  await watch(B,names[1])
  await p.reload()
  await balance(B)
  assert.deepEqual(await list(),[{address:B,label:names[1]},{address:A,label:names[0]}])
  await expand()
  assert.equal(await p.innerText('#watchList li:last-child bdi'),names[0])
  const beforeEdit=reads.length
  await click('[data-edit="'+A+'"]')
  await p.fill('#watchEdit',names[2])
  await p.keyboard.press('Enter')
  assert.equal((await list())[1].label,names[2])
  assert.equal(await stored(pointer),B)
  assert.equal(reads.length,beforeEdit)
  assert.equal(await p.locator('#watchEdit').count(),0)
  active=A
  await click('[data-switch="'+A+'"]')
  await balance(A)
  await expand()
  await clear('[data-stop]')
  assert.equal((await list()).length,2)
  await p.reload()
  await p.waitForSelector('#watchNow')
  assert.equal(await p.evaluate(()=>sessionStorage.getItem('leaf.address.main')),null)

  // A second tab changes a name and its active pointer while this sheet is
  // open. Untouched values must not overwrite either newer selection.
  const other=await p.context().newPage()
  await other.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local fixture</title>'}))
  await other.goto(origin+'/second-tab')
  await p.bringToFront()
  await expand()
  active=A
  await click('[data-switch="'+A+'"]')
  await balance(A)
  await open()
  await p.check('#remember')
  assert.equal(await p.inputValue('#watchLabel'),names[2])
  await other.evaluate(([k,a])=>{
    const rows=JSON.parse(localStorage.getItem(k))
    rows.find(entry=>entry.address===a).label='부산 🌊'
    localStorage.setItem(k,JSON.stringify(rows))
  },[key,A])
  await click('#watch')
  await balance(A)
  assert.equal((await list()).find(item=>item.address===A).label,'부산 🌊')
  await expand()
  await other.evaluate(([k,b])=>localStorage.setItem(k,b),[pointer,B])
  active=''
  await click('[data-stop]')
  await p.waitForSelector('#watchNow')
  await p.reload()
  await p.waitForSelector('#watchNow')
  assert.equal(await stored(pointer),B)
  assert.equal(await other.evaluate(k=>sessionStorage.getItem(k),pointer),null)
  assert.equal(await p.textContent('#error'),'')
  await other.close()

  chain='onyx'
  await p.selectOption('#chainSelect',chain)
  await open()
  assert(await p.isHidden('#watchBook'))
  await p.keyboard.press('Escape')
  await watch(A,names[3])
  active=''
  chain='main'
  await p.selectOption('#chainSelect',chain)
  await p.waitForSelector('#watchNow')
  for(const lang of ['en','de','fr','es','ko']){
    await visit(lang)
    await expand()
    assert.equal(await p.locator('#watchList li').count(),2)
    assert(await p.evaluate(()=>document.querySelector('#sheet').scrollWidth<=document.querySelector('#sheet').clientWidth+1))
    await p.keyboard.press('Escape')
    assert.equal(await focus(),'identity')
  }
  await expand()
  active=A
  await click('[data-switch="'+A+'"]')
  await balance(A)
  await open()
  await clear('#forget')
  assert.deepEqual(await list(),[{address:B,label:names[1]}])
  assert.deepEqual(JSON.parse(await stored('leaf.watch.v1.onyx')),[{address:A,label:names[3]}])
  assert.equal(await stored('leaf.address.onyx'),A)

  // A connected identity is unchanged by local edits. Watching a saved
  // address explicitly leaves connected mode and never authorizes spending.
  mode='private'
  await visit('en')
  active=B
  await p.evaluate(async who=>(await import('/widgets.js')).setAddress(who,true,false),B)
  await p.waitForSelector('#pay')
  await expand()
  await click('[data-edit="'+B+'"]')
  await p.fill('#watchEdit',names[2])
  await click('#watchConfirm')
  assert.equal(await p.locator('#pay').count(),1)
  await click('[data-switch="'+B+'"]')
  await balance(B)
  const beforeRefresh=reads.length
  active=''
  await p.evaluate(async()=>{
    const {loadWallet}=await import('/wallet.js'),{setAddress}=await import('/widgets.js')
    const pending=loadWallet()
    setAddress('')
    await pending
  })
  assert(await p.evaluate(async()=>(await import('/widgets.js')).ui.watchHead===null))
  assert.equal(reads.length,beforeRefresh)

  // A failed save must not erase previous rows or prevent a temporary watch.
  await expand()
  await p.evaluate(k=>{
    const set=Storage.prototype.setItem
    Storage.prototype.setItem=function(name,value){
      if(name===k)throw new DOMException('Full','QuotaExceededError')
      return set.call(this,name,value)
    }
  },key)
  await p.fill('#address',A)
  await p.check('#remember')
  await click('#watch')
  await p.waitForSelector('#identityMsg .warning')
  assert.deepEqual(await list(),[{address:B,label:names[2]}])
  await p.uncheck('#remember')
  active=A
  await click('#watch')
  await balance(A)
  await p.reload()
  await balance(A)
  await expand()
  const beforeRemove=reads.length
  await click('[data-remove="'+B+'"]')
  assert.equal(await stored(key),null)
  assert.equal(await focus(),'address')
  assert.equal(reads.length,beforeRemove)
  await clear('#forget')

  // Exercise only the result UI. The extension handoff is a local fixture,
  // and both outcomes must consume the pending reset without losing the hash.
  testingReset=true
  for(const success of [false,true]){
    active=B
    await p.evaluate(async who=>(await import('/widgets.js')).setAddress(who,true,false),B)
    await p.waitForSelector('#pay')
    await p.waitForSelector('#hRange')
    const state=await p.evaluate(async([who,to,ok,pointer])=>{
      const {ui}=await import('/widgets.js'),{walletSubmit}=await import('/wallet.js')
      const {sendPlan}=await import('/connect.js')
      window.adena={GetAccount:async()=>({status:'success',data:{address:who,chainId:'gnoland-1'}})}
      let checks=0
      window.mockDecision=()=>{
        if(!ui.busy)throw Error('expected locked sheet')
        localStorage.setItem(pointer,who)
        ui.pendingAddressReset=ui.address
        ui.address=''
        ui.connected=false
        ui.account=null
        return ok?{status:'success',data:{hash:btoa('x'.repeat(32))}}:{status:'failure'}
      }
      await walletSubmit(()=>sendPlan(who,to,'1','main'),()=>checks++)
      return [ui.address,ui.connected,ui.busy,!!ui.pendingAddressReset,localStorage.getItem(pointer),sessionStorage.getItem(pointer),checks]
    },[B,A,success,pointer])
    active=''
    assert.deepEqual(state,['',false,false,false,null,null,0])
    await p.waitForSelector('#watchNow')
    assert.equal(await p.locator('#hRange').count(),0)
    assert.equal(await p.locator('#openResult').count(),Number(success))
    assert.match(await p.innerText('#sheetBody .warning'),/Wallet changed/)
    await p.keyboard.press('Escape')
  }

  await p.evaluate(k=>localStorage.setItem(k,'invalid'),key)
  await click('#identity')
  await p.waitForSelector('#watchOptions .warning')
  assert(await p.isDisabled('#remember'))
  assert.equal(await stored(key),'invalid')
  assert.deepEqual(errors,[])
  console.log('PASS saved watches, labels, network isolation, stop/forget, index rollback, cross-tab storage, fallback and deferred reset')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
