import {$,ui,t,esc,on,btn,line,nav,msg,warn,number,scaled,sheet,waiting,formatTime,api,err,networkName,chainId} from './widgets.js'
import {walletSubmit,openIdentity} from './wallet.js'
import {cash,rateButton,updateLimits,reviewTerms,retireReview} from './swap-review.js'
import {checkId,route,toUnits,verifyPoolQuote,verifyFunds,poolPlan,options} from './pool-math.js'
import {wug,requireThat} from './pool-amounts.js'
import {tradeLink} from './trade-link.js'

const limits=[10,50,100]
const included={
  en:'The estimate includes pool and router fees.',
  ko:'예상 수령량에는 풀 수수료와 라우터 수수료가 이미 반영돼요.',
  fr:'L’estimation inclut les frais du pool et du routeur.',
  de:'Die Schätzung enthält die Pool- und Routergebühren.',
  es:'La estimación incluye las comisiones del pool y del enrutador.'
}
const feeNote=()=>msg(included[ui.lang]||included.en)
const percent=(n,d=3)=>number(n,{maximumFractionDigits:d})+'%'
const paths=({src,dst})=>'<div class="orderPaths">'+[src,dst].map((a,i)=>
  '<small>'+t(i?'receive':'pay')+'</small><code>'+esc(a.path)+'</code>').join('')+'</div>'
const now=()=>Math.floor(Date.now()/1000)
const fees=q=>line('oPool',scaled(q.fee,4)+'%')+line('oRouter',scaled(q.routerBps,2)+'%')+line('oApp','0%')
function quoteComparison(spot,q,side,src,dst){
  if(!spot||spot.id!==q.id||spot.chain!==q.chain||spot.cachedStale||spot.delayed||
    !Number.isSafeInteger(spot.time)||Math.abs(spot.time-q.time)>25||
    !Number.isFinite(Number(spot.spot))||!(Number(spot.spot)>0))return null
  const output=Number(q.out)/Number(q.in)*10**(src.d-dst.d)
  const reference=side==='buy'?1/Number(spot.spot):Number(spot.spot)
  const difference=100*(output/reference-1)
  return Number.isFinite(difference)?difference:null
}

function recentCosts(data){
  if(!data?.count)return msg('oCostNone')
  const range=([a,b])=>scaled(a,6)+(a===b?'':' – '+scaled(b,6))+' GNOT'
  return '<div class="orderCosts"><strong>'+t('oRecentCost')+' ('+number(data.count)+')</strong>'+
    line('gasFee',range(data.gas))+(data.locked?line('sLocked',range(data.locked)):'')+
    '<small>'+t('oCostRange')+'</small></div>'
}

// Use the dashboard clock. The child listener disappears with its order pane.
window.addEventListener('dex-clock',()=>$('orderTerms')?.dispatchEvent(new Event('cost-clock')))

export async function openOrder({p,side,key,pane,mounted,close,pairs,switchTo,spot,costs,amount,bps=50}){
  requireThat(limits.includes(bps))
  await checkId(p)
  if(!mounted())return
  const path=route(p,key,side)
  const {src,dst}=path
  const eligible=ui.preview&&key==='main'&&path.enabled&&!path.unreviewed&&
    (await import('./trade-core.js')).pools.some(item=>item.id===p.id&&item.path===p.path)
  if(!mounted())return
  const handoff=eligible?'#'+p.id+'-'+src.label:''
  const riskNote=(path.unreviewed?warn('oRisk'):'')+(path.enabled&&!dst.spend?msg('oOneWay'):'')
  let sequence=0,quote,timeout,reviewSheet
  pane.innerHTML='<div class="orderHeader"><b>'+esc(src.label)+' → '+esc(dst.label)+'</b><button id="hideOrder" aria-label="'+t('close')+'">×</button></div>'+
    '<div id="orderContext"><small>GnoSwap · '+networkName()+' · '+chainId()+'</small>'+(ui.preview?msg('oSimulated'):'')+'</div>'+
    '<div class="orderField"><label for="poolAmount">'+t('pay')+'</label><div><input id="poolAmount" aria-describedby="orderAsset orderContext" inputmode="decimal" autocomplete="off" placeholder="0" maxlength="38">'+
    '<b id="orderAsset">'+esc(src.label)+'</b></div></div><div class="orderField"><label for="poolReceive">'+t('estimatedOut')+'</label>'+
    '<div class="swapOutput"><output id="poolReceive" aria-live="off">—</output><b>'+esc(dst.label)+'</b></div></div>'+
    '<div class="orderSlippage"><span id="orderSlipLabel">'+t('poolSlippage')+'</span><div class="dFilters" role="group" aria-labelledby="orderSlipLabel">'+limits.map(n=>
      '<button data-bps="'+n+'" aria-pressed="'+(n===bps)+'">'+percent(n/100)+'</button>').join('')+'</div></div>'+
    '<div id="orderTerms"></div><div id="orderOptions"></div><div id="orderFeedback" role="status" aria-atomic="true"></div>'+
    btn('poolSubmit','enterAmount','', 'main wide')+
    (eligible?tradeLink(handoff,'secondary'):'')+
    riskNote+
    (!path.enabled?msg('oUnsupported'):'')+
    (src.path===wug&&!ui.preview?nav('swap','oWrap'):'')
  const field=$('poolAmount'),submit=$('poolSubmit')
  const read=()=>field.value.trim().replace(',','.')
  const valid=run=>mounted()&&sequence===run&&key===ui.key&&field.isConnected
  const costBox=()=>'<div data-order-costs>'+recentCosts(costs())+'</div>'
  on('orderTerms',()=>{
    if(!quote||!mounted())return
    const data=costs()
    const roots=[$('orderTerms')]
    if(reviewSheet===ui.sheet&&!ui.busy)roots.push($('sheetBody'))
    for(const root of roots){
      const box=root.querySelector('[data-order-costs]')
      if(box&&!!box.querySelector('.orderCosts')!==!!data?.count)box.innerHTML=recentCosts(data)
    }
  },'cost-clock')
  function dirty(){
    retireReview(reviewSheet,request,field)
    reviewSheet=undefined
    clearTimeout(timeout)
    sequence++
    quote=null
    $('orderFeedback').replaceChildren()
    $('orderTerms').replaceChildren()
    $('orderOptions').replaceChildren()
    $('poolReceive').textContent='—'
    submit.textContent=t('enterAmount')
    submit.disabled=true
    field.removeAttribute('aria-invalid')
    if(!read())return
    try{
      toUnits(read(),src.d)
      submit.disabled=false
      submit.textContent=t('quoteNow')
    }catch{
      field.setAttribute('aria-invalid','true')
      $('orderFeedback').textContent=t('oAmount')+' '+number(src.d)
    }
  }
  function refreshLimits(q){
    const box=$('orderTerms')
    const diff=quoteComparison(spot(),q,side,src,dst)
    box.querySelector('.orderComparison').innerHTML=diff===null?'':line('poolDiff',percent(diff,2))
    updateLimits(box,$('orderFeedback'),q,dst,bps,diff!==null&&diff< -3)
  }
  function terms(q){
    const other=options(p,pairs(),key,side,q)
    const box=$('orderTerms')
    box.innerHTML='<button type="button" class="text-button swapRate"></button><div class="swapLimits"></div>'+
      '<div class="orderComparison"></div><div class="orderFees">'+fees(q)+'</div>'+(ui.preview?'':feeNote())+
      '<small>'+t('oHead')+' #'+number(q.height)+' · '+formatTime(q.time)+' · '+t('oExpires')+' '+formatTime(q.time+45)+'</small>'+costBox()
    rateButton(box,q,src,dst)
    refreshLimits(q)
    $('orderOptions').innerHTML=other.length?'<h3>'+t('oOther')+'</h3>'+other.map(r=>{
      const better=BigInt(r.out)>BigInt(q.out)
      return '<button data-tier="'+r.id+'" class="'+(better?'prefer':'')+'"><span>'+scaled(r.fee,4)+'%</span><b>'+cash(r.out,dst)+'</b>'+
        '<span>'+t(better?'oBetter':'oSelect')+' →</span></button>'
    }).join(''):''
    for(const b of $('orderOptions').querySelectorAll('button'))b.onclick=()=>switchTo(b.dataset.tier,read(),bps)
  }
  function expire(){
    dirty()
    $('orderFeedback').innerHTML=msg('expired')
    submit.textContent=t('refreshPrice')
  }
  async function request(){
    dirty()
    if(submit.disabled)return
    const raw=read(),run=sequence
    submit.disabled=true
    submit.textContent=t('pricing')
    try{
      const q=await api('pool-quote',{chain:key,pool:p.id,side,amount:toUnits(raw,src.d)})
      if(!valid(run)||read()!==raw)return
      verifyPoolQuote(p,key,side,raw,q)
      terms(q)
      quote=q
      $('poolReceive').textContent=scaled(q.out,dst.d)
      submit.textContent=t('reviewSwap')
      timeout=setTimeout(()=>{if(valid(run))expire()},Math.max(0,(q.time+46)*1000-Date.now()))
    }catch(e){
      if(!valid(run))return
      $('orderFeedback').innerHTML=warn(navigator.onLine===false?'noNetwork':e.message==='quote'?'oNoQuote':err(e))
      submit.textContent=t('refreshPrice')
    }finally{if(valid(run))submit.disabled=false}
  }
  async function review(){
    const run=sequence,who=ui.address,q=quote,raw=read(),limit=bps
    try{
      verifyPoolQuote(p,key,side,raw,q)
      const diff=quoteComparison(spot(),q,side,src,dst)
      const body=()=>reviewTerms(q,src,dst,limit)+fees(q)+feeNote()+costBox()+
        line('oHead','#'+number(q.height)+' · '+formatTime(q.time))+paths(path)+msg('minHelp')+
        (diff!==null&&diff< -3?warn('wideDifference'):'')+
        riskNote+(!path.enabled?warn('oUnsupported'):'')
      if(ui.preview||!path.enabled||!ui.connected){
        const live=eligible?tradeLink(handoff+'-'+raw+'-'+limit):''
        reviewSheet=sheet(t('reviewSwap'),body()+live+(!ui.preview&&path.enabled?btn('connectPool','adena','wallet','main wide'):''))
        on('connectPool',openIdentity)
        return
      }
      const seq=sheet(t('reviewSwap'),waiting())
      reviewSheet=seq
      let balance
      try{
        balance=await api('pool-funds',{chain:key,pool:p.id,side,address:who})
      }catch(e){
        if(seq===ui.sheet)sheet(t('reviewSwap'),warn(err(e)))
        return
      }
      if(ui.sheet!==seq)return
      if(!valid(run)||quote!==q||read()!==raw||bps!==limit||ui.preview)throw Error('expired')
      if(!ui.connected||ui.address!==who)throw Error('walletChanged')
      verifyFunds(balance,who,key,p,src,q)
      const order={p,key,side,raw,q,who,bps:limit}
      const preview=poolPlan({...order,accepted:true})
      reviewSheet=sheet(t('reviewSwap'),body()+'<div class="swapSummary">'+line('balance',cash(balance.available,src))+'</div>'+msg('approval')+
        '<details class="notes"><summary>'+t('messages')+' · 2</summary><pre>'+esc(JSON.stringify(preview.messages,null,2))+'</pre></details>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+
        (path.unreviewed?'<label class="orderConsent"><input type="checkbox" id="orderConsent">'+t('oConsent')+'</label>':'')+
        btn('signPool','walletReview','wallet','main wide'))
      const sign=$('signPool'),risk=$('orderConsent')
      sign.disabled=!!risk
      if(risk)risk.onchange=()=>{sign.disabled=!risk.checked}
      sign.onclick=()=>{
        const accepted=!!risk?.checked
        if(reviewSheet!==ui.sheet||ui.busy)return
        if(!valid(run))return sheet(t('reviewSwap'),warn('expired'))
        if(!ui.connected||who!==ui.address)return sheet(t('reviewSwap'),warn('walletChanged'))
        if(quote!==q||read()!==raw||now()>q.time+45||bps!==limit||ui.preview)return expire()
        if(path.unreviewed&&!accepted)return
        walletSubmit(()=>{
          if(!valid(run)||ui.preview||read()!==raw||q!==quote||bps!==limit)throw Error('expired')
          verifyFunds(balance,who,key,p,src,q)
          return poolPlan({...order,accepted})
        },()=>{
          if(mounted())dirty()
          window.dispatchEvent(new Event('after-trade'))
        })
      }
    }catch(e){
      if(valid(run)&&e.message==='expired')return expire()
      if($('sheet').open)sheet(t('reviewSwap'),warn(err(e)))
      else if(valid(run))$('orderFeedback').innerHTML=warn(err(e))
    }
  }
  submit.onclick=()=>quote?review():request()
  field.oninput=dirty
  field.onkeydown=e=>{if(e.key==='Enter'&&!quote)submit.click()}
  on('hideOrder',close)
  for(const b of pane.querySelectorAll('[data-bps]'))b.onclick=()=>{
    const limit=Number(b.dataset.bps)
    if(!limits.includes(limit))return
    bps=limit
    for(const x of pane.querySelectorAll('[data-bps]'))x.setAttribute('aria-pressed',String(x===b))
    if(quote)refreshLimits(quote)
  }
  field.value=amount||''
  dirty()
  field.focus({preventScroll:true})
  if(amount)await request()
}
