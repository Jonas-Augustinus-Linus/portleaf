// Fully intercepted public preview. No server, clipboard, wallet or ledger required.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {chromium}=require('playwright')
const origin='https://forum.invalid'
const root=resolve(__dirname,'..')
const sha=s=>createHash('sha256').update(s).digest('hex')
const owner='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const latest='g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'
const muted='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const state={chain:'dev',realm:'gno.land/r/demo/portleaf/journal',actor:0,
  active:false,users:[],limit:32768,last:81,height:93}
const entry=(id,topic,title,author=owner)=>{
  const bytes=Buffer.from('Apricot '+id)
  return {entry:{id,topic,title,owner:author,kind:'post',board:'help',height:id,time:1716720000+id,
    size:bytes.length,digest:sha(bytes)},content:bytes.toString('base64')}
}
const title='Café · 서울'
const posts=[42,45,51,59,62,66,72,75,81].map(id=>entry(id,42,title,id===81?latest:owner))
const topics=[{first:posts[0].entry,latest:posts.at(-1).entry,count:9}]
for(const [index,name] of ['Große Grüße','Niño','HiddenToken','Gno','One','Two','Three','Archive only'].entries()){
  const first=entry(41-index,41-index,name,index===2?muted:owner).entry
  topics.push({first,latest:first,count:1})
}
const pins=topics.slice(0,3).map(({first:f,count})=>({
  board:f.board,id:f.id,seen:count===1?1:8,
  tag:sha(JSON.stringify([f.id,f.owner,f.board,f.title,f.digest,f.time,f.height]))
}))
pins[2].tag='0'.repeat(64) // A replaced topic must remain removable but unsearchable.

async function inspectProof(page,id){
  const proof=page.locator('#proofPost-'+id)
  if(id!==81)await page.waitForSelector('#post-'+id+' [data-tip]')
  await proof.evaluate(a=>a.scrollIntoView({block:'center'}))
  const top=await proof.evaluate(a=>a.getBoundingClientRect().top)
  await proof.press('Enter')
  await page.waitForSelector('#bookReceipt')
  assert.equal(new URL(page.url()).hash,'#record/'+id)
  assert.equal(await page.innerText('#bookReceipt .entryText'),'Apricot '+id)
  assert.equal(await page.getAttribute('#bookReceipt a[href^="#forum/"]','href'),'#forum/topic/42/post/'+id)
  return top
}

async function checkProofBack(page,id,top){
  await page.goBack()
  await page.waitForSelector('#proofPost-'+id+':focus')
  if(id!==81)await page.waitForSelector('#post-'+id+' [data-tip]')
  const y=await page.evaluate(()=>document.activeElement.getBoundingClientRect().top)
  assert(Math.abs(y-top)<3,'Return to the same link position: '+top+' → '+y)
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(()=>document.activeElement.id),'copyPost-'+id)
}

async function checkSlowPoll(page){
  // Hold the first head read across two ticks, then check recovery after a failure.
  let release,cycle=0
  const gate=new Promise(resolve=>{release=resolve})
  await page.route(origin+'/journal/head',async route=>{
    await gate
    if(++cycle===2)return route.fulfill({status:503,json:{error:'unavailable'}})
    return route.fulfill({json:{last:state.last,height:101+cycle}})
  })
  const tick=offset=>page.evaluate(ms=>{
    const now=Date.now,read=window.fetch
    let sent=0
    Date.now=()=>now()+ms
    window.fetch=(path,options)=>{
      if(path==='/journal/head')sent++
      return read.call(window,path,options)
    }
    try{window.dispatchEvent(new Event('forum-tick'))}
    finally{Date.now=now;window.fetch=read}
    return sent
  },offset)
  assert.equal(await tick(10500),1)
  assert.equal(await tick(21000),0)
  release()
  await page.waitForSelector('#forumLive:has-text("#102")')
  assert.equal(await tick(31500),1)
  await page.waitForFunction(()=>!document.querySelector('#forumLive').textContent.includes('#102'))
  assert.equal(await tick(42000),1)
  await page.waitForSelector('#forumLive:has-text("#104")')
}

async function run(browser,lang){
  const context=await browser.newContext({locale:lang,serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:320,height:820}})
  const page=await context.newPage(),issues=[],calls=[]
  let down=false,focusDuringRead=false
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>issues.push(e.message))
  // Avoid counting the independent head poll as a filter request.
  await page.clock.setFixedTime(new Date('2026-01-01T00:00:00Z'))
  await page.addInitScript(({muted,pins})=>{
    localStorage.setItem('leaf.muted',JSON.stringify([muted]))
    localStorage.setItem('leaf.following.v1',JSON.stringify(pins))
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}})
  },{muted,pins})
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    calls.push(path)
    if(req.method()==='GET'&&url.origin===origin&&(!url.search||path==='/')){
      if(path==='/'){
        const dictionary=readFileSync(resolve(root,'dashboard',lang+'.json'),'utf8')
        const body=readFileSync(resolve(root,'dashboard/index.html'),'utf8')
          .replaceAll('__LANG__',lang).replace('__BROWSER__',lang).replace('__MODE__','preview')
          .replace('__DICTIONARY__',()=>dictionary.replaceAll('<','\\u003c'))
        return route.fulfill({contentType:'text/html; charset=utf-8',body})
      }
      if(path==='/base.css')return route.fulfill({path:resolve(root,'web/base.css')})
      if(/^\/(?:dashboard|screens|chain-data|connect|wallet|widgets|forum|forum-list|journal)\.(js|css)$|^\/(?:book|hub)-[a-z]{2}\.json$/.test(path))
        return route.fulfill({path:resolve(root,'dashboard',path.slice(1).replace(/^hub-/,''))})
      if(path==='/journal/state/0')return route.fulfill({json:state})
      if(path==='/journal/boards')return route.fulfill({json:{boards:[{board:'help',posts:17,topics:9}]}})
      if(path.startsWith('/journal/topics/help/')){
        if(down)return route.fulfill({status:503,json:{error:'missing'}})
        const start=Number(path.split('/').at(-1))
        const index=start?topics.findIndex(t=>t.first.id===start):0
        if(index<0)return route.fulfill({status:404,json:{error:'missing'}})
        return route.fulfill({json:{topics:topics.slice(index,index+8),next:topics[index+8]?.first.id||0,total:topics.length}})
      }
      if(path.startsWith('/journal/entry/')){
        const post=posts.find(p=>p.entry.id===Number(path.split('/').at(-1)))
        if(!post)return route.fulfill({status:404,json:{error:'missing'}})
        return route.fulfill({json:{...post,entry:{...post.entry,mime:'text/plain'},
          format:'portleaf.journal.v1',network:'dev',realm:state.realm,transaction:sha('tx'+post.entry.id)}})
      }
      if(/^\/journal\/thread\/42\/[01]$/.test(path)){
        const index=Number(path.at(-1))
        if(focusDuringRead&&index){
          focusDuringRead=false
          await page.focus('#tools')
        }
        return route.fulfill({json:{page:index,more:!index,count:posts.length,rows:posts.slice(8*index,8*index+8)}})
      }
      if(path.startsWith('/journal/rewards/posts/')){
        // Page one wraps late controls on phones. Page two has no rewards.
        const ids=path.split('/').at(-1).split(',')
        if(!ids.includes('75'))return route.fulfill({status:404,json:{error:'rewards_off'}})
        return route.fulfill({json:{thanks:1000,posts:Object.fromEntries(ids.map(id=>[id,{count:3,mine:false}]))}})
      }
    }
    issues.push(req.method()+' '+url.href)
    return route.abort()
  })
  const start=origin+'/?lang='+lang+'&lite=1#forum/help'
  await page.goto(start)
  const input=page.locator('#subjectFilter'),status=page.locator('#filterStatus')
  const reset=page.locator('#filterReset'),flag=page.locator('#filterReply')
  const visible=page.locator('[data-topic]:visible .board')
  const storage=()=>page.evaluate(()=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage)])
  const check=async(n,total=8)=>{
    assert.equal(await visible.count(),n)
    assert.deepEqual((await status.innerText()).match(/\d+/g).map(Number).sort((a,b)=>a-b),[n,total])
    assert.equal(await page.isVisible('#filterNone'),!n)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  }
  await input.waitFor()
  assert.equal(await status.getAttribute('role'),'status')
  assert.equal(await status.getAttribute('aria-atomic'),'true')
  assert.equal(await input.getAttribute('autocomplete'),'off')
  await check(8)
  const before=await storage(),initial=calls.slice()
  await input.evaluate(field=>{
    field.value='서울'
    field.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}))
  })
  await check(8)
  await input.dispatchEvent('compositionend')
  await check(1)
  for(const query of ['Apricot','HiddenToken','Archive',await page.locator('.board time').first().innerText()]){
    await input.fill(query)
    await check(0)
    assert(await page.isVisible('.pager a[href="#forum/help/34"]'))
  }
  await reset.click()
  assert(await input.evaluate(e=>document.activeElement===e))
  assert(await reset.isDisabled())
  await check(8)
  await flag.check()
  await check(7)
  await input.fill('cafe')
  await check(0)
  await reset.click()
  for(const query of ['GROSSE grusse','nino','서울'.normalize('NFD'),'cafe '+owner,latest,latest.slice(0,7)+'…'+latest.slice(-5)]){
    await input.fill(query)
    await check(1)
  }
  assert.equal(page.url(),start)
  assert.deepEqual(await storage(),before)
  assert.deepEqual(calls,initial)
  await visible.press('Enter')
  await page.waitForSelector('#post-45')
  assert.equal(await page.innerText('#forumTitle'),title)
  const copy=async(id,ordinal)=>{
    const button=page.locator('#copyPost-'+id)
    assert((await button.innerText()).includes('#'+ordinal))
    const url=page.url(),expected=origin+'/?lang='+lang+'#forum/topic/42/post/'+id
    await button.click()
    assert.equal(await page.evaluate(()=>window.copied),expected)
    assert.equal(page.url(),url)
    assert.deepEqual(await storage(),before)
  }
  await copy(45,2)
  await page.goBack()
  assert.equal(await input.inputValue(),latest.slice(0,7)+'…'+latest.slice(-5))
  await check(1)
  // A plain thread URL has no post target to help the browser find its place.
  await visible.press('Enter')
  await page.waitForSelector('#post-75')
  await page.setViewportSize({width:320,height:440})
  const requests=calls.length
  const savedTop=await inspectProof(page,75)
  const entries=()=>calls.slice(requests).filter(p=>p.startsWith('/journal/entry/'))
  assert.deepEqual(entries(),['/journal/entry/75'])
  if(lang==='fr'){
    await page.selectOption('#lang','de')
    await page.waitForSelector('html[lang="de"] #bookReceipt')
  }
  const beforeBack=entries() // Switching language remounts the receipt.
  await checkProofBack(page,75,savedTop)
  assert.equal(await page.getAttribute('html','lang'),lang)
  assert.equal(new URL(page.url()).hash,'#forum/topic/42')
  assert.deepEqual(entries(),beforeBack)
  assert.deepEqual(await storage(),before)
  await page.goBack()
  await input.waitFor()
  assert.equal(await input.inputValue(),'')
  await check(8)
  await page.setViewportSize({width:320,height:820})
  if(lang==='en'){
    const go=async(hash,ready)=>{
      await page.evaluate(h=>{location.hash=h},hash)
      await page.waitForSelector(ready)
    }
    await page.click('.pager a[href="#forum/help/34"]')
    await page.waitForSelector('[data-topic] a[href="#forum/topic/34"]')
    assert.equal(await input.inputValue(),'')
    await check(1,1)
    await input.fill('cafe')
    await check(0,1)
    await input.fill('Archive')
    await check(1,1)
    // Proof for a different reply must not rewrite the selected permalink.
    await go('forum/topic/42/post/45','#post-45.found-post')
    await checkProofBack(page,72,await inspectProof(page,72))
    assert.equal(new URL(page.url()).hash,'#forum/topic/42/post/45')
    assert(await page.isVisible('#post-45.found-post'))
    await page.goForward()
    await page.click('#bookReceipt a[href="#forum/topic/42/post/72"]')
    await page.waitForSelector('#post-72.found-post:focus')
    // Reusing a ledger ID after a reset must not restore the old proof focus.
    await inspectProof(page,75)
    await page.route(origin+'/journal/thread/42/0',route=>{
      const rows=posts.slice(0,8)
      rows[7]={...rows[7],entry:{...rows[7].entry,height:76}}
      return route.fulfill({json:{rows,page:0,more:true,count:posts.length}})
    },{times:1})
    await page.goBack()
    await page.waitForSelector('#post-72.found-post:focus')
    assert((await page.innerText('#proofPost-75')).includes('#76'))
    await go('forum/following/0','[data-drop]')
    assert.equal(await input.inputValue(),'')
    await check(2,2)
    await flag.check()
    await check(1,2)
    await input.fill('missing')
    await check(0,2)
    assert(await page.isVisible('[data-drop]'))
    await input.fill('cafe')
    await page.press('.jumpNew','Enter')
    await page.waitForSelector('#post-81.found-post')
    assert.equal(await page.evaluate(()=>document.activeElement.id),'post-81')
    await copy(81,9)
    await checkProofBack(page,81,await inspectProof(page,81))
    await page.goBack()
    await input.waitFor()
    assert.equal(await input.inputValue(),'')
    assert(await flag.isChecked())
    await check(1,2)
    assert.deepEqual(await storage(),before)
    await page.press('.jumpNew','Enter')
    await page.waitForSelector('#post-81.found-post')
    await inspectProof(page,81)
    await page.click('#bookReceipt a[href="#forum/topic/42/post/81"]')
    await page.waitForSelector('#post-81.found-post:focus')
    await page.press('#post-81 [data-hide]','Enter')
    await page.waitForSelector('#copyPost-81',{state:'detached'})
    assert(await page.isVisible('#post-81 [data-hide]:focus'))
    await page.keyboard.press('Enter')
    await page.waitForSelector('#copyPost-81')
    await page.evaluate(()=>{
      navigator.clipboard.writeText=async()=>{throw Error('Clipboard disabled')}
      window.prompt=(_,text)=>{window.fallbackLink=text}
    })
    await page.click('#copyPost-81')
    assert.equal(await page.evaluate(()=>window.fallbackLink),origin+'/?lang=en#forum/topic/42/post/81')
    await page.click('#readToHere')
    await page.click('.topicTools a[href="#forum/following"]')
    await input.waitFor()
    assert(await flag.isChecked())
    await check(0,2)
    await reset.click()
    await check(2,2)

    // A return shortcut should preserve page two even through an unavailable receipt.
    const second=[...Array.from({length:8},(_,i)=>({...pins[0],id:900+i})),pins[0]]
    await page.evaluate(list=>localStorage.setItem('leaf.following.v1',JSON.stringify(list)),second)
    await go('forum/following/1','.pager a[href="#forum/following"]')
    await flag.check()
    await check(1,1)
    await page.click('.jumpNew')
    await page.waitForSelector('#post-81')
    await page.route(origin+'/journal/entry/81',r=>r.fulfill({status:503,json:{error:'unavailable'}}),{times:1})
    await page.press('#proofPost-81','Enter')
    await page.waitForSelector('#bookError')
    await page.goBack()
    await page.waitForSelector('#proofPost-81:focus')
    await page.click('.topicTools a[href="#forum/following/1"]')
    await input.waitFor()
    assert(await flag.isChecked())
    await check(1,1)
    // Entering an unrelated record must clear the page and filter.
    await go('record/45','#bookReceipt')
    await page.goBack()
    await input.waitFor()
    assert(!await flag.isChecked())
    await check(1,1)
    await page.evaluate(list=>localStorage.setItem('leaf.following.v1',JSON.stringify(list)),pins)
    await go('forum/topic/42','#post-42')
    await page.setViewportSize({width:320,height:440})
    focusDuringRead=true // Move to the header while the second page is loading.
    await go('forum/topic/42/post/81','#post-81.found-post')
    assert.equal(await page.innerText('#post-81 p'),'Apricot 81')
    assert.equal(await page.evaluate(()=>document.activeElement.id),'tools')
    assert(await page.evaluate(()=>document.activeElement.getBoundingClientRect().top>=0))
    await page.setViewportSize({width:320,height:820})
    down=true
    await go('forum/following','[data-drop]')
    assert.equal(await input.count(),0)
    assert.equal(await page.isVisible('#filterNone'),false)
    await go('forum/recent','#retryTopics')
    assert.equal(await input.count(),0)
    assert.equal(await page.isVisible('#filterNone'),false)
    down=false
    await page.click('#retryTopics')
    await input.fill('서울')
    await page.evaluate(()=>window.dispatchEvent(new Event('hashchange')))
    assert.equal(await input.inputValue(),'서울')
    await check(1)
    await page.selectOption('#lang','ko')
    await page.waitForSelector('html[lang="ko"] #subjectFilter')
    assert.equal(await input.inputValue(),'서울')
    await check(1)
    await checkSlowPoll(page)
    await check(1)
  }
  assert.deepEqual(issues,[])
  await context.close()
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    for(const lang of ['en','ko','fr','de','es'])await run(browser,lang)
    console.log('PASS five-language forum filters, proof return, keyboard focus, following, per-post links and navigation')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
