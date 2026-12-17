// Run against two throwaway loopback chains. No stored browser state or public writes.
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const crypto=require('node:crypto')
const {once}=require('node:events')
const fs=require('node:fs')
const {chromium}=require('playwright')
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const local=(name,buffer,mimeType='application/octet-stream')=>({name,buffer,mimeType})
const draft=local('Voyage.txt',Buffer.from('Portleaf / Sample travel log\nVersion one, before adding the illustration.\n'),'text/plain')
const photo=local('Horizon.webp',fs.readFileSync('examples/Horizon.webp'),'image/webp')
const secret=local('Sample-trip-notes.txt',Buffer.from('Private test · Reunion at the lighthouse.'),'text/plain')
const dir=process.env.PREVIEW_DIR
const required=n=>n*100+Math.ceil(n/12288)*402400+1720200
const errors=[]
let scans=0

async function fixture(browser,run){
  const server=spawn('python3',['-B','tests/backup_fixture.py'],{stdio:['pipe','pipe','inherit']})
  const done=once(server,'close')
  const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'})
  try{
    const port=await Promise.race([once(server.stdout,'data').then(([s])=>Number(s)),done.then(()=>0)])
    assert.ok(port>0&&port<65536)
    const base='http://127.0.0.1:'+port
    const p=await ctx.newPage()
    const posts=[],requests=[]
    await p.addInitScript({path:require.resolve('axe-core/axe.min.js')})
    p.on('pageerror',error=>errors.push(error.message))
    p.on('request',r=>{
      if(r.url().startsWith('blob:')||r.url().startsWith('data:'))return
      const u=new URL(r.url())
      if(u.origin!==base)errors.push('outside request')
      requests.push(u.pathname)
      if(r.method()==='POST')posts.push({path:u.pathname,body:JSON.parse(r.postData())})
    })
    p.setDefaultTimeout(25000)
    const wait=s=>p.waitForSelector(s),click=s=>p.click(s)
    const open=async lang=>{
      await p.goto(base+'/?lang='+lang+'&lite=1#drive')
      await wait('#backupOpen')
    }
    const get=async s=>{
      const [d]=await Promise.all([p.waitForEvent('download'),click(s)])
      return local(d.suggestedFilename(),fs.readFileSync(await d.path()))
    }
    const inspect=async tag=>{
      const report=await p.evaluate(async()=>{
        const el=document.querySelector('#modal')
        const result=await axe.run(el,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
        return {fits:el.scrollWidth<=el.clientWidth+1,issues:result.violations.map(x=>[x.id,x.nodes.map(n=>n.target)])}
      })
      assert.deepEqual(report,{fits:true,issues:[]},tag+' '+JSON.stringify(report))
      scans++
    }
    const shot=async name=>{
      if(dir)await p.screenshot({path:dir+'/'+name+'.png'})
    }
    return await run({p,ctx,open,wait,click,get,inspect,shot,posts,requests,base})
  }finally{
    await ctx.close()
    server.stdin.end()
    assert.equal((await done)[0],0)
  }
}
async function beforeReset({p,open,wait,click,get,inspect,shot,posts,requests}){
  await open('ko')
  await click('#upload')
  await click('#open')
  for(const file of [draft,photo]){
    if(file===photo)await click('#update')
    await p.setInputFiles('#picker',file)
    const needed=required(file.buffer.byteLength)
    assert.equal(await p.getAttribute('.file-cost','data-required'),String(needed))
    await click('.file-cost summary')
    await inspect('upload budget')
    await click('#save')
    await wait('.file-cost[data-paid]')
    const debit=Number(await p.getAttribute('.file-cost','data-paid'))
    assert.ok(debit>0&&debit<needed)
    await click('#openFile')
    await wait('#driveBackup')
  }
  assert.ok(!requests.includes('/backup.js')&&!requests.includes('/zip.js'))
  const original=posts.at(-1).body.id
  const count=posts.length
  await click('#driveBackup')
  await wait('#zipMake')
  assert.equal(await p.locator('.backup-rows li').count(),1)
  await p.check('#zipRange')
  await wait('.backup-rows li:nth-child(2)')
  await inspect('v1 and v2')
  await shot('backup-ko')
  await click('#zipMake')
  const archive=await get('#zipSave')
  assert.equal(await p.textContent('#zipStatus code'),sha(archive.buffer))
  if(dir)fs.writeFileSync(dir+'/drive-sample.zip',archive.buffer)
  assert.equal(posts.length,count)
  await p.keyboard.press('Escape')
  await click('[data-file="'+original+'"]')
  await click('#update')
  await p.setInputFiles('#picker',secret)
  await click('#encryptDoc')
  const key=await get('#saveRecovery')
  const sealedBudget=Number(await p.getAttribute('.file-cost','data-required'))
  await p.setInputFiles('#testRecovery',key)
  await click('#storeEncrypted')
  await click('#openFile')
  await wait('#decryptBox')
  const cipher=await get('#download')
  assert.equal(sealedBudget,required(cipher.buffer.byteLength))
  await click('#driveBackup')
  await click('#zipMake')
  const encrypted=await get('#zipSave')
  assert.ok(!encrypted.buffer.includes(draft.buffer)&&!encrypted.buffer.includes(photo.buffer))
  assert.ok(encrypted.buffer.includes(cipher.buffer))
  assert.ok(!encrypted.buffer.includes(secret.buffer)&&!encrypted.buffer.includes(Buffer.from(secret.name)))
  assert.ok(!encrypted.buffer.includes(Buffer.from(JSON.parse(key.buffer).k)))
  assert.equal(posts.length,count+1)
  assert.equal(posts.at(-1).body.data,cipher.buffer.toString('base64'))
  console.log('PASS two revisions and separately encrypted v3, no automatic history or key included')
  return {original,archive,encrypted,key,cipher}
}
async function afterReset(test,saved){
  const {p,ctx,open,wait,click,get,inspect,shot,posts,requests,base}=test
  const {original,archive,encrypted,key,cipher}=saved
  const read=async path=>(await p.request.get(base+'/api/'+path)).json()
  assert.equal(await read('manifest/'+original+'/0'),null)
  assert.equal((await read('state')).address,null)
  for(const lang of ['en','fr','es','de','ko']){
    await p.setViewportSize({width:lang==='ko'?390:320,height:844})
    await open(lang)
    await click('#backupOpen')
    await wait('#zipBrowse')
    await ctx.setOffline(true)
    const broken=Buffer.from(archive.buffer)
    broken[broken.indexOf(draft.buffer)]^=1
    await p.setInputFiles('#zipPicker',local('changed.zip',broken))
    await wait('#zipCheck .warning')
    assert.equal(await p.locator('#zipReview').count(),0)
    await p.setInputFiles('#zipPicker',archive)
    await wait('#zipReview')
    await inspect(lang+' selected version')
    if(lang==='ko')await shot('restore-ko')
    assert.equal(await p.inputValue('#zipVersion'),'2')
    assert.equal(sha((await get('#zipExtract')).buffer),sha(photo.buffer))
    await p.selectOption('#zipVersion','1')
    assert.equal(sha((await get('#zipExtract')).buffer),sha(draft.buffer))
    await click('#zipSelection summary')
    await inspect(lang+' details')
    await ctx.setOffline(false)
  }
  assert.equal(posts.length,0)
  assert.ok(!requests.some(s=>s.startsWith('/api/content/')))
  console.log('PASS original chain removed, five languages, offline ZIP checks and extraction, no writes')
  await click('#zipReview')
  await click('#open')
  await wait('#save:enabled')
  assert.deepEqual(posts.map(x=>x.path),['/api/start'])
  await click('#save')
  await click('#openFile')
  assert.equal(sha((await get('#download')).buffer),sha(draft.buffer))
  const fresh=(await read('mine/0')).files[0]
  assert.ok(fresh.id!==original&&fresh.revision===1&&fresh.digest===sha(draft.buffer))
  await click('#close')
  await click('#backupOpen')
  await p.setInputFiles('#zipPicker',encrypted)
  await click('#zipReview')
  await wait('#save:enabled')
  assert.equal(await p.locator('#encryptDoc').count(),0)
  assert.equal(posts.length,2)
  await click('#save')
  await click('#openFile')
  await click('#decryptBox summary')
  await p.setInputFiles('#unlockKey',key)
  assert.equal(sha((await get('#unlockSave')).buffer),sha(secret.buffer))
  assert.deepEqual(posts.map(x=>x.path),['/api/start','/api/files','/api/files'])
  for(const {body} of posts.slice(1))assert.ok(body.id===''&&body.expected===0)
  assert.equal(posts.at(-1).body.data,cipher.buffer.toString('base64'))
  const files=(await read('mine/0')).files
  assert.ok(files.length===2&&files.every(f=>f.revision===1&&f.id!==original))
  assert.equal((await read('manifest/'+fresh.id+'/1')).digest,sha(draft.buffer))
  assert.deepEqual(errors,[])
  console.log('PASS new dev wallet, both explicit copy approvals, unchanged ciphertext and successful recovery, '+scans+' accessibility checks')
}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
   const saved=await fixture(browser,beforeReset)
   await fixture(browser,test=>afterReset(test,saved))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
