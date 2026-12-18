import {$,ui,t,esc,api,chainId,number,formatTime,featureCSS,strings,title,panel,icon,on,nav,btn,ext,waiting,msg,invoke,failure,scaled as atomic,currencySelect,displayCurrency,chooseCurrency} from './widgets.js'
import {showReceipt} from './wallet.js'

const f=(n,d=7)=>n==null?'—':number(Number(n),{maximumSignificantDigits:d})
const pct=n=>n==null?'—':(n>0?'+':n<0?'−':'')+(n!=0&&Math.abs(n)<.005?'&lt;'+number(.01):number(Math.abs(n),{maximumFractionDigits:2}))+'%'
const compact=(s,d)=>s==null||d==null?'—':number(Number(s)/10**d,{maximumSignificantDigits:5,notation:Number(s)/10**d<10000?'standard':'compact'})
const rate=p=>p.last==null?'—':f(p.last)+' '+p.quote
const hasUnits=p=>[p.baseDecimals,p.quoteDecimals].every(d=>Number.isInteger(d)&&d>=0&&d<=18)
const usable=(v,p)=>!v.data.noTape&&hasUnits(p)
const blank=(v,p)=>v.data.loadingTape?'dCollecting':v.data.noTape?'dNoHistory':!hasUnits(p)?'dPrecision':p.tapeError?'unavailable':'dQuiet'
const isNew=(v,p)=>p.created?.time>=v.data.start&&p.created.time<=v.data.time
const time=stamp=>stamp==null?'—':new Date(stamp*1000).toLocaleTimeString(ui.lang,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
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
// Pool IDs are path hashes, shared across networks. Keep the shortlist in memory
// per network, independent of stars, market filters, order state and the URL.
const comparisons=new Map(),compareLimit=4
const assetKey=p=>[p.path.slice(0,p.path.lastIndexOf(':')),p.inverse,p.baseDecimals,p.quoteDecimals].join('|')
const quotePath=p=>p.path.split(':')[p.inverse?0:1]
function comparePanel(){
  return '<section id="dexCompare" class="panel" aria-labelledby="compareToggle" hidden>'+
    '<div class="compareTools"><select id="comparePicker" aria-describedby="compareStatus" aria-label="'+t('dComparePick')+'"></select>'+
    btn('addCompare','dCompareAdd','','soft')+'<p id="compareStatus" role="status" aria-atomic="true"></p>'+
    btn('clearCompare','dCompareClear','','text-button')+'</div>'+
    '<p id="compareUnits" class="dLate" hidden>'+t('dCompareUnits')+'</p>'+
    '<div class="dScroll" id="compareScroll" tabindex="0" role="region" aria-label="'+t('dCompareTitle')+'"></div>'+
    '<p id="compareStamp"></p><details id="compareSources"><summary>'+t('dSource')+'</summary><div></div></details></section>'
}
function compareTable(v,items){
  const measured=(p,value)=>'<span class="compareValue">'+value+'</span> '+esc(p.quote)
  function price(p,raw){
    const n=Number(raw)
    if(!Number.isFinite(n)||n<=0)return '—'
    return measured(p,number(n,{maximumSignificantDigits:12,notation:n<1e-6||n>=1e12?'scientific':'standard'}))
  }
  const quantity=(p,n)=>n==null?'—':measured(p,atomic(n,p.quoteDecimals))
  const row=(key,read)=>items.length<2?'':'<tr><th scope="row">'+t(key)+'</th>'+items.map(({p})=>'<td>'+(p&&hasUnits(p)?read(p):'—')+'</td>').join('')+'</tr>'
  const history=(key,read)=>row(key,p=>usable(v,p)?read(p):'—')
  return '<table><caption class="sr-only">'+t('dCompareTitle')+'</caption><thead><tr><th scope="col">'+t('dPair')+' · '+t('dCompareFee')+'</th>'+
    items.map(({p,id,name})=>'<th scope="col" data-compared="'+id+'">'+(p?
      '<button data-open-pool="'+id+'" aria-label="'+esc(name+' · '+t('details'))+'">'+esc(important(p))+icon('more',14)+'</button>'+
      (p.unlisted?'<small>'+t('dUnknown')+' · '+id.slice(0,6)+'…'+id.slice(-4)+'</small>':'')+(!hasUnits(p)?'<small>'+t('dPrecision')+'</small>':''):
      '<small>'+id+' · '+t('dCompareMissing')+'</small>')+'</th>').join('')+'</tr></thead><tbody>'+
    row('poolSpot',p=>price(p,p.inventory?.spot))+row('dHeld',p=>quantity(p,p.inventory?.quote))+
    history('dLast',p=>p.time&&p.last?price(p,p.last)+'<small>'+formatTime(p.time,true)+'</small>':'—')+
    history('dChange',p=>delta(p.change))+history('dVolume',p=>quantity(p,p.volume))+history('dCount',p=>number(p.count))+
    '</tbody><tfoot><tr><th scope="row">'+t('dCompareRemove')+'</th>'+items.map(({id,name})=>
      '<td><button data-remove-pool="'+id+'" aria-label="'+esc(t('dCompareRemove')+' '+name)+'">'+icon('close')+'</button></td>').join('')+'</tr></tfoot></table>'
}
function compareTime(v){
  const d=v.data,stamp=$('compareStamp')
  const late=lateData(d)||v.failed,old=d.directoryTime&&lateData({time:d.directoryTime})
  const period=d.noTape?t(d.loadingTape?'dCollecting':'dNoHistory'):t(d.partial?'dPartial':'dDay')+
    (d.partial?' · '+formatTime(d.start,true)+' – '+formatTime(d.time,true):'')
  const block=d.directory!==false&&d.directoryTime?t('dInventory')+' · '+(old?t('delayed')+' · ':'')+'#'+number(d.directoryHeight)+' · '+formatTime(d.directoryTime,true):''
  stamp.classList.toggle('dLate',!!(late||old))
  stamp.textContent=[late?t('delayed'):'',period,block,t('dCompareScope')].filter(Boolean).join(' · ')
}
function markComparedPool(id){
  for(const b of $('compareScroll').querySelectorAll('[data-open-pool]')){
    b.setAttribute('aria-current',String(b.dataset.openPool===id))
  }
}
function initComparison(v){
  const view=comparisons.get(v.chain)||{ids:new Set(),open:false,seeded:false}
  comparisons.set(v.chain,view)
  const {ids}=view,toggle=$('compareToggle'),picker=$('comparePicker'),scroll=$('compareScroll'),add=$('addCompare')
  const lookup=id=>v.data.pairs.find(p=>p.id===id)
  const label=p=>important(p)+(p.unlisted?' · '+p.id:'')
  const syncAdd=()=>{add.disabled=picker.disabled||!picker.value||ids.has(picker.value)||!lookup(picker.value)}
  let previous,restoring=false
  function render(force=false){
    const d=v.data,n=ids.size,full=n>=compareLimit
    toggle.hidden=!n&&d.pairs.length<2&&!view.open
    toggle.setAttribute('aria-expanded',String(view.open))
    $('compareCount').textContent=n?n+'/'+compareLimit:''
    $('dexCompare').hidden=!view.open
    if(!view.open)return
    $('compareStamp').hidden=n<2
    if(n>=2)compareTime(v)
    // Empty block advances change the clock, not the list or its focused controls.
    if(!force&&previous?.pairs===d.pairs&&previous.noTape===d.noTape)return
    previous=d
    const items=[...ids].map(id=>{const p=lookup(id);return {p,id,name:p?label(p):id}})
    const pools=items.map(x=>x.p).filter(Boolean)
    const candidates=full?[]:d.pairs.filter(p=>!ids.has(p.id)).sort((a,b)=>a.base.localeCompare(b.base)||a.quote.localeCompare(b.quote)||a.fee-b.fee)
    const selected=picker.value,field=document.activeElement
    picker.innerHTML='<option value="">'+t('dComparePick')+'</option>'+candidates.map(p=>'<option value="'+p.id+'">'+esc(label(p))+'</option>').join('')
    if(candidates.some(p=>p.id===selected))picker.value=selected
    add.hidden=picker.hidden=picker.disabled=!candidates.length
    syncAdd()
    if(!force&&((field===picker&&picker.disabled)||(field===add&&add.disabled))){
      const next=picker.disabled?toggle:picker
      next.focus({preventScroll:true})
    }
    $('clearCompare').hidden=!n
    const hint=full?'dCompareLimit':n>=2?'dCompareOpen':!candidates.length?'unavailable':n?'dCompareMore':'dCompareHelp'
    const status=n+'/'+compareLimit+' · '+t(hint)+(n>pools.length?' · '+t('dCompareMissing'):'')
    if($('compareStatus').textContent!==status)$('compareStatus').textContent=status
    $('compareUnits').hidden=new Set(pools.map(assetKey)).size<2
    $('compareSources').hidden=!pools.length
    $('compareSources').querySelector('div').innerHTML=pools.map(p=>'<code>'+esc(important(p)+' · '+p.id+' · '+p.path)+'</code>').join('')
    const focus=scroll.querySelector('button:focus')
    const column=focus?.closest('td,th').cellIndex,keyboard=focus?.matches(':focus-visible')
    scroll.hidden=!n
    scroll.innerHTML=n?compareTable(v,items):''
    markComparedPool(v.id)
    if(focus){
      const target=focus.dataset.openPool&&scroll.querySelector('[data-open-pool="'+focus.dataset.openPool+'"]')
      const neighbor=scroll.querySelectorAll('[data-remove-pool]')[Math.min(n,column)-1]
      const next=target||neighbor||(picker.disabled?toggle:picker)
      restoring=true
      next.focus({preventScroll:true})
      restoring=false
      if(force)next.scrollIntoView({block:'nearest',inline:'nearest'})
      else if(keyboard&&scroll.contains(next)){
        // Changed amounts can widen a column. Keep focus visible without moving the page.
        const bounds=next.getBoundingClientRect()
        const start=scroll.querySelector('th').getBoundingClientRect().right
        const end=scroll.getBoundingClientRect().right
        if(bounds.left<start)scroll.scrollLeft-=Math.ceil(start-bounds.left)
        else if(bounds.right>end)scroll.scrollLeft+=Math.ceil(bounds.right-end)
      }
    }
  }
  v.refreshComparison=render
  on('compareToggle',()=>{
    view.open=!view.open
    const active=lookup(v.id)
    if(view.open&&!view.seeded&&active){
      view.seeded=true
      // Only canonical paths and matching scales identify another fee tier.
      const peers=v.data.pairs.filter(p=>p===active||hasUnits(active)&&assetKey(p)===assetKey(active)).sort((a,b)=>a.fee-b.fee)
      for(const p of peers.slice(0,compareLimit))ids.add(p.id)
    }
    render(true)
  })
  on('comparePicker',syncAdd,'change')
  on('addCompare',()=>{
    if(ids.size>=compareLimit||!lookup(picker.value))return
    const id=picker.value
    view.seeded=true
    ids.add(id)
    render(true)
    const added=scroll.querySelector('[data-open-pool="'+id+'"]')
    if(picker.disabled)added.focus({preventScroll:true})
    else picker.focus({preventScroll:true})
    added.scrollIntoView({block:'nearest',inline:'nearest'})
  })
  on('clearCompare',()=>{ids.clear();picker.value='';render(true);(picker.disabled?toggle:picker).focus()})
  on('compareScroll',e=>{
    // Tab may leave a partially visible button clipped behind a sticky row label.
    if(!restoring&&e.target.matches('button:focus-visible'))e.target.scrollIntoView({block:'nearest',inline:'nearest'})
  },'focusin')
  on('compareScroll',e=>{
    const button=e.target.closest('button')
    if(!button)return
    const {removePool,openPool}=button.dataset
    if(removePool){ids.delete(removePool);render(true)}
    if(openPool&&lookup(openPool)){
      choose(v,openPool)
      $('pairName').focus({preventScroll:true})
      $('detailPool').scrollIntoView({block:'start'})
    }
  })
}
function heads(v){
  v.refreshComparison()
  const d=v.data
  const stale=lateData(d)||v.failed
  const fills=d.pairs.reduce((n,p)=>n+p.count,0)
  const w=d.pairs.filter(p=>usable(v,p)&&quotePath(p)==='gno.land/r/gnoland/wugnot.wugnot')
  const vol=w.reduce((n,p)=>n+BigInt(p.volume),0n)
  const stat=(key,body)=>'<div><span>'+t(key)+'</span><strong>'+body+'</strong></div>'
  $('dexStats').innerHTML='<div><span>GnoSwap · '+esc(d.chain)+'</span><strong>'+t(d.noTape?'dDirectory':d.partial?'dPartial':'dDay')+'</strong></div>'+
    stat('dTotal',number(d.pairs.length)+(d.bounded?'+':''))+stat('dCount',d.noTape?'—':number(fills))+stat('dWVolume',w.length?compact(String(vol),6)+' WUGNOT':'—')+
    (main(v)?'<div id="gnotValue"><span>GNOT · '+t('marketCap')+'</span><strong>—</strong><small></small></div>':'')
  valueStatus(v)
  $('dexTime').innerHTML='<span class="'+(stale?'dLate':'')+'">'+(stale?t('delayed')+' · ':'')+(d.indexOnly?t('indexName')+' ':'')+'#'+number(d.height)+' · '+(d.noTape?'':formatTime(d.start,true)+' – ')+formatTime(d.time,true)+'</span>'+
    (d.noTape?'<span>'+t(d.loadingTape?'dCollecting':'dNoHistory')+'</span>':'')+
    (d.directory===false?'<span>'+t('dNoDirectory')+'</span>':d.bounded?'<span>'+t('dBounded')+'</span>':'')+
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
  const {data,watch,field,direction:order}=v,box=$('marketBody')
  const raw=$('dexSearch').value.trim(),q=raw.toUpperCase(),token=$('dexQuote').value
  // Copied paths are case sensitive and :100 is a different tier from :10000.
  const byPath=raw.split(':').length===3
  const rows=data.pairs.filter(p=>(!v.starOnly||watch.has(p.id))&&(!token||token===p.quote)&&
    (byPath?p.path===raw:(important(p)+' '+p.path+' '+p.id).toUpperCase().includes(q))&&
    (v.scan!=='new'||isNew(v,p))&&(v.scan!=='gainers'||Number(p.change)>0))
  for(const b of $('marketScan').querySelectorAll('button')){
    b.setAttribute('aria-pressed',String(b.dataset.scan===v.scan))
    b.disabled=b.dataset.scan==='depth'?!data.pairs.some(p=>p.inventory):!!data.noTape&&b.dataset.scan!=='active'
  }
  $('scanCount').textContent=number(data.pairs.filter(p=>isNew(v,p)).length)
  const depth=v.scan==='depth'
  const label=$('marketTable').querySelector('[data-sort=volume]')
  label.dataset.measure=depth?'depth':'volume'
  label.firstChild.textContent=t(depth?'dHeld':'dVolume')
  $('marketTable').querySelector('[data-sort=last]').firstChild.textContent=t(depth?'poolSpot':'dLast')
  $('depthNote').hidden=!depth
  $('depthNote').textContent=t('dHeldHelp')+' · '+t('oHead')+' #'+number(data.directoryHeight)+' · '+(data.directoryTime?formatTime(data.directoryTime,true):'—')
  const selected=box.querySelector('button:focus')
  const focusing=selected?.dataset.pair
  const starred=selected?.dataset.star
  rows.sort((a,b)=>{
    if(data.noTape&&v.scan==='active'&&field==='count')return Number(b.id===v.id)-Number(a.id===v.id)||a.base.localeCompare(b.base)
    if(field==='base')return order*a.base.localeCompare(b.base)
    if(field==='created')return (b.created?.time||0)-(a.created?.time||0)
    if(field==='cap'){
      const x=cap(v,a),y=cap(v,b)
      return x&&y?order*(Number(x.usd)-Number(y.usd)):Number(!x)-Number(!y)
    }
    if(field==='volume'){
      // Each quote unit is its own group. No cross-asset USD fiction.
      if(!hasUnits(a)||!hasUnits(b))return Number(!hasUnits(a))-Number(!hasUnits(b))
      if(a.quote!==b.quote)return b.quote.localeCompare(a.quote)
      if(quotePath(a)!==quotePath(b))return quotePath(a).localeCompare(quotePath(b))
      const left=depth?a.inventory?.quote:a.volume,right=depth?b.inventory?.quote:b.volume
      if(left==null||right==null)return (left==null)-(right==null)
      const x=BigInt(left)*10n**BigInt(b.quoteDecimals),y=BigInt(right)*10n**BigInt(a.quoteDecimals)
      return x===y?0:x>y?order:-order
    }
    const read=p=>field==='last'?depth?p.inventory?.spot:p.last??p.inventory?.spot:p[field]
    if(read(a)==null||read(b)==null)return (read(a)==null)-(read(b)==null)
    return order*(Number(read(a))-Number(read(b)))
  })
  for(const b of $('marketTable').querySelectorAll('[data-sort]')){
    const active=b.dataset.sort===field
    b.closest('th').setAttribute('aria-sort',active?(order===1?'ascending':'descending'):'none')
    b.querySelector('span').textContent=active?(order===1?' ↑':' ↓'):''
  }
  $('listCount').textContent=number(rows.length)
  $('watchMarket').setAttribute('aria-pressed',String(v.starOnly))
  function marketPrice(p){
    const fromPool=depth||p.last==null
    const price=fromPool?p.inventory?.spot:p.last
    const stamp=fromPool&&data.directoryTime?' · #'+number(data.directoryHeight)+' · '+formatTime(data.directoryTime,true):''
    return '<td title="'+esc(f(price)+' '+p.quote+stamp)+'">'+f(price,6)+
      (price&&fromPool&&!depth?'<small>'+t('poolSpot')+'</small>':'')+
      (main(v)&&!depth?'<small class="mobileDelta">'+delta(p.change)+'</small>':'')+'</td>'
  }
  function amountCell(p){
    const value=depth?p.inventory?.quote:usable(v,p)?p.volume:null
    return value==null?'<td>—</td>':'<td title="'+atomic(value,p.quoteDecimals)+' '+esc(p.quote)+'">'+
      compact(value,p.quoteDecimals)+'<small>'+esc(p.quote)+'</small></td>'
  }
  box.innerHTML=rows.map(p=>'<tr class="'+(p.id===v.id?'chosen':'')+'" data-market="'+p.id+'">'+
    '<td><button data-star="'+p.id+'" aria-label="'+esc(t('dWatch')+' '+important(p))+'" aria-pressed="'+String(v.watch.has(p.id))+'">'+star+'</button></td>'+
    '<th scope="row"><button data-pair="'+p.id+'" aria-pressed="'+String(p.id===v.id)+'" title="'+esc(p.path)+'"><span>'+pairName(p)+'</span><small>'+
    (isNew(v,p)?'<b class="newPool">'+t('dNew')+'</b> ':'')+tier(p)+(p.time?' · '+time(p.time):'')+(p.unlisted?' · '+t('dUnknown'):'')+'</small></button></th>'+
    (main(v)?capCell(v,p):'')+marketPrice(p)+'<td>'+delta(p.change)+'</td>'+amountCell(p)+
    (usable(v,p)?'<td>'+number(p.count)+(p.count?'<svg class="tradeRatio" viewBox="0 0 40 3" aria-hidden="true"><rect width="40" height="3" fill="#cb4959"/><rect width="'+
      (p.buys*40/p.count)+'" height="3" fill="#008166"/></svg>':'')+'</td>':'<td>—</td>')+'</tr>').join('')
  $('dexNoPairs').hidden=!!rows.length
  $('dexNoPairs').textContent=t(data.noTape&&v.scan!=='active'?blank(v,{}):v.scan==='new'&&!data.pairs.some(p=>isNew(v,p))?'dNoNew':data.pairs.length?'dNoPairs':'dQuiet')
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
  for(const tx of [...(p.trades||[])].reverse()){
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
  if(!actual.length){box.innerHTML=p.trades?'<p class="dexQuiet">'+t(blank(v,p))+'</p>':waiting();return}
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
  const filtered=(p.trades||[]).filter(r=>v.side==='all'||r.buy===(v.side==='buy'))
  const rows=filtered.slice(0,v.visible)
  $('tradeCount').textContent=p.trades&&usable(v,p)&&!p.tapeError?number(filtered.length):'—'
  $('tapeBlank').textContent=t(p.trades?blank(v,p):'loading')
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
  stamp.textContent=(late?t('delayed')+' · ':'')+t('oHead')+' #'+number(r.height)+' · '+formatTime(r.time)
}
async function reserves(v,p){
  if(v.requested===p.id)return
  v.requested=p.id
  const id=++v.liquidity
  try{
    const d=v.data
    const cached=p.inventory&&d.directoryTime&&d.directoryHeight&&!d.cachedStale&&!d.indexOnly&&
      Math.abs(Date.now()/1000-d.directoryTime)<20&&(!p.time||p.time<=d.directoryTime)
    const r=cached?{...p.inventory,id:p.id,chain:d.chain,height:d.directoryHeight,time:d.directoryTime}:
      await api('pair?chain='+v.chain+'&pool='+p.id)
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
  }finally{if(id===v.liquidity)v.requested=null}
}
function orderButtons(side){
  for(const b of $('poolActions').querySelectorAll('button')){
    b.setAttribute('aria-expanded',String(b.dataset.order===side))
  }
}
function clearOrder(v){
  v.order=null
  $('orderPane').replaceChildren()
  $('orderPane').hidden=true
  orderButtons('')
}
async function order(v,p,side,amount,bps){
  if(!current(v)||p?.id!==v.id||!hasUnits(p))return
  if(v.order?.side===side&&amount===undefined)return clearOrder(v)
  const pane=$('orderPane'),token=v.order={id:p.id,side}
  const mounted=()=>current(v)&&v.id===p.id&&v.order===token&&pane.isConnected
  pane.hidden=false
  pane.innerHTML=waiting()
  orderButtons(side)
  try{
    featureCSS('pool-order')
    const [{openOrder}]=await Promise.all([import('./pool-order.js'),strings('orders')])
    if(!mounted())return
    await openOrder({p,side,key:v.chain,pane,mounted,amount,bps,
      close:()=>{if(mounted()){clearOrder(v);$(side+'Pool').focus()}},
      pairs:()=>v.data.pairs,spot:()=>v.reserves,
      costs:()=>v.failed||v.data.noTape||lateData(v.data)?null:v.data.directCosts,
      switchTo:(id,raw,selectedBps)=>{
        if(!mounted()||!v.data.pairs.some(row=>row.id===id))return
        choose(v,id)
        order(v,v.data.pairs.find(row=>row.id===id),side,raw,selectedBps)
      }})
  }catch(e){
    if(mounted()){v.order=null;orderButtons('');failure(pane,e,()=>order(v,p,side,amount,bps))}
  }
}
async function loadTape(v,p){
  if(p.trades||p.fetching)return
  if(!p.count){p.trades=[];return}
  p.fetching=true
  try{
    const d=await api('tape?chain='+v.chain+'&pool='+p.id)
    if(d.id!==p.id||d.chain!==chainId()||d.path!==p.path||d.tapeKey!==p.tapeKey||
       !Array.isArray(d.trades)||d.trades.length!==p.count)throw Error('wrongData')
    p.trades=d.trades
    delete p.tapeError
  }catch{
    p.trades=[]
    p.tapeError=true
  }finally{delete p.fetching}
  if(!current(v)||v.id!==p.id||!v.data.pairs.includes(p))return
  chart(v,p)
  tape(v,p)
  $('snapshotPool').disabled=!!p.tapeError
}
function details(v,p){
  const switched=v.displayed!==p.id
  const staleScale=v.unitKey!==p.path+' '+p.baseDecimals+' '+p.quoteDecimals
  if(switched||staleScale){
    clearOrder(v)
    v.displayed=p.id
    v.unitKey=p.path+' '+p.baseDecimals+' '+p.quoteDecimals
    v.reserves=null
    v.liquidity++
    v.requested=null
    $('balances').innerHTML=hasUnits(p)?waiting():msg('dPrecision')
    $('copyPool').textContent=t('copy')
    $('poolSource').open=!!p.unlisted
  }
  $('pairName').innerHTML=pairName(p)+'<small>'+tier(p)+'</small>'
  $('poolActions').hidden=!hasUnits(p)
  for(const side of ['buy','sell'])$(side+'Pool').textContent=t(side==='buy'?'dBuy':'dSell')+' '+p.base
  $('poolLast').innerHTML=p.time?'<strong>'+rate(p)+'</strong>'+delta(p.change)+'<small>'+t('dLast')+' · '+formatTime(p.time,true)+'</small>':
    '<small>'+t(blank(v,p))+'</small>'
  $('poolScope').textContent=p.path
  $('scopeTitle').textContent=(p.unlisted?t('dUnknown')+' · ':'')+t('dSource')
  $('marketId').textContent=p.id
  $('scopeTitle').classList.toggle('dLate',!!p.unlisted)
  $('createPool').hidden=!p.created
  if(p.created){
    $('createPool').textContent=t('dCreated')+' · '+formatTime(p.created.time,true)+' · #'+number(p.created.height)
    $('createPool').onclick=()=>showReceipt(p.created.hash,v.chain)
  }
  capDetails(v,p)
  const shown=usable(v,p)
  $('dexMetrics').innerHTML=poolStats([['dVolume',shown?compact(p.volume,p.quoteDecimals)+' '+p.quote:'—'],['dHigh',f(p.high)],['dLow',f(p.low)],
    ['dBuys','<span class="up">'+(shown?number(p.buys):'—')+'</span>'],['dSells','<span class="down">'+(shown?number(p.count-p.buys):'—')+'</span>']])
  for(const b of $('poolPeriod').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.window)===v.hours))
  if(p.tapeError){delete p.trades;delete p.tapeError}
  loadTape(v,p)
  chart(v,p)
  tape(v,p)
  $('snapshotPool').disabled=!p.trades
  if(hasUnits(p)&&(!v.reserves||v.data.time-v.reserves.time>=12||v.lastTape!==p.tapeKey))reserves(v,p)
  v.lastTape=p.tapeKey
}
// An explicit detail link can outlive its row or precede the full trade history.
// Never present a different pool under that URL while the selection is absent.
function showPool(v,found){
  const recover=!found&&v.selected&&document.activeElement?.closest('#detailPool,#tape,#poolHelp')
  markComparedPool(found?v.id:null)
  $('detailPool').hidden=$('tape').hidden=$('poolHelp').hidden=!found
  $('dexList').classList.toggle('entire',!found)
  const missing=$('missingPool')
  missing.hidden=found||!v.selected
  if(!missing.hidden)missing.textContent=t(v.data.loadingTape?'dCollecting':'dCompareMissing')+' · '+v.id
  if(recover)missing.focus()
}
function choose(v,id){
  const p=v.data.pairs.find(r=>r.id===id)
  if(!p)return
  v.id=id
  v.selected=true
  v.side='all'
  v.visible=12
  history.replaceState(null,'','#dex/'+id)
  showPool(v,true)
  table(v)
  details(v,p)
  if(matchMedia('(max-width: 1130px)').matches)$('detailPool').scrollIntoView({block:'start'})
}
function capture(v){
  const p=v.data.pairs.find(r=>r.id===v.id)
  if(!p?.trades||p.tapeError)return
  const {trades,...pair}=p
  const snapshot={source:'GnoSwap',directoryHeight:v.data.directoryHeight,directoryTime:v.data.directoryTime,chain:v.data.chain,height:v.data.height,start:v.data.start,end:v.data.time,partial:v.data.partial,
    noTape:!!v.data.noTape,delayed:lateData(v.data)||!!v.failed,indexOnly:!!v.data.indexOnly,rpcHeight:v.data.rpcHeight,pair,lastFill:trades[0],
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
function selectScan(v,mode){
  const leavingDepth=v.scan==='depth'&&mode!=='depth'
  v.scan=mode
  v.direction=-1
  v.field=({active:'count',recent:'time',gainers:'change',new:'created',depth:'volume'})[mode]
  if(main(v)&&(mode==='depth'||leavingDepth)){
    $('dexMode').querySelector(mode==='depth'?'[data-summary=volume]':'[data-summary=prices]').click()
  }
}
function init(v){
  const cols=main(v)?[headers[0],['cap','dValue'],...headers.slice(1)]:headers
  const tableHead=cols.map(([field,label])=>'<th scope="col"><button data-sort="'+field+'">'+t(label)+'<span></span></button></th>').join('')
  $('page').innerHTML='<div id="dexStats" class="'+(main(v)?'withValue':'')+'"></div>'+
    '<div id="dexBar">'+(main(v)?'<div class="dexCurrency">'+currencySelect()+
    '<a href="#prices">1 GNOT <b id="dexFiat"></b></a></div>':'')+'<div id="dexTime"></div><div class="dexActions"><a class="go" id="marketLite" href="/Portleaf-Markets.html" download="Portleaf-Markets.html">'+icon('save',15)+t('downloadMarket')+'</a>'+
    '<button id="compareToggle" class="soft" aria-expanded="false" aria-controls="dexCompare">'+icon('signals',16)+t('dCompareTitle')+'<span id="compareCount"></span></button></div></div>'+
    comparePanel()+'<div class="dexGrid">'+
    panel('dexList',title('dMarket','<button id="watchMarket" class="dFilter">'+star+t('dList')+'</button>')+
    '<p id="missingPool" tabindex="-1" role="status" class="warning" hidden></p><div class="dFilters" id="marketScan">'+[['active','dActive'],['recent','dRecent'],['gainers','dGainers'],['new','dNewPools'],['depth','dInventory']].map(([k,label])=>
      '<button data-scan="'+k+'">'+t(label)+(k==='new'?' <span id="scanCount"></span>':'')+'</button>').join('')+'<span id="listCount"></span></div>'+
    '<p id="depthNote" class="hint" hidden></p><div class="marketSearch"><label>'+icon('search')+'<input type="search" id="dexSearch" placeholder="'+t('dSearch')+'" aria-label="'+t('dSearch')+'"></label>'+
    '<select id="dexQuote" aria-label="'+t('dAny')+'"></select></div>'+
    (main(v)?'<div class="dFilters" id="dexMode"><button data-summary="prices" aria-pressed="true">'+t('prices')+
      '</button><button data-summary="volume" aria-pressed="false">'+t('dVolume')+' · '+t('dCount')+'</button></div>':'')+
    '<div class="dScroll" tabindex="0" role="region" aria-label="'+t('dMarket')+'"><table id="marketTable"><thead><tr><th scope="col" aria-label="'+t('dList')+'">☆</th>'+
    tableHead+'</tr></thead><tbody id="marketBody"></tbody></table></div>'+
    '<p id="dexNoPairs" hidden></p>'+
    (main(v)?'<details id="valueHelp"><summary>'+t('dValue')+' · <span id="dexValueUnit"></span> <span id="valueStatus"></span></summary>'+
      msg('dValueHelp')+msg('dValueTime')+ext('https://gnoswap.io/','GnoSwap')+' · GNOT '+ext('https://www.coingecko.com/en/coins/gno-land','CoinGecko')+'</details>':'')+msg('dRead'))+
    panel('detailPool','<div class="p-title"><h2 id="pairName" tabindex="-1"></h2></div>'+
    '<div id="poolActions"><button id="buyPool" data-order="buy" aria-controls="orderPane"></button><button id="sellPool" data-order="sell" aria-controls="orderPane"></button></div>'+
    '<div id="orderPane" hidden></div><button id="createPool" class="text-button" hidden></button>'+
    '<details id="poolSource"><summary id="scopeTitle"></summary><code id="poolScope"></code><small id="marketId"></small> <button id="copyPool" class="text-button">'+t('copy')+'</button></details>'+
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
    '<details id="poolHelp"><summary>'+t('dHow')+'</summary>'+msg('dExplain')+ext('https://gnoswap.io/','GnoSwap')+nav('about/prices','about')+'</details>'
  initComparison(v)
  on('currency',e=>{
    v.iso=chooseCurrency(e.target.value)
    valueStatus(v)
    table(v)
    capDetails(v,v.data.pairs.find(p=>p.id===v.id))
  },'change')
  on('marketScan',e=>{
    const mode=e.target.closest('button')?.dataset.scan
    if(!mode)return
    selectScan(v,mode)
    table(v)
  })
  on('watchMarket',()=>{v.starOnly=!v.starOnly;table(v)})
  on('dexSearch',()=>table(v),'input')
  on('dexSearch',e=>{
    if(e.defaultPrevented||e.isComposing||e.repeat||!['ArrowDown','Enter'].includes(e.key))return
    const rows=$('marketBody').querySelectorAll('[data-pair]')
    if(!rows.length)return
    e.preventDefault()
    if(e.key==='Enter'&&e.target.value.trim()&&rows.length===1){
      choose(v,rows[0].dataset.pair)
      $('pairName').focus()
    }else rows[0].focus()
  },'keydown')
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
    v.direction=b.dataset.sort===v.field?-v.direction:(b.dataset.sort==='base'?1:-1)
    v.field=b.dataset.sort
    table(v)
  }
  const active=()=>v.data.pairs.find(p=>p.id===v.id)
  for(const b of $('poolActions').querySelectorAll('button'))b.onclick=()=>order(v,active(),b.dataset.order)
  on('copyPool',async()=>{
    const p=active()
    if(!p)return
    try{
      await navigator.clipboard.writeText(p.path)
      if(current(v)&&v.id===p.id)$('copyPool').textContent=t('copied')
    }catch{window.prompt(t('copy'),p.path)}
  })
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
function refreshDetails(v,p,d){
  if(hasUnits(p)&&(!v.reserves||v.reserves.cachedStale||(d.indexOnly?d.rpcHeight>v.reserves.height:d.time-v.reserves.time>=20)))reserves(v,p)
  if(p.tapeError){delete p.trades;delete p.tapeError;loadTape(v,p)}
  if(!$('candlePoint')?.matches(':focus,:hover')&&Math.floor(d.time/60)!==v.minute)chart(v,p)
}
// The shared head already proves that these contiguous blocks contain no transactions.
// A gap, expired fill, partial directory or index delay requires a server read.
function advance(v){
  const d=v.data,h=ui.live
  if(!current(v)||v.loading||v.failed||!d?.directory||d.cachedStale||d.indexOnly||d.noTape||
    h?.chain!==d.chain||h.delayed||h.cachedStale||h.indexOnly||!h.indexed||lateData(h)||
    !Array.isArray(h.blocks)||!Object.hasOwn(d,'oldest'))return false
  const n=h.indexed-d.height
  if(n<0||n>h.blocks.length||h.indexed-d.directoryHeight>=48||!d.pairs.every(hasUnits))return false
  // First head and initial board race. A fresh complete board at that same block needs no second read.
  if(n===0)return !lateData(d)&&!d.partial&&!d.omitted&&!d.bounded&&h.blocks[0]?.[0]===d.height&&h.blocks[0][1]===d.time
  const top=h.blocks[0]?.[1]
  if(!Number.isSafeInteger(top)||top<d.time||top>h.time+1||(d.oldest&&top-d.oldest>86400))return false
  for(let i=0;i<n;i++){
    const [height,stamp,tx]=h.blocks[i]
    if(height!==h.indexed-i||tx!==0||stamp<d.time||stamp>top)return false
  }
  Object.assign(d,{height:h.indexed,rpcHeight:h.height,start:Math.max(d.start,top-86400),time:top,delayed:false})
  d.partial=d.time-d.start<86400
  heads(v)
  const p=d.pairs.find(p=>p.id===v.id)
  if(p)refreshDetails(v,p,d)
  v.minute=Math.floor(d.time/60)
  return true
}
async function update(v){
  if(!current(v)||v.loading)return
  v.loading=true
  let follow=false
  try{
    const prev=v.data,first=!prev
    const focus=/^[a-f0-9]{16}$/.test(v.id)?'&focus='+v.id:''
    const version=prev?.version&&!prev.loadingTape?'&version='+prev.version:''
    const d=await api('dex?chain='+v.chain+'&layout='+(first?'open':'board')+focus+version)
    if(!current(v))return
    if(d.chain!==chainId()||(!d.pairs&&(!prev||prev.version!==d.version)))throw Error('wrongData')
    const changed=first||!d.version||d.version!==prev?.version||!!prev?.noTape!==!!d.noTape||!!prev?.loadingTape!==!!d.loadingTape
    if(!d.pairs)d.pairs=prev.pairs
    else if(prev)for(const pair of d.pairs){
      const old=prev.pairs.find(p=>p.id===pair.id)
      if(!pair.trades&&old?.trades&&!old.tapeError&&pair.tapeKey&&pair.tapeKey===old.tapeKey)pair.trades=old.trades
    }
    v.failed=false
    v.data=d
    follow=first&&d.loadingTape
    if(first)init(v)
    heads(v)
    if(changed){
      // A directory outage can remove every holding while trades remain available.
      const unavailable=v.scan==='depth'?!d.pairs.some(p=>p.inventory):d.noTape
      if(unavailable){
        if(document.activeElement?.dataset.scan===v.scan)$('marketScan').querySelector('[data-scan=active]').focus({preventScroll:true})
        selectScan(v,'active')
      }
      if(!v.selected&&(!d.pairs.some(p=>p.id===v.id)||prev?.loadingTape&&!v.order)){
        const first=d.loadingTape&&d.pairs.find(p=>p.base==='GNS'&&p.quote==='WUGNOT'&&p.fee===3000&&!p.unlisted)
        v.id=first?.id||d.pairs[0]?.id
      }
      const p=d.pairs.find(r=>r.id===v.id)
      // Focus only on the Finder handoff. Do not reclaim focus after an edit
      // during the read, a periodic refresh or a history traversal.
      const jump=first&&v.opener===document.activeElement&&!$('sheet').open
      delete v.opener
      const restore=document.activeElement===$('missingPool')
      showPool(v,!!p)
      setupTable(v)
      if(p){
        details(v,p)
        if(restore||jump)$('pairName').focus()
      }else {
        clearOrder(v);v.displayed=null;v.liquidity++;v.requested=null;v.reserves=null
        if(jump)$('missingPool').focus()
      }
    }else if(v.displayed)refreshDetails(v,d.pairs.find(r=>r.id===v.id),d)
    v.minute=Math.floor(d.time/60)
  }catch(e){
    if(!current(v))return
    if(v.data){
      const loading=v.data.loadingTape
      v.data.loadingTape=false
      v.failed=true
      heads(v)
      if(loading){
        const p=v.data.pairs.find(r=>r.id===v.id)
        if(p)details(v,p)
        else showPool(v,false)
      }
    }else failure($('page'),e,()=>update(v))
  }finally{v.loading=false}
  if(follow&&current(v))await update(v)
}
export async function mount(){
  featureCSS('dex')
  const id=/^#dex\/([a-f0-9]{16})$/.exec(location.hash)?.[1]
  const v=state={turn:ui.version,chain:ui.key,iso:displayCurrency(),field:'count',direction:-1,order:null,watch:new Set(),hours:24,id,
    selected:!!id,scan:'active',liquidity:0,visible:12,side:'all'}
  const jump=ui.poolJump
  delete ui.poolJump
  if(jump?.turn===v.turn&&jump.key===v.chain&&jump.id===id)v.opener=document.activeElement
  try{
    const a=JSON.parse(localStorage.getItem(keyFor(v.chain))||'[]')
    if(Array.isArray(a))for(const id of a)if(/^[a-f0-9]{16}$/.test(id))v.watch.add(id)
  }catch{}
  loadValues(v)
  await update(v)
}
window.addEventListener('dex-clock',()=>{
  if(!state?.data||!current(state))return
  if(state.data.noTape&&!state.data.loadingTape&&!state.loading&&Date.now()>(state.retryAt||0)&&
    !document.hidden&&navigator.onLine!==false&&!$('sheet').open){
    state.retryAt=Date.now()+30000
    update(state)
  }
  if(main(state)){
    if(state.valuesDelayed!==lateValue(state,state.values?.tokens,180)||
       state.gnotDelayed!==lateValue(state,state.values?.gnot,300))valueStatus(state)
    loadValues(state)
  }
  if(lateData(state.data)&&!$('dexTime')?.querySelector('.dLate'))heads(state)
  if(!$('dexCompare').hidden&&!$('compareStamp').hidden&&state.data.directoryTime&&lateData({time:state.data.directoryTime})&&!$('compareStamp').classList.contains('dLate'))compareTime(state)
  if(state.reserves&&lateData(state.reserves)&&!$('reserveTime')?.classList.contains('dLate'))reserveTime(state.reserves)
})
window.addEventListener('dex-tick',()=>{if(state&&!advance(state))update(state)})
