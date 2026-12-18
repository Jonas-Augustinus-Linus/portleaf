// Browser regressions with every request intercepted. No server, signer or network access.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const {join}=require('node:path')
const root=join(__dirname,'..'),origin='http://127.0.0.1:8937'
const users=['g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct','g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5']
const row=(n,extra={})=>({height:50000-n,index:0,ok:true,messages:1,app:'bank.send',action:'Send',
  signer:n===1?users[0]:users[1],to:users[1],
  fee:String(n*1000),gas:125,hash:Buffer.alloc(32,n).toString('base64'),direct:{incoming:'0',outgoing:'0'},swap:false,...extra})
const a=row(1,{direct:{incoming:'1234567',outgoing:'0'}})
const b=row(2,{hash:'0x'+'A'.repeat(41)+'=',ok:false,app:'gno.land/r/demo/app',action:'등록',messages:2})
const c=row(3,{direct:{incoming:'0',outgoing:'999999'}})
const d=row(4,{height:19999,app:b.app,action:'Add'})
const initial={height:50000,start:20001,entries:[a,b,c],before:[20001,0]}
const next={height:20000,start:1,entries:[d],before:null}
const hex=r=>Buffer.from(r.hash,'base64').toString('hex')
const record=r=>({...r,chain:'onyx-1',format:'portleaf.gno.v3',blockTime:'2024-04-04T01:00:00Z',
  checks:{txHashMatch:true,executionMatch:true,gasMatch:true,storage:{locked:'30',unlocked:'0',withheld:'0',addedBytes:'3',removedBytes:'0'}}})
async function nativeFixture(){
  const {realm,requestHash}=await import('../dashboard/reference.js')
  const created=1712190000
  async function ticket(id,status,ugnot,owner=0){
    const paid=status==='paid'
    const p={id,status,ugnot,recipient:users[owner],created,expires:created+3600,file:'',revision:0,sha256:'',
      payer:paid?users[1-owner]:'',paid:paid?created+60:0,height:paid?310:0,cancelled:status==='cancelled'?created+20:0}
    return {...p,reference:await requestHash(p)}
  }
  const settled=await ticket(84,'paid','1250000'),open=await ticket(83,'open','1250001')
  const paid=await ticket(83,'paid','1250001')
  const requests={items:[settled,open,await ticket(82,'expired','1'),await ticket(81,'cancelled','1000000000')],more:true}
  const sent={items:[await ticket(80,'paid','7500000',1),await ticket(79,'paid','1500000',1)],more:false}
  const state={chain:'dev',realm,actor:0,address:users[0],users,balance:'4000000',height:320,created:requests,paid:sent,owned:{files:[],more:false}}
  return {'/native/state/0':state,'/native/state/1':{...state,address:users[1],actor:1,created:sent,paid:{items:[],more:false}},
    '/native/received/0/0':requests,'/native/received/0/1':{items:[await ticket(77,'open','1000000')],more:false},
    '/native/invoice/83':open,'/native/invoice/84':settled,
    '/native/proof/83':{network:'dev',realm,height:310,hash:c.hash,hex:hex(c),invoice:paid,time:new Date(paid.paid*1000).toISOString()},
    '/native/proof/84':{network:'dev',realm,height:310,hash:b.hash,hex:hex(b),invoice:settled,time:new Date(settled.paid*1000).toISOString()}}
}
async function run(browser,lang,native){
  const page=await browser.newPage({viewport:{width:320,height:840},serviceWorkers:'block'})
  page.setDefaultTimeout(12000)
  const errors=[],calls=[],assets=[]
  let delayAccount,failAccount=false
  let finishHistory
  const pauseHistory=new Promise(resolve=>{finishHistory=resolve})
  const tr={...require('../dashboard/'+lang+'.json'),...require('../dashboard/extras-'+lang+'.json')}
  const html='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><title>Portleaf</title>'+
    '<link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/dashboard.css"><link rel="stylesheet" href="/bills.css"></head>'+
    '<body class="hub"><main class="wrap"><div id="page"><section id="history" class="panel"><div id="myRows"></div></section></div>'+
    '<span id="foot"></span></main><dialog id="sheet" aria-labelledby="sheetTitle"><div id="sheetBody"></div></dialog></body></html>'
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const r=route.request(),url=new URL(r.url()),path=url.pathname
    if(url.origin===origin&&!url.search){
      if(r.method()==='GET'){
        if(path==='/')return route.fulfill({contentType:'text/html',body:html})
        if(Object.hasOwn(native,path)){
          calls.push(path)
          return route.fulfill({json:native[path]})
        }
        if(/^\/[a-z0-9-]+\.(js|css)$/.test(path)||path==='/Portleaf-offline.html'||path==='/ubuntu.woff2'){
          assets.push(path)
          const web=['/lock.js','/zip.js','/base.css','/ubuntu.woff2'].includes(path)
          return route.fulfill({path:join(root,web?'web':'dashboard',path.slice(1))})
        }
      }
      if(r.method()==='POST'&&path.startsWith('/live/')){
        const body=r.postDataJSON()
        calls.push([path,body])
        if(path==='/live/history'){
          await pauseHistory
          return route.fulfill({json:next})
        }
        if(path==='/live/record'&&body.hash===b.hash)return route.fulfill({json:record(b)})
        if(path==='/live/record'&&body.hash===a.hash)return route.fulfill({json:{...record(a),chain:'gnoland-1'}})
        if(path==='/live/record'&&body.hash===c.hash)return route.fulfill({json:{...record(c),ok:'yes'}})
        if(path==='/live/record'&&body.hash===d.hash)return route.fulfill({json:{...record(d),signer:users[0].slice(0,-1)+'a'}})
        if(path==='/live/account'){
          if(delayAccount)await delayAccount
          if(failAccount)return route.fulfill({status:503,json:{error:'unavailable'}})
          return route.fulfill({json:{address:body.address,chain:body.chain==='main'?'gnoland-1':'onyx-1',
            height:51000,time:1712190000,gnot:'9000210',wugnot:'0',gns:null,activity:{entries:[a,b]}}})
        }
      }
    }
    errors.push(r.method()+' '+r.url())
    return route.abort()
  })
  const click=selector=>page.click(selector)
  const storage=()=>page.evaluate(()=>[location.href,JSON.stringify(localStorage),JSON.stringify(sessionStorage)])
  const visible=selector=>page.locator(selector+':visible').count()
  const focused=()=>page.evaluate(()=>document.activeElement.id)
  const gnot=n=>new Intl.NumberFormat(lang,{maximumFractionDigits:6}).format(n)+' GNOT'
  const download=async selector=>{
    const [event]=await Promise.all([page.waitForEvent('download'),click(selector)])
    return readFileSync(await event.path())
  }
  const reflow=async()=>{
    for(const width of [320,375,850,1200]){
      await page.setViewportSize({width,height:840})
      assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')].every(el=>el.scrollWidth<=el.clientWidth+1)),lang+' width '+width)
    }
    await page.setViewportSize({width:320,height:840})
  }
  await page.goto(origin+'/#wallet')
  await page.evaluate(async ({tr,initial,who})=>{
    const {ui,$}=await import('/widgets.js')
    localStorage.setItem('leaf.address.onyx',who)
    sessionStorage.setItem('leaf.address.main',who)
    Object.assign(ui,{view:'wallet',address:who,key:'onyx',preview:true,dictionary:tr})
    const {statement}=await import('/history.js')
    const {renderRows}=await import('/wallet.js')
    statement($('myRows'),initial,renderRows,'Index lag')
  },{tr,initial,who:users[0]})
  await page.waitForSelector('#hSearch')
  const original=await storage()
  await reflow()
  await page.focus('#hSearch')
  await page.locator('#hSearch').evaluate(el=>{
    el.value='등록'
    el.dispatchEvent(new InputEvent('input',{isComposing:true}))
  })
  assert.equal(await visible('.ledger'),3)
  await page.locator('#hSearch').dispatchEvent('compositionend')
  assert.equal(await visible('.ledger'),1)
  assert.equal(await focused(),'hSearch')
  assert.match(await page.innerText('#hRange'),/1 \/ 3/)
  assert.equal(await page.innerText('#hFees'),gnot(.002))
  const search=term=>page.fill('#hSearch',term)
  for(const term of ['#49998','#'+new Intl.NumberFormat(lang).format(49998),b.app,hex(b).slice(0,8),
    '0X'+hex(b).toUpperCase(),b.hash,b.hash.slice(0,6)+'…'+b.hash.slice(-4)]){
    await search(term)
    assert.equal(await page.innerText('#hTransactions .bad:last-child'),tr.failed)
  }
  await search(b.hash.toLowerCase())
  assert.equal(await visible('.ledger'),0)
  for(const id of ['exportPage','exportStatement'])assert.ok(await page.isDisabled('#'+id))
  assert.equal(await page.locator('#checkStorage').count(),0)
  await page.keyboard.press('Escape')
  assert.equal(await visible('.ledger'),3)
  await search('SEND')
  await click('[data-activity=hIn]')
  assert.deepEqual(await page.locator('.hFlow b').allTextContents(),[gnot(1.234567),gnot(0)])
  assert.equal(await visible('.ledger'),1)
  await click('#hReset')
  assert.equal(await focused(),'hSearch')
  assert.equal(await visible('.ledger'),3)
  await search('0X'+hex(b).toUpperCase())
  const csv=(await download('#exportPage')).toString()
  const statement=(await download('#exportStatement')).toString()
  assert.equal(csv.trim().split('\r\n').length,2)
  assert.ok(csv.includes('"0x'+hex(b)+'"')&&!csv.includes(hex(a)))
  assert.ok(statement.includes(hex(b))&&!statement.includes(hex(c))&&!statement.includes('0X'+hex(b).toUpperCase()))
  assert.deepEqual(await storage(),original)
  assert.deepEqual(calls,[])
  await click('#hOlder')
  await search('Add')
  assert.ok(await page.isDisabled('#hOlder'))
  finishHistory()
  await page.waitForSelector('#hJoin')
  assert.equal(await visible('.ledger'),1)
  assert.equal(await focused(),'hSearch')
  await search(b.hash)
  assert.equal(await visible('.ledger'),0)
  await click('#hJoin')
  assert.equal(await visible('.ledger'),1)
  assert.match(await page.innerText('#hRange'),/1 \/ 4/)
  await click('#checkStorage')
  await page.waitForSelector('#storageTotals')
  assert.deepEqual(calls,[['/live/history',{chain:'onyx',address:users[0],before:initial.before,times:true}],['/live/record',{chain:'onyx',hash:b.hash}]])
  await click('#hTransactions .ledger')
  await page.waitForSelector('.verified.receiptFailed')
  assert.deepEqual(await page.locator('.rAddress').allTextContents(),[users[1],users[1]])
  assert.equal(await page.locator('.rAddress+button').count(),1)
  assert.deepEqual(calls.at(-1),['/live/record',{chain:'onyx',hash:b.hash}])
  assert.equal(await focused(),'sheetTitle')
  await click('#dismiss')
  for(const term of [csv.match(/0x[a-f0-9]{64}/)[0],b.hash]){
    await page.evaluate(async()=>{(await import('/receipt-view.js')).lookup()})
    await page.fill('#hashBox','0x1234')
    await page.keyboard.press('Enter')
    assert.equal(await page.getAttribute('#hashBox','aria-invalid'),'true')
    await page.fill('#hashBox',term)
    await page.keyboard.press('Enter')
    await page.waitForSelector('.verified.receiptFailed')
    assert.equal(await focused(),'sheetTitle')
    assert.equal(await page.locator('#sheetBody .kv b').first().innerText(),tr.failed)
    assert.ok((await page.innerText('#sheetBody')).includes(tr.testMoney))
    assert.equal(await page.innerText('.receiptID code'),b.hash)
    assert.deepEqual(calls.at(-1),['/live/record',{chain:'onyx',hash:b.hash}])
    assert.deepEqual(JSON.parse((await download('#downloadReceipt')).toString()),record(b))
    await reflow()
    await click('#dismiss')
  }
  assert.equal(calls.length,5)
  // A saved claim can belong to a different network than the active wallet.
  const opened=calls.length+1
  await page.evaluate(async hash=>(await import('/receipt-view.js')).showReceipt(hash,'main',()=>{window.backFromReceipt=true}),a.hash)
  assert.equal(await page.innerText('#toDetail'),tr.aBack)
  assert.equal(await page.locator('#sheetBody .kv b').first().innerText(),tr.confirmed)
  assert.ok((await page.innerText('#sheetBody')).includes(tr.mainnet))
  assert.equal(await page.locator('.receiptFailed').count(),0)
  const wallet=()=>page.evaluate(async()=>{
    const {ui}=await import('/widgets.js')
    return [ui.key,ui.address,ui.connected,ui.account,history.length]
  })
  const watched=await wallet()
  const account=who=>['/live/account',{chain:'main',address:who,times:false}]
  assert.deepEqual(await page.locator('.rAddress').allTextContents(),users)
  for(const role of ['sender','recipient']){
    const button=page.locator('#balance-'+role)
    assert.equal(await button.getAttribute('aria-label'),await button.innerText()+' · '+tr[role])
    assert.ok((await button.boundingBox()).height>=44)
  }
  await reflow()
  await click('#sheetBody details summary')
  await page.focus('#balance-recipient')
  assert.equal(calls.length,opened)
  assert.ok(!assets.includes('/finder.js')&&!assets.includes('/finder.css'))
  const scroll=await page.$eval('#sheet',el=>el.scrollTop)
  await page.keyboard.press('Enter')
  await page.waitForSelector('#findAccount .kv')
  assert.deepEqual(calls.slice(opened),[account(users[1])])
  assert.equal(await focused(),'finderBack')
  assert.equal(await page.innerText('.finder code'),users[1])
  assert.ok((await page.innerText('.finder')).includes(tr.mainnet+' · gnoland-1'))
  assert.match(await page.innerText('#findAccount'),/9[,.]00021/)
  assert.equal(await page.locator('#findRows,#findFollow,#findAccount .ledger').count(),0)
  const backLabel=await page.innerText('#finderBack')
  assert.ok(backLabel&&backLabel!==tr.aBack)
  await reflow()
  await page.keyboard.press('Enter')
  assert.equal(await focused(),'balance-recipient')
  assert.equal(await page.$eval('#sheet',el=>el.scrollTop),scroll)
  assert.equal(await page.locator('#sheetBody details[open]').count(),1)
  assert.equal(await page.$eval('#sheetBody details pre',el=>el.tabIndex),0)
  assert.equal(await page.innerText('.receiptID code'),a.hash)
  assert.equal(await page.innerText('#toDetail'),tr.aBack)
  assert.deepEqual(JSON.parse((await download('#downloadReceipt')).toString()),{...record(a),chain:'gnoland-1'})
  // A failed lookup can be retried or dismissed before the response arrives.
  failAccount=true
  await click('#balance-sender')
  await page.waitForSelector('#findAccount .load-error button')
  failAccount=false
  let release
  delayAccount=new Promise(resolve=>{release=resolve})
  await Promise.all([page.waitForRequest('**/live/account'),click('#findAccount .load-error button')])
  assert.equal(await page.innerText('#finderBack'),backLabel)
  await click('#finderBack')
  const response=page.waitForResponse('**/live/account')
  release()
  await (await response).finished()
  delayAccount=null
  assert.deepEqual(calls.slice(opened),[account(users[1]),account(users[0]),account(users[0])])
  assert.equal(await focused(),'balance-sender')
  assert.equal(await page.innerText('.receiptID code'),a.hash)
  assert.deepEqual(await wallet(),watched)
  assert.deepEqual(await storage(),original)
  await click('#toDetail')
  assert.ok(await page.evaluate(()=>window.backFromReceipt))
  await click('#dismiss')
  // Invalid sender checksum must not hide a valid recipient or offer a bad lookup.
  await page.evaluate(async hash=>(await import('/receipt-view.js')).showReceipt(hash,'onyx'),d.hash)
  assert.equal(await page.locator('#balance-sender').count(),0)
  assert.equal(await visible('#balance-recipient'),1)
  await click('#dismiss')
  await page.evaluate(async ({hash,label})=>{
    await (await import('/receipt-view.js')).showReceipt(hash,'onyx',()=>{window.returned=true},label)
  },{hash:c.hash,label:tr.lookup})
  assert.equal(await page.locator('.verified').count(),0)
  assert.equal(await page.locator('.rAddress+button').count(),0)
  assert.equal(await page.innerText('#toDetail'),tr.lookup)
  assert.equal(await focused(),'sheetTitle')
  await click('#again')
  await page.waitForSelector('#toDetail')
  assert.equal(await page.innerText('#toDetail'),tr.lookup)
  assert.equal(await page.innerText('#sheetBody .warning'),tr.mismatch)
  await click('#toDetail')
  assert.ok(await page.evaluate(()=>window.returned))
  await click('#dismiss')
  // A matching file is independent of whether its transaction succeeded.
  await page.evaluate(async()=>{(await import('/receipt-view.js')).lookup()})
  const compare=async (data,result)=>{
    const before=calls.length
    await page.setInputFiles('#receiptFile',{name:'test.txt',mimeType:'text/plain',buffer:Buffer.from(JSON.stringify(data,null,2))})
    await page.waitForSelector('#compareReceipt')
    assert.equal(calls.length,before)
    await click('#compareReceipt')
    await page.waitForSelector('#compareState[data-result="'+result+'"]')
    assert.equal(calls.length,before+1)
  }
  await compare({...record(a),chain:'gnoland-1'},'match')
  assert.equal(await page.innerText('#compareState .ok'),tr.confirmed)
  await compare({...record(b),ok:true},'mismatch')
  await compare({...record(c),ok:'yes'},'unverified')
  await compare(record(b),'match')
  assert.equal(await page.innerText('#compareState > :first-child .bad'),tr.failed)
  assert.equal(await page.innerText('#compareState .verified.receiptFailed'),tr.vMatch)
  await click('#readVerified')
  await page.waitForSelector('#copyHash')
  assert.equal(await page.innerText('.receiptID code'),b.hash)
  const failedReceipt=calls.length
  await click('#balance-sender')
  await page.waitForSelector('#findAccount .kv')
  assert.ok((await page.innerText('.finder')).includes(tr.testnet+' · onyx-1'))
  await click('#finderBack')
  assert.equal(await focused(),'balance-sender')
  assert.equal(await page.locator('#sheetBody .kv b').first().innerText(),tr.failed)
  assert.deepEqual(calls.slice(failedReceipt),[['/live/account',{chain:'onyx',address:users[1],times:false}]])
  await page.keyboard.press('Escape')
  await page.waitForSelector('#sheet',{state:'hidden'})
  assert.equal(await page.inputValue('#hSearch'),b.hash)
  assert.deepEqual(await wallet(),watched)
  await page.evaluate(async()=>{
    const {ui}=await import('/widgets.js')
    const {mountNative}=await import('/native.js')
    ui.view='native'
    history.replaceState(null,'','#native')
    window.addEventListener('hashchange',()=>{ui.version++;mountNative()})
    await mountNative()
  })
  await reflow()
  const before=await storage(),count=calls.length
  const filter=q=>page.fill('#receivedSearch',q)
  const tickets='#n-received .nTicket'
  assert.equal(await page.locator('#sentStatus,#filesSearch').count(),0)
  for(const [q,i] of [[gnot(1.250001),1],[gnot(.000001),2],[gnot(1000),3],['1000 gnot',3],['#83',1],[users[1],0],
    [native['/native/invoice/83'].reference.slice(0,8).toUpperCase(),1]]){
    await filter(q)
    assert.equal(await visible(tickets),1)
    assert.ok(await page.isVisible('#n-received'+i))
    assert.equal(await focused(),'receivedSearch')
  }
  await filter('1e3 GNOT')
  assert.equal(await visible(tickets),0)
  await page.keyboard.press('Escape')
  assert.equal(await visible(tickets),4)
  await page.fill('#sentSearch','#79')
  assert.equal(await visible('#n-sent .nTicket'),1)
  await filter('#77')
  await page.selectOption('#receivedStatus','open')
  assert.equal(await visible(tickets),0)
  assert.match(await page.innerText('#receivedMatches'),/0 \/ 4/)
  assert.ok(await page.isVisible('#receivednext'))
  assert.deepEqual(await storage(),before)
  assert.equal(calls.length,count)
  await click('#receivednext')
  await page.waitForSelector('#receivedprev')
  assert.equal(await page.inputValue('#receivedSearch'),'#77')
  assert.equal(await page.inputValue('#receivedStatus'),'open')
  assert.equal(await visible(tickets),1)
  assert.equal(calls.at(-1),'/native/received/0/1')
  await click('#receivedprev')
  await click('#receivedReset')
  assert.equal(await focused(),'receivedSearch')
  assert.equal(await visible(tickets),4)
  assert.equal(await page.inputValue('#sentSearch'),'#79')
  await page.selectOption('#receivedStatus','open')
  await page.focus(tickets+':visible')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#nSwitch')
  assert.equal(new URL(page.url()).searchParams.get('bill'),'83')
  assert.equal(calls.at(-1),'/native/invoice/83')
  assert.equal(await page.inputValue('#receivedSearch'),'')
  // The selected request settles after the wallet snapshot. Let the user filter
  // or change pages before releasing the newer, independently validated read.
  const settleAfter=async whileLoading=>{
    let release
    const wait=new Promise(resolve=>{release=resolve})
    await page.route('**/native/invoice/83',async route=>{
      await wait
      await route.fulfill({json:native['/native/proof/83'].invoice})
    },{times:1})
    await Promise.all([page.waitForRequest('**/native/invoice/83'),click('#n-received1')])
    try{await whileLoading()}finally{release()}
    await page.waitForSelector('#proofSave')
    assert.equal(await page.innerText('#nRight .nBadge'),tr.nPaid)
  }
  await settleAfter(async()=>{
    await page.selectOption('#receivedStatus','open')
    await filter('#83')
    assert.equal(await visible(tickets),1)
  })
  assert.equal(await visible(tickets),0)
  assert.equal(await focused(),'receivedSearch')
  await page.selectOption('#receivedStatus','paid')
  assert.equal(await visible(tickets),1)
  assert.equal(await page.innerText('#n-received1 .nBadge'),tr.nPaid)
  assert.ok((await page.innerText('#n-received1')).includes(tr.sender))
  await settleAfter(async()=>{
    await filter('#77')
    await click('#receivednext')
    await page.waitForSelector('#receivedprev')
  })
  assert.equal(await page.inputValue('#receivedSearch'),'#77')
  assert.ok((await page.innerText('#n-received0')).includes('#77'))
  await click('#receivedprev')
  await click('#receivedReset')
  assert.equal(await page.innerText('#n-received1 .nBadge'),tr.nPaid)
  await click('#n-received0')
  await page.waitForSelector('#proofArchive')
  await click('#proofArchive')
  await page.waitForSelector('#nZipHash')
  const zip=await download('#nZipSave')
  assert.equal(await page.textContent('#nZipHash'),createHash('sha256').update(zip).digest('hex'))
  await reflow()
  await click('#dismiss')
  await page.evaluate(()=>{history.replaceState(null,'','/?bill=83&ref=bad#native');window.dispatchEvent(new Event('hashchange'))})
  await page.waitForSelector('#nRight .nWarning')
  assert.ok(!(await page.innerText('#nRight .nWarning')).includes(tr.nMissing))
  await filter('#83')
  await click('#seat1')
  await page.waitForSelector('#seat1[aria-pressed="true"]')
  assert.equal(await page.inputValue('#receivedSearch'),'')
  assert.deepEqual(errors,[])
  await page.close()
}
;(async()=>{
  const native=await nativeFixture()
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const lang of ['en','ko','fr','de','es'])await run(browser,lang,native)
    console.log('PASS 5 languages, receipt filters, participant balances and return, exports, CSV lookup, payments, paging, ZIP checksum')
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
