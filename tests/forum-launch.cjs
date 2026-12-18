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
  const context=await browser.newContext({locale:lang,serviceWorkers:'block',viewport:{width:320,height:820}})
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
      if(path==='/journal/entry/42')return route.fulfill({json:posts[0]})
      if(/^\/journal\/thread\/42\/[01]$/.test(path)){
        const index=Number(path.at(-1))
        if(focusDuringRead&&index){
          focusDuringRead=false
          await page.focus('#tools')
        }
        return route.fulfill({json:{page:index,more:!index,count:posts.length,rows:posts.slice(8*index,8*index+8)}})
      }
      if(path.startsWith('/journal/rewards/posts/'))return route.fulfill({status:404,json:{error:'rewards_off'}})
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
    await go('forum/following','[data-drop]')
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
    console.log('PASS five-language local forum filters, muted and missing topics, following, per-post links and navigation')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
