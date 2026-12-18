// Shared by verified GnoSwap quotes only. The dev practice pool has its own UI.
import {$,ui,t,esc,on,icon,btn,sheet,closeSheet,line,warn,msg,number,scaled,formatTime,networkName} from './widgets.js'
import {chains,minimum} from './chain-data.js'

const labels={
  en:{gap:'Estimate − minimum',expires:'Quote expires',deadline:'Swap deadline',invert:'Invert average rate',
    source:'From the converter',wrapped:'No GNOT was wrapped.',retry:'Couldn’t use the converter amount. Enter a new amount.',
    separate:'Gas and any storage deposit are paid separately in GNOT.'},
  ko:{gap:'예상 수령량 − 최소 수령량',expires:'견적 만료',deadline:'거래 만료',invert:'평균 교환 비율 뒤집기',
    source:'환산기에서 가져온 수량',wrapped:'GNOT을 래핑하지 않았어요.',retry:'환산기 수량을 가져올 수 없어요. 수량을 다시 입력해 주세요.',
    separate:'가스비는 GNOT으로 따로 내며 저장 보증금도 필요할 수 있어요.'},
  fr:{gap:'Estimation − minimum',expires:'Estimation valable jusqu’à',deadline:'Échéance de l’échange',invert:'Inverser le taux moyen',
    source:'Depuis le convertisseur',wrapped:'Aucun GNOT n’a été converti.',retry:'Montant du convertisseur indisponible. Saisissez un nouveau montant.',
    separate:'Les frais de gaz et le dépôt de stockage éventuel se paient à part, en GNOT.'},
  de:{gap:'Schätzung − Minimum',expires:'Kurs gültig bis',deadline:'Tauschfrist',invert:'Durchschnittskurs umkehren',
    source:'Aus dem Umrechner',wrapped:'Es wurden keine GNOT umgewandelt.',retry:'Betrag aus dem Umrechner nicht verfügbar. Bitte neu eingeben.',
    separate:'Gasgebühren und eine mögliche Speicherkaution fallen separat in GNOT an.'},
  es:{gap:'Estimación − mínimo',expires:'Vence la cotización',deadline:'Plazo del intercambio',invert:'Invertir el tipo medio',
    source:'Del conversor',wrapped:'No se ha convertido ningún GNOT.',retry:'Importe del conversor no disponible. Introduce un nuevo importe.',
    separate:'El gas y el posible depósito de almacenamiento se pagan aparte en GNOT.'}
}
const text=()=>labels[ui.lang]||labels.en
const percent=bps=>scaled(bps,2)+'%'
export const cash=(amount,token)=>scaled(amount,token.d)+' '+esc(token.label)

// Keep the converter's micro-units exact through the editable, localized field.
export function fromConverter(input,intent){
  const {key,units,at}=intent||{}
  const now=Date.now(),copy=text()
  const valid=key===ui.key&&Object.hasOwn(chains,key)&&Number.isSafeInteger(at)&&at<=now&&now-at<=60000&&
    typeof units==='string'&&/^[1-9]\d{0,17}$/.test(units)
  if(valid){
    const digits=units.padStart(7,'0')
    const fraction=digits.slice(-6).replace(/0+$/,'')
    input.value=digits.slice(0,-6)+(fraction?number(1.1)[1]+fraction:'')
  }
  const source=document.createElement(valid?'b':'span')
  source.id='swapSource'
  source.textContent=valid?copy.source+' · '+input.value+' WUGNOT · '+copy.wrapped:copy.retry
  $('swapContext').append(source)
  input.focus()
  input.select()
  return valid
}

// Round only the displayed ratio. Keep the original units for both directions,
// and use a bound if even 18 places would hide a positive amount.
function rate(out,input,from,to){
  const a=BigInt(out)*10n**BigInt(from.d)
  const b=BigInt(input)*10n**BigInt(to.d)
  const d=Math.min(18,Math.max(8,8+String(b).length-String(a).length))
  const n=a*10n**BigInt(d)
  const value=n<b?'&lt; '+scaled(1,d):(n%b?'≈ ':'= ')+scaled((n+b/2n)/b,d)
  return '1 '+esc(from.label)+' '+value+' '+esc(to.label)
}

export function rateButton(box,q,src,dst){
  const button=box.querySelector('.swapRate')
  let inverse=false
  function draw(){
    const value=inverse?rate(q.in,q.out,dst,src):rate(q.out,q.in,src,dst)
    button.innerHTML='<span>'+value+'</span>'+icon('transfer',15)+'<span class="sr-only"> · '+text().invert+'</span>'
    button.title=text().invert
  }
  button.onclick=()=>{inverse=!inverse;draw()}
  draw()
}

function floor(q,dst,bps){
  // Use the same upward-rounded minimum as the wallet plan, including for
  // indivisible tokens. The gap is an allowance and is never a separate fee.
  const min=minimum(q.out,bps),gap=BigInt(q.out)-BigInt(min)
  return line('minOut',cash(min,dst))+line(text().gap,cash(gap,dst))
}

export function updateLimits(box,status,q,dst,bps,wide){
  box.querySelector('.swapLimits').innerHTML=floor(q,dst,bps)
  status.innerHTML='<span class="sr-only">'+t('estimatedOut')+' '+cash(q.out,dst)+' · '+
    t('minOut')+' '+cash(minimum(q.out,bps),dst)+' · '+text().expires+' '+formatTime(q.time+45)+'</span>'+
    (wide?warn('wideDifference'):'')
}

export function reviewTerms(q,src,dst,bps){
  return '<div class="swapSummary">'+line('networkLabel',networkName()+' · '+esc(q.chain))+
    (ui.preview?msg('previewRead'):'')+line('pay',cash(q.in,src))+line('estimatedOut',cash(q.out,dst))+
    '<div class="swapLimits">'+floor(q,dst,bps)+'</div>'+line('poolSlippage',percent(bps))+
    line(text().expires,formatTime(q.time+45))+line(text().deadline,formatTime(q.time+120))+'</div>'
}

export function retireReview(token,refresh,field){
  // Replacing another sheet or an active wallet prompt would interrupt its owner.
  if(token!==ui.sheet||!$('sheet').open||ui.busy)return
  sheet(t('reviewSwap'),'<p class="warning" id="swapExpired">'+t('expired')+'</p>'+
    btn('reloadQuote','refreshPrice','refresh','secondary wide'))
  $('dismiss').setAttribute('aria-describedby','swapExpired')
  $('dismiss').focus({preventScroll:true})
  on('reloadQuote',e=>{
    closeSheet()
    if(!field.isConnected)return
    if(!e.detail)field.focus({preventScroll:true})
    refresh()
  })
}

// The shortcut is pinned to the 0.30% tier. Unlike direct pool orders, its
// response does not include a router rate. Surface the known tier, not a total.
const shortcutFees=()=>'<p class="hint">'+t('poolNote')+' '+text().separate+'</p>'
const token=label=>({label,d:6})
export function shortcutReview(q,asset,buy,bps){
  return reviewTerms(q,token(asset),token(buy),bps)+shortcutFees()+
    (Number(q.poolDifference)<-3?warn('wideDifference'):'')+msg('minHelp')
}

export function showShortcut(q,asset,buy,bps,select,refresh){
  const box=$('quoteTerms'),src=token(asset),dst=token(buy)
  const diff=String(q.poolDifference??'').trim()?Number(q.poolDifference):NaN
  box.innerHTML='<div class="row rate"><button type="button" class="text-button swapRate"></button>'+
    '<button id="renew" class="text-button" title="'+t('refreshPrice')+'">'+icon('refresh',15)+text().expires+' '+formatTime(q.time+45)+
    '<span class="sr-only"> · '+t('refreshPrice')+'</span></button></div><div class="swapLimits"></div>'+
    '<details class="orderDetail" '+(ui.view==='swap'?'open':'')+'><summary>'+t('swapSettings')+' · <span id="quoteSlip"></span></summary>'+
    '<div class="kv"><span id="swapSlipLabel">'+t('poolSlippage')+'</span><div class="segment" role="group" aria-labelledby="swapSlipLabel">'+
    [10,50,100].map(n=>'<button data-slip="'+n+'">'+percent(n)+'</button>').join('')+'</div></div>'+
    (Number.isFinite(diff)?line('poolDiff',number(diff,{maximumFractionDigits:3,signDisplay:'exceptZero'})+'%'):'')+
    shortcutFees()+msg('minHelp')+'</details>'
  rateButton(box,q,src,dst)
  on('renew',e=>{
    if(!e.detail)$('sellAmount').focus({preventScroll:true})
    refresh()
  })
  const choices=box.querySelectorAll('[data-slip]')
  function update(limit){
    for(const b of choices)b.setAttribute('aria-pressed',String(Number(b.dataset.slip)===limit))
    $('quoteSlip').textContent=percent(limit)
    updateLimits(box,$('tradeError'),q,dst,limit,diff< -3)
  }
  for(const b of choices)b.onclick=()=>{
    const limit=Number(b.dataset.slip)
    select(limit)
    update(limit)
  }
  update(bps)
}
