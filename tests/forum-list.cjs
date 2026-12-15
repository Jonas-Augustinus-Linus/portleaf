// Fixed forum response fixtures. No real account, external lookup or write.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {chromium}=require('playwright')
const base='http://127.0.0.1:8188'
const groups=['general','help','builders','markets','governance']
const sha=text=>createHash('sha256').update(text).digest('hex')
const owner='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
const storage='leaf.following.v1'
const posts=Array.from({length:15},(_,i)=>{
  const id=10+i,board=groups[i%5]
  const first={board,id,kind:'post',topic:id,title:'Question '+id,owner,time:1716720000,height:id,digest:sha('Post '+id)}
  const latest={...first,id:100+(i*7)%15}
  const tag=sha(JSON.stringify([id,owner,board,first.title,first.digest,first.time,id]))
  return {first,latest,count:i+2,pin:{board,id,tag,seen:i+1}}
})
posts.sort((a,b)=>b.latest.id-a.latest.id)
const boards=groups.map(board=>({board,topics:3,posts:25,latest:posts.find(row=>row.first.board===board).latest}))
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const context=await browser.newContext({viewport:{width:1260,height:940}})
  const page=await context.newPage()
  const calls=[],issues=[],assets=new Set()
  let down=null,changed=-1,pageID=0
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>issues.push(e.message))
  await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()!=='GET'||url.origin!==base){
      issues.push(req.method()+' '+url.pathname)
      return route.abort()
    }
    if(!url.pathname.startsWith('/journal/')){
      assets.add(url.pathname)
      return route.continue()
    }
    const path=url.pathname.slice(9)
    calls.push(path)
    const state={chain:'dev',realm:'gno.land/r/demo/portleaf/journal',last:114,
      height:122,limit:32768,actor:0,users:[],active:false}
    if(path==='state/0'||path==='head')return route.fulfill({json:state})
    if(path==='boards')return route.fulfill({json:{boards}})
    const [,group,number]=path.split('/')
    if(path.startsWith('topics/')&&groups.includes(group)){
      if(down===group)return route.fulfill({status:503,json:{error:'missing'}})
      const rows=posts.filter(row=>row.first.board===group)
      const start=+number?rows.findIndex(row=>row.first.id===+number):0
      if(start>=0){
        const topics=rows.slice(start).map(({first,latest,count})=>({
          first:first.id===changed?{...first,digest:sha('Other thread')}:first,latest,count
        }))
        return route.fulfill({json:{topics,next:0,total:3}})
      }
    }
    issues.push(path)
    return route.fulfill({status:404,json:{error:'missing'}})
  })
  const open=async(route,lang='en')=>{
    await page.goto(base+'/?lang='+lang+'&lite=1&test='+ ++pageID+'#forum'+route)
    await page.waitForSelector('#forumContent')
  }
  const links=()=>page.locator('[data-topic] .board').evaluateAll(els=>els.map(e=>e.hash))
  const pin=async list=>page.evaluate(({key,list})=>localStorage.setItem(key,JSON.stringify(list)),{key:storage,list})
  await open('')
  assert.equal(calls.filter(s=>s.startsWith('topics/')).length,0)
  await open('/recent')
  assert.deepEqual(await links(),posts.slice(0,8).map(row=>'#forum/topic/'+row.first.id))
  assert.equal(calls.filter(s=>s.startsWith('topics/')).length,5)
  assert.equal(await page.locator('#retryTopics').count(),0)
  down='help'
  await open('/recent')
  await page.waitForSelector('#retryTopics')
  assert.deepEqual(await links(),posts.filter(p=>p.first.board!==down).slice(0,8).map(row=>'#forum/topic/'+row.first.id))
  down=null
  await page.click('#retryTopics')
  await page.waitForSelector('#retryTopics',{state:'detached'})
  await page.waitForSelector('[data-topic] .board')
  assert.deepEqual(await links(),posts.slice(0,8).map(row=>'#forum/topic/'+row.first.id))
  const saved=posts.map(p=>p.pin)
  await pin([{...saved[0],board:'../entry'},null,{...saved[0],seen:-1},...saved,saved[1]])
  calls.length=0
  await open('/following')
  assert.equal(calls.filter(s=>s.startsWith('topics/')).length,8)
  assert.equal(await page.locator('.jumpNew').count(),8)
  assert.equal(await page.getAttribute('.jumpNew','href'),'#forum/topic/'+saved[0].id+'/at/'+(saved[0].seen+1))
  await page.click('.pager a[href="#forum/following/1"]')
  await page.waitForSelector('.pager a[href="#forum/following"]')
  assert.equal(await page.locator('[data-topic]').count(),7)
  await page.fill('#subjectFilter','not a topic')
  await page.waitForSelector('#filterNone')
  assert.equal(await page.locator('[data-topic]:visible').count(),0)
  changed=saved[0].id
  await open('/following')
  await page.waitForSelector('[data-drop]')
  assert(!(await links()).includes('#forum/topic/'+changed))
  assert(!(await page.innerText('#forumContent')).includes('Question '+changed))
  await page.click('[data-drop]')
  await page.waitForSelector('[data-drop]',{state:'detached'})
  await page.waitForSelector('[data-topic]')
  assert.equal(await page.locator('.jumpNew').count(),8)
  const kept=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storage)
  assert.deepEqual(kept,saved.slice(1))
  for(const lang of ['ko','en','de','fr','es']){
    await page.setViewportSize({width:1260,height:940})
    await open('/following',lang)
    await page.setViewportSize({width:320,height:780})
    await page.waitForFunction(()=>{
      const item=document.querySelector('#nav .active').getBoundingClientRect()
      const nav=document.getElementById('nav').getBoundingClientRect()
      return item.left>=nav.left-1&&item.right<=nav.right+1
    })
    const found=await page.evaluate(async()=>{
      const test=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']})
      return {issues:test.violations.map(t=>[t.id,t.nodes.map(n=>n.target).slice(0,3)]),
        width:document.body.scrollWidth<=innerWidth+1}
    })
    assert.deepEqual(found,{issues:[],width:true})
  }
  for(const file of ['/market.js','/prices.js','/explore.js','/signer.js','/live/head','/live/quote'])
    assert(!assets.has(file),file+' loaded on a direct forum visit')
  assert.deepEqual(issues,[])
  console.log('PASS recent order, partial board, cursor pages, local-only follows, chain reset, mobile rotation, five languages and lightweight forum')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
