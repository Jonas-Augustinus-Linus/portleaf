import {$,ui,t,esc,on,icon,btn,sheet,line,nav,title,label,warn,msg,waiting,ext,chainId,networkName,api,err,number,formatTime,value,appName,failure,invoke} from './widgets.js'
import {openIdentity,renderRows,showReceipt,walletSubmit} from './wallet.js'
import {checkQuote,plan,units,wrapPlan} from './connect.js'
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
    button.onclick=()=>detail(p,key,{slot:Number(button.dataset.slot)})
  }
  box.querySelector('#aChoose').onclick=()=>{
    sheet(t('aChoose'),'<div id="periodList">'+buttons.map((b,i)=>{
      const [blocks,n]=b.title.split(' · ')
      return '<button data-period="'+i+'"><span>'+esc(blocks)+'</span><b>'+esc(n)+'</b>'+icon('more',15)+'</button>'
    }).reverse().join('')+'</div>')
    for(const row of document.querySelectorAll('#periodList button')){
      row.onclick=()=>detail(p,key,{slot:Number(row.dataset.period)})
    }
  }
}
async function detail(p,key,filters={}){
  const {app=-1,slot=-1,failed=false,page=0}=filters
  const seq=sheet(t('aExplore'),waiting())
  const again=()=>detail(p,key,filters)
  try{
    const d=await api('detail',{chain:key,blocks:p.blocks,height:p.height,app,slot,page,failed})
    if(ui.sheet!==seq)return
    if(d.chain!==p.chain||d.height!==p.height||d.slot!==slot||d.page!==page)throw Error('mismatch')
    const step=attrs=>detail(p,key,{...filters,page:0,...attrs})
    const options=(app<0?d.apps:d.actions)
    const named=d.app?esc(d.app):''
    const times=d.count?line('aSpan',formatTime(d.first)+' – '+formatTime(d.last)):''
    sheet(d.app?appName(d.app):t('aExplore'),
      '<div class="aInterval">'+(slot>0?btn('aEarlier','aEarlier','','text-button'):'')+
      '<span>#'+number(d.start)+' – #'+number(d.end)+'</span>'+
      (slot>=0&&slot<23?btn('aLater','aLater','','text-button'):'')+'</div>'+
      (d.app?'<div class="aPath"><code>'+named+'</code>'+btn('aAllApps','aAllApps','','text-button')+'</div>':'')+
      '<div class="segment tab-switch"><button id="aAllTx" aria-pressed="'+!failed+'">'+t('aAll')+' · '+number(d.size)+'</button>'+
      '<button id="aFailed" aria-pressed="'+failed+'">'+t('aFailed')+' · '+number(d.failed)+'</button></div>'+
      (d.count?'<div class="stats aStats">'+stat('transactions',number(d.count))+stat('addresses',number(d.wallets))+
      stat('aGas',number(BigInt(d.gas)))+stat('aSend',value(d.bankSent))+'</div>'+line('totalGas',value(d.fees)+' GNOT')+times+
      '<h3>'+t(d.app?'aActions':'aApps')+'</h3><div class="aLeaders">'+options.map(a=>{
        const content='<span class="truncate">'+esc(app<0?appName(a.name):a.name)+'</span><b>'+number(a.count)+'</b>'
        return app<0?'<button data-filter="'+a.key+'">'+content+icon('more',14)+'</button>':'<div>'+content+'</div>'
      }).join('')+'</div><div id="detailRows"></div>'+
      '<div class="nRow">'+(page?btn('aNewer','nNewer','','text-button'):'')+(d.more?btn('aOlder','nOlder','','text-button'):'')+'</div>'+
      msg('aDirect'):msg('quiet')))
    on('aEarlier',()=>step({slot:slot-1}))
    on('aLater',()=>step({slot:slot+1}))
    on('aAllApps',()=>step({app:-1}))
    on('aAllTx',()=>step({failed:false}))
    on('aFailed',()=>step({failed:true}))
    on('aOlder',()=>step({page:page+1}))
    on('aNewer',()=>step({page:page-1}))
    for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>step({app:Number(b.dataset.filter)})
    if(d.count)renderRows($('detailRows'),d.entries,key,again)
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
  if(!p)return
  const stale=p.cachedStale||now()-p.ended>120||p.lag>12
  const state=$('headStatus')
  if(!state)return
  state.className=stale?'late':'synced'
  state.innerHTML='<i></i><b>#'+number(p.height)+'</b><span>'+t(stale?'delayed':'indexed')+' · '+formatTime(p.ended)+'</span>'
}
export async function loadPulse(){
  const key=ui.key,version=ui.version,blocks=ui.blocks
  const home=ui.view==='home'
  for(const el of document.querySelectorAll('[data-blocks]'))el.onclick=()=>{ui.blocks=Number(el.dataset.blocks);invoke('chain')}
  try{
    const p=await api('pulse?chain='+key+'&blocks='+blocks)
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
      $('chainTotals').innerHTML=line('networkLabel',chainId())+line('latestHeight','#'+number(p.tip))+
        line('lag',number(p.lag))+line('period',number(Math.round((p.ended-p.began)/60))+' '+t('minutes'))+
        line('nonempty',number(p.busyBlocks)+' / '+number(p.blocks))+line('totalGas',value(p.fees)+' GNOT')+line('apps',number(p.appCount))+
        line('aGas',number(BigInt(p.gasUsed)))+line('aSend',value(p.bankSent)+' GNOT')+msg('aDirect')+
        '<p class="hint">'+t('addressScope')+'</p>'
    }
    if($('latestRows'))renderRows($('latestRows'),p.recent,key)
  }catch(ex){
    if(version!==ui.version)return
    for(const id of ['pulseChart','rankTable','chainTotals','latestRows'])if($(id))failure($(id),ex,()=>invoke(ui.view))
    if($('headStatus'))$('headStatus').textContent=t('offline')
  }
}

let sell='WUGNOT',raw='1'
export function swapPanel(){
  const full=ui.view==='swap'
  return '<section id="trade" class="panel">'+title('swap',full?'<a class="go" href="#lab">'+t('practice')+icon('more',15)+'</a>':nav('swap','expand'),'swap')+
    '<div class="origin"><span>GnoSwap</span><b>'+networkName()+'</b></div><div id="tradeBox"></div></section>'
}
export function loadSwap(auto=true){
  const key=ui.key,asset=sell,buy=other(asset),box=$('tradeBox')
  if(!box)return

  box.innerHTML='<div class="trade-fields"><div class="trade-field"><div class="row"><label for="sellAmount">'+t('pay')+'</label><span id="offered"> </span></div>'+
    '<div class="row"><input id="sellAmount" inputmode="decimal" maxlength="19" autocomplete="off" value="'+esc(raw)+'"><b>'+label(asset)+asset+'</b></div></div>'+
    '<button id="reverse" aria-label="'+t('reverse')+'">'+icon('flip',19)+'</button>'+
    '<div class="trade-field"><div class="row"><label for="result">'+t('receive')+'</label><span id="quoteTime"></span></div><div class="row"><output id="result">—</output><b>'+label(buy)+buy+'</b></div></div></div>'+
    '<div id="quoteTerms" class="quote-meta"></div><div id="tradeError" role="status"></div>'+btn('getQuote','quoteNow','refresh','main wide')+
    '<p class="fine">'+t('poolNote')+'</p>'
  const button=$('getQuote'),input=$('sellAmount'),result=$('result'),terms=$('quoteTerms')
  let seq=0,quote=null,timeout
  const dirty=()=>{
    clearTimeout(timeout)
    seq++
    quote=null
    raw=input.value.trim().replace(',','.')
    terms.innerHTML=''
    $('tradeError').textContent=''
    $('quoteTime').textContent=''
    result.textContent='—'
    button.disabled=false
    button.textContent=t('quoteNow')
  }
  input.oninput=dirty
  input.onkeydown=e=>{if(e.key==='Enter'&&!quote)button.click()}
  on('reverse',()=>{dirty();sell=buy;loadSwap()})
  const syncBalance=()=>{
    if(!input.isConnected)return
    const balance=ui.account?.[asset.toLowerCase()]
    if(balance==null)return
    $('offered').innerHTML=t('balance')+' '+value(balance)+(BigInt(balance)>0n?' <button id="sellMax">'+t('maximum')+'</button>':'')
    on('sellMax',()=>{
      const val=String(balance).padStart(7,'0')
      input.value=val.slice(0,-6)+'.'+val.slice(-6)
      dirty()
    })
  }
  syncBalance()
  if(ui.address)window.addEventListener('balance-loaded',syncBalance,{once:true})
  const refresh=async()=>{
    dirty()
    const run=seq
    try{
      units(raw)
      button.disabled=true
      button.textContent=t('pricing')
      const q=await api('quote',{chain:key,asset,amount:raw})
      if(!input.isConnected||run!==seq)return
      checkQuote(q,key,asset,raw)
      quote=q
      result.textContent=value(q.out)
      $('quoteTime').textContent='#'+number(q.height)
      terms.innerHTML=line('minOut',value(q.minimum)+' '+buy)+line('poolSlippage','0.5%')+
        '<button id="renew" class="text-button">'+icon('refresh',14)+t('refreshPrice')+' · '+formatTime(q.time)+'</button>'
      on('renew',refresh)
      button.textContent=t(ui.connected?'reviewSwap':'adena')
      button.disabled=false
      timeout=setTimeout(()=>{
        if(run===seq&&input.isConnected){
          quote=null
          result.textContent='—'
          $('quoteTime').textContent=''
          terms.innerHTML=msg('expired')
          button.textContent=t('refreshPrice')
        }
      },Math.max(0,(q.time+46)*1000-Date.now()))
    }catch(e){
      if(!input.isConnected||run!==seq)return
      button.disabled=false
      button.textContent=t('quoteNow')
      $('tradeError').innerHTML=msg(err(e))
    }
  }
  button.onclick=()=>{
    if(!quote)return refresh()
    if(!ui.connected)return openIdentity()
    const q=quote,amount=raw,who=ui.address
    try{
      const request=plan(q,who,key,asset,amount)
      const funds=ui.account?.[asset.toLowerCase()]
      if(funds==null||BigInt(funds)<BigInt(q.in)||!ui.account?.gnot||BigInt(ui.account.gnot)===0n)throw Error('shortBalance')
      sheet(t('reviewSwap'),line('networkLabel',networkName()+' · '+chainId())+
        line('pay',value(q.in)+' '+asset)+line('receive',value(q.out)+' '+buy)+line('minOut',value(q.minimum)+' '+buy)+
        line('poolSlippage','0.5%')+line('deadline',formatTime(q.time+120))+
        '<p class="hint">'+t('approval')+'</p><details class="notes"><summary>'+t('messages')+' · 2</summary><pre>'+esc(JSON.stringify(request.messages,null,2))+'</pre></details>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('submitSwap','walletReview','wallet','main wide'))
      on('submitSwap',()=>walletSubmit(()=>plan(q,who,key,asset,amount),()=>window.dispatchEvent(new Event('after-trade'))))
    }catch(e){$('tradeError').innerHTML=warn(err(e))}
  }
  if(auto)refresh()
}

export function feedsPanel(){
  return '<section class="panel" id="oracle">'+title('prices',ui.view==='home'?nav('signals','more'):'<span class="originTag">Ethereum</span>','signals')+
    '<div id="feedRows">'+waiting()+'</div></section>'
}
export async function loadFeeds(){
  const box=$('feedRows')
  if(!box)return
  try{
    const f=await api('feeds')
    if(!box.isConnected)return
    if(f.network!=='ethereum'||f.providers!==2)throw Error('wrongData')
    box.innerHTML=f.rows.map((r,i)=>{
      const stale=f.cachedStale||r.stale||now()-r.updated>r.heartbeat
      return '<button class="priceRow" data-feed="'+i+'">'+label(r.ticker)+'<b>'+r.ticker+' / USD</b><span class="priceValue '+(stale?'late':'')+'">'+number(Number(r.price),{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:r.ticker==='USDC'?6:4})+'</span><small>'+t(stale?'delayed':'updated')+' · '+formatTime(r.updated,now()-r.updated>21600)+'</small></button>'
    }).join('')+'<div class="note-line">Chainlink · Ethereum #'+number(f.height)+'</div>'
    box.querySelectorAll('[data-feed]').forEach(el=>el.onclick=()=>{
      const r=f.rows[Number(el.dataset.feed)]
      sheet(r.ticker+' / USD',line('reference',esc(r.price)+' USD')+line('updated',formatTime(r.updated,true))+
        line('heartbeat',number(r.heartbeat/60)+' '+t('minutes'))+line('round',esc(r.round))+
        '<small>Ethereum · Chainlink</small><pre>'+esc(r.proxy)+'</pre>'+
        '<small>RPC · #'+number(f.height)+'</small><pre>'+esc((f.sources||[]).join(' · '))+'</pre>'+msg('oracleNote')+
        ext('https://etherscan.io/address/'+r.proxy,'Etherscan')+'<div class="group">'+nav('alerts','setAlert')+'</div>')
    })
  }catch(ex){failure(box,ex,loadFeeds)}
}

export function bridgePanel(){
  return '<section class="panel" id="bridge">'+title('bridge',ext('https://docs.chain.link/ccip/directory/mainnet','CCIP'),'bridge')+
    msg('noGnoBridge')+'<div id="laneOptions">'+waiting()+'</div><div id="laneStatus"></div><hr>'+
    '<label class="input-label" for="messageID">'+t('messageID')+'</label>'+
    '<input id="messageID" type="text" class="entry mono" placeholder="0x…" spellcheck="false" autocomplete="off" maxlength="66">'+
    btn('track','track','search','secondary wide')+'<div id="ccipResult" role="status"></div><div class="note-line">'+
    ext('https://ccip.chain.link/','CCIP Explorer')+ext('https://www.transporter.io/','Transporter')+'</div></section>'
}
export async function loadBridge(){
  const box=$('laneOptions'),target=$('ccipResult')
  if(!box)return
  on('track',async()=>{
    const id=$('messageID').value.trim()
    if(!/^0x[0-9a-fA-F]{64}$/.test(id)){target.innerHTML=warn('invalidCCIP');return}
    const b=$('track')
    b.disabled=true
    target.innerHTML=waiting()
    try{
      const result=await api('message',{id})
      target.innerHTML=line('outcome',esc(result.status))+line('networkLabel',esc(result.network))+
        line('lane',esc(result.source)+' → '+esc(result.destination))+
        line('sentTime',formatTime(result.sent,true))+line('receivedTime',result.received?formatTime(result.received,true):'—')+
        ext('https://ccip.chain.link/msg/'+result.id,'CCIP Explorer')
    }catch(e){failure(target,e)}
    finally{b.disabled=false}
  })
  try{
    const data=await api('chains')
    if(!box.isConnected)return
    if(data.chains.length<2)throw Error()
    const options=data.chains.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.name)+'</option>').join('')
    box.innerHTML='<div class="routeSelect"><label>'+t('from')+'<select id="laneFrom">'+options+'</select></label>'+icon('right')+
      '<label>'+t('to')+'<select id="laneTo">'+options+'</select></label></div>'
    $('laneTo').selectedIndex=1
    let id=0
    const load=async()=>{
      const seq=++id,out=$('laneStatus'),from=$('laneFrom').value,to=$('laneTo').value
      if(from===to){out.innerHTML=msg('sameChain');return}
      out.innerHTML=waiting()
      try{
        const result=await api('lane?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to))
        if(seq!==id)return
        out.innerHTML=line('estimate',number(Math.ceil(result.milliseconds/60000))+' '+t('minutes'))+
          '<p class="hint">'+t(result.cachedStale?'lagNotice':'latencyNote')+' · '+formatTime(result.asOf)+'</p>'
      }catch(e){if(seq===id)failure(out,e,load)}
    }
    on('laneFrom',load,'change')
    on('laneTo',load,'change')
    load()
  }catch(e){failure(box,e,()=>invoke('signals'))}
}

export function conversion(){
  return '<section class="panel" id="converter">'+title('wrap','<span class="statusTag">1 ∶ 1</span>','flip')+
    msg('wrapHelp')+'<div id="wrapMode" class="segment tab-switch">'+
    '<button data-wrap="GNOT" aria-pressed="true">GNOT → WUGNOT</button>'+
    '<button data-wrap="WUGNOT" aria-pressed="false">WUGNOT → GNOT</button></div>'+
    '<label class="input-label" for="wrapAmount">'+t('wrapAmount')+' · <span id="wrapIn">GNOT</span></label>'+
    '<input id="wrapAmount" inputmode="decimal" maxlength="19" placeholder="1" autocomplete="off" class="entry">'+
    '<div id="wrapError" role="status"></div>'+btn('wrapReview','wrapReview','wallet','secondary wide')+msg('wrapStep')+'</section>'
}
export function loadConversion(){
  const key=ui.key,box=$('converter')
  if(!box)return
  const input=$('wrapAmount'),error=$('wrapError'),button=$('wrapReview')
  let asset='GNOT',seq=0
  function reset(){seq++;button.disabled=false;error.textContent=''}
  for(const mode of box.querySelectorAll('[data-wrap]')){
    mode.onclick=()=>{
      asset=mode.dataset.wrap
      for(const item of box.querySelectorAll('[data-wrap]'))item.setAttribute('aria-pressed',item===mode?'true':'false')
      $('wrapIn').textContent=asset
      reset()
    }
  }
  input.oninput=reset
  button.onclick=async()=>{
    const raw=input.value.trim().replace(',','.')
    const turn=++seq,who=ui.address
    try{
      const size=units(raw)
      if(asset==='GNOT'&&size<1000n)throw Error('minimumDeposit')
      if(!ui.connected||!who)return openIdentity()
      const balance=ui.account?.[asset.toLowerCase()]
      if(balance==null||BigInt(balance)<size||!ui.account?.gnot||BigInt(ui.account.gnot)<=(asset==='GNOT'?size:0n))
        throw Error('shortBalance')
      button.disabled=true
      error.innerHTML=waiting('verifying')
      const snapshot=await api('wrapper',{chain:key})
      if(turn!==seq||!box.isConnected||who!==ui.address||!ui.connected||ui.key!==key||$('sheet').open)return
      const request=wrapPlan(snapshot,who,key,asset,raw)
      const target=asset==='GNOT'?'WUGNOT':'GNOT'
      const token=asset
      error.textContent=''
      sheet(t('wrapReview'),line('networkLabel',networkName()+' · '+chainId())+
        line('pay',value(size)+' '+asset)+line('receive',value(size)+' '+target)+
        line('blockNumber','#'+number(snapshot.height))+
        '<div class="verified">'+icon('check')+t('wrapSource')+'</div>'+
        '<details class="notes"><summary>'+t('messages')+' · 1</summary><pre>'+esc(JSON.stringify(request.messages,null,2))+'</pre></details>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('submitWrap','walletReview','wallet','main wide'))
      on('submitWrap',()=>walletSubmit(()=>wrapPlan(snapshot,who,key,token,raw),()=>window.dispatchEvent(new Event('after-trade'))))
    }catch(e){if(turn===seq&&box.isConnected)error.innerHTML=warn(e.message==='minimumDeposit'?'minimumDeposit':err(e))}
    finally{if(turn===seq){button.disabled=false;if(error.querySelector('.wait'))error.textContent=''}}
  }
}
