// Display only. Use the board's direct GNOT price in both directions, never
// the rounded headline, chart, pool, market cap or a previous conversion.
import {$,ui,t,chainId,featureCSS,number} from './widgets.js'
import {delayed,fiatPrice} from './prices.js'
import {units as swapUnits} from './chain-data.js'

const copy={
  en:{
    title:'GNOT converter',unit:'Direction',amount:'Amount',estimate:'Estimated value',
    action:'Quote {n} WUGNOT → GNS',wrapped:'WUGNOT is wrapped GNOT. This quote won’t wrap or spend funds.',
    enter:'Enter a GNOT or µGNOT amount for a WUGNOT quote.',
    hint:'Omit thousands separators (e.g. {n}).',
    invalid:'Enter zero or more, with up to {n} decimal places.',
    integer:'Enter a whole number of zero or more.',large:'Amount too large.',
    missing:'No GNOT price in {n}.',late:'Price delayed. Conversion paused.',under:'Less than {n}'
  },
  ko:{
    title:'GNOT 환산기',unit:'환산 방향',amount:'수량',money:'금액',estimate:'예상 환산값',
    action:'{n} WUGNOT → GNS 견적 보기',wrapped:'WUGNOT은 래핑된 GNOT입니다. 견적을 조회해도 래핑이나 결제는 이루어지지 않아요.',
    enter:'WUGNOT 견적을 보려면 GNOT 또는 µGNOT 수량을 입력하세요.',
    hint:'{n}처럼 자릿수 구분 없이 입력하세요.',
    invalid:'0 이상의 값을 소수점 아래 {n}자리까지 입력하세요.',
    integer:'0 이상의 정수를 입력하세요.',large:'입력한 값이 너무 커요.',
    missing:'{n} 기준 GNOT 시세를 불러올 수 없어요.',late:'시세 갱신이 늦어져 환산을 잠시 멈췄어요.',under:'{n} 미만'
  },
  fr:{
    title:'Convertisseur GNOT',unit:'Sens',amount:'Montant',estimate:'Estimation',
    action:'Estimer {n} WUGNOT → GNS',wrapped:'Le WUGNOT est la version enveloppée du GNOT. Aucun fonds n’est converti ni dépensé.',
    enter:'Pour une estimation en WUGNOT, saisissez un montant en GNOT ou en µGNOT.',
    hint:'Saisissez le nombre sans séparateur de milliers, par exemple {n}.',
    invalid:'Saisissez un montant positif ou nul avec au plus {n} décimales.',
    integer:'Saisissez un entier positif ou nul.',large:'Montant trop élevé.',
    missing:'Cours du GNOT en {n} indisponible.',late:'Cours en retard. Conversion suspendue.',under:'Moins de {n}'
  },
  de:{
    title:'GNOT-Rechner',unit:'Richtung',amount:'Betrag',estimate:'Schätzwert',
    action:'Kurs für {n} WUGNOT → GNS',wrapped:'WUGNOT ist die verpackte Form von GNOT. Es wird nichts umgewandelt oder ausgegeben.',
    enter:'Für eine WUGNOT-Kursabfrage einen Betrag in GNOT oder µGNOT eingeben.',
    hint:'Zahl ohne Tausendertrennzeichen eingeben, z. B. {n}.',
    invalid:'Betrag ab null mit höchstens {n} Nachkommastellen eingeben.',
    integer:'Ganze Zahl ab null eingeben.',large:'Betrag zu hoch.',
    missing:'Kein GNOT-Kurs in {n} verfügbar.',late:'Kurs verzögert. Umrechnung pausiert.',under:'Weniger als {n}'
  },
  es:{
    title:'Conversor de GNOT',unit:'Dirección',amount:'Importe',estimate:'Valor estimado',
    action:'Cotizar {n} WUGNOT → GNS',wrapped:'WUGNOT es la versión envuelta de GNOT. La consulta no convierte ni gasta fondos.',
    enter:'Para cotizar en WUGNOT, introduce un importe en GNOT o µGNOT.',
    hint:'Escribe el importe sin separar los miles, por ejemplo {n}.',
    invalid:'Indica un importe igual o superior a cero con un máximo de {n} decimales.',
    integer:'Indica un número entero igual o superior a cero.',large:'Importe demasiado alto.',
    missing:'Precio de GNOT en {n} no disponible.',late:'Precio retrasado. Conversión en pausa.',under:'Menos de {n}'
  }
}

const maxMicro=9223372036854775807n
const places={gnot:6,ugnot:0,fiat:18}
function parse(text,unit,decimal){
  const match=/^(\d{1,25})(?:([.,])(\d{1,18}))?$/.exec(text.replace(/^[.,]/,'0$&'))
  if(!match)return null
  const [,whole,mark,fraction='']=match
  // Allow a second keyboard locale, except an ambiguous grouped "1,234".
  if(fraction.length>places[unit]||mark!==decimal&&fraction.length===3&&BigInt(whole))return null
  return BigInt(whole+fraction.padEnd(places[unit],'0'))
}

// Keep copyable numbers ungrouped. A pasted thousands separator can be
// interpreted as a decimal separator by other amount fields.
function plain(value,scale,decimal){
  const digits=String(value).padStart(scale+1,'0')
  const fraction=digits.slice(-scale).replace(/0+$/,'')
  return digits.slice(0,-scale)+(fraction?decimal+fraction:'')
}

// A native quantity is independent of the display price. The shortcut has
// a stricter input range than the converter. Never quote a rounded result.
function quoteAmount(key,n){
  if(!['gnot','ugnot'].includes(key)||!n||n>maxMicro)return ''
  try{
    if(swapUnits(plain(n,6,'.'))===n)return String(n)
  }catch{}
  return ''
}

function estimate(amount,price,reverse,code,words,decimal){
  const unit=reverse?'GNOT':code
  if(amount===0n)return '0 '+unit
  // The JSON number's decimal spelling may use an exponent. Keep the
  // input exact in µGNOT or 10^-18 units of fiat and round only the result.
  const [mantissa,exponent=0]=String(price).split('e')
  const [whole,part='']=mantissa.split('.')
  const numerator=BigInt(whole+part)*10n**12n
  const denominator=10n**BigInt(part.length-Number(exponent))
  const n=amount*(reverse?denominator:numerator)
  let d=reverse?numerator:denominator
  if(reverse&&n>d*maxMicro)return null
  // Retain at least six fractional places and extra digits for tiny fiat.
  const trim=reverse?0:Math.min(12,Math.max(0,String(n/d).length-7))
  d*=10n**BigInt(trim)
  const digits=reverse?6:18-trim
  const value=plain(n<d?1n:(n+d/2n)/d,digits,decimal)+' '+unit
  return n<d?words.under.replace('{n}',value):'≈ '+value
}

function quote(board,iso,words){
  if(board===undefined)return {note:t('loading')}
  const source=board?.fiat,price=fiatPrice(source,iso)?.price
  if(!price||board.chain!==chainId()||source.asset!=='gno-land'||source.provider!=='CoinGecko'){
    return {note:words.missing.replace('{n}',iso.toUpperCase())}
  }
  return delayed(source,300)?{note:words.late}:{price}
}

const write=(el,text)=>{if(el.textContent!==text)el.textContent=text}
const mounted=new WeakMap()
// Keep only input text for the next language render or a direct trip through
// Swap. The screen version excludes intervening routes and network changes.
let editDraft
$('lang')?.addEventListener('change',event=>{
  const input=$('convertAmount')
  const lang=event.target.value==='auto'?document.documentElement.dataset.browser:event.target.value
  editDraft=input&&lang!==ui.lang&&!input.hasAttribute('aria-invalid')&&input.value.length<=44?
    {lang,version:ui.version+1,raw:input.value,unit:$('convertUnit').value,needsEdit:input.hasAttribute('data-needs-edit')}:null
},true)
function mount(source){
  featureCSS('details')
  const words=copy[ui.lang]||copy.en
  const decimal=new Intl.NumberFormat(ui.lang).formatToParts(1.5).find(x=>x.type==='decimal').value
  source.insertAdjacentHTML('afterend',
    '<section id="gnotConvert" aria-labelledby="convertTitle">'+
    '<div class="row"><h3 id="convertTitle">'+words.title+'</h3><small id="convertUnits"></small></div>'+
    '<div class="convertFields">'+
      '<label for="convertAmount"><span id="convertLabel"></span><span id="convertSource" class="sr-only"></span>'+
        '<input id="convertAmount" class="entry" value="1" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-describedby="convertHint convertStatus priceSource"></label>'+
      '<label for="convertUnit">'+words.unit+'<select class="entry" id="convertUnit">'+
        '<option value="gnot"></option><option value="ugnot"></option><option value="fiat"></option></select></label>'+
      '<div><label for="convertOutput">'+words.estimate+'</label>'+
        '<output id="convertOutput" for="convertAmount convertUnit currency" aria-live="polite" aria-atomic="true">'+
          '<span id="convertResult"></span><small id="convertStatus"></small></output></div>'+
    '</div><div class="convertNext"><div><small id="convertHint"></small><small id="convertQuoteNote"></small></div>'+
    '<button type="button" id="convertQuote" class="secondary" aria-describedby="convertQuoteNote" hidden disabled></button></div></section>')
  const input=$('convertAmount'),unit=$('convertUnit'),button=$('convertQuote'),version=ui.version
  if(editDraft?.version===ui.version&&editDraft.lang===ui.lang&&ui.key==='main'){
    unit.value=editDraft.unit
    input.value=editDraft.raw.replace(/[.,]/,decimal)
    input.toggleAttribute('data-needs-edit',editDraft.needsEdit)
  }
  editDraft=null
  let board,iso,shown=''
  function refresh(){
    const key=unit.value,reverse=key==='fiat',code=iso.toUpperCase()
    const raw=input.value.trim(),n=parse(raw,key,decimal)
    const {price,note}=quote(board,iso,words)
    let error='',result=''
    const partial=document.activeElement===input&&key!=='ugnot'&&/^\d*[.,]$/.test(raw)
    if(raw&&n===null&&!partial)error=key==='ugnot'?words.integer:words.invalid.replace('{n}',places[key])
    else if(n!==null){
      if(!reverse&&n>maxMicro)error=words.large
      else if(price){
        result=estimate(n,price,reverse,code,words,decimal)
        if(result===null)error=words.large
      }
    }
    if(error)input.setAttribute('aria-invalid','true')
    else input.removeAttribute('aria-invalid')
    // Exact unit conversion remains useful for CSV amounts without a feed.
    const micro=reverse?1n:n
    let equivalent=''
    if(micro!==null&&micro<=maxMicro){
      const units=micro+' µGNOT',coins=plain(micro,6,decimal)+' GNOT'
      equivalent=key==='gnot'?coins+' = '+units:units+' = '+coins
    }
    write($('convertUnits'),equivalent)
    write($('convertResult'),result||(!error&&!note?'—':''))
    write($('convertStatus'),error||note||'')
    const needsEdit=input.hasAttribute('data-needs-edit')
    shown=needsEdit?'':quoteAmount(key,n)
    button.hidden=!shown
    button.disabled=!shown
    write(button,shown?words.action.replace('{n}',plain(n,6,decimal)):'')
    write($('convertQuoteNote'),shown?words.wrapped:reverse||needsEdit?words.enter:'')
  }
  function labels(){
    const micro=unit.value==='ugnot'
    const label=unit.value==='fiat'&&words.money||words.amount
    input.inputMode=micro?'numeric':'decimal'
    write($('convertLabel'),label)
    write($('convertSource'),' ('+(unit.value==='fiat'?iso.toUpperCase():micro?'µGNOT':'GNOT')+')')
    write($('convertHint'),words.hint.replace('{n}',number(micro?1234:1234.56,{useGrouping:false})))
    refresh()
  }
  input.oninput=()=>{
    input.toggleAttribute('data-needs-edit',unit.value==='fiat')
    refresh()
  }
  input.onblur=refresh
  unit.onchange=()=>{
    // A fiat draft never becomes a native quote by changing its label.
    if(unit.value==='fiat')input.setAttribute('data-needs-edit','')
    labels()
  }
  button.onclick=event=>{
    if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.button!==0||
       button.disabled||!button.isConnected||ui.busy||ui.key!=='main'||ui.view!=='prices'||
       ui.version!==version||!['#prices','#signals'].includes(location.hash))return
    const current=quoteAmount(unit.value,parse(input.value.trim(),unit.value,decimal))
    if(!current||current!==shown||input.hasAttribute('data-needs-edit'))return refresh()
    button.disabled=true
    // The return visit restores the original denomination, never a trading
    // instruction. Neither value is placed in the URL or browser storage.
    editDraft={lang:ui.lang,version:version+2,raw:input.value.trim(),unit:unit.value,needsEdit:false}
    ui.quoteIntent={key:ui.key,units:current,at:Date.now()}
    location.hash='swap'
  }
  return (latest,currency)=>{
    board=latest
    if(iso===currency)return refresh()
    iso=currency
    const code=iso.toUpperCase()
    write(unit.options[0],'GNOT → '+code)
    write(unit.options[1],'µGNOT → '+code)
    write(unit.options[2],code+' → GNOT')
    labels()
  }
}

// Keep the active input, IME composition and caret across polling. A new
// page owns a new source node. No amount or quote is saved to storage.
export function convertPrices(board,iso){
  const source=$('priceSource')
  if(!source)return
  if(!mounted.has(source))mounted.set(source,mount(source))
  mounted.get(source)(board,iso)
}
