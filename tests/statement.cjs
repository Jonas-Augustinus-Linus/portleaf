// Disposable, local history fixtures. No wallet connection or public lookup.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {pathToFileURL}=require('node:url')
const origin='http://127.0.0.1:8188'
const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const store='gno.land/r/demo/library/v1'
function row(n,overrides={}){
  const hash=Buffer.alloc(32,n).toString('base64')
  return {height:50100-n,index:0,ok:true,fee:'12000',hash,app:store,action:'File',messages:1,
    received:false,direct:{incoming:'0',outgoing:'0'},swap:false,...overrides}
}
const a=row(1,{app:'bank.send',action:'Send',received:true,direct:{incoming:'1234567',outgoing:'0'},fee:'175'})
const b=row(2,{blockTimeUtc:1700000000,ok:false,action:'Save "notes" & <clips>'})
const c=row(3,{action:'Pay'})
const d=row(4,{action:'Previous'})
const first={height:50100,start:20101,entries:[a,b,c],before:[50097,0]}
const second={height:50096,start:20097,entries:[d],before:null}
const byId=r=>Buffer.from(r.hash,'base64').toString('hex')
const calls=[]
async function run(browser,lang){
  const context=await browser.newContext({viewport:{width:320,height:810},serviceWorkers:'block'})
  const page=await context.newPage(),problems=[]
  const tr=JSON.parse(fs.readFileSync('dashboard/'+lang+'.json'))
  page.setDefaultTimeout(10000)
  const click=s=>page.click(s)
  page.on('pageerror',e=>problems.push(e.message))
  let history=0,records=0
  await page.route('**/live/**',async r=>{
    if(r.request().method()==='GET'){
      const u=new URL(r.request().url())
      assert.equal(u.pathname+u.search,'/live/head?chain=onyx')
      return r.fulfill({json:{chain:'onyx-1',height:50174,time:Math.floor(Date.now()/1000),lag:0}})
    }
    const path=new URL(r.request().url()).pathname
    calls.push(path)
    assert.deepEqual(r.request().postDataJSON().chain,'onyx')
    if(path==='/live/record'){
      const {hash}=r.request().postDataJSON()
      const original=[a,b,c,d].find(tx=>tx.hash===hash)
      assert.deepEqual(r.request().postDataJSON(),{chain:'onyx',hash:original.hash})
      records++
      const state={locked:'123000',unlocked:'1100',withheld:'700',addedBytes:'1230',removedBytes:'11'}
      const checks={txHashMatch:true,executionMatch:true,gasMatch:true,storage:state}
      return r.fulfill({json:{...original,chain:'onyx-1',format:'portleaf.gno.v3',checks,
        blockTime:'2023-11-14T22:13:20Z',fee:records===2?'999':original.fee}})
    }
    assert.equal(r.request().postDataJSON().times,true)
    if(path==='/live/account')return r.fulfill({json:{chain:'onyx-1',address:who,height:50174,time:1703000000,
      gnot:'90000000',gns:'0',wugnot:'0',activity:first}})
    assert.equal(path,'/live/history')
    assert.deepEqual(r.request().postDataJSON().before,first.before)
    history++
    if(history===1)return r.fulfill({json:{...second,entries:[{...d,hash:c.hash}]}})
    if(history===2)return r.fulfill({json:{...second,entries:[{...d,fee:'-1'}]}})
    return r.fulfill({json:second})
  })
  await page.goto(origin+'/?lang='+lang+'&lite=1&chain=onyx#wallet')
  await click('#watchNow')
  await page.fill('#address',who)
  await click('#watch')
  await page.waitForSelector('#hApp')
  assert.ok((await page.innerText('#hLag')).includes(tr.hLag))
  assert.ok((await page.innerText('#hLag')).includes('74'))
  const fees=raw=>new Intl.NumberFormat(lang,{maximumFractionDigits:6}).format(raw)+' GNOT'
  assert.equal(await page.innerText('#hFees'),fees(.024175))
  for(let n=0;n<2;n++){
    await click('#hOlder')
    await page.waitForSelector('#hError .warning')
    assert.equal(await page.locator('.ledger').count(),3)
    assert.equal(await page.locator('#hJoin').count(),0)
  }
  await click('#hOlder')
  await page.waitForSelector('#hJoin')
  assert.equal(await page.locator('.ledger').count(),1)
  assert.equal(await page.innerText('#hFees'),fees(.012))
  await click('#hJoin')
  assert.equal(await page.locator('.ledger').count(),4)
  assert.equal(await page.innerText('#hFees'),fees(.036175))
  assert.ok(await page.isDisabled('#hNew'))
  const prior=calls.length
  await context.setOffline(true)
  await page.selectOption('#hApp','0')
  assert.equal(await page.innerText('.hPath'),store)
  assert.equal(await page.innerText('#hFees'),fees(.036))
  assert.deepEqual(await page.locator('.hFlow b').allTextContents(),['0 GNOT','0 GNOT'])
  await click('[data-activity="hIn"]')
  assert.ok(await page.isDisabled('#exportPage')&&await page.isDisabled('#exportStatement'))
  await click('[data-activity="failed"]')
  assert.equal(await page.innerText('#hFees'),fees(.012))
  const [csv]=await Promise.all([page.waitForEvent('download'),click('#exportPage')])
  const data=fs.readFileSync(await csv.path(),'utf8')
  assert.ok(data.includes('2023-11-14 22:13:20')&&data.includes('block_time_utc'))
  assert.ok(data.includes(byId(b))&&!data.includes(byId(a))&&!data.includes(byId(c)))
  await click('[data-activity="hAll"]')
  for(const width of [320,375,620,760,1080]){
    await page.setViewportSize({width,height:810})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  const [file]=await Promise.all([page.waitForEvent('download'),click('#exportStatement')])
  const raw=fs.readFileSync(await file.path(),'utf8')
  assert.equal(file.suggestedFilename(),'Portleaf-onyx-1-50098-3.html')
  assert.ok(raw.includes(tr.hLag)&&raw.length<16000&&raw.includes('default-src \'none\''))
  assert.ok(!raw.includes('<script')&&!raw.includes('<clips>')&&!raw.includes(byId(a)))
  assert.equal(calls.length,prior)
  const path=(await file.path())+'.html'
  fs.writeFileSync(path,raw,{mode:0o600})
  const reader=await browser.newPage({offline:true,javaScriptEnabled:false,viewport:{width:320,height:827}})
  try{
    const url=pathToFileURL(path).href
    reader.on('request',r=>{if(r.url()!==url)problems.push('unexpected request')})
    await reader.goto(url)
    assert.equal(await reader.innerText('h1'),tr.hTitle)
    assert.equal(await reader.innerText('header code'),who)
    assert.equal(await reader.locator('article').count(),3)
    assert.equal(await reader.locator('article.fail').count(),1)
    assert.ok((await reader.innerText('article.fail')).includes('2023-11-14 22:13:20 UTC'))
    assert.ok((await reader.innerText('article.fail')).includes(b.action))
    assert.deepEqual(await reader.locator('dd').allTextContents(),['0 GNOT','0 GNOT',fees(.036)])
    assert.deepEqual(await reader.locator('article a').evaluateAll(els=>els.map(a=>a.href)),
      [b,c,d].map(r=>origin+'/?lang='+lang+'&chain=onyx&lite=1#tx/'+byId(r)))
    assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }finally{await reader.close();fs.unlinkSync(path)}
  assert.equal(records,0)
  await context.setOffline(false)
  await click('#checkStorage')
  await page.waitForSelector('#checkDeposits .warning')
  assert.equal(records,2)
  assert.equal(await page.locator('#storageTotals').count(),0)
  assert.equal(await page.innerText('#checkCount'),'1 / 3')
  await click('#checkStorage')
  await page.waitForSelector('#storageTotals')
  assert.equal(records,4)
  for(const amount of [.369,.0033,.0021])assert.ok((await page.innerText('#storageTotals')).includes(fees(amount)))
  await context.setOffline(true)
  const [withCosts]=await Promise.all([page.waitForEvent('download'),click('#exportStatement')])
  const full=fs.readFileSync(await withCosts.path(),'utf8')
  for(const amount of [.369,.0033,.0021])assert.ok(full.includes(fees(amount)))
  const [costCSV]=await Promise.all([page.waitForEvent('download'),click('#exportPage')])
  const saved=fs.readFileSync(await costCSV.path(),'utf8')
  assert.equal((saved.match(/"123000","1100","700","1230","11"/g)||[]).length,3)
  await click('[data-activity="failed"]')
  assert.ok((await page.innerText('#storageTotals')).includes(fees(.123)))
  assert.equal(records,4)
  assert.deepEqual(problems,[])
  await context.close()
}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
   for(const lang of ['en','ko','fr','de','es'])await run(browser,lang)
   assert.equal(calls.length,40)
   console.log('PASS 5 languages, merged pages, filter totals, duplicate / fee checks, interrupted deposit batch and retry, offline HTML and CSV')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
