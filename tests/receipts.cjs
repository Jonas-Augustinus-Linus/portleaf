// Read-only historical mainnet transaction. No keys, wallet extension or new public transactions.
const {chromium}=require('playwright')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const target=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.ok(target.origin==='http://127.0.0.1:8188'||(target.protocol==='https:'&&target.hostname.endsWith('.ts.net')))
const sample='1FBGXW5l606X/5ulGtKgzQ0wFUPCpAh94TgIWM2XQsc='
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const page=await browser.newPage({viewport:{width:360,height:800}})
    const issues=[],paths=[]
    page.setDefaultTimeout(35000)
    page.on('pageerror',e=>issues.push(e.message))
    page.on('request',r=>{
      if(r.method()==='POST')paths.push([new URL(r.url()).pathname,r.postData()])
    })
    const click=s=>page.locator(s).first().click(),wait=s=>page.waitForSelector(s)
    const upload=(obj)=>page.setInputFiles('#receiptFile',{name:'local.txt',mimeType:'text/plain',buffer:Buffer.from(JSON.stringify(obj,null,2))})
    await page.goto(target.origin+'/?lang=ko&chain=main&lite=1#tx/'+Buffer.from(sample,'base64').toString('hex'))
    await wait('.filledSwap')
    assert.ok((await page.innerText('.filledSwap')).includes('325.390845 GNS'))
    const [receipt]=await Promise.all([page.waitForEvent('download'),click('#downloadReceipt')])
    const obj=JSON.parse(fs.readFileSync(await receipt.path(),'utf8'))
    assert.ok(obj.format==='portleaf.gno.v3'&&obj.checks.txHashMatch&&obj.checks.executionMatch&&obj.checks.gasMatch)
    assert.deepEqual(obj.checks.storage,{locked:'1880900',unlocked:'218900',withheld:'0',addedBytes:'18809',removedBytes:'2189'})
    await require('./print.cjs')(page,'#printReceipt',['공개 거래 조회 기록','gnoland-1',Buffer.from(sample,'base64').toString('hex'),'80 WUGNOT → 325.390845 GNS','1.8809 GNOT','0.2189 GNOT'])
    await click('#dismiss')
    await click('#lookup')
    await upload(obj)
    await wait('#compareReceipt')
    assert.equal(paths.length,1)
    await click('#compareReceipt')
    await wait('#compareState[data-result=match]')
    const size=await page.locator('#sheet').evaluate(el=>el.scrollWidth-el.clientWidth)
    assert.ok(size<=2,'mobile width '+size)
    const altered=JSON.parse(JSON.stringify(obj))
    altered.checks.swap.out='999'
    await upload(altered)
    await click('#compareReceipt')
    await wait('#compareState[data-result=mismatch]')
    const changed=structuredClone(obj)
    changed.checks.storage.locked='0'
    await upload(changed)
    await click('#compareReceipt')
    await wait('#compareState[data-result=mismatch]')
    obj.format='portleaf.gno.v2'
    delete obj.checks.storage
    await upload(obj)
    await click('#compareReceipt')
    await wait('#compareState[data-result=match]')
    obj.format='portleaf.gno.v1'
    delete obj.checks
    await upload(obj)
    await click('#compareReceipt')
    await wait('#compareState[data-result=match]')
    assert.equal(paths.length,6)
    for(const [path,body] of paths){
      assert.equal(path,'/live/record')
      assert.deepEqual(JSON.parse(body),{chain:'main',hash:sample})
    }
    assert.deepEqual(issues,[])
    console.log('PASS v1/v2/v3 receipts, modified fill and storage rejected, only chain and hash sent, mobile')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
