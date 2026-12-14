// Local files only. The reader must also work on a new device with the network disabled.
const {chromium}=require('playwright')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const fs=require('node:fs')

const sha=data=>createHash('sha256').update(data).digest('hex')
const bytes=async file=>Buffer.from(await file.arrayBuffer())
const local=(name,buffer)=>({name,buffer,mimeType:'application/octet-stream'})
async function example(){
  const {planBackup,makeBackup}=await import('../web/backup.js')
  const {seal}=await import('../web/lock.js')
  const source=new File(['Sample · version two'],'private-copy.txt')
  const {encrypted,recovery}=await seal(source)
  const plain=new File(['Earlier version'],'A'.repeat(105)+' 궤도.txt',{type:'text/plain'})
  const meta=async (file,revision)=>({
    id:'ab'.repeat(16),owner:'g1'+'q'.repeat(38),revision,created:1700000000+revision,
    name:file.name,size:file.size,digest:sha(await bytes(file)),mime:file.type
  })
  const plan=await planBackup(await meta(encrypted,2),1,()=>meta(plain,1))
  const {file,sha256}=await makeBackup(plan,v=>v.revision===1?plain:encrypted)
  return {zip:local(file.name,await bytes(file)),key:local(recovery.name,await bytes(recovery)),
    cipher:await bytes(encrypted),sha256,plain:await bytes(plain),source:await bytes(source)}
}

;(async()=>{
  const data=await example()
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const page=await browser.newPage({viewport:{width:320,height:830},offline:true})
    await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
    page.setDefaultTimeout(6000)
    const issues=[]
    page.on('request',req=>{if(!req.url().startsWith('file:'))issues.push('outside request')})
    page.on('pageerror',err=>issues.push(err.message))
    page.on('console',msg=>{if(msg.type()==='error')issues.push('console error')})
    const get=async id=>{
      const [file]=await Promise.all([page.waitForEvent('download'),page.click(id)])
      return fs.readFileSync(await file.path())
    }
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.goto(pathToFileURL('offline/Portleaf-drive.html').href)
    await page.setInputFiles('#source',data.zip)
    await page.waitForSelector('#checked[data-state="match"]')
    assert.equal(await page.textContent('#zipHash'),data.sha256)
    assert.equal(await page.inputValue('#revision'),'2')
    assert.deepEqual(await get('#extract'),data.cipher)
    await page.click('#decryptBox summary')
    await page.setInputFiles('#unlockKey',local('wrong.jwk',Buffer.from('{}')))
    await page.waitForSelector('#unlockResult .warning')
    await page.setInputFiles('#unlockKey',data.key)
    assert.deepEqual(await get('#unlockSave'),data.source)
    await page.fill('#reference','0'.repeat(64))
    await page.waitForSelector('#compared[data-state="mismatch"]')
    assert.equal(await page.locator('#unlockSave').count(),0)
    assert.ok(await page.isHidden('#extract'))
    await page.fill('#reference',data.sha256.toUpperCase())
    await page.waitForSelector('#compared[data-state="match"]')
    assert.ok(await page.isVisible('#extract'))
    await page.click('#identity summary')
    const titles=new Set()
    for(const lang of ['en','de','es','fr','ko']){
      await page.selectOption('#language',lang)
      assert.equal(await page.getAttribute('html','lang'),lang)
      titles.add(await page.title())
      assert.ok(!(await page.innerText('main')).includes('undefined'))
      await fits()
      assert.ok(await page.locator('#reference').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
      assert.match(await page.locator('#revision option').first().textContent(),/ UTC$/)
      await page.selectOption('#revision','1')
      await fits()
      assert.deepEqual(await get('#extract'),data.plain)
      assert.equal(await page.locator('#unlockKey').count(),0)
      await page.selectOption('#revision','2')
      await page.click('#decryptBox summary')
      const failures=await page.evaluate(async()=>{
        const report=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
        return report.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])
      })
      assert.deepEqual(failures,[])
    }
    assert.equal(titles.size,5)
    await page.click('#clear')
    assert.equal(await page.inputValue('#reference'),'')
    assert.equal(await page.textContent('#zipHash'),'')
    assert.equal(await page.locator('#decryptBox *').count(),0)
    assert.equal(await page.evaluate(()=>document.activeElement.id),'browse')
    const damaged=Buffer.from(data.zip.buffer)
    damaged[damaged.indexOf(data.plain)]^=1
    await page.setInputFiles('#source',local('changed.zip',damaged))
    await page.waitForSelector('#checked[data-state="mismatch"]')
    assert.ok(await page.isHidden('#versions'))
    assert.deepEqual(issues,[])
    console.log('PASS offline Drive reader, version extraction, separate hash, JWE recovery and clear, damaged ZIP, 5 languages at 320px')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
