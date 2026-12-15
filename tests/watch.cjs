// Exercise visible head advances without contacting any indexer or signing a transaction.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const origin='http://127.0.0.1:8188'
const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const chain='gnoland-1'
function record(h){
  return {height:h,index:0,ok:true,fee:'10000',app:'bank.send',action:'Send',messages:1,received:false,
    hash:Buffer.alloc(32,h).toString('base64'),direct:{incoming:'0',outgoing:'1000000'},swap:false}
}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}})
  page.setDefaultTimeout(24000)
  const errors=[],queries=[]
  let height=500,stalled=false
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/live/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,time=Math.floor(Date.now()/1000)
    if(path==='/live/head'){
      assert.equal(req.method(),'GET')
      if(stalled)return route.fulfill({status:503,json:{error:'unavailable'}})
      height++
      return route.fulfill({json:{chain,height,indexed:height,time,lag:0,blocks:[[height,time,1]],cachedStale:false}})
    }
    assert.equal(path,'/live/account')
    const body=req.postDataJSON()
    assert.deepEqual(body,{chain:'main',address:who,times:true})
    queries.push(height)
    const n=queries.length,entries=[record(500)]
    if(n>1)entries.unshift(record(height))
    return route.fulfill({json:{chain,height,time,address:who,gnot:String(n*1000000),wugnot:'0',gns:'0',
      activity:{height,start:1,entries,before:null}}})
  })
  await page.goto(origin+'/?lang=en&lite=0#wallet')
  await page.click('#watchNow')
  await page.fill('#address',who)
  await page.click('#watch')
  await page.waitForSelector('#hRange')
  assert.equal(await page.textContent('#balance'),'1')
  await page.click('[data-activity="hOut"]')
  const pinned=await page.innerText('#hRange')
  await page.waitForSelector('#refreshActivity')
  assert.equal(await page.textContent('#balance'),'2')
  assert.equal(await page.innerText('#hRange'),pinned)
  assert.equal(await page.locator('#hTransactions .ledger').count(),1)
  assert.equal(queries.length,2)
  await page.click('#refreshActivity')
  await page.waitForSelector('#hTransactions .ledger + .ledger')
  assert.notEqual(await page.innerText('#hRange'),pinned)
  stalled=true
  await page.waitForSelector('#headStatus.late')
  await page.waitForSelector('#networkDelay a[href="#news"]')
  assert.equal(await page.getAttribute('#networkDelay a.ext','href'),'https://status.gno.land/')
  assert.equal(await page.textContent('#balance'),'2')
  stalled=false
  await page.waitForSelector('#headStatus.synced')
  assert(await page.isHidden('#networkDelay'))
  await page.click('#identity')
  await page.click('#forget')
  await page.waitForSelector('#watchNow')
  assert.equal(await page.locator('#accountTime').count(),0)
  assert.deepEqual(errors,[])
  assert.equal(queries.length,2)
  console.log('PASS balance advances, filter stays pinned, explicit history refresh, delayed head and forget')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
