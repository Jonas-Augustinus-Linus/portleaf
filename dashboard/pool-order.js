import {$,ui,t,esc,on,btn,line,nav,msg,warn,number,scaled,sheet,waiting,formatTime,api,err,networkName} from './widgets.js'
import {walletSubmit,openIdentity} from './wallet.js'
import {minimum} from './connect.js'
import {checkId,route,toUnits,verifyPoolQuote,verifyFunds,poolPlan,options} from './pool-math.js'

const percent=(n,d=3)=>number(n,{maximumFractionDigits:d})+'%'
const cash=(n,token)=>scaled(n,token.d)+' '+esc(token.label)
const paths=({src,dst})=>'<div class="orderPaths">'+[src,dst].map((a,i)=>
  '<small>'+t(i?'receive':'pay')+'</small><code>'+esc(a.path)+'</code>').join('')+'</div>'
const now=()=>Math.floor(Date.now()/1000)
const fees=q=>line('oPool',percent(q.fee/10000))+line('oRouter',percent(q.routerBps/100))+line('oApp','0%')
function quoteComparison(spot,q,side,src,dst){
  if(!spot||spot.id!==q.id||spot.chain!==q.chain||spot.cachedStale||spot.delayed||
    Math.abs(spot.time-q.time)>25||!(Number(spot.spot)>0))return null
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

export async function openOrder({p,side,key,pane,mounted,amount,close,pairs,switchTo,spot,costs}){
  await checkId(p)
  if(!mounted())return
  const path=route(p,key,side)
  const {src,dst}=path
  const riskNote=(path.unreviewed?warn('oRisk'):'')+(path.enabled&&!dst.spend?msg('oOneWay'):'')
  let bps=50,sequence=0,quote,timeout,reviewSheet
  pane.innerHTML='<div class="orderHeader"><b>'+esc(src.label)+' → '+esc(dst.label)+'</b><button id="hideOrder" aria-label="'+t('close')+'">×</button></div>'+
    '<div class="orderField"><label for="poolAmount">'+t('pay')+'</label><div><input id="poolAmount" inputmode="decimal" autocomplete="off" placeholder="0" maxlength="38">'+
    '<b>'+esc(src.label)+'</b></div></div><div class="orderField"><label for="poolReceive">'+t('estimatedOut')+'</label>'+
    '<div><output id="poolReceive" aria-live="polite">—</output><b>'+esc(dst.label)+'</b></div></div>'+
    '<div class="orderSlippage"><span>'+t('poolSlippage')+'</span><div class="dFilters">'+[10,50,100].map(n=>
      '<button data-bps="'+n+'" aria-pressed="'+(n===bps)+'">'+percent(n/100)+'</button>').join('')+'</div></div>'+
    '<div id="orderTerms"></div><div id="orderOptions"></div><div id="orderFeedback" role="status"></div>'+
    btn('poolSubmit','enterAmount','', 'main wide')+
    (ui.preview?msg('oSimulated'):'')+riskNote+
    (!path.enabled?msg('oUnsupported'):'')+
    (src.label==='WUGNOT'&&!ui.preview?nav('swap','oWrap'):'')
  const field=$('poolAmount'),submit=$('poolSubmit')
  const read=()=>field.value.trim().replace(',','.')
  const valid=run=>mounted()&&sequence===run&&key===ui.key&&field.isConnected
  const getMin=q=>line('minOut',cash(minimum(q.out,bps),dst))
  function dirty(){
    clearTimeout(timeout)
    sequence++
    quote=null
    $('orderFeedback').replaceChildren()
    $('orderTerms').replaceChildren()
    $('orderOptions').replaceChildren()
    $('poolReceive').textContent='—'
    submit.textContent=t('enterAmount')
    submit.disabled=true
    if(!read())return
    try{
      toUnits(read(),src.d)
      submit.disabled=false
      submit.textContent=t('quoteNow')
    }catch{$('orderFeedback').textContent=t('oAmount')+' '+number(src.d)}
  }
  function terms(q){
    const diff=quoteComparison(spot(),q,side,src,dst)
    const other=options(p,pairs(),key,side,q)
    $('orderTerms').innerHTML=getMin(q)+
      (diff===null?'':line('poolDiff',percent(diff,2)))+(diff!==null&&diff< -3?warn('wideDifference'):'')+
      '<div class="orderFees">'+fees(q)+'</div><small>'+t('oHead')+' #'+number(q.height)+' · '+formatTime(q.time)+' · '+t('oExpires')+' '+formatTime(q.time+45)+'</small>'+recentCosts(costs())
    $('orderOptions').innerHTML=other.length?'<h3>'+t('oOther')+'</h3>'+other.map(r=>{
      const better=BigInt(r.out)>BigInt(q.out)
      return '<button data-tier="'+r.id+'" class="'+(better?'prefer':'')+'"><span>'+percent(r.fee/10000)+'</span><b>'+cash(r.out,dst)+'</b>'+
        '<span>'+t(better?'oBetter':'oSelect')+' →</span></button>'
    }).join(''):''
    for(const b of $('orderOptions').querySelectorAll('button'))b.onclick=()=>switchTo(b.dataset.tier,read())
  }
  function expire(){
    // Replace only this estimate. Never interrupt an already-open wallet prompt.
    if(reviewSheet===ui.sheet&&$('sheet').open&&!ui.busy)sheet(t('reviewSwap'),warn('expired'))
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
      $('orderFeedback').innerHTML=warn(e.message==='quote'?'oNoQuote':err(e))
      submit.textContent=t('refreshPrice')
    }finally{if(valid(run))submit.disabled=false}
  }
  async function review(){
    const run=sequence,who=ui.address,q=quote,raw=read()
    try{
      verifyPoolQuote(p,key,side,raw,q)
      const diff=quoteComparison(spot(),q,side,src,dst)
      const body=line('networkLabel',networkName()+' · '+esc(q.chain))+
        line('pay',cash(q.in,src))+line('estimatedOut',cash(q.out,dst))+getMin(q)+
        line('poolSlippage',percent(bps/100))+fees(q)+recentCosts(costs())+line('oHead','#'+number(q.height)+' · '+formatTime(q.time))+
        line('deadline',formatTime(q.time+120))+paths(path)+msg('minHelp')+
        (diff!==null&&diff< -3?warn('wideDifference'):'')+
        riskNote+(!path.enabled?warn('oUnsupported'):'')
      if(ui.preview||!path.enabled||!ui.connected){
        reviewSheet=sheet(t('reviewSwap'),body+(ui.preview?msg('previewRead'):path.enabled?btn('connectPool','adena','wallet','main wide'):''))
        on('connectPool',openIdentity)
        return
      }
      const seq=sheet(t('reviewSwap'),waiting())
      let balance
      try{
        balance=await api('pool-funds',{chain:key,pool:p.id,side,address:who})
      }catch(e){
        if(seq===ui.sheet)sheet(t('reviewSwap'),warn(err(e)))
        return
      }
      if(ui.sheet!==seq)return
      if(!valid(run)||quote!==q||read()!==raw)throw Error('expired')
      if(!ui.connected||ui.address!==who)throw Error('walletChanged')
      verifyFunds(balance,who,key,p,src,q)
      const order={p,key,side,raw,q,who,bps}
      const preview=poolPlan({...order,accepted:true})
      reviewSheet=sheet(t('reviewSwap'),body+line('balance',cash(balance.available,src))+msg('approval')+
        '<details class="notes"><summary>'+t('messages')+' · 2</summary><pre>'+esc(JSON.stringify(preview.messages,null,2))+'</pre></details>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+
        (path.unreviewed?'<label class="orderConsent"><input type="checkbox" id="orderConsent">'+t('oConsent')+'</label>':'')+
        btn('signPool','walletReview','wallet','main wide'))
      const sign=$('signPool'),risk=$('orderConsent')
      sign.disabled=!!risk
      if(risk)risk.onchange=()=>{sign.disabled=!risk.checked}
      sign.onclick=()=>{
        const accepted=!!risk?.checked
        if(!valid(run)||!ui.connected||who!==ui.address||quote!==q||read()!==raw||now()>q.time+45||ui.preview)
          return sheet(t('reviewSwap'),warn('expired'))
        if(path.unreviewed&&!accepted)return
        walletSubmit(()=>{
          if(!valid(run)||ui.preview||read()!==raw||q!==quote)throw Error('expired')
          verifyFunds(balance,who,key,p,src,q)
          return poolPlan({...order,accepted})
        },()=>{
          if(mounted())dirty()
          window.dispatchEvent(new Event('after-trade'))
        })
      }
    }catch(e){
      if($('sheet').open)sheet(t('reviewSwap'),warn(err(e)))
      else if(valid(run))$('orderFeedback').innerHTML=warn(err(e))
    }
  }
  submit.onclick=()=>quote?review():request()
  field.oninput=dirty
  field.onkeydown=e=>{if(e.key==='Enter'&&!quote)submit.click()}
  on('hideOrder',close)
  for(const b of pane.querySelectorAll('[data-bps]'))b.onclick=()=>{
    bps=Number(b.dataset.bps)
    for(const x of pane.querySelectorAll('[data-bps]'))x.setAttribute('aria-pressed',String(x===b))
    if(quote)terms(quote)
  }
  field.value=amount||''
  dirty()
  field.focus({preventScroll:true})
  if(amount)await request()
}
