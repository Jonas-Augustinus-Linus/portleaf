// Pool observations, conversion and export run on the full prices page only.
import {$,ui,t,nav,ext,line,btn,msg,number,title,invoke,networkName} from './widgets.js'
import {fmt,poolLabel,showNative,delayed,when,fiatPrice} from './prices.js'
import {convertPrices} from './prices-converter.js'

export function details(v,iso,clock=false){
  // Expire estimates even offline and while the pool chart has focus.
  if(ui.key==='main')convertPrices(v,iso)
  if(clock||!v)return
  const p=v.pool,m=v.fiat,price=fiatPrice(m,iso)
  const box=$('poolRates')
  if(!box)return
  const focused=box.contains(document.activeElement)
  if(box.querySelector('.load-error')||!focused&&!box.querySelector('#poolCursor:hover')){
    box.innerHTML=title('poolSpot',nav('swap'),'swap')+
      (p?'<strong class="spotValue">1 WUGNOT ≈ '+fmt(p.spot)+' GNS</strong>'+line('avg30',p.mean['1800']?fmt(p.mean['1800'])+' GNS':'—')+
        line('avg60',p.mean['3600']?fmt(p.mean['3600'])+' GNS':'—')+
        (ui.key==='main'&&p.history.length>1?'<div class="poolWindow">'+poolLabel(p.history.length)+'</div><div id="poolTrend"></div>':'')+
        (p.history.length<12||!p.mean['1800']||!p.mean['3600']?'<p class="hint" id="poolPartial">'+t('poolPartial')+'</p>':'')+
        '<p class="hint">'+t('poolAverage')+' · #'+number(p.observationHeight)+' · '+when({time:p.observed,cachedStale:p.historyStale},150)+'</p>':msg('noChart'))+
      msg('priceSourceNote')+'<div class="pricesEnd">'+ext('https://docs.gnoswap.io/references/twap','GnoSwap')+
      (p||price?btn('recordPrice','saveSnapshot','save','text-button'):'')+'</div>'
    if($('poolTrend'))showNative(p,$('poolTrend'))
    if(focused)($('recordPrice')||box.querySelector('a'))?.focus({preventScroll:true})
  }
  // A focused button or chart may survive a poll. Replace its data binding
  // even when retaining the surrounding DOM for keyboard interaction.
  const save=$('recordPrice')
  if(!save)return
  save.disabled=!p&&!price
  save.onclick=()=>{
    if(!p&&!price)return
    const data={network:v.chain}
    if(p)Object.assign(data,{pool:p.path,rate:p.spot,height:p.height,time:p.time,rateDelayed:delayed(p,25),
      means:p.mean,observationHeight:p.observationHeight,observedAt:p.observed,interval:p.window,averageGns:p.history,
      observationsDelayed:delayed({time:p.observed,cachedStale:p.historyStale},150)})
    if(price)Object.assign(data,{provider:'CoinGecko',price:price.price,marketCap:price.marketCap,unit:iso,providerTime:m.time,priceDelayed:delayed(m,300)})
    ui.recordDraft={kind:'snapshot',title:'Gno · '+networkName(),text:'Portleaf · '+JSON.stringify(data,null,2)}
    invoke('record')
  }
}
