// Requires the dedicated disposable v1 fixture started by tools/check_leaf.py --browser.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const {spawnSync}=require('node:child_process')
const root=process.env.LEGACY_PREVIEW
assert.match(root,/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/)
const writes=[],issues=[]
let scans=0

async function scan(p,modal=false){
 const result=await p.evaluate(async modal=>{
   const target=modal?document.querySelector('dialog[open]'):document
   const result=await axe.run(target,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
   return {overflow:document.documentElement.scrollWidth-window.innerWidth,dialog:modal?target.scrollWidth-target.clientWidth:0,
     issues:result.violations.map(v=>[v.id,v.nodes.slice(0,4).map(n=>n.target.join(' '))])}
 },modal)
 assert.deepEqual(result,{overflow:0,dialog:0,issues:[]})
 scans++
}
async function tab(browser,locale,width){
 const p=await browser.newPage({locale,viewport:{width,height:810},acceptDownloads:true})
 await p.addInitScript({path:require.resolve('axe-core/axe.min.js')})
 p.setDefaultTimeout(25000)
 p.on('pageerror',e=>issues.push(e.message))
 p.on('request',r=>{
   const u=new URL(r.url())
   if(u.origin!==root||u.pathname.startsWith('/live/')||u.pathname==='/signer.js')issues.push(u.pathname)
   if(r.method()!=='GET')writes.push(u.pathname)
 })
 await p.goto(root+'/?lite=1#leaf/v1')
 await p.waitForSelector('#leafAmount')
 return p
}
async function read(p){
 const response=await p.request.get(root+'/journal/leaf/state')
 assert.equal(response.status(),200)
 return response.json()
}
async function activate(p){
 await p.click('#leafAction')
 await scan(p,true)
 await p.click('#lfApprove')
 await p.waitForFunction(()=>document.querySelector('#lfWho').innerText.startsWith('g1'))
 const s=await read(p)
 assert.equal(s.gnot,1e9)
 assert.equal(s.leaf,0)
 assert.deepEqual((await p.context().cookies()).map(c=>c.name),['leafpool'])
 return s
}
async function finish(p){
 await p.click('#lfApprove')
 await p.waitForSelector('#leafHash')
 await scan(p,true)
 const hash=await p.textContent('#leafHash')
 assert.match(hash,/^[0-9a-f]{64}$/)
 const download=p.waitForEvent('download')
 await p.click('#lfSave')
 const file=await (await download).path()
 const proof=JSON.parse(await fs.readFile(file,'utf8'))
 assert.equal(proof.hash,hash)
 const check=spawnSync('python3',['-B','leaf_audit.py',file],{encoding:'utf8'})
 assert.equal(check.status,0,check.stderr)
 assert.equal(p.url(),root+'/?lite=1#leaf/'+proof.entry.id)
 const s=await read(p)
 assert.equal(s.supply+s.burned,1e12)
 assert.equal(s.vaultGnot+s.spent,s.fees)
 assert.equal(s.vaultLeaf,0)
 assert.equal(s.count,proof.entry.id)
 await p.click('#dismiss')
 return {s,proof}
}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
   const p=await tab(browser,'ko-KR',390)
   const q=await tab(browser,'de-DE',320)
   const start=await read(p)
   assert.equal(start.chain,'dev')
   assert.equal(start.address,null)
   assert.equal(start.count,0)
   await scan(p)
   await p.click('#lfHistory a[data-receipt="0"]')
   await p.waitForSelector('#leafHash')
   await scan(p,true)
   await p.keyboard.press('Escape')
   assert.equal(p.url(),root+'/?lite=1#leaf/v1')
   assert.equal(writes.length,0)
   const wallet=await activate(p)
   const other=await activate(q)
   assert.notEqual(wallet.address,other.address)
   for(const invalid of ['','1e2','0','-1','100.001','0.009999','0.0000001','1,2,0']){
     await p.fill('#leafAmount',invalid)
     assert.ok(await p.isDisabled('#leafAction'),invalid)
   }
   await p.fill('#leafAmount','10,0')
   assert.equal(await p.innerText('#leafOutput'),'995.509473')
   await p.click('#leafAction')
   await scan(p,true)
   await p.keyboard.press('Escape')
   assert.equal(writes.length,2)
   await p.click('#leafAction')
   await q.click('#leafAction')
   const buy=await finish(p)
   assert.equal(buy.s.leaf,995509473)
   assert.equal(buy.s.burned,99501)
   assert.equal(buy.s.spent,1000)
   assert.equal(buy.s.gnot,1e9-1e7-buy.proof.gasFee-buy.proof.locked)
   await q.click('#lfApprove')
   await q.waitForSelector('#lfNotice:not(:empty)')
   assert.equal((await read(q)).leaf,0)
   assert.equal((await read(q)).count,1)
   await q.close()
   await p.reload()
   await p.waitForSelector('#leafFlip')
   assert.equal((await read(p)).address,wallet.address)
   await p.click('#leafFlip')
   await p.click('#leafAction')
   const sell=await finish(p)
   assert.equal(sell.s.burned,109353)
   assert.equal(sell.s.leaf,895509473)
   assert.equal(sell.s.spent,1099)
   assert.deepEqual(writes,['/journal/leaf/start','/journal/leaf/start',...Array(3).fill('/journal/leaf/swap')])
   await p.close()

   const reader=await tab(browser,'fr-CA',320)
   await reader.click('#leafAudit summary')
   await scan(reader)
   await reader.setViewportSize({width:1280,height:900})
   const gap=await reader.evaluate(()=>{
     const bounds=sel=>document.querySelector(sel).getBoundingClientRect()
     return bounds('#lfForm').top-bounds('#lfTrade h2').bottom
   })
   assert.ok(gap>=0&&gap<80,'expanded balances displaced the swap form')
   await reader.setViewportSize({width:320,height:810})
   await reader.goto(root+'/?lite=1#leaf/2')
   await reader.waitForSelector('#leafHash')
   assert.equal(await reader.textContent('#leafHash'),sell.proof.hash)
   assert.equal((await read(reader)).address,null)
   await scan(reader,true)
   await reader.click('#dismiss')
   const route='**/journal/leaf/receipt/1'
   await reader.route(route,async r=>{
     const response=await r.fetch()
     const json=await response.json()
     json.entry.burn++
     await r.fulfill({json})
   })
   await reader.click('#lfHistory a[data-receipt="1"]')
   await reader.waitForSelector('#sheetBody .hint')
   assert.equal(await reader.locator('#leafHash').count(),0)
   assert.equal(await reader.locator('#lfSave').count(),0)
   assert.equal(writes.length,5)
   assert.deepEqual(issues,[])
   console.log('PASS LEAF dev UI, separate sessions, bidirectional trades, stale quote, download, altered receipt, '+scans+' accessibility scans')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
