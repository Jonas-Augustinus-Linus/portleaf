// Isolated Drive UI. Every request is fulfilled here from the checkout or a
// synthetic page. No browser profile, real wallet, ledger or network is used.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {chromium}=require('playwright')
const root=path.resolve(__dirname,'..')
const base='https://drive.invalid'
const owner='g1'+'q'.repeat(38)
const sha=raw=>createHash('sha256').update(raw).digest('hex')
const meta=(name,bytes,n,revision=1,mime='text/plain')=>({
  id:sha('file '+n).slice(0,32),name,owner,revision,mime,size:bytes.length,
  digest:sha(bytes),created:1700000000+n
})
const raw=Buffer.from('Draft revision 2')
const photoBytes=fs.readFileSync(path.join(root,'examples/Horizon.webp'))
const report=meta('Report 2.txt',raw,30,2)
const large=meta('Report 10.txt',Buffer.alloc(1024,48),22)
const photo=meta('Horizon.webp',photoBytes,28,1,'image/webp')
const note=meta('서울 Cafe\u0301 & Plan.txt',Buffer.alloc(280,42),26)
const locked=meta('Portleaf-AbC_1234XYabcdefghijkA.jwe',Buffer.alloc(360),25,3,'application/octet-stream')
const recent=[report,photo,note,locked,large]
const mine=[photo,note,locked,large,...Array.from({length:15},(_,i)=>meta('Memo '+i+'.txt',Buffer.alloc(90,65),20-i)),report]
const older=[meta('Archive 2.txt',Buffer.alloc(150,66),2),meta('Archive 1.txt',Buffer.alloc(200,67),1)]
// A different filename may contain the full ID being looked up.
note.name+=' '+older[0].id+'.txt'
const state=()=>({chain:'dev',realm:'gno.land/r/demo/portleaf',address:owner,activity:[],height:33,files:recent,limit:262144})
const assets=new Map(fs.readdirSync(path.join(root,'web')).filter(n=>/\.(?:js|css|json|woff2)$/.test(n))
  .map(n=>['/'+n,path.join(root,'web',n)]))
assets.set('/dashboard.css',path.join(root,'dashboard/dashboard.css'))
assets.set('/lab',path.join(root,'web/index.html'))
const shell=lang=>`<!doctype html><html lang="${lang}" data-site="hub" data-saver="on">
  <meta charset="utf-8"><title>Drive</title><meta name="viewport" content="width=device-width">
  <link rel="icon" href="data:,"><link rel="stylesheet" href="/base.css">
  <link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/dashboard.css">
  <body class="hub"><main class="wrap"><div id="error"></div><div id="workspace"></div></main>
  <dialog id="modal" aria-labelledby="title"><div id="inside"></div></dialog><div id="snack" hidden></div>
  <script type="module">import {mountDrive} from '/app.js'
    // Mirror the shell's document handoff and fresh workspace on navigation.
    function review({file,revision,digest}){
      window.reviews=(window.reviews||0)+1
      window.selection={file,revision,digest}
      const url=new URL(location.href)
      for(const key of ['file','v'])url.searchParams.delete(key)
      history.replaceState(null,'',url)
      location.hash='native'
    }
    const mount=first=>mountDrive(document.getElementById('workspace'),'files',document.documentElement.lang,null,first,review)
    window.addEventListener('hashchange',()=>{
      const old=document.getElementById('workspace'),target=old.cloneNode(false)
      old.replaceWith(target)
      window.scrollTo(0,0)
      if(location.hash==='#drive')mount(false)
      else target.textContent=location.hash
    })
    await mount(true)
  </script></body></html>`

async function recovery(page){
  const {seal}=await import('../web/lock.js')
  const {planBackup,makeBackup}=await import('../web/backup.js')
  const original=new File([raw],'Original.txt')
  const {encrypted,recovery:key}=await seal(original)
  const cipher=Buffer.from(await encrypted.arrayBuffer())
  const first=meta('Old.txt',Buffer.from('old'),1)
  const last={...meta(encrypted.name,cipher,2,2,encrypted.type),id:first.id}
  const plan=await planBackup(last,1,()=>first)
  const {file}=await makeBackup(plan,v=>v.revision===1?new Blob(['old']):encrypted)
  const input=async f=>({name:f.name,mimeType:f.type,buffer:Buffer.from(await f.arrayBuffer())})
  async function download(selector){
    const [saved]=await Promise.all([page.waitForEvent('download'),page.click(selector)])
    return fs.readFileSync(await saved.path())
  }
  await page.click('#backupOpen')
  await page.waitForSelector('#zipBrowse')
  await page.context().setOffline(true)
  try{
    await page.setInputFiles('#zipPicker',await input(file))
    await page.click('#decryptBox summary')
    await page.setInputFiles('#unlockKey',await input(new File(['{}'],'wrong.jwk')))
    await page.waitForSelector('#unlockResult .warning')
    assert.equal(await page.locator('#unlockSave').count(),0)
    await page.setInputFiles('#unlockKey',await input(key))
    await page.waitForSelector('#unlockSave')
    assert.deepEqual(await download('#unlockSave'),raw)
    assert.deepEqual(await download('#zipExtract'),cipher)
    await scan(page,'#modal')
    await page.click('#unlockClear')
    assert.equal(await page.inputValue('#unlockKey'),'')
    assert.equal(await page.locator('#unlockSave').count(),0)
    await page.selectOption('#zipVersion','1')
    assert.equal(await page.locator('#decryptBox').count(),0)
    assert.deepEqual(await download('#zipExtract'),Buffer.from('old'))
    await page.selectOption('#zipVersion','2')
    assert.equal(await page.locator('#unlockSave').count(),0)
    await page.keyboard.press('Escape')
  }finally{await page.context().setOffline(false)}
}

async function scan(page,selector){
  const result=await page.locator(selector).evaluate(async el=>{
    const checks=await axe.run(el,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
    return {fits:el.scrollWidth<=el.clientWidth+1,issues:checks.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])}
  })
  assert.deepEqual(result,{fits:true,issues:[]},selector+' '+JSON.stringify(result))
}

// Synthetic POST replies only. Verify the upload UI never repeats a write
// when a different screen replaces the initiating Drive.
async function uploadChecks(page){
  const pick=n=>page.setInputFiles('#picker',{name:'Sample.txt',mimeType:'text/plain',buffer:Buffer.alloc(n,65)})
  await page.click('#upload')
  for(const n of [195584,195585,262144,262145]){
    await pick(n)
    assert((await page.innerText('#reviewFile')).includes(n.toLocaleString('en')+' B'))
    assert.equal(await page.isVisible('#encryptDoc'),n<=195584)
    assert.equal(await page.isEnabled('#save'),n<=262144)
  }
  await page.click('#cancel')
  const posts=[]
  let gate,release,fail=false
  await page.route(base+'/api/files',async route=>{
    const body=route.request().postDataJSON()
    posts.push(body)
    if(gate)await gate
    if(fail)return route.fulfill({status:503,json:{error:'node'}})
    const event={kind:'file',id:body.id||'1'.repeat(32),name:body.name,revision:body.expected+1,
      time:1700000030,receipts:[{action:'Publish',height:33,hash:'fixture'}]}
    return route.fulfill({json:{state:{...state(),activity:[event]}}})
  })
  await page.click('[data-filter=mine]')
  await page.click('#nextPage')
  await page.click('[data-file="'+older[0].id+'"]')
  await page.click('#update')
  await pick(24)
  await page.click('#save')
  await page.click('#done')
  await page.waitForSelector('#prevPage')
  assert.equal(posts[0].expected,1)
  assert.match(await page.innerText('#driveCount'),/^Page 2/)
  await page.click('#upload')
  await pick(24)
  await page.click('#save')
  await page.click('#done')
  await page.waitForSelector('#nextPage')
  assert.equal(posts[1].expected,0)
  assert.match(await page.innerText('#driveCount'),/^Page 1/)
  for(fail of [false,true]){
    gate=new Promise(resolve=>{release=resolve})
    await page.click('#upload')
    await pick(24)
    const attempted=page.waitForRequest(base+'/api/files')
    await page.click('#save')
    await attempted
    await page.evaluate(async()=>{
      document.getElementById('modal').close()
      const prior=document.getElementById('workspace')
      const target=prior.cloneNode(false)
      prior.replaceWith(target)
      const drive=await import('/app.js')
      window.nextDrive=drive.mountDrive(target,'files','en')
    })
    // The same language is already loaded. Mount is now waiting on the write.
    release()
    await page.evaluate(()=>window.nextDrive)
    await page.waitForSelector('#driveSearch')
    assert(!await page.isVisible('#modal'))
    assert.equal(await page.innerText('#error'),'')
  }
  assert.equal(posts.length,4)
}

async function testDrive(browser){
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1260,height:900}})
  const errors=[],calls=[]
  page.setDefaultTimeout(10000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  let hold,resume,wrongOwner=false,pageTwo=older,labels=0
  const content='/api/content/'+report.id+'/2'
  const archived='/api/manifest/'+older[0].id+'/0',download='/api/content/'+older[0].id+'/1'
  const missing='0'.repeat(32)
  const firstBytes=Buffer.from('First report revision')
  const priorVersion={...meta('Old report.txt',firstBytes,3),id:report.id}
  const oldLink=base+'/ko?file='+report.id+'&v=1'
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname
    if(req.method()==='GET'&&req.url()===oldLink)return route.fulfill({contentType:'text/html',body:shell('ko')})
    if(req.method()==='GET'&&url.origin===base&&!url.search){
      if(/^\/(en|ko|fr|de|es)$/.test(p))return route.fulfill({contentType:'text/html',body:shell(p.slice(1))})
      if(p.endsWith('.json'))labels++
      if(assets.has(p))return route.fulfill({path:assets.get(p)})
      calls.push(p)
      if(p==='/api/state')return route.fulfill({json:state()})
      if(p==='/api/manifest/'+report.id+'/0')return route.fulfill({json:report})
      if(p==='/api/manifest/'+report.id+'/1')return route.fulfill({json:priorVersion})
      if(p==='/api/content/'+report.id+'/1')return route.fulfill({body:firstBytes})
      if(p==='/api/mine/0'){
        if(hold)await hold
        const files=wrongOwner?[{...report,owner:'g1'+'w'.repeat(38)}]:mine
        return route.fulfill({json:{files,more:true}})
      }
      if(p==='/api/mine/1')return route.fulfill({json:{files:pageTwo,more:false}})
      if(p===content)return route.fulfill({body:raw})
      if(p===archived)return route.fulfill({json:older[0]})
      if(p===download)return route.fulfill({body:Buffer.alloc(150,66)})
      if(p==='/api/manifest/'+missing+'/0')return route.fulfill({contentType:'application/json',body:'null'})
      if(p==='/api/content/'+photo.id+'/1')return route.fulfill({body:photoBytes})
    }
    errors.push(req.method()+' '+req.url())
    return route.abort()
  })
  const search=page.locator('#driveSearch'),sort=page.locator('#driveSort'),clear=page.locator('#driveReset')
  const rows=async expected=>assert.deepEqual(await page.locator('#items [data-file]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.file)),expected.map(f=>f.id))
  const focus=async id=>assert.equal(await page.evaluate(()=>document.activeElement.id),id)
  const open=async lang=>{await page.goto(base+'/'+lang+'#drive');await page.waitForSelector('#driveSearch')}
  await open('en')
  await rows(recent)
  assert.equal(await page.getAttribute('#driveCount','role'),'status')
  for(const [value,matches] of [[' CAFÉ ',[note]],['서울'.normalize('NFD'),[note]],['.*',[]],['Encrypted file',[locked]],
    ['abc_1234',[locked]],[report.digest.toUpperCase(),[report]],[photo.id,[photo]],[owner,recent],['  ',recent]]){
    await search.fill(value)
    await rows(matches)
  }
  await search.evaluate(input=>{
    input.value='서울'
    input.dispatchEvent(new InputEvent('input',{isComposing:true}))
  })
  await rows(recent)
  await search.dispatchEvent('compositionend')
  await rows([note])
  await search.fill('')
  await search.pressSequentially('REPORT')
  await rows([report,large])
  await focus('driveSearch')
  assert.equal((await page.innerText('#driveCount')).replace(/\s+/g,' '),'On this page · 2 of 5 · 1 KiB')
  await sort.selectOption('size')
  await rows([large,report])
  await page.click('#list')
  await rows([large,report])
  await focus('list')
  assert.deepEqual(calls,['/api/state'])
  await page.locator('#items [data-file]:visible').nth(1).press('Enter')
  await page.waitForSelector('#verified .success')
  assert.equal(await page.innerText('#title'),report.name)
  assert.equal(await page.innerText('#visual pre'),raw.toString())
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.file),report.id)
  await page.click('[data-filter=image]')
  await rows([])
  assert(await page.isVisible('#items .empty'))
  await clear.click()
  await focus('driveSearch')
  assert.equal(await sort.inputValue(),'size')
  await rows([photo])

  hold=new Promise(resolve=>{resume=resolve})
  await page.click('[data-filter=mine]')
  await search.fill('report')
  await sort.selectOption('updated')
  resume()
  await page.waitForSelector('#nextPage')
  await rows([report,large])
  assert.equal(await page.locator('.drive-date:visible').count(),2)
  await sort.selectOption('default')
  await rows([large,report])
  await sort.selectOption('name')
  await rows([report,large])
  await search.fill('archive')
  await rows([])
  assert.deepEqual(calls,['/api/state',content,'/api/mine/0'])
  await page.click('#nextPage')
  await page.waitForSelector('#prevPage')
  assert.match(await page.innerText('#driveCount'),/^Page 2 · 2 of 2/)
  await rows([older[1],older[0]])
  assert.equal(await search.inputValue(),'archive')
  await clear.click()
  await rows([older[1],older[0]])
  await sort.selectOption('default')
  await rows(older)
  assert.deepEqual(calls,['/api/state',content,'/api/mine/0','/api/mine/1'])
  wrongOwner=true
  await page.click('#prevPage')
  await page.getByText(/Wallet disconnected/).waitFor()
  await rows([])
  assert.equal(await page.locator('#nextPage').count(),0)
  wrongOwner=false

  await page.setViewportSize({width:320,height:780})
  for(const lang of ['ko','fr','de','es','en']){
    await open(lang)
    if(lang==='fr')assert.match(await page.innerText('#driveCount'),/Kio$/)
    await search.fill('서울')
    await rows([note])
    await scan(page,'#library')
    assert.equal(await page.getByRole('searchbox',{name:/\S/}).count(),1)
    assert.equal(await page.getByRole('combobox',{name:/\S/}).count(),1)
    assert(!/undefined/.test(await page.innerText('#library')))
    await clear.click()
    await rows(recent)
    await page.click('#list')
    await scan(page,'#library')
    await page.click('#grid')
    await recovery(page)
  }
  assert.deepEqual(calls.slice(5),Array(5).fill('/api/state'))

  await search.fill(report.id)
  await rows([report])
  assert(!await page.isVisible('#driveLookup'))
  await search.fill(missing.slice(1))
  assert(!await page.isVisible('#driveLookup'))
  await search.fill(older[0].id.toUpperCase())
  await rows([note])
  await search.press('Enter')
  assert(await page.isVisible('#driveLookup'))
  assert.equal(calls.length,10)
  await page.click('#driveLookup')
  await page.waitForSelector('#verified .success')
  assert.equal(await page.innerText('#title'),older[0].name)
  assert.deepEqual(calls.slice(10),[archived,download])
  await page.keyboard.press('Escape')
  await search.fill(missing)
  await page.click('#driveLookup')
  await page.waitForSelector('#modal .warning')
  assert.equal(await page.locator('#download').count(),0)
  await page.keyboard.press('Escape')
  await clear.click()
  hold=new Promise(resolve=>{resume=resolve})
  const mineResponse=page.waitForResponse(base+'/api/mine/0')
  await page.click('[data-filter=mine]')
  await page.click('[data-filter=all]')
  resume()
  await (await mineResponse).finished()
  await rows(recent)
  await search.fill('Report')
  await sort.selectOption('size')
  const prior=await search.elementHandle()
  const delayed=new Promise(resolve=>{resume=resolve})
  await page.route(base+'/api/state',async route=>{
    await delayed
    await route.fulfill({json:state()})
  },{times:1})
  await page.click('#labRefresh')
  await search.fill('Repo')
  await search.evaluate(input=>input.setSelectionRange(1,3))
  resume()
  await prior.waitForElementState('hidden')
  await focus('driveSearch')
  assert.deepEqual(await search.evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,3])
  await rows([large,report])
  await clear.click()
  await uploadChecks(page)

  // A filtered second page should survive a round trip, even if a new
  // publication changes the selected file's position while reviewing.
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:320,height:540})
  await page.reload()
  await page.waitForSelector('#driveSearch')
  const review=async expected=>{
    await page.waitForSelector('#attachRequest')
    assert.match(await page.innerText('#attachRequest'),new RegExp('v'+expected.revision))
    await page.click('#attachRequest')
    await page.waitForFunction(()=>document.querySelector('#workspace').textContent==='#native')
    const handoff=await page.evaluate(async()=>{
      const {file,revision,digest}=window.selection
      return {name:file.name,revision,digest,bytes:[...new Uint8Array(await file.arrayBuffer())]}
    })
    assert.equal(handoff.name,expected.name)
    assert.equal(handoff.revision,expected.revision)
    assert.equal(handoff.digest,expected.digest)
    assert.equal(sha(Buffer.from(handoff.bytes)),expected.digest)
    assert.deepEqual(await page.evaluate(()=>[location.search,history.state,localStorage.length,sessionStorage.length]),['',null,0,0])
  }
  const back=async selector=>{
    const from=calls.length,loaded=labels
    await page.goBack()
    await page.waitForSelector(selector)
    assert.equal(new URL(page.url()).hash,'#drive')
    assert.equal(labels,loaded)
    assert(!await page.isVisible('#modal'))
    return calls.slice(from)
  }
  pageTwo=[...older,...Array.from({length:8},(_,i)=>meta('Archive '+(i+3)+'.txt',raw,i+100))]
  await page.click('[data-filter=mine]')
  await page.click('#nextPage')
  await page.waitForSelector('#prevPage')
  await search.fill('archive')
  await sort.selectOption('name')
  await page.click('#list')
  const selected=page.locator('[data-file="'+older[0].id+'"]')
  await selected.evaluate(el=>el.scrollIntoView({block:'center'}))
  await selected.press('Enter')
  const position=()=>selected.evaluate(el=>el.getBoundingClientRect().top)
  const origin=await position()
  await review(older[0])
  pageTwo.unshift(meta('Archive 0.txt',raw,120))
  assert.deepEqual(await back('#prevPage'),['/api/state','/api/mine/1'])
  assert.equal(await search.inputValue(),'archive')
  assert.equal(await sort.inputValue(),'name')
  assert.equal(await page.getAttribute('#list','aria-pressed'),'true')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.file),older[0].id)
  assert.ok(Math.abs(await position()-origin)<=1)
  assert.equal(await page.locator('#driveReopen').count(),0)

  // No scan when the source has moved to another page. The explicit link
  // still opens the pinned version, and does not issue another handoff.
  await page.keyboard.press('Enter')
  await review(older[0])
  pageTwo=[]
  assert.deepEqual(await back('#driveReopen'),['/api/state','/api/mine/1'])
  await focus('driveReopen')
  assert(await page.isVisible('#prevPage'))
  await page.keyboard.press('Enter')
  await page.waitForSelector('#attachRequest')
  assert.equal(await page.innerText('#title'),older[0].name)
  assert.equal(await page.evaluate(()=>window.reviews),2)
  await review(older[0])
  await page.route(base+'/api/state',r=>r.fulfill({json:{...state(),address:'g1'+'w'.repeat(38)}}),{times:1})
  await back('#driveSearch')
  assert.equal(await search.inputValue(),'')
  assert.equal(await sort.inputValue(),'default')
  assert.equal(await page.getAttribute('[data-filter=all]','aria-pressed'),'true')
  assert.equal(await page.locator('#driveReopen').count(),0)
  await rows(recent)

  // A hashless link must return to Drive, not Home. Newer cards keep
  // their real revision. Only the explicit action reopens the original.
  await page.goto(oldLink)
  await page.waitForSelector('#verified .success')
  await review(priorVersion)
  assert.deepEqual(await back('#driveReopen'),['/api/state'])
  assert.match(await page.innerText('#driveReopen'),/v1.*Old report/)
  assert.equal(await page.innerText('[data-file="'+report.id+'"] .stamp'),'v2')
  await focus('driveReopen')
  await scan(page,'#library')
  await sort.selectOption('name')
  await search.fill('horizon')
  assert(!await page.isVisible('#driveReopen'))
  await clear.click()
  assert.equal(await page.getAttribute('.drive-source [data-file]','data-file'),report.id)
  await page.click('#driveReopen')
  await page.waitForSelector('#attachRequest')
  assert.equal(await page.inputValue('#revision'),'1')
  assert.equal(await page.innerText('#visual pre'),firstBytes.toString())
  await page.keyboard.press('Escape')
  await page.route(base+'/api/manifest/'+report.id+'/1',r=>r.fulfill({json:{...priorVersion,digest:report.digest}}),{times:1})
  await page.click('#driveReopen')
  await page.waitForSelector('#modal .warning')
  assert.equal(await page.locator('#attachRequest').count(),0)
  await page.keyboard.press('Escape')
  await page.goForward()
  await page.waitForFunction(()=>document.querySelector('#workspace').textContent==='#native')
  assert.deepEqual(await back('#driveSearch'),['/api/state'])
  assert.equal(await page.locator('#driveReopen').count(),0)
  assert.equal(await page.evaluate(()=>window.reviews),1)

  // A returning page may arrive late. User input takes precedence over
  // saved focus, and navigating elsewhere drops the one-use return point.
  await page.click('[data-filter=mine]')
  await page.waitForSelector('#nextPage')
  await search.fill('report')
  await page.click('[data-file="'+report.id+'"]')
  await page.focus('#revision')
  await page.selectOption('#revision','1')
  await page.waitForSelector('#attachRequest')
  await focus('revision')
  await review(priorVersion)
  hold=new Promise(resolve=>{resume=resolve})
  await back('#driveSearch')
  await search.fill('Report 2')
  resume()
  await page.waitForSelector('#nextPage')
  await focus('driveSearch')
  assert.equal(await search.inputValue(),'Report 2')
  assert.equal(await page.locator('#driveReopen').count(),0)
  await page.click('[data-file="'+report.id+'"]')
  await review(report)
  await page.evaluate(()=>{location.hash='about'})
  await page.waitForFunction(()=>document.querySelector('#workspace').textContent==='#about')
  await page.evaluate(()=>{location.hash='drive'})
  await page.waitForSelector('#driveSearch')
  assert.equal(await search.inputValue(),'')
  assert.equal(await page.getAttribute('[data-filter=all]','aria-pressed'),'true')
  await page.goto(oldLink+'#drive')
  await page.waitForSelector('#verified .success')
  assert.equal(await page.inputValue('#revision'),'1')
  assert.equal(await page.innerText('#visual pre'),firstBytes.toString())
  await page.goto(base+'/lab#files')
  await page.waitForSelector('#items img')
  await search.fill('Report')
  await rows([report,large])
  await clear.click()
  await rows(recent)
  assert.equal(calls.at(-1),'/api/content/'+photo.id+'/1')
  assert.deepEqual(errors,[])
  console.log('PASS Drive search, sorting, page scope, low data, five languages, ZIP recovery, upload lifecycle, payment return, version links and standalone previews')
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{await testDrive(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
