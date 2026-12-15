// A deterministic browser fixture. No indexer or public wallet is contacted.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const origin='http://127.0.0.1:8188'
const who='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
function item(n,extra={}){
 return {height:100-n,index:0,ok:true,fee:'12450',app:'bank.send',action:'Send',messages:1,received:false,
   hash:Buffer.alloc(32,20+n).toString('base64'),direct:{incoming:'0',outgoing:'0'},swap:false,...extra}
}
const first={height:100,start:1,entries:[
 item(0,{received:true,direct:{incoming:'1234567',outgoing:'0'}}),
 item(1,{direct:{incoming:'0',outgoing:'1200034'}}),
 item(2,{ok:false,action:'=UNTRUSTED()',app:'@test'}),
 item(3,{swap:true,app:'gno.land/r/gnoswap/router',action:'ExactInSwapRoute'})
],before:[97,0]}
const second={height:96,start:1,entries:[item(6)],before:null}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:320,height:812}})
  page.setDefaultTimeout(17000)
  const calls=[],issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  await page.route('**/live/**',async r=>{
    if(r.request().method()==='GET'){
      const u=new URL(r.request().url())
      assert.equal(u.pathname+u.search,'/live/head?chain=main')
      return r.fulfill({json:{chain:'gnoland-1',height:100,time:Math.floor(Date.now()/1000),lag:0}})
    }
    calls.push(new URL(r.request().url()).pathname)
    const payload=r.request().postDataJSON()
    assert.equal(payload.chain,'main')
    assert.equal(payload.address,who)
    if(calls.at(-1)==='/live/history'){
      assert.deepEqual(payload.before,first.before)
      return r.fulfill({json:second})
    }
    assert.equal(calls.at(-1),'/live/account')
    return r.fulfill({json:{address:who,chain:'gnoland-1',height:100,time:1700000000,gnot:'3100500',gns:'5000',wugnot:'330000',activity:first}})
  })
  const click=s=>page.click(s)
  const csv=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download'),click('#exportPage')])
    return fs.readFileSync(await d.path(),'utf8').trim().split('\r\n')
  }
  await page.goto(origin+'/?lang=en&lite=1#wallet')
  await click('#watchNow')
  await page.fill('#address',who)
  await click('#watch')
  await page.waitForSelector('#hRange')
  const totals=await page.locator('.hFlow b').allTextContents()
  assert.deepEqual(totals,['1.234567 GNOT','1.200034 GNOT'])
  const all=await csv()
  assert.equal(all.length,5)
  assert.ok(all[3].includes('"\'=UNTRUSTED()"')&&all[3].includes('"\'@test"'))
  for(const type of ['hIn','hOut','failed','swap']){
    await click('[data-activity="'+type+'"]')
    assert.equal(await page.locator('#hTransactions .ledger').count(),1)
    assert.equal((await csv()).length,2)
  }
  await click('#hOlder')
  await page.waitForSelector('#hNew:enabled')
  assert.ok(await page.isDisabled('#hOlder'))
  await click('#hNew')
  assert.equal(await page.locator('#hTransactions .ledger').count(),4)
  assert.deepEqual(calls,['/live/account','/live/history'])
  assert.deepEqual(issues,[])
  console.log('PASS direct totals, all filters, CSV, formula protection, older and cached page')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
