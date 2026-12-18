// Route + locale + account handoff. Every public read uses a fixture, every write fails the test.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const origin=new URL(process.env.DASHBOARD||'http://127.0.0.1:8188')
assert.equal(origin.hostname,'127.0.0.1')
const addresses={main:'g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct',onyx:'g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr'}
const oneTime='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const chains={main:'gnoland-1',onyx:'onyx-1'}
;(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const ctx=await b.newContext({viewport:{width:390,height:812},locale:'en'})
    const page=await ctx.newPage()
    page.setDefaultTimeout(8500)
    const problems=[],reads=[]
    page.on('pageerror',e=>problems.push(e.message))
    await page.addInitScript(addresses=>{
      for(const [key,address] of Object.entries(addresses))localStorage.setItem('leaf.address.'+key,address)
    },addresses)
    let release,observed
    const dictionary=new Promise(r=>release=r),started=new Promise(r=>observed=r)
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),name=url.pathname
      if(url.origin!==origin.origin){problems.push('external');return route.abort()}
      if(name==='/hub-ko.json'){observed();await dictionary}
      if(name.startsWith('/live/')){
        const time=Math.floor(Date.now()/1000)
        if(name==='/live/account'&&req.method()==='POST'){
          const {chain,address}=req.postDataJSON()
          reads.push([chain,address])
          return route.fulfill({json:{address,chain:chains[chain],height:100,time,gnot:'2000000',gns:'0',wugnot:'0',
            activity:{height:100,start:1,entries:[],before:null}}})
        }
        if(name==='/live/head')return route.fulfill({json:{chain:chains[url.searchParams.get('chain')],time,height:100,indexed:100,blocks:[],lag:0}})
        if(name==='/live/pulse')return route.fulfill({status:503,json:{error:'unavailable'}})
        problems.push('unexpected '+name)
        return route.abort()
      }
      if(req.method()!=='GET'||/^\/(journal|native|api)\//.test(name)){problems.push('write or ledger request '+name);return route.abort()}
      return route.continue()
    })
    await page.goto(origin.origin+'/?chain=main&lang=en&lite=1#wallet')
    const account=async (network,address)=>{
      await page.waitForFunction(([key,who])=>document.querySelector('#chainSelect')?.value===key&&
        document.querySelector('#accountCopy')&&document.getElementById('accountCopy').textContent===who.slice(0,9)+'…'+who.slice(-5),[network,address])
      assert.equal(new URL(page.url()).searchParams.get('chain'),network)
      await page.waitForSelector('#accountTime:not(:empty)')
      assert.deepEqual(reads.at(-1),[network,address])
    }
    await account('main',addresses.main)
    await page.click('#nav [href="#chain"]')
    await page.waitForSelector('#chainRecent')
    await page.selectOption('#lang','ko')
    await started
    await page.selectOption('#chainSelect','onyx')
    release()
    await page.waitForFunction(()=>document.documentElement.lang==='ko'&&!document.getElementById('lang').disabled)
    assert.equal(new URL(page.url()).searchParams.get('chain'),'onyx')
    await page.goBack()
    await account('main',addresses.main)
    assert.equal(await page.getAttribute('html','lang'),'en')
    await page.goForward()
    await page.waitForSelector('#chainRecent')
    assert.equal(await page.inputValue('#chainSelect'),'onyx')
    assert.equal(await page.getAttribute('html','lang'),'ko')
    await page.click('#nav [href="#wallet"]')
    await account('onyx',addresses.onyx)
    await page.click('#nav [href="#about"]')
    await page.waitForSelector('.guideBody')
    await page.click('#tools')
    await page.fill('#findInput',oneTime)
    assert.match(await page.getAttribute('#openFind','aria-describedby'),/findScope/)
    await page.click('#openFind')
    await page.click('#findFollow')
    assert.equal(await page.inputValue('#address'),oneTime)
    await page.click('#watch')
    await account('onyx',oneTime)
    assert.equal(new URL(page.url()).hash,'#wallet')
    assert.equal(await page.evaluate(()=>document.activeElement.id),'identity')
    assert.equal(await page.evaluate(()=>localStorage.getItem('leaf.address.main')),addresses.main)
    assert.deepEqual(reads,[
      ['main',addresses.main],['main',addresses.main],['onyx',addresses.onyx],
      ['onyx',oneTime],['onyx',oneTime]
    ])
    assert.deepEqual(problems,[])
    console.log('PASS slow translation, network switch, Back/Forward, one-off address → explicit watch + visible focus')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
