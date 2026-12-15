import {$,ui,t,esc,api,chainId,number,formatTime,featureCSS,title,panel,icon,on,nav,btn,ext,waiting,msg,invoke,failure,value,currencySelect,displayCurrency,chooseCurrency} from './widgets.js'
import {showReceipt} from './wallet.js'

const f=(n,d=7)=>number(Number(n),{maximumSignificantDigits:d})
const pct=n=>n==null?'—':(n>0?'+':'')+number(Number(n),{maximumFractionDigits:2})+'%'
const atomic=(s,d)=>d===6?value(s):number(BigInt(s))
const compact=(s,d)=>number(Number(s)/10**d,{maximumSignificantDigits:5,notation:'compact'})
const rate=p=>f(p.last)+' '+p.quote
const time=stamp=>new Date(stamp*1000).toLocaleTimeString(ui.lang,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const delta=n=>'<span class="'+(n==null||Number(n)===0?'neutral':Number(n)>0?'up':'down')+'">'+pct(n)+'</span>'
const pairName=p=>'<b>'+esc(p.base)+'</b><span> / '+esc(p.quote)+'</span>'
const tier=p=>number(p.fee/10000,{maximumFractionDigits:3})+'%'
const important=p=>p.base+' / '+p.quote+' · '+tier(p)
const keyFor=chain=>'leaf.watch.'+chain
const star='<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 3 6 6 .8-4.4 4.5 1 6.4-5.6-3-5.6 3 1-6.4L3 9.8 9 9Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>'
let state
function current(v){
  return v===state&&v.turn===ui.version&&ui.view==='dex'
}
const lateData=r=>!!r.delayed||!!r.cachedStale||Math.abs(Date.now()/1000-r.time)>25
const main=v=>v.chain==='main'
const cash=(v,n,short=false)=>number(n,{currency:v.iso,style:'currency',currencyDisplay:short?'narrowSymbol':'symbol',
  ...(short&&n>=10000?{notation:'compact',maximumSignificantDigits:4,useGrouping:'always'}:{maximumFractionDigits:short&&n>=100?0:2})})
// CoinGecko quotes GNOT directly. Other caps are sourced in USD. For
// display only, infer the ratio from the same GNOT supply at the same time.
function gnotCap(v){
  const row=v.values?.gnot
  const n=row?.prices?.[v.iso]?.marketCap??(v.iso==='usd'?row?.usd:null)
  return Number.isFinite(n)&&n>0?n:null
}
function conversion(v){
  if(v.iso==='usd')return 1
  const usd=v.values?.gnot?.prices?.usd?.marketCap
  const n=gnotCap(v)
  return n&&Number.isFinite(usd)&&usd>0?n/usd:null
}
function valuation(v,item,short=false){
  const rate=conversion(v)
  const n=Number(item.usd)*rate
  return rate&&Number.isFinite(n)&&n>0?(v.iso==='usd'?'':'≈ ')+cash(v,n,short):'—'
}
const capLabels={circulating:['dCirculating','marketCap'],wrapped:['dWrapped','dWrapValue'],issued:['dIssued','dTotalValue']}
function cap(v,p){
  const entry=v.values?.tokens?.tokens[p.base]
  return entry&&Object.hasOwn(capLabels,entry.basis)&&Number(entry.usd)>0&&Number.isFinite(Number(entry.usd))&&
    p.path.split(':')[p.inverse?1:0]===entry.path?entry:null
}
function capCell(v,p){
  const item=cap(v,p)
  return item?'<td class="dValue" title="'+esc(valuation(v,item))+'">'+valuation(v,item,true)+
    '<small>'+t(capLabels[item.basis][0])+'</small></td>':'<td>—</td>'
}
function capDetails(v,p){
  if(!main(v)||!p)return
  const item=cap(v,p)
  const name=p.base+' · '+t(item?capLabels[item.basis][1]:'marketCap')
  $('poolValue').innerHTML='<span>'+esc(name)+'</span><b>'+(item?valuation(v,item):'—')+'</b>'+
    (item?.basis==='issued'?'<small>'+t('dUnavailableCap')+'</small>':'')
}
const lateValue=(v,row,age)=>v.valueError||row?.cachedStale||Math.abs(Date.now()/1000-(row?.time??row?.asOf))>age
function valueStatus(v){
  if(!main(v))return
  const {tokens,gnot}=v.values||{}
  v.valuesDelayed=lateValue(v,tokens,180)
  v.gnotDelayed=lateValue(v,gnot,300)
  const late=v.valuesDelayed||(v.iso!=='usd'&&v.gnotDelayed)
  const code=v.iso.toUpperCase()
  const price=gnot?.prices?.[v.iso]?.price
  const cap=gnotCap(v)
  $('dexFiat').classList.toggle('dLate',!!v.gnotDelayed)
  $('dexFiat').textContent=Number.isFinite(price)&&price>0?
    number(price,{style:'currency',currency:code,minimumFractionDigits:2,maximumFractionDigits:6}):'—'
  $('dexValueUnit').textContent=code
  $('dexList').classList.toggle('oldValues',!!late)
  $('poolValue').classList.toggle('dLate',!!late)
  $('valueStatus').classList.toggle('dLate',!!late)
  $('valueStatus').textContent=tokens&&conversion(v)?(late?t('delayed')+' · ':'')+t('dSourceTime')+' '+formatTime(tokens.asOf,true):t(v.reading?'loading':'unavailable')
  const box=$('gnotValue')
  box.querySelector('span').textContent='GNOT · '+t('marketCap')+' · '+code
  box.querySelector('strong').textContent=cap?cash(v,cap,true):'—'
  box.querySelector('small').textContent=gnot?(v.gnotDelayed?t('delayed')+' · ':'')+formatTime(gnot.time):t(v.reading?'loading':'unavailable')
}
async function loadValues(v){
  if(!current(v)||!main(v)||v.reading||document.hidden||navigator.onLine===false||Date.now()<v.nextValue)return
  v.reading=true
  if(v.data)valueStatus(v)
  try{
    const result=await api('valuations?chain=main')
    if(!current(v))return
    if(result.chain!==chainId())throw Error('wrongData')
    v.values=result
    v.valueError=false
  }catch{v.valueError=true}
  finally{
    v.reading=false
    v.nextValue=Date.now()+(ui.saver?120000:90000)
    if(current(v)&&v.data){
      valueStatus(v)
      table(v)
      capDetails(v,v.data.pairs.find(p=>p.id===v.id))
    }
  }
}
function heads(v){
  const d=v.data
  const stale=lateData(d)||v.failed
  const fills=d.pairs.reduce((n,p)=>n+p.count,0)
  const w=d.pairs.filter(p=>p.quote==='WUGNOT')
  const vol=w.reduce((n,p)=>n+BigInt(p.volume),0n)
  const stat=(key,body)=>'<div><span>'+t(key)+'</span><strong>'+body+'</strong></div>'
  $('dexStats').innerHTML='<div><span>GnoSwap · '+esc(d.chain)+'</span><strong>'+t(d.partial?'dPartial':'dDay')+'</strong></div>'+
    stat('dPairs',number(d.pairs.length))+stat('dCount',number(fills))+stat('dWVolume',w.length?compact(String(vol),6)+' WUGNOT':'—')+
    (main(v)?'<div id="gnotValue"><span>GNOT · '+t('marketCap')+'</span><strong>—</strong><small></small></div>':'')
  valueStatus(v)
  $('dexTime').innerHTML='<span class="'+(stale?'dLate':'')+'">'+(stale?t('delayed')+' · ':'')+(d.indexOnly?t('indexName')+' ':'')+'#'+number(d.height)+' · '+formatTime(d.start,true)+' – '+formatTime(d.time,true)+'</span>'+
    (d.omitted?'<span>'+t('dOmitted')+' '+number(d.omitted)+'</span>':'')
}
function toggleWatch(v,id){
  if(v.watch.has(id))v.watch.delete(id)
  else v.watch.add(id)
  try{localStorage.setItem(keyFor(v.chain),JSON.stringify([...v.watch]))}catch{}
  table(v)
  const star=$('marketBody').querySelector('[data-star="'+id+'"]')
  if(star)star.focus({preventScroll:true})
  else $('watchMarket').focus({preventScroll:true})
}
const headers=[['base','dPair'],['last','dLast'],['change','dChange'],['volume','dVolume'],['count','dCount']]
function table(v){
  const {data,watch,field,order}=v,box=$('marketBody')
  const q=$('dexSearch').value.toUpperCase().trim(),token=$('dexQuote').value
  const rows=data.pairs.filter(p=>(!v.starOnly||watch.has(p.id))&&(!token||token===p.quote)&&important(p).toUpperCase().includes(q))
  const selected=box.querySelector('button:focus')
  const focusing=selected?.dataset.pair
  const starred=selected?.dataset.star
  rows.sort((a,b)=>{
    if(field==='base')return order*a.base.localeCompare(b.base)
    if(field==='cap'){
      const x=cap(v,a),y=cap(v,b)
      return x&&y?order*(Number(x.usd)-Number(y.usd)):Number(!x)-Number(!y)
    }
    if(field==='volume'){
      // Each quote unit is its own group. No cross-asset USD fiction.
      if(a.quote!==b.quote)return b.quote.localeCompare(a.quote)
      const x=BigInt(a.volume)*10n**BigInt(b.quoteDecimals),y=BigInt(b.volume)*10n**BigInt(a.quoteDecimals)
      return x===y?0:x>y?order:-order
    }
    if(a[field]==null||b[field]==null)return (a[field]==null)-(b[field]==null)
    return order*(Number(a[field])-Number(b[field]))
  })
  for(const b of $('marketTable').querySelectorAll('[data-sort]')){
    const active=b.dataset.sort===field
    b.closest('th').setAttribute('aria-sort',active?(v.order===1?'ascending':'descending'):'none')
    b.querySelector('span').textContent=active?(order===1?' ↑':' ↓'):''
  }
  $('watchMarket').setAttribute('aria-pressed',String(v.starOnly))
  box.innerHTML=rows.map(p=>'<tr class="'+(p.id===v.id?'chosen':'')+'" data-market="'+p.id+'">'+
    '<td><button data-star="'+p.id+'" aria-label="'+esc(t('dWatch')+' '+important(p))+'" aria-pressed="'+String(v.watch.has(p.id))+'">'+star+'</button></td>'+
    '<th scope="row"><button data-pair="'+p.id+'" aria-pressed="'+String(p.id===v.id)+'"><span>'+pairName(p)+'</span><small>'+tier(p)+' · '+time(p.time)+'</small></button></th>'+
    (main(v)?capCell(v,p):'')+'<td title="'+esc(rate(p))+'">'+f(p.last,6)+
    (main(v)?'<small class="mobileDelta">'+delta(p.change)+'</small>':'')+'</td><td>'+delta(p.change)+'</td>'+
    '<td title="'+atomic(p.volume,p.quoteDecimals)+' '+p.quote+'">'+compact(p.volume,p.quoteDecimals)+'<small>'+p.quote+'</small></td>'+
    '<td>'+number(p.count)+'</td></tr>').join('')
  $('dexNoPairs').hidden=!!rows.length
  $('dexNoPairs').textContent=t(data.pairs.length?'dNoPairs':'dQuiet')
  if(focusing||starred)box.querySelector(focusing?'[data-pair="'+focusing+'"]':'[data-star="'+starred+'"]')?.focus({preventScroll:true})
}
function setupTable(v){
  const opts=[...new Set(v.data.pairs.map(p=>p.quote))]
  const selected=$('dexQuote').value
  $('dexQuote').innerHTML='<option value="">'+t('dAny')+'</option>'+opts.map(q=>'<option>'+esc(q)+'</option>').join('')
  if(opts.includes(selected))$('dexQuote').value=selected
  table(v)
}
// Each bucket is a real interval ending at the sampled block time. Never fill an empty hour.
export function buckets(p,d,hours){
  const end=d.time,start=Math.max(d.start,end-hours*3600)
  const step=hours===24?3600:hours===6?900:300
  const n=Math.ceil((end-start)/step)||1
  const rows=Array.from({length:n},(_,i)=>({time:start+i*step,closeTime:Math.min(end,start+(i+1)*step),count:0,volume:0n}))
  for(const tx of [...p.trades].reverse()){
    if(tx.time<start||tx.time>end)continue
    const row=rows[Math.min(n-1,Math.floor((tx.time-start)/step))],price=Number(tx.price)
    if(!row.count)row.open=row.low=row.high=price
    row.close=price
    row.high=Math.max(row.high,price)
    row.low=Math.min(row.low,price)
    row.count++
    row.volume+=BigInt(tx.quote)
  }
  return rows
}
function chart(v,p){
  const bars=buckets(p,v.data,v.hours),actual=bars.filter(b=>b.count)
  const box=$('poolChart')
  if(!actual.length){box.innerHTML='<p class="dexQuiet">'+t('dQuiet')+'</p>';return}
  const high=Math.max(...actual.map(b=>b.high)),low=Math.min(...actual.map(b=>b.low))
  const max=Math.max(...actual.map(b=>Number(b.volume)))
  const gap=(high-low)||low*.02
  const top=high===low?high+gap*.5:high
  const bottom=high===low?low-gap*.5:low
  const w=480,h=125
  const dx=w/bars.length,bw=Math.min(22,dx*.58)
  const y=x=>10+h*(top-x)/gap
  const x=i=>dx*(i+.5)
  const lines=[0,1,2,3,4].map(i=>'<line x1="0" x2="480" y1="'+(10+i*h/4)+'" y2="'+(10+i*h/4)+'" class="candle-grid"/>').join('')
  const candles=bars.map((b,i)=>{
    if(!b.count)return ''
    const rect=(y,h,cls)=>'<rect x="'+(x(i)-bw/2)+'" width="'+bw+'" y="'+y+'" height="'+h+'" class="'+cls+'" rx="1.4"/>'
    const vol=Number(b.volume)*33/max
    return '<g class="'+(b.open===b.close?'even':b.close>b.open?'green':'red')+'">'+
      '<line x1="'+x(i)+'" x2="'+x(i)+'" y1="'+y(b.high)+'" y2="'+y(b.low)+'" />'+
      rect(Math.min(y(b.open),y(b.close))-1,Math.max(2,Math.abs(y(b.open)-y(b.close))),'priceBar')+
      rect(183-vol,Math.max(1.3,vol),'volBar')+'</g>'
  }).join('')
  const lastIndex=bars.lastIndexOf(actual.at(-1))
  box.innerHTML='<div class="candle-box"><div class="candle-area"><svg viewBox="0 0 480 188" aria-hidden="true" preserveAspectRatio="none">'+
    lines+'<rect width="'+dx+'" height="188" x="'+dx*lastIndex+'" y="0" id="dMark"/>'+candles+
    '</svg><input id="candlePoint" type="range" min="0" value="'+lastIndex+'" max="'+(bars.length-1)+'" aria-label="'+t('dChart')+'"></div>'+
    '<div class="candle-labels"><span>'+f(top,7)+'</span><span>'+f((top+bottom)/2,7)+'</span><span>'+f(bottom,7)+'</span><small>'+t('dVolume')+'</small></div></div>'+
    '<div class="dAxis">'+[0,.25,.5,.75,1].map(pct=>'<span>'+time(bars[0].time+(v.data.time-bars[0].time)*pct)+'</span>').join('')+
    '</div><div id="candleInfo"></div>'
  const mark=$('dMark'),picker=$('candlePoint')
  function draw(i){
    const b=bars[i]
    mark.setAttribute('x',String(dx*i))
    picker.value=i
    $('candleInfo').innerHTML='<b>'+time(b.time)+'–'+time(b.closeTime)+'</b>'+
      (b.count?'<span>'+number(b.count)+' '+t('dCount')+' · '+compact(b.volume,p.quoteDecimals)+' '+p.quote+'</span>'+
      '<div>'+[['dOpen',b.open],['dHigh',b.high],['dLow',b.low],['dClose',b.close]].map(([key,n])=>'<span>'+t(key)+' <b>'+f(n,7)+'</b></span>').join('')+'</div>':
      '<span>'+t('dQuiet')+'</span>')
    picker.setAttribute('aria-valuetext',$('candleInfo').innerText)
  }
  draw(lastIndex)
  picker.oninput=()=>draw(Number(picker.value))
  picker.onpointermove=e=>{
    if(e.pointerType!=='mouse')return
    const r=picker.getBoundingClientRect()
    draw(Math.max(0,Math.min(bars.length-1,Math.floor((e.clientX-r.left)/r.width*bars.length))))
  }
  picker.onpointerleave=()=>{if(document.activeElement!==picker)draw(lastIndex)}
}
function tape(v,p){
  const filtered=p.trades.filter(r=>v.side==='all'||r.buy===(v.side==='buy'))
  const rows=filtered.slice(0,v.visible)
  $('tradeCount').textContent=number(filtered.length)
  $('dQuote').textContent=p.quote
  $('dBase').textContent=p.base
  $('dMarketName').textContent=important(p)
  $('dexTrades').innerHTML=rows.map((r,i)=>'<tr><td>'+formatTime(r.time,true)+'</td><td class="'+(r.buy?'up':'down')+'">'+t(r.buy?'dBuy':'dSell')+'</td>'+
    '<td>'+f(r.price,8)+'</td><td>'+atomic(r.base,p.baseDecimals)+'</td><td>'+atomic(r.quote,p.quoteDecimals)+'</td>'+
    '<td><button data-receipt="'+i+'" class="text-button" title="'+t('receipt')+'">#'+number(r.height)+icon('more',14)+'</button></td></tr>').join('')
  $('tapeBlank').hidden=!!rows.length
  $('moreTrades').hidden=filtered.length<=v.visible
  $('dexTrades').onclick=e=>{
    const b=e.target.closest('[data-receipt]')
    if(b)showReceipt(rows[Number(b.dataset.receipt)].hash,v.chain)
  }
  for(const b of $('tradeSide').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.side===v.side))
}
function poolStats(data){
  return data.map(([k,text])=>'<div><small>'+t(k)+'</small><b>'+text+'</b></div>').join('')
}
function reserveTime(r){
  const stamp=$('reserveTime')
  if(!stamp)return
  const late=lateData(r)
  stamp.classList.toggle('dLate',late)
  stamp.textContent=(late?t('delayed')+' · ':'')+'#'+number(r.height)+' · '+formatTime(r.time)
}
async function reserves(v,p){
  const id=++v.liquidity
  try{
    const r=await api('pair?chain='+v.chain+'&pool='+p.id)
    if(!current(v)||id!==v.liquidity||p.id!==v.id)return
    if(r.chain!==chainId()||r.id!==v.id)throw Error('wrongData')
    v.reserves=r
    $('balances').innerHTML='<div class="dBalance"><span>'+t('dReserves')+'</span><span id="reserveTime"></span></div>'+
      '<div class="poolStats">'+poolStats([[p.base,atomic(r.base,p.baseDecimals)],[p.quote,atomic(r.quote,p.quoteDecimals)],['poolSpot',f(r.spot,7)]])+'</div>'
    reserveTime(r)
  }catch{
    if(!current(v)||id!==v.liquidity||v.id!==p.id)return
    if(v.reserves?.id===p.id){
      v.reserves.cachedStale=true
      reserveTime(v.reserves)
    }else $('balances').innerHTML=msg('unavailable')
  }
}
function details(v,p){
  const available=p.base==='GNS'&&p.quote==='WUGNOT'&&p.fee===3000
  $('pairName').innerHTML=pairName(p)+'<small>'+tier(p)+'</small>'
  $('swapPool').hidden=!available
  $('poolLast').innerHTML='<strong>'+rate(p)+'</strong>'+delta(p.change)+'<small>'+t('dLast')+' · '+formatTime(p.time,true)+'</small>'
  $('poolScope').textContent=p.path
  capDetails(v,p)
  $('dexMetrics').innerHTML=poolStats([['dVolume',compact(p.volume,p.quoteDecimals)+' '+p.quote],['dHigh',f(p.high)],['dLow',f(p.low)],
    ['dBuys','<span class="up">'+number(p.buys)+'</span>'],['dSells','<span class="down">'+number(p.count-p.buys)+'</span>']])
  for(const b of $('poolPeriod').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.window)===v.hours))
  chart(v,p)
  tape(v,p)
  if(v.reserves?.id!==p.id){$('balances').innerHTML=waiting();v.reserves=null}
  reserves(v,p)
}
function choose(v,id){
  const p=v.data.pairs.find(r=>r.id===id)
  if(!p)return
  v.id=id
  v.side='all'
  v.visible=12
  history.replaceState(null,'','#dex/'+id)
  table(v)
  details(v,p)
  if(matchMedia('(max-width: 1130px)').matches)$('detailPool').scrollIntoView({block:'start'})
}
function capture(v){
  const p=v.data.pairs.find(r=>r.id===v.id)
  if(!p)return
  const {trades,...pair}=p
  const snapshot={source:'GnoSwap',chain:v.data.chain,height:v.data.height,start:v.data.start,end:v.data.time,partial:v.data.partial,
    delayed:lateData(v.data)||!!v.failed,indexOnly:!!v.data.indexOnly,rpcHeight:v.data.rpcHeight,pair,lastFill:trades[0],
    balances:v.reserves?.id===p.id?{...v.reserves,delayed:lateData(v.reserves)}:null}
  const item=cap(v,p)
  if(item){
    snapshot.valuation={...item,retrieved:v.values.tokens.asOf,delayed:lateValue(v,v.values.tokens,180)}
    if(v.iso!=='usd'&&conversion(v)){
      snapshot.valuation.display={unit:v.iso,estimated:Number(item.usd)*conversion(v),
        perUSD:conversion(v),basis:'CoinGecko GNOT market caps',time:v.values.gnot.time,
        delayed:lateValue(v,v.values.gnot,300)||snapshot.valuation.delayed}
    }
  }
  ui.recordDraft={kind:'snapshot',title:'GnoSwap · '+p.base+' · '+p.quote,text:'Portleaf · '+JSON.stringify(snapshot,null,2)}
  invoke('record')
}
function init(v){
  const cols=main(v)?[headers[0],['cap','dValue'],...headers.slice(1)]:headers
  const tableHead=cols.map(([field,label])=>'<th scope="col"><button data-sort="'+field+'">'+t(label)+'<span></span></button></th>').join('')
  $('page').innerHTML='<div id="dexStats" class="'+(main(v)?'withValue':'')+'"></div>'+
    '<div id="dexBar">'+(main(v)?'<div class="dexCurrency">'+currencySelect()+
    '<a href="#prices">1 GNOT <b id="dexFiat"></b></a></div>':'')+'<div id="dexTime"></div></div><div class="dexGrid">'+
    panel('dexList',title('dMarket','<button id="watchMarket" class="dFilter">'+star+t('dList')+'</button>')+
    '<div class="marketSearch"><label>'+icon('search')+'<input type="search" id="dexSearch" placeholder="'+t('dSearch')+'" aria-label="'+t('dSearch')+'"></label>'+
    '<select id="dexQuote" aria-label="'+t('dAny')+'"></select></div>'+
    (main(v)?'<div class="dFilters" id="dexMode"><button data-summary="prices" aria-pressed="true">'+t('prices')+
      '</button><button data-summary="volume" aria-pressed="false">'+t('dVolume')+' · '+t('dCount')+'</button></div>':'')+
    '<div class="dScroll" tabindex="0" role="region" aria-label="'+t('dMarket')+'"><table id="marketTable"><thead><tr><th scope="col" aria-label="'+t('dList')+'">☆</th>'+
    tableHead+'</tr></thead><tbody id="marketBody"></tbody></table></div>'+
    '<p id="dexNoPairs" hidden></p>'+
    (main(v)?'<details id="valueHelp"><summary>'+t('dValue')+' · <span id="dexValueUnit"></span> <span id="valueStatus"></span></summary>'+
      msg('dValueHelp')+msg('dValueTime')+ext('https://gnoswap.io/','GnoSwap')+' · GNOT '+ext('https://www.coingecko.com/en/coins/gno-land','CoinGecko')+'</details>':'')+msg('dRead'))+
    panel('detailPool','<div class="p-title"><h2 id="pairName"></h2><a class="go" href="#swap" id="swapPool">'+t('swap')+icon('more')+'</a></div>'+
    '<div id="poolLast"></div>'+(main(v)?'<div id="poolValue"></div>':'')+'<div id="poolPeriod"><small>'+t('dChart')+'</small><div class="dFilters">'+
    [1,6,24].map(n=>'<button data-window="'+n+'">'+n+'h</button>').join('')+'</div></div><div id="poolChart"></div>'+
    '<div class="poolStats" id="dexMetrics"></div><div id="balances"></div><div class="dBalance">'+btn('snapshotPool','saveSnapshot','record','text-button')+
    '<button class="text-button" id="toTrades">'+t('dTape')+icon('down')+'</button></div>')+
    '</div>'+panel('tape',title('dTape','<span id="dMarketName"></span><span id="tradeCount"></span>')+
    '<div class="dFilters" id="tradeSide">'+[['all','dAll'],['buy','dBuys'],['sell','dSells']].map(([k,n])=>'<button data-side="'+k+'">'+t(n)+'</button>').join('')+'</div>'+
    '<div class="dScroll" role="region" tabindex="0" aria-label="'+t('dTape')+'"><table><thead><tr>'+
    ['dTime','dSide','dPrice'].map(k=>'<th scope="col">'+t(k)+'</th>').join('')+
    '<th scope="col" id="dBase"></th><th scope="col" id="dQuote"></th><th scope="col">'+t('dBlock')+'</th></tr></thead><tbody id="dexTrades"></tbody></table></div>'+
    '<p id="tapeBlank">'+t('dQuiet')+'</p>'+btn('moreTrades','more','down','secondary'))+
    '<details id="poolHelp"><summary>'+t('dHow')+'</summary>'+msg('dExplain')+'<code id="poolScope"></code>'+ext('https://gnoswap.io/','GnoSwap')+nav('about/prices','about')+'</details>'
  on('currency',e=>{
    v.iso=chooseCurrency(e.target.value)
    valueStatus(v)
    table(v)
    capDetails(v,v.data.pairs.find(p=>p.id===v.id))
  },'change')
  on('watchMarket',()=>{v.starOnly=!v.starOnly;table(v)})
  on('dexSearch',()=>table(v),'input')
  on('dexQuote',()=>table(v),'change')
  on('dexMode',e=>{
    const kind=e.target.closest('button')?.dataset.summary
    if(!kind)return
    $('dexList').classList.toggle('byVolume',kind==='volume')
    for(const tab of $('dexMode').querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.dataset.summary===kind))
  })
  on('snapshotPool',()=>capture(v))
  on('toTrades',()=>{ $('tape').scrollIntoView({block:'start'});$('tape').querySelector('button').focus({preventScroll:true}) })
  on('marketBody',e=>{
    const star=e.target.closest('[data-star]')
    if(star)return toggleWatch(v,star.dataset.star)
    const row=e.target.closest('[data-market]')
    if(row)choose(v,row.dataset.market)
  })
  for(const b of $('marketTable').querySelectorAll('[data-sort]'))b.onclick=()=>{
    v.order=b.dataset.sort===v.field?-v.order:(b.dataset.sort==='base'?1:-1)
    v.field=b.dataset.sort
    table(v)
  }
  const active=()=>v.data.pairs.find(p=>p.id===v.id)
  for(const b of $('tradeSide').querySelectorAll('button'))b.onclick=()=>{
    v.side=b.dataset.side
    v.visible=12
    tape(v,active())
  }
  on('moreTrades',()=>{v.visible+=20;tape(v,active())})
  for(const b of $('poolPeriod').querySelectorAll('button'))b.onclick=()=>{
    v.hours=Number(b.dataset.window)
    for(const x of $('poolPeriod').querySelectorAll('button'))x.setAttribute('aria-pressed',String(b===x))
    chart(v,active())
  }
}
async function update(v){
  if(!current(v)||v.loading)return
  v.loading=true
  try{
    const d=await api('dex?chain='+v.chain+(v.data?.version?'&version='+v.data.version:''))
    if(!current(v))return
    if(d.chain!==chainId()||(!d.pairs&&(!v.data||v.data.version!==d.version)))throw Error('wrongData')
    const first=!v.data,changed=first||!d.version||d.version!==v.data?.version
    if(!d.pairs)d.pairs=v.data.pairs
    v.failed=false
    v.data=d
    if(first)init(v)
    heads(v)
    if(changed){
      if(!d.pairs.some(p=>p.id===v.id))v.id=d.pairs[0]?.id
      $('detailPool').hidden=$('tape').hidden=$('poolHelp').hidden=!v.id
      $('dexList').classList.toggle('entire',!v.id)
      setupTable(v)
      const p=d.pairs.find(r=>r.id===v.id)
      if(p)details(v,p)
    }else if(v.id){
      const p=d.pairs.find(r=>r.id===v.id)
      if(!v.reserves||v.reserves.cachedStale||(d.indexOnly?d.rpcHeight>v.reserves.height:d.time-v.reserves.time>=12))reserves(v,p)
      if(!$('candlePoint')?.matches(':focus,:hover')&&Math.floor(d.time/60)!==v.minute)chart(v,p)
    }
    v.minute=Math.floor(d.time/60)
  }catch(e){
    if(!current(v))return
    if(v.data){v.failed=true;heads(v)}
    else failure($('page'),e,()=>update(v))
  }finally{v.loading=false}
}
export async function mount(){
  featureCSS('dex')
  const v=state={turn:ui.version,chain:ui.key,iso:displayCurrency(),field:'count',order:-1,watch:new Set(),hours:24,id:location.hash.split('/')[1],
    liquidity:0,visible:12,side:'all'}
  try{
    const a=JSON.parse(localStorage.getItem(keyFor(v.chain))||'[]')
    if(Array.isArray(a))for(const id of a)if(/^[a-f0-9]{16}$/.test(id))v.watch.add(id)
  }catch{}
  loadValues(v)
  await update(v)
}
window.addEventListener('dex-clock',()=>{
  if(!state?.data||!current(state))return
  if(main(state)){
    if(state.valuesDelayed!==lateValue(state,state.values?.tokens,180)||
       state.gnotDelayed!==lateValue(state,state.values?.gnot,300))valueStatus(state)
    loadValues(state)
  }
  if(lateData(state.data)&&!$('dexTime')?.querySelector('.dLate'))heads(state)
  if(state.reserves&&lateData(state.reserves)&&!$('reserveTime')?.classList.contains('dLate'))reserveTime(state.reserves)
})
window.addEventListener('dex-tick',()=>{if(state)update(state)})
