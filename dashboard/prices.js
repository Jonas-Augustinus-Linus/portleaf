import {$,ui,t,nav,ext,on,btn,msg,waiting,failure,formatTime,api,chainId,label,number,currencySelect,displayCurrency,chooseCurrency,followPool} from './widgets.js'

let nextChart=0
let iso,renderDetails,range='1',selected,history,serial=0,auto=0
const now=()=>Date.now()/1000
export const fmt=v=>number(Number(v),{maximumSignificantDigits:7})
const cash=(v,d=iso==='krw'?3:6)=>number(v,{style:'currency',currency:iso,minimumFractionDigits:2,
  maximumFractionDigits:v<10**-d?10:d,notation:v<1e-10?'scientific':undefined})
const day=time=>new Date(time*1000).toLocaleDateString(ui.lang,{month:'short',day:'numeric'})
const moneyURL='https://www.coingecko.com/en/coins/gno-land'
export const poolLabel=n=>number(n*5)+' '+t('minutes')+' · '+t('poolTrend')
const spinner=()=>'<span class="plotStatus">'+t('loading')+'</span>'
export const delayed=(x,age)=>!!x.delayed||!!x.cachedStale||Math.abs(now()-x.time)>age
export function fiatPrice(m,iso){
  const row=m?.prices?.[iso]
  if(!Number.isFinite(row?.price)||row.price<=0||row.price>=1e12||
     !Number.isSafeInteger(m.time)||m.time<=0||m.time>now()+60)return
  if((m.provider!==undefined||m.asset!==undefined)&&(m.provider!=='CoinGecko'||m.asset!=='gno-land'))return
  return row
}
export const when=(x,age,late=delayed(x,age))=>'<span data-price-until="'+(Number(x.time)+age)+'" class="'+(late?'late':'')+'">'+(late?t('delayed')+' · ':'')+formatTime(x.time,true)+'</span>'
export function priceClock(){
  if(selected)renderDetails?.(selected,iso,true)
  for(const el of document.querySelectorAll('[data-price-until]:not(.late)')){
    if(now()>Number(el.dataset.priceUntil)){
      el.classList.add('late')
      el.prepend(t('delayed')+' · ')
    }
  }
}

export function pricesPanel(details){
  renderDetails=details
  iso=displayCurrency()
  selected=undefined
  history=null
  nextChart=0
  serial++
  return '<section class="panel assetFocus" id="oracle"><div class="row boardHead"><h2>'+label('GNOT')+
    (ui.key==='main'?'Gno.land <small>GNOT</small>':'GnoSwap <small>Onyx</small>')+'</h2>'+
    (ui.key==='main'?currencySelect():nav('dex','seePools'))+'</div>'+
    '<div class="priceHead"><div id="money">'+waiting()+'</div><div id="timeChoice"></div></div>'+
    (ui.key==='main'?'<div id="marketCap" class="sourcesLine"></div>':'')+
    '<div id="plot" class="plot">'+spinner()+'</div><div id="priceSource" class="sourcesLine"></div>'+
    '<div id="feedRows">'+waiting()+'</div></section>'
}

function trend(data,place,native=false,late=false){
  if(!place?.isConnected||!data||data.length<2)return
  const sliderId=place.id==='poolTrend'?'poolCursor':'priceCursor'
  const gradient='fill-'+sliderId
  const values=data.map(x=>Number(x[1]))
  if(!values.every(v=>v>0&&Number.isFinite(v)))return
  const min=Math.min(...values),max=Math.max(...values),span=max-min
  const start=data[0][0],end=data.at(-1)[0]
  if(end<=start)return
  const width=720,h=138
  const coords=data.map(([time,v])=>[((time-start)/(end-start)*(width-10)+5).toFixed(2),span?((1-(v-min)/span)*(h-23)+11).toFixed(2):h/2])
  const points=coords.map(c=>c.join(',')).join(' ')
  const tone=values.at(-1)<values[0]?'negative':'positive'
  const date=x=>range==='7'&&!native?day(x):formatTime(x).slice(0,5)
  const value=x=>native?fmt(x)+' GNS':cash(x)
  place.innerHTML='<div class="curve '+tone+'"><svg aria-hidden="true" viewBox="0 0 '+width+' '+h+'" preserveAspectRatio="none">'+
    '<defs><linearGradient id="'+gradient+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".18"/><stop offset="1" stop-color="currentColor" stop-opacity=".005"/></linearGradient></defs>'+
    '<path d="M5 32 H715 M5 70 H715 M5 108 H715" fill="none" stroke="#e1e8f0" stroke-dasharray="4 5"/>'+
    '<polygon points="5,'+h+' '+points+' 715,'+h+'" fill="url(#'+gradient+')"/>'+
    '<polyline points="'+points+'" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>'+
    '<path class="cursorLine" stroke="currentColor" stroke-dasharray="3 3" d="M715 0v138"/><circle class="cursorDot" cx="715" cy="'+coords.at(-1)[1]+'" r="4.5" fill="currentColor"/></svg>'+
    '<input type="range" min="0" max="'+(data.length-1)+'" value="'+(data.length-1)+'" aria-label="'+(native?poolLabel(data.length):t('priceCurve'))+'" id="'+sliderId+'"></div>'+
    '<div class="axis graphLabels"><span>'+date(start)+'</span><output class="cursorPrice" for="'+sliderId+'"></output><span>'+date(end)+'</span></div>'
  const slider=$(sliderId)
  function touch(){
    const i=+slider.value,[x,y]=coords[i],stamp=data[i][0]
    place.querySelector('.cursorLine').setAttribute('d','M'+x+' 0v138')
    place.querySelector('.cursorDot').setAttribute('cx',x)
    place.querySelector('.cursorDot').setAttribute('cy',y)
    const text=(late?t('delayed')+' · ':'')+value(values[i])+' · '+formatTime(stamp,!native&&range==='7')
    place.querySelector('output').textContent=text
    slider.setAttribute('aria-valuetext',text)
  }
  const hover=e=>{
    if(e.pointerType==='touch')return
    const box=slider.getBoundingClientRect()
    const x=(e.clientX-box.left)/box.width*width
    slider.value=coords.reduce((best,pt,i)=>Math.abs(pt[0]-x)<Math.abs(coords[best][0]-x)?i:best,0)
    touch()
  }
  slider.oninput=touch
  slider.onpointermove=hover
  slider.onpointerleave=()=>{if(document.activeElement!==slider){slider.value=data.length-1;touch()}}
  touch()
  return true
}

async function chart(retry=true){
  const turn=++serial,plot=$('plot'),unit=iso,span=range
  if(!plot||ui.key!=='main')return
  nextChart=Infinity
  if(!history||history.currency!==unit||history.days!==span)plot.innerHTML=spinner()
  try{
    const v=await api('chart?currency='+unit+'&days='+span)
    if(turn!==serial||!plot.isConnected||iso!==unit||range!==span)return
    if(v.currency!==unit||v.days!==span||v.asset!=='gno-land'||!Array.isArray(v.points)||v.points.length<2)throw Error()
    const late=v.cachedStale||now()-v.time>3600
    if(!trend(v.points,plot,false,late))throw Error()
    history=v
    nextChart=now()+(late?60:300)
  }catch(e){
    if(turn!==serial||!plot.isConnected)return
    if(e.retryAfter){
      nextChart=now()+e.retryAfter+.25
      const matching=history?.currency===unit&&history.days===span&&now()-history.time<3600
      if(matching)trend(history.points,plot,false,true)
      else plot.innerHTML=''
      const note=document.createElement('div')
      note.id='chartResume'
      note.className=matching?'hint':'plotStatus'
      note.setAttribute('role','status')
      note.textContent=t('chartResume')+' '+formatTime(Math.ceil(nextChart))
      plot.append(note)
      setTimeout(()=>{
        if(turn===serial&&plot.isConnected&&!document.hidden&&navigator.onLine!==false)chart()
      },1000*e.retryAfter+300)
      return
    }
    if(retry===true&&navigator.onLine!==false){
      setTimeout(()=>{if(turn===serial&&plot.isConnected)chart(false)},3200)
      return
    }
    nextChart=now()+60
    if(history?.currency===unit&&history.days===span&&now()-history.time<3600){
      trend(history.points,plot,false,true)
      return
    }
    history=null
    plot.innerHTML='<div class="zero"><p>'+t('noChart')+'</p>'+btn('plotAgain','retry','refresh','text-button')+'</div>'
    on('plotAgain',()=>chart())
  }
}

export function showNative(p,place=$('plot')){
  if(!p||!place)return
  const points=p.history.map((v,i)=>[p.observed-(p.history.length-1-i)*p.window,v])
  if(points.length>1)trend(points,place,true,p.historyStale||now()-p.observed>150)
  else place.innerHTML=msg('noChart')
}
function rows(){
  if(!selected)return renderDetails?.(selected,iso)
  const v=selected,p=v.pool,m=v.fiat,price=fiatPrice(m,iso)
  if(!$('money')||v.chain!==chainId())return
  if(ui.key==='main'){
    const delta=price?.change,source=$('priceSource')
    $('money').innerHTML=price?'<strong>'+cash(price.price)+'</strong>'+
      (!Number.isFinite(delta)?'':'<span class="change '+(delta<0?'negative':'positive')+'">'+number(delta,{signDisplay:'exceptZero',maximumFractionDigits:2})+'% <small>· '+t('dayRange')+'</small></span>'):msg('unavailable')
    if(!source.firstChild)source.innerHTML='<span>'+t('pricesFrom')+' '+ext(moneyURL,'CoinGecko')+'</span><span></span>'
    source.lastElementChild.innerHTML=price?when(m,300):''
    $('marketCap').innerHTML='<span>'+t('marketCap')+' · '+iso.toUpperCase()+'</span><b>'+
      (Number.isFinite(price?.marketCap)&&price.marketCap>0?number(price.marketCap,{style:'currency',currency:iso,maximumFractionDigits:0}):'—')+'</b>'
  }else{
    $('money').innerHTML=p?'<strong>'+fmt(p.spot)+'</strong><span>GNS / WUGNOT</span>':msg('unavailable')
    $('priceSource').innerHTML='<span>GnoSwap · '+t('testPrice')+'</span>'+(p?when(p,25):'')
    if(!$('priceCursor')||($('plot').dataset.height!==String(p?.observationHeight)&&document.activeElement!==$('priceCursor'))){
      if(p)showNative(p)
      else $('plot').innerHTML=msg('noChart')
      $('plot').dataset.height=String(p?.observationHeight)
    }
  }
  const id=/^[0-9a-f]{16}$/.test(p?.id)?p.id:''
  const quote=(base,output,other)=>'<a href="#dex'+(id?'/'+id:'')+'" class="priceRow" title="'+t('dex')+'">'+label(base)+'<b>'+base+'</b><strong>'+fmt(output)+' '+other+'</strong></a>'
  const feed=$('feedRows'),focused=feed.contains(document.activeElement),home=ui.view==='home'
  if(!focused||feed.querySelector('.load-error')||!!p!==!!feed.querySelector('.priceRow')){
    const action=home?nav('prices','viewPrice'):nav('dex','seePools')
    feed.innerHTML=(p?'<div class="pricePairs">'+quote('WUGNOT',p.spot,'GNS')+quote('GNS',1/Number(p.spot),'WUGNOT')+'</div>':'')+
      '<div class="pricesEnd"><span>GnoSwap · '+(p?'#'+number(p.height)+' · '+when(p,25):t('unavailable'))+'</span>'+
      (p?'':btn('priceRetry','retry','refresh','text-button'))+action+'</div>'
    if(id){
      const key=ui.key
      for(const a of feed.querySelectorAll('.priceRow'))a.onclick=e=>followPool(e,id,key)
    }
    on('priceRetry',()=>loadPrices(true))
    if(focused)feed.querySelector('a,button')?.focus({preventScroll:true})
  }
  renderDetails?.(v,iso)
}
export async function loadPrices(live=false){
  const version=ui.version,key=ui.key
  if(!$('oracle')||auto===version)return
  auto=version
  if(!live&&key==='main'){
    $('timeChoice').innerHTML='<div class="segment">'+['1','7'].map(k=>'<button data-days="'+k+'" aria-pressed="'+(range===k)+'">'+t(k==='1'?'dayRange':'weekRange')+'</button>').join('')+'</div>'
    for(const b of $('timeChoice').querySelectorAll('button'))b.onclick=()=>{
      range=b.dataset.days
      for(const x of $('timeChoice').querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b))
      chart()
    }
    $('currency').onchange=e=>{
      iso=chooseCurrency(e.target.value)
      rows()
      chart()
    }
    if(!selected)rows()
    chart()
  }else if(live&&key==='main'&&now()>=nextChart&&document.activeElement!==$('priceCursor'))chart()
  try{
    const data=await api('prices?chain='+key)
    if(version!==ui.version)return
    if(data.chain!==chainId())throw Error('wrongChain')
    selected=data
    rows()
  }catch(e){
    if(version!==ui.version)return
    if(selected){
      if(selected.pool)selected.pool.cachedStale=selected.pool.historyStale=true
      if(selected.fiat)selected.fiat.cachedStale=true
      rows()
    }else{
      selected=null
      rows()
      $('money').textContent='—'
      failure($('feedRows'),e,loadPrices)
      if($('poolRates'))failure($('poolRates'),e,loadPrices)
    }
  }finally{if(auto===version)auto=0}
}
