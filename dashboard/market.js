import {$,ui,t,esc,on,icon,btn,sheet,line,nav,title,label,warn,msg,waiting,featureCSS,chainId,networkName,api,err,number,formatTime,value,appName,failure,invoke} from './widgets.js'
import {renderRows,showReceipt} from './wallet.js'
import {checkQuote,units} from './chain-data.js'
const now=()=>Math.floor(Date.now()/1000)
const other=s=>s==='GNS'?'WUGNOT':'GNS'
const barHeight=(n,max)=>Math.max(2,Math.round(n*94/max))
const metrics={tx:'transactions',wallets:'aActive',gas:'aGas',fees:'totalGas',send:'aSend',failed:'failed'}
function choice(){
  return '<div class="axis-tools"><select id="chartMetric" aria-label="'+t('aChange')+'">'+Object.entries(metrics).map(([m,k])=>'<option value="'+m+'" '+(m===ui.metric?'selected':'')+'>'+t(k)+'</option>').join('')+'</select>'+
    btn('aAll','aAll','search','text-button')+'</div>'
}
export function histogram(row,metric='tx'){
  const values=(metric==='tx'||!row.series?.[metric])?row.bins:row.series[metric]
  const top=Math.max(...values.map(Number),1)
  const step=row.blocks/24
  const amount=n=>['fees','send'].includes(metric)?value(n)+' GNOT':number(BigInt(n))+' '+t(metric==='tx'?'txShort':metrics[metric])
  return '<div class="hist-wrap"><svg viewBox="0 0 576 104" aria-hidden="true" preserveAspectRatio="none"><path stroke="#e0e9f0" stroke-dasharray="4 4" d="M0 5H576 M0 53H576"/>'+
    values.map((n,i)=>{
      const h=barHeight(Number(n),top)
      return '<rect x="'+(i*24+2)+'" y="'+(101-h)+'" width="19" height="'+h+'" fill="'+(+n===0?'#dce8f2':metric==='failed'?'#c24852':+n===top?'#087e69':'#4077d8')+'" rx="3"/>'
    }).join('')+'</svg><div class="hits" role="toolbar" aria-label="'+t('aExplore')+'">'+values.map((n,i)=>{
      const tip='#'+number(row.start+step*i)+' – #'+number(row.start+step*(i+1)-1)+' · '+amount(n)
      return '<button data-slot="'+i+'" tabindex="'+(i?'-1':'0')+'" aria-label="'+t('aExplore')+' · '+tip+'" title="'+tip+'"></button>'
    }).join('')+'</div></div>'+
    '<div class="axis"><span>'+formatTime(row.began)+'</span><button id="aChoose" title="'+t('aChoose')+'"><span class="sr-only">'+t('aChoose')+' · </span><span id="barHelp">'+number(step)+' '+t('perBar')+'</span>'+icon('more',14)+'</button><span>'+formatTime(row.ended)+'</span></div>'
}
function chartEvents(box,p,key){
  const output=box.querySelector('#barHelp')
  if(!output)return
  const initial=output.textContent
  const buttons=[...box.querySelectorAll('.hits button')]
  const range=slot=>detail(p,key,{slot,failed:box.querySelector('#chartMetric')?.value==='failed'})
  const focus=(i,j)=>{buttons[i].tabIndex=-1;buttons[j].tabIndex=0;buttons[j].focus()}
  for(const [i,button] of buttons.entries()){
    const show=()=>output.textContent=button.title
    button.onfocus=()=>{
      for(const el of buttons)el.tabIndex=(el===button?0:-1)
      show()
    }
    button.onpointerenter=show
    button.onkeydown=e=>{
      const jump={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:buttons.length-1}
      if(!Object.hasOwn(jump,e.key))return
      e.preventDefault()
      focus(i,(jump[e.key]+buttons.length)%buttons.length)
    }
    button.onblur=button.onpointerleave=()=>output.textContent=initial
    button.onclick=()=>range(Number(button.dataset.slot))
  }
  box.querySelector('#aChoose').onclick=()=>{
    sheet(t('aChoose'),'<div id="periodList">'+buttons.map((b,i)=>{
      const [blocks,n]=b.title.split(' · ')
      return '<button data-period="'+i+'"><span>'+esc(blocks)+'</span><b>'+esc(n)+'</b>'+icon('more',15)+'</button>'
    }).reverse().join('')+'</div>')
    for(const row of document.querySelectorAll('#periodList button')){
      row.onclick=()=>range(Number(row.dataset.period))
    }
  }
}
async function detail(p,key,filters={}){
  const {app=-1,slot=-1,failed=false,page=0}=filters
  const seq=sheet(t('aExplore'),waiting())
  const again=()=>detail(p,key,filters)
  try{
    const [d,{show}]=await Promise.all([
      api('detail',{chain:key,blocks:p.blocks,height:p.height,app,slot,page,failed}),
      import('./explore.js')
    ])
    if(ui.sheet!==seq)return
    if(d.chain!==p.chain||d.height!==p.height||d.slot!==slot||d.page!==page)throw Error('mismatch')
    const step=attrs=>detail(p,key,{...filters,page:0,...attrs})
    show(d,{key,app,slot,page,failed,again,step,stat})
  }catch(e){
    if(ui.sheet!==seq)return
    sheet(t('aExplore'),warn(e.message==='stale'?'aExpired':err(e))+btn('aRefresh','refresh','refresh','secondary wide'))
    on('aRefresh',()=>invoke(ui.view))
  }
}
function stat(k,v){return '<div><small>'+t(k)+'</small><strong>'+v+'</strong></div>'}
function ranked(p,compact=false){
  return p.apps.slice(0,compact?6:12).map((a,i)=>{
    const percent=p.total?100*a.count/p.total:0
    return '<button class="rank" data-app="'+i+'" title="'+esc(a.app)+'"><span class="ord">'+String(i+1).padStart(2,'0')+'</span><span class="r-name"><b class="truncate">'+esc(appName(a.app))+'</b>'+
      ('<small class="truncate">'+esc(a.action)+' · '+number(a.wallets)+' '+t('addresses')+(compact?'':' · '+number(a.failed)+' '+t('failed'))+'</small>')+'</span>'+
      '<span class="r-track"><span>'+number(percent,{maximumFractionDigits:1})+'%</span><meter min="0" max="100" value="'+percent+'"></meter></span><strong>'+number(a.count)+'</strong>'+icon('more',14)+'</button>'
  }).join('')||msg('quiet')
}
function rankClick(box,p,key){
  for(const button of box.querySelectorAll('[data-app]'))button.onclick=()=>{
    const a=p.apps[Number(button.dataset.app)]
    const pc=number(a.count/p.total*100,{maximumFractionDigits:2})+'%'
    sheet(appName(a.app),'<code>'+esc(a.app)+'</code>'+line('share',pc)+line('transactions',number(a.count))+
      line('addresses',number(a.wallets))+line('failed',number(a.failed))+line('topAction',esc(a.action))+
      line('lastBlock','#'+number(a.height))+msg('classify')+btn('aInspect','aInspect','search','main wide')+btn('representative','representative','receipt','secondary wide'))
    on('aInspect',()=>detail(p,key,{app:Number(button.dataset.app)}))
    on('representative',()=>showReceipt(a.hash,key))
  }
}
export function pulseCard(){
  return '<section id="pulseCard" class="panel">'+title('pulse',ui.view==='chain'?
    '<div class="segment">'+[240,1440].map(n=>'<button data-blocks="'+n+'" aria-pressed="'+(ui.blocks===n)+'">'+number(n)+'</button>').join('')+'</div>':nav('chain','explore'),'chain')+'<div id="pulseChart">'+waiting()+'</div></section>'
}
export function ranksCard(){
  return '<section id="rankCard" class="panel">'+title('concentration',ui.view==='chain'?'':nav('chain','more'))+'<div id="rankTable">'+waiting()+'</div></section>'
}
export function pulseStatus(p){
  if(!p||ui.live?.chain===chainId())return
  const stale=p.indexOnly||p.cachedStale||now()-p.ended>120||p.lag>12
  const state=$('headStatus')
  if(!state)return
  state.className=stale?'late':'synced'
  state.innerHTML='<i></i><b>#'+number(p.height)+'</b><span>'+t(stale?'delayed':'indexed')+' · '+formatTime(p.ended)+'</span>'
}
export async function loadPulse(silent=false){
  if(ui.pulseLoad===ui.version)return
  ui.pulseLoad=ui.version
  const key=ui.key,version=ui.version,blocks=ui.blocks
  const home=ui.view==='home'
  for(const el of document.querySelectorAll('[data-blocks]'))el.onclick=()=>{ui.blocks=Number(el.dataset.blocks);invoke('chain')}
  try{
    const p=await api('pulse?chain='+key+'&blocks='+blocks)
    if(silent&&(document.activeElement.closest('#pulseChart,#rankTable,#latestRows')||$('sheet').open))return
    if(silent&&ui.pulse?.height===p.height&&ui.pulse?.tip===p.tip&&ui.pulse?.indexOnly===p.indexOnly&&ui.pulse?.cachedStale===p.cachedStale&&ui.pulse?.blocks===p.blocks&&$('pulseChart')?.querySelector('.stats'))return
    if(version!==ui.version)return
    if(p.chain!==chainId()||p.blocks!==blocks||p.bins.length!==24)throw Error('wrongData')
    ui.pulse=p
    pulseStatus(p)
    const box=$('pulseChart')
    if(!box)return
    const stale=p.cachedStale||now()-p.ended>120||p.lag>12
    box.innerHTML=(stale?warn('lagNotice'):'')+
      '<div class="stats">'+stat('transactions',number(p.total))+stat('addresses',number(p.wallets))+stat('failed',number(p.failed))+stat('busyBlock',number(p.peak))+'</div>'+
      (home?'':choice())+'<div id="chartBars">'+histogram(p,home?'tx':ui.metric)+'</div>'+
      (home?'':msg('aClick'))+'<div class="note-line"><span>'+number(p.blocks)+' '+t('blocks')+' · #'+number(p.start)+' – #'+number(p.height)+'</span><span>'+t('topBlock')+' '+(p.peakHeight?'#'+number(p.peakHeight):'—')+'</span></div>'
    chartEvents(box,p,key)
    on('aAll',()=>detail(p,key))
    on('chartMetric',e=>{
      ui.metric=e.currentTarget.value
      $('chartBars').innerHTML=histogram(p,ui.metric)
      chartEvents(box,p,key)
    },'change')
    if($('rankTable')){
      $('rankTable').innerHTML=ranked(p,home)+(home?'':'<p class="hint">'+t('classify')+'</p>')
      rankClick($('rankTable'),p,key)
    }
    if($('chainTotals')){
      $('chainTotals').innerHTML=line('networkLabel',chainId())+line('latestHeight',p.tip?'#'+number(p.tip):'—')+
        (p.indexOnly?line('indexName','#'+number(p.height)):line('lag',number(p.lag)))+line('period',number(Math.round((p.ended-p.began)/60))+' '+t('minutes'))+
        line('nonempty',number(p.busyBlocks)+' / '+number(p.blocks))+line('totalGas',value(p.fees)+' GNOT')+line('apps',number(p.appCount))+
        line('aGas',number(BigInt(p.gasUsed)))+line('aSend',value(p.bankSent)+' GNOT')+msg('aDirect')+
        '<p class="hint">'+t('addressScope')+'</p>'
    }
    if($('latestRows'))renderRows($('latestRows'),p.recent,key)
  }catch(ex){
    if(version!==ui.version)return
    if(silent&&$('pulseChart')?.querySelector('.stats')){if($('headStatus'))$('headStatus').textContent=t('delayed');return}
    for(const id of ['pulseChart','rankTable','chainTotals','latestRows'])if($(id))failure($(id),ex,()=>invoke(ui.view))
    if($('headStatus')&&!ui.live)$('headStatus').textContent=t('offline')
  }finally{if(ui.pulseLoad===version)ui.pulseLoad=null}
}

let tolerance=50
export function switchPair(asset){
  if(!['GNS','WUGNOT'].includes(asset))return
  sell=asset
  invoke('swap')
}
let sell='WUGNOT',saved='1',preset
export function swapPanel(){
  const full=ui.view==='swap'
  return '<section id="trade" class="panel">'+title('swap',full?nav('leaf','tryLeaf'):nav('swap','expand'),'swap')+
    '<div id="tradeBox"></div>'+(full?'<div class="origin marketLink">'+nav('dex','allPools')+'</div>':'')+'</section>'
}

export function loadSwap(auto=true){
  const intent=ui.view==='swap'?ui.quoteIntent:undefined
  if(intent!==undefined){
    delete ui.quoteIntent
    saved=''
    preset=null
    sell='WUGNOT'
  }
  const key=ui.key,asset=sell,buy=other(asset),box=$('tradeBox')
  if(!box)return
  if(preset&&(preset.key!==key||preset.asset!==asset||preset.address!==ui.address)){
    saved=''
    preset=null
  }
  let raw=saved
  const practice=t('practice')+' · dev · PORT ↔ TIDE'
  const token=(a,id)=>'<button class="tokenPick" id="'+id+'" title="'+t('chooseToken')+'">'+label(a)+a+'<span class="sr-only"> · '+t('chooseToken')+'</span>'+icon('down',14)+'</button>'
  box.innerHTML='<div id="swapContext" class="origin"><span>GnoSwap · '+networkName()+' · '+chainId()+'</span>'+
    (ui.preview?msg('previewRead'):'')+'</div>'+
    '<div class="trade-fields"><div class="trade-field"><div class="row"><label for="sellAmount">'+t('pay')+'</label><span id="offered"></span></div>'+
    '<div class="row"><input id="sellAmount" aria-describedby="chooseSell swapContext offered" inputmode="decimal" placeholder="0" autocomplete="off" value="'+esc(raw)+'">'+token(asset,'chooseSell')+'</div></div>'+
    '<button id="reverse" aria-label="'+t('reverse')+'">'+icon('flip',20)+'</button>'+
    '<div class="trade-field"><div class="row"><label for="result">'+t('estimatedOut')+'</label><span id="quoteTime"></span></div><div class="row swapOutput"><output id="result" aria-live="off">—</output>'+token(buy,'chooseBuy')+'</div></div></div>'+
    '<div id="quoteTerms" class="quote-meta"></div><div id="tradeError" role="status" aria-atomic="true"></div>'+btn('getQuote','quoteNow','refresh','main wide')+
    '<div class="origin">'+nav('lab',practice)+(ui.view==='swap'?nav('prices','viewPrice'):'')+'</div>'
  const button=$('getQuote'),input=$('sellAmount'),result=$('result'),terms=$('quoteTerms')
  const read=()=>input.value.trim().replace(',','.')
  let seq=0,quote=null,timeout,typing,pausedAt=null,details,reviewSheet
  const dirty=()=>{
    details?.retireReview(reviewSheet,()=>refresh(),input)
    reviewSheet=undefined
    pausedAt=null
    clearTimeout(timeout)
    clearTimeout(typing)
    seq++
    quote=null
    raw=read()
    input.removeAttribute('aria-invalid')
    terms.innerHTML=''
    $('tradeError').textContent=''
    $('quoteTime').textContent=''
    result.textContent='—'
    button.disabled=false
    button.textContent=t('quoteNow')
  }
  const change=fromBalance=>{
    $('swapSource')?.remove()
    preset=fromBalance?{key,asset,address:ui.address}:null
    dirty()
    saved=raw.length<=19?raw:''
    if(!raw||/^0\.?0*$/.test(raw)){button.disabled=true;button.textContent=t('enterAmount');return}
    try{units(raw)}catch{
      button.disabled=true
      input.setAttribute('aria-invalid','true')
      $('tradeError').innerHTML=warn('badAmount')
      return
    }
    if(!ui.saver)typing=setTimeout(()=>{if(input.isConnected)refresh()},500)
  }
  input.oninput=()=>change(false)
  input.onkeydown=e=>{if(e.key==='Enter'&&!quote)button.click()}
  const reverse=()=>{
    const control=document.activeElement.id
    dirty()
    sell=buy
    loadSwap(!ui.saver||ui.view==='swap')
    if(['reverse','chooseSell','chooseBuy'].includes(control))$(control).focus({preventScroll:true})
  }
  on('reverse',reverse)
  const pending=new WeakMap()
  async function action(control,open,estimate=false){
    const ticket=ui.sheet,run=seq
    if(pending.get(control)===run)return
    pending.set(control,run)
    control.setAttribute('aria-busy','true')
    const active=()=>input.isConnected&&key===ui.key&&ticket===ui.sheet&&!ui.busy&&seq===run
    try{
      const actions=await (estimate?import('./swap-review.js'):import('./swap-actions.js'))
      if(active())open(actions)
    }catch(e){
      if(!active())return
      if(e.message==='expired')return expire()
      $('tradeError').innerHTML=warn(err(e))
    }finally{
      if(pending.get(control)===run){
        pending.delete(control)
        control.removeAttribute('aria-busy')
      }
    }
  }
  for(const [id,current] of [['chooseSell',asset],['chooseBuy',buy]])
    on(id,e=>action(e.currentTarget,m=>m.chooseToken(asset,buy,current,reverse)))
  if(ui.address){
    const offered=$('offered')
    const syncBalance=async()=>{
      const balance=ui.account?.[asset.toLowerCase()]
      offered.textContent=balance==null?'':t('balance')+' '+value(balance)
      if(!balance||balance==='0')return $('sellShares')?.remove()
      featureCSS('pool-order')
      try{
        const {balanceButtons}=await import('./swap-actions.js')
        if(input.isConnected&&key===ui.key)balanceButtons(input,asset,()=>change(true))
      }catch{/* The balance and manual amount field still work offline. */}
    }
    syncBalance()
    offered.addEventListener('balance-loaded',syncBalance)
  }
  const pause=(attempt=0,delay=0)=>{
    pausedAt={height:ui.live?.height||0,attempt,after:now()+Math.max(delay,attempt*5)}
    $('tradeError').innerHTML=warn('quoteWaiting')
    button.textContent=t('refreshPrice')
  }
  const expire=()=>{
    dirty()
    if(ui.live&&now()-ui.live.time>20)return pause()
    $('tradeError').innerHTML=msg('expired')
    button.textContent=t('refreshPrice')
  }
  // Only retry an unchanged, read-only estimate. Edits, chain switches and
  // navigation discard the pending estimate. No wallet or signing calls here.
  button.addEventListener('market-resumed',()=>{
    if(pausedAt&&ui.live?.height>pausedAt.height&&now()>=pausedAt.after&&key===ui.key&&input.isConnected)
      refresh(pausedAt.attempt+1)
  })
  const refresh=async(attempt=0)=>{
    if(!input.isConnected)return
    dirty()
    const run=seq
    try{
      units(raw)
      button.disabled=true
      button.textContent=t('pricing')
      featureCSS('pool-order')
      const [q,view]=await Promise.all([api('quote',{chain:key,asset,amount:raw}),import('./swap-review.js')])
      if(!input.isConnected||run!==seq||key!==ui.key)return
      checkQuote(q,key,asset,raw)
      details=view
      details.showShortcut(q,asset,buy,tolerance,n=>{tolerance=n},()=>refresh())
      quote=q
      result.textContent=value(q.out)
      $('quoteTime').textContent='#'+number(q.height)
      button.textContent=t('reviewSwap')
      button.disabled=false
      timeout=setTimeout(()=>{
        if(run===seq&&input.isConnected)expire()
      },Math.max(0,(q.time+46)*1000-Date.now()))
    }catch(e){
      if(!input.isConnected||run!==seq)return
      button.disabled=false
      button.textContent=t('quoteNow')
      if(navigator.onLine===false)$('tradeError').innerHTML=warn('noNetwork')
      else if(attempt<3&&['stale','expired','unavailable'].includes(e.message))pause(attempt,e.retryAfter)
      else $('tradeError').innerHTML=warn(err(e))
    }
  }
  button.onclick=()=>{
    if(!quote)return refresh()
    const q=quote,amount=raw,who=ui.address,bps=tolerance,run=seq
    const current=()=>input.isConnected&&run===seq&&key===ui.key&&read()===amount&&quote===q&&bps===tolerance
    action(button,({reviewSwap})=>{
      if(!current())return
      const body=details.shortcutReview(q,asset,buy,bps)
      reviewSheet=reviewSwap({q,key,asset,amount,bps,who,current,expire,body,practice})
    })
  }
  if(!raw)change(false)
  else if(auto)refresh()
  if(intent!==undefined)action(input,m=>{if(m.fromConverter(input,intent))refresh()},true)
}
