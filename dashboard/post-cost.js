// The server simulates text of the same length. No draft, digest, key or
// wallet identifier is sent to the price provider or the estimate endpoint.
import {api,formatTime,number,t,ui,value} from './widgets.js'

const now=()=>Date.now()/1000
const units=x=>value(x)+' TEST GNOT'
let lastRate,priceRequest,expireRate,refreshAt=0

function currency(){
  try{
    const selected=localStorage.getItem('leaf.currency')
    if(['krw','usd','eur'].includes(selected))return selected
  }catch{}
  return ui.lang==='ko'?'krw':ui.lang==='en'?'usd':'eur'
}
function rate(){
  if(priceRequest)return priceRequest
  if(now()<refreshAt)return Promise.resolve()
  priceRequest=api('fiat',undefined,6000).then(data=>{
    if(data.asset==='gno-land'&&data.provider==='CoinGecko'&&!data.cachedStale&&!data.delayed&&
      Number.isSafeInteger(data.time)&&Math.abs(now()-data.time)<=300){
      lastRate=data
      refreshAt=Math.min(now()+150,data.time+300)
    }else lastRate=null
  }).catch(()=>{lastRate=null}).finally(()=>{
    if(!lastRate)refreshAt=now()+30
    priceRequest=null
  })
  return priceRequest
}
function showRate(card){
  if(!card.isConnected)return
  const iso=currency(),p=lastRate?.prices?.[iso]?.price
  const valid=Number.isFinite(p)&&p>0&&p<1e12&&Math.abs(now()-lastRate.time)<=300
  for(const el of card.querySelectorAll('[data-cash]')){
    const amount=p*Number(el.dataset.cash)/1e6
    el.textContent=valid?'≈ '+number(amount,{style:'currency',currency:iso,currencyDisplay:'narrowSymbol',
      minimumFractionDigits:2,maximumFractionDigits:iso==='krw'?2:6}):''
  }
  card.querySelector('.postRate').textContent=valid?'CoinGecko · '+formatTime(lastRate.time,true):''
  // Do not leave an expired conversion in a review kept open. The dev limit
  // never depends on fiat or on the availability of the provider.
  clearTimeout(expireRate)
  if(valid)expireRate=setTimeout(()=>{
    const current=document.querySelector('#sheet .postCost')
    if(current)showRate(current)
  },Math.max(200,(lastRate.time+301-now())*1000))
}
function display(el,q,review){
  if(!el?.isConnected)return
  const amount=q.fee+q.deposit
  const row=(label,key,sum)=>'<div><dt>'+t(label)+'</dt><dd data-cost="'+key+'">'+value(sum)+'</dd>'+
    '<dd data-cash="'+sum+'"></dd></div>'
  el.innerHTML='<div class="postCost" data-slot="'+q.slot+'">'+
    '<b>'+t('fNeeded')+'</b><div class="costTop"><strong data-cost="total">'+units(amount)+'</strong>'+
    '<b class="postFiat" data-cash="'+amount+'"></b></div>'+
    '<dl class="costRows">'+row('gasFee','fee',q.fee)+row('fDeposit','deposit',q.deposit)+
    (review?row('fMaximum','maximum',q.fee+q.cap):'')+'</dl>'+
    (q.newPage?'<p class="newSlot">'+t('fNewSlot')+'</p>':'')+
    '<p>'+t(review?'fCostDetails':'fTestOnly')+'</p><small class="postRate"></small></div>'
  const card=el.firstElementChild
  rate().then(()=>showRate(card))
}
function valid(q){
  return q&&['slot','fee','deposit','cap'].every(k=>Number.isSafeInteger(q[k]))&&
    [0,1].includes(q.newPage)&&q.slot>=0&&q.slot<1e12&&q.fee>0&&q.fee<=30000&&q.deposit>0&&q.cap>=q.deposit&&q.cap<=600000
}
export function costs(out,read){
  let key='',pending=null,timer,serial=0,ready=null,seen=0
  rate()
  async function load(){
    clearTimeout(timer)
    timer=null
    if(!key||!out.isConnected)return null
    if(ready&&now()-seen<15)return ready
    if(pending)return pending
    const request=serial
    out.textContent=t('fEstimating')
    pending=read(key).then(q=>{
      if(request!==serial||!out.isConnected)return null
      if(!valid(q))throw Error('estimate')
      ready=q
      seen=now()
      display(out,q,false)
      return q
    }).catch(error=>{
      if(request===serial&&out.isConnected){
        ready=null
        out.textContent=t(error.message==='rate'?'rate':'fNoEstimate')
      }
      return null
    }).finally(()=>{if(request===serial)pending=null})
    return pending
  }
  return {
    change(board,topic,titleBytes,bodyBytes){
      const next=bodyBytes?'estimate/'+[board,topic,titleBytes,bodyBytes].join('/'):''
      if(next===key&&((ready&&now()-seen<15)||pending||timer))return
      ++serial
      clearTimeout(timer)
      key=next
      pending=ready=null
      if(!key){out.textContent=t('fDraftCost');return}
      out.textContent=t('fEstimating')
      timer=setTimeout(load,ui.saver?750:480)
    },
    load,
    review:(el,q)=>display(el,q,true)
  }
}
