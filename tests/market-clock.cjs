// A halt can keep returning HTTP 200 and index lag 0 indefinitely.
// Reproduce a stationary tip without waiting for a real public upgrade.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const base='http://127.0.0.1:8188'
const chain='gnoland-1',id='0123456789abcdef'
;(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const p=await b.newPage({viewport:{width:390,height:830}})
    p.setDefaultTimeout(12000)
    const errors=[]
    let baseTime=Math.floor(Date.now()/1000),height=2300800,clock=baseTime,block=baseTime
    let reads=0,reserves=0,comparisons=0,ahead=0,noRpc=false,failedReads=0
    const quotes=[]
    await p.addInitScript(instant=>{
      window.current=instant
      Date.now=()=>window.current*1000
    },clock)
    p.on('pageerror',e=>errors.push(e.message))
    await p.route('**/live/**',async route=>{
      const req=route.request(),url=new URL(req.url())
      const send=json=>route.fulfill({json})
      const head={chain,height,time:block,cachedStale:false}
      if(url.pathname==='/live/quote'){
        assert.equal(req.method(),'POST')
        const params=req.postDataJSON()
        quotes.push(params)
        if(failedReads){
          failedReads--
          return route.fulfill({status:503,headers:{'Retry-After':'7'},json:{error:'unavailable'}})
        }
        if(clock-block>25)return route.fulfill({status:503,json:{error:'stale'}})
        return send({...head,asset:'WUGNOT',in:'1000000',out:'4000000',minimum:'3980000',
          router:'gno.land/r/gnoswap/router',method:'DrySwapRoute',
          path:'gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000'})
      }
      assert.equal(req.method(),'GET')
      if(url.pathname==='/live/pulse')return route.fulfill({status:503,json:{error:'unavailable'}})
      if(url.pathname==='/live/nodes'){
        assert.equal(url.search,'')
        const mode=++comparisons,ok=mode>=3
        const hash='6b'.repeat(32)
        if(mode===4)return send({chain,asOf:clock,matched:true,common:height-968,checked:3,rows:[
          {name:'gno',height,time:clock,hash},
          {name:'nodely',height:height-968,time:clock-4000,hash},
          {name:'nodeshub',height:height-968,time:clock-4000,hash}
        ]})
        if(mode===5)return route.fulfill({status:503,json:{error:'unavailable'}})
        if(mode>=6)return send({chain,asOf:clock,matched:true,common:height,checked:3,rows:
          ['gno','nodely','nodeshub'].map(name=>({name,height,time:clock,hash}))})
        return send({chain,asOf:clock,matched:mode===2?null:ok,common:mode===2?null:height,checked:mode===2?0:2,
          rows:[
            {name:'gno',height,time:block,hash:mode===2?null:hash},
            {name:'nodely',height,time:block,syncing:mode===2,hash:ok?hash:mode===2?null:'ab'.repeat(32)},
            {name:'nodeshub'}
          ]})
      }
      if(url.pathname==='/live/head'){
        reads++
        if(noRpc)Object.assign(head,{height:null,time:null,rpcUnavailable:true})
        if(ahead)return send({...head,indexOnly:true,indexHeight:ahead,indexTime:clock,lag:null,indexed:null,delayed:true})
        return send({...head,indexed:height,lag:0,blocks:[[height,block,0]]})
      }
      const tokenPath='gno.land/r/gnoswap/gns.GNS'
      if(url.pathname==='/live/valuations')return send({chain,gnot:{time:clock,usd:13550000},
        tokens:{asOf:clock-150,tokens:{GNS:{path:tokenPath,basis:'issued',usd:'1540000.55',price:'0.01'}}}})
      if(url.pathname==='/live/dex'){
        const pair={id,path:'pool:'+tokenPath+':3000',inverse:true,base:'GNS',quote:'WUGNOT',baseDecimals:6,quoteDecimals:6,
          fee:3000,last:'0.25',high:'0.25',low:'0.25',volume:'250000',time:baseTime-20,count:1,buys:1,
          trades:[{buy:true,base:'1000000',quote:'250000',price:'0.25',time:baseTime-20,height:2300799}]}
        const version='aaaaaaaaaaaaaaaaaaaaaaaa'
        const fresh=ahead?{height:ahead,time:clock,rpcHeight:noRpc?null:height,indexOnly:true}:{}
        return send({...head,...fresh,version,start:block-86400,pairs:url.searchParams.has('version')?undefined:[pair]})
      }
      if(url.pathname==='/live/pair'){
        reserves++
        return send({...head,id,spot:'0.25',base:'1000000',quote:'250000'})
      }
      if(url.pathname==='/live/chart')return send({currency:'usd',days:'1',time:block,asset:'gno-land',
        points:[[block-86400,0.03],[block,0.04]]})
      assert.equal(url.pathname,'/live/prices')
      return send({chain,fiat:{time:block,prices:{usd:{price:0.04,change:0,marketCap:13550000}}},
        pool:{...head,path:'pool',observed:block,observationHeight:height,window:300,
          history:['4.01','4.00'],mean:{},spot:'4.00'}})
    })
    async function tick(elapsed,resume=false){
      clock+=elapsed
      if(resume){block=clock;height++}
      const n=reads
      await p.evaluate(now=>{window.current=now;document.dispatchEvent(new Event('visibilitychange'))},clock)
      await p.waitForSelector(resume?'#headStatus.synced':'#headStatus.late')
      await p.waitForFunction(ok=>document.querySelector('#networkDelay').hidden===ok,resume)
      if(reads===n)await p.waitForResponse(r=>r.url().includes('/live/head?'))
    }
    const snapshot=async button=>{
      await p.click(button)
      await p.waitForSelector('#jDetails .entryText')
      const text=await p.textContent('#jDetails .entryText')
      return JSON.parse(text.slice(text.indexOf('{')))
    }
    await p.goto(base+'/?lang=en&lite=1#dex')
    await p.waitForSelector('#reserveTime')
    await p.waitForSelector('#headStatus.synced')
    assert(!await p.locator('#balances .dLate').count())
    await p.waitForSelector('#marketBody td.dValue')
    assert.match(await p.innerText('#gnotValue'),/Market cap/)
    assert.match(await p.innerText('#poolValue'),/issued tokens/)
    assert.match(await p.innerText('#poolValue'),/1,540,000\.55/)
    await p.click('[data-summary=volume]')
    assert(await p.isVisible('[data-sort=volume]'))
    assert(!await p.isVisible('[data-sort=cap]'))
    await p.click('[data-summary=prices]')
    assert(await p.isVisible('[data-sort=cap]'))
    await tick(38)
    await p.waitForSelector('#valueStatus.dLate')
    await p.waitForSelector('#dexTime .dLate')
    await p.waitForSelector('#reserveTime.dLate')
    assert.equal(reserves,1)
    assert.equal(await p.locator('[data-pair]').count(),1)
    await tick(4,true)
    await p.waitForSelector('#reserveTime:not(.dLate)')
    assert.equal(await p.locator('#dexTime .dLate').count(),0)
    assert(reserves>=2)
    await tick(46)
    const market=await snapshot('#snapshotPool')
    assert.equal(market.delayed,true)
    assert.equal(market.valuation.delayed,true)
    assert.equal(market.valuation.basis,'issued')
    assert.equal(market.balances.delayed,true)
    assert.equal(market.balances.height,height)
    ahead=height+500
    await p.evaluate(()=>{location.hash='dex'})
    await p.waitForSelector('#reserveTime.dLate')
    await p.waitForSelector('#headStatus.late')
    assert.match(await p.innerText('#sourcesAt'),/RPC #2,300,801.*Indexer #2,301,301/)
    assert.match(await p.innerText('#dexTime'),/Indexer #2,301,301/)
    ahead++
    await tick(4)
    await p.waitForFunction(()=>document.querySelector('#dexTime').innerText.includes('2,301,302'))
    const split=await snapshot('#snapshotPool')
    assert.equal(split.indexOnly,true)
    assert.equal(split.rpcHeight,height)
    assert.equal(split.height,ahead)
    assert.equal(split.balances.delayed,true)
    assert.equal(split.delayed,false)
    noRpc=true
    ahead++
    await p.evaluate(()=>{location.hash='dex'})
    await p.waitForFunction(()=>document.querySelector('#headStatus')?.innerText.includes('RPC unavailable'))
    assert.match(await p.innerText('#sourcesAt'),/RPC unavailable.*Indexer #2,301,303/)
    assert.doesNotMatch(await p.innerText('#sourcesAt'),/1970|#0\b/)
    await p.waitForFunction(()=>document.querySelector('#dexTime')?.innerText.includes('2,301,303'))
    const offline=await snapshot('#snapshotPool')
    assert.equal(offline.indexOnly,true)
    assert.equal(offline.rpcHeight,null)
    assert.equal(offline.height,ahead)
    noRpc=false
    ahead=0
    console.log('PASS indexer moves ahead while wallet and reserve height stay on RPC')
    block=clock
    height++
    await p.evaluate(()=>{location.hash='prices'})
    await p.waitForSelector('.priceRow')
    await p.waitForSelector('#headStatus.synced')
    await p.waitForSelector('#priceCursor')
    assert.equal(await p.locator('#feedRows .late').count(),0)
    await tick(30)
    await p.waitForSelector('#feedRows .late')
    assert.equal(await p.locator('#priceSource .late').count(),0)
    const price=await snapshot('#recordPrice')
    assert.equal(price.rateDelayed,true)
    assert.equal(price.observationsDelayed,false)
    assert.equal(price.priceDelayed,false)
    assert.equal(price.marketCap,13550000)
    await p.evaluate(()=>{location.hash='swap'})
    await p.waitForSelector('#tradeError .warning')
    assert.match(await p.innerText('#tradeError'),/fresh block/)
    assert.equal(await p.innerText('#result'),'—')
    await tick(40)
    assert.equal(quotes.length,1)
    await tick(4,true)
    await p.waitForSelector('#renew')
    assert.equal(await p.innerText('#result'),'4')
    assert.deepEqual(quotes,Array(2).fill({chain:'main',asset:'WUGNOT',amount:'1'}))
    assert.equal(await p.locator('#sheet[open], #submitSwap').count(),0)
    await tick(60)
    await p.click('#renew')
    await p.waitForSelector('#tradeError .warning')
    assert.equal(quotes.length,3)
    await p.fill('#sellAmount','2')
    await tick(4,true)
    assert.equal(await p.innerText('#result'),'—')
    assert.equal(await p.inputValue('#sellAmount'),'2')
    assert.equal(quotes.length,3)
    console.log('PASS first fresh block retries one estimate only. New input cancels it.')
    await p.fill('#sellAmount','1')
    await tick(28)
    await p.click('#getQuote')
    await p.waitForSelector('#tradeError .warning')
    assert.equal(quotes.length,4)
    failedReads=1
    await tick(4,true)
    await p.waitForFunction(()=>document.querySelector('#tradeError')?.innerText.includes('fresh block')&&!document.querySelector('#getQuote').disabled)
    assert.equal(quotes.length,5)
    await tick(6,true)
    assert.equal(quotes.length,5)
    await tick(4,true)
    await p.waitForSelector('#renew')
    assert.deepEqual(quotes,Array(6).fill({chain:'main',asset:'WUGNOT',amount:'1'}))
    assert.equal(await p.innerText('#result'),'4')
    assert.equal(await p.locator('#sheet[open], #submitSwap').count(),0)
    console.log('PASS transient RPC failure honors Retry-After and recovers without a signature')
    failedReads=5
    await p.click('#renew')
    await p.waitForSelector('#tradeError .warning')
    for(let n=0;n<3;n++){
      await tick(12,true)
      await p.waitForFunction(()=>!document.querySelector('#getQuote').disabled&&!!document.querySelector('#tradeError .warning'))
      assert.equal(quotes.length,8+n)
    }
    await tick(30,true)
    assert.equal(quotes.length,10)
    assert.equal(await p.innerText('#result'),'—')
    assert.equal(await p.locator('#sheet[open], #submitSwap').count(),0)
    console.log('PASS up to three automatic price requests on newer healthy blocks')
    await p.evaluate(()=>{location.hash='chain'})
    await p.waitForSelector('#compareNodes')
    assert.equal(comparisons,0)
    await p.click('#compareNodes')
    await p.waitForSelector('.nodeVerdict.warning')
    assert.match(await p.innerText('.nodeVerdict'),/Block hashes differ \(2\/3\)/)
    assert.equal(await p.locator('#nodeReport details').count(),2)
    await p.click('#retryNodes')
    await p.waitForFunction(()=>document.querySelector('.nodeVerdict')?.innerText.includes('Too few'))
    assert.match(await p.innerText('.nodeVerdict'),/Too few responses to compare \(0\/3\)/)
    assert.match(await p.innerText('#nodeReport'),/Syncing/)
    assert.equal(await p.locator('#nodeReport details').count(),0)
    await p.click('#retryNodes')
    await p.waitForSelector('.nodeVerdict:not(.warning)')
    assert.match(await p.innerText('.nodeVerdict'),/Block hashes match \(2\/3\)/)
    await p.locator('#nodeReport summary').first().click()
    assert.equal(await p.locator('#nodeReport code').first().innerText(),'6b'.repeat(32))
    const advanceReport=async n=>{
      clock+=n
      await p.evaluate(now=>{window.current=now;document.dispatchEvent(new Event('visibilitychange'))},clock)
    }
    await advanceReport(35)
    assert.equal(comparisons,3)
    assert.match(await p.innerText('#nodeAt'),/paused while reading/)
    assert.match(await p.innerText('#nodeSpan'),/Delayed/)
    assert.equal(await p.locator('#nodeReport details[open]').count(),1)
    await p.locator('#nodeReport summary').first().click()
    await advanceReport(1)
    await p.waitForFunction(()=>document.querySelector('#nodeSpan')?.innerText.includes('968'))
    assert.equal(comparisons,4)
    assert.equal(await p.locator('#nodeReport .nodeItem small.late').count(),2)
    assert.match(await p.innerText('.nodeVerdict.warning'),/Block hashes match \(3\/3\)/)
    assert.match(await p.innerText('#nodeSpan'),/Delayed.*968 behind/)
    await advanceReport(15)
    await p.waitForFunction(()=>document.querySelectorAll('#nodeReport .nodeItem small.late').length===3)
    assert.equal(comparisons,5)
    await advanceReport(15)
    await p.waitForSelector('.nodeVerdict:not(.warning)')
    assert.equal(comparisons,6)
    assert.equal(await p.locator('#nodeReport small.late').count(),0)
    assert.equal(await p.locator('#nodeSpan').isVisible(),false)
    const selected=await p.evaluate(()=>{
      const selection=window.getSelection()
      selection.selectAllChildren(document.querySelector('#nodeResult'))
      return selection.toString()
    })
    assert.match(selected,/Block hashes match/)
    await advanceReport(28)
    await advanceReport(4)
    assert.equal(await p.evaluate(()=>getSelection().toString()),selected)
    assert.equal(comparisons,6)
    await p.evaluate(()=>getSelection().removeAllRanges())
    await p.keyboard.press('Escape')
    await p.waitForSelector('#sheet[open]',{state:'detached'})
    await advanceReport(35)
    assert.equal(comparisons,6)
    console.log('PASS node gap flagged despite a match, open hash held, degraded view and recovery, polling stops on close')
    console.log('PASS opt-in node comparison, different hashes, too few responses, partial match and dismissal')
    assert.deepEqual(errors,[])
    console.log('PASS stationary Gno tip, stale DEX reserves, independent rate clocks, saved flags and recovery')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
