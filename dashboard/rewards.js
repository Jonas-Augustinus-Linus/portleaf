import {$,ui,t,esc,cut,icon,number,value,formatTime,featureCSS,btn,title,panel,line,msg,waiting,sheet,closeSheet,invoke,nav} from './widgets.js'
import {journal,currentActor,selectActor} from './journal.js'
import {quote,micros,verify,historyRows,issued,projected,seed,ceiling,width,rates} from './rewards-math.js'
import {G,L,unit,clock,read,state,route,link,errorText,terms,costs,details,commit,proofView,unlock,failed} from './rewards-actions.js'

const modes=Object.keys(rates)
const percent=bps=>number(bps/100,{minimumFractionDigits:2,maximumFractionDigits:2})+'%'
const coin=token=>'<span class="lfCoin '+(token===L?'lfGreen':'')+'">'+(token===L?icon('leaf',17):'G')+'</span>'+token
const raw=n=>String(n/1e6)
const walletName=s=>s.address?esc(cut(s.address))+' · '+(s.actor?'B':'A'):t('lfTrial')
const code=(k,v)=>'<div class="lfCode">'+t(k)+'<code>'+esc(v)+'</code></div>'
const logo='<svg class="lfArt" viewBox="0 0 250 160" aria-hidden="true" fill="none" stroke="currentColor">'+
  '<g opacity=".26"><circle cx="132" cy="78" r="71"/><circle cx="132" cy="78" r="94"/><circle cx="132" cy="78" r="119"/>'+
  '<path d="M5 78h242M132-10v180M0 147 230 14" stroke-dasharray="2 5"/></g>'+
  '<g stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><path d="M94 112C65 44 143 55 179 24c8 76-34 114-85 88Z" fill="#105469"/>'+
  '<path d="m82 127 75-75m-46 46 37-5m-19-15 2-15"/><circle cx="202" cy="87" r="3" fill="currentColor"/></g></svg>'

function hero(s){
  const stat=(key,v)=>'<div><span>'+t(key)+'</span><b>'+value(v)+'</b></div>'
  return logo+'<div class="lfHeroText"><div class="lfMark">'+icon('leaf',21)+' LEAF <span>v2 · Gno dev</span></div>'+
    '<h2>'+t('rwAvailable')+'</h2><div class="lfFigure" id="rwBalance">'+value(s.leaf??0)+' <small>LEAF</small></div>'+
    '<div class="rwForum">'+nav('forum','rwUse')+'<span>'+unit(s.thanks,L)+'</span></div></div>'+
    '<div class="lfStats">'+stat('rwEarned',s.earned??0)+stat('rwReceived',s.received??0)+stat('rwSent',s.sent??0)+'</div>'
}
function allocation(s){
  const bucket=(key,ratio,n)=>'<div><span><i></i>'+t(key)+'</span><strong>'+ratio+'%</strong><b>'+unit(n)+'</b></div>'
  return title('lfSplit','<span class="lfMatch">'+icon('check',16)+t('lfMatch')+'</span>')+
    '<div class="rwRevenue"><b>'+unit(s.fees)+'</b> · '+number(s.swaps)+' '+t('rwFills')+'</div>'+
    '<div class="lfBar" aria-hidden="true"><i></i><i></i><i></i></div><div class="lfLegend">'+
    bucket('rwLP',60,s.reinvested)+bucket('rwReserve',20,s.spent+s.pending)+bucket('lfOps',20,s.operations)+'</div>'+
    '<div class="rwPot">'+line('rwSaved',value(s.pending)+' / '+unit(s.target))+
    '<progress aria-label="'+t('rwSaved')+'" value="'+s.pending+'" max="'+s.target+'"></progress>'+
    line('rwCounter',number(s.swaps-s.last)+' / '+s.timeout)+'</div>'+msg('rwBatch')+
    '<details id="leafAudit"><summary>'+t('lfAccounts')+'</summary>'+msg('rwLocked')+
    line('lfPool',unit(s.x)+' · '+unit(s.y,L))+line('lfOutside',unit(s.supply-s.y,L))+
    line('lfVault',unit(s.vaultGnot)+' · '+unit(s.vaultLeaf,L))+line('lfSpent',unit(s.spent))+
    ['pool','vault','issuer','realm','denom'].map(k=>code('lf'+k,s[k])).join('')+'</details>'
}
function supply(s){
  const at=s.era*width,done=s.issued===ceiling
  const next=done?0:at+width-s.credits
  return title('rwSupply','<span class="rwTag">'+t('rwEra')+' '+number(s.era+1)+'</span>','leaf')+
    '<div class="rwStock"><b id="leafSupply">'+unit(s.supply,L)+'</b>'+t('lfSupply')+'</div>'+
    '<progress value="'+s.issued+'" max="'+ceiling+'" aria-label="'+t('lfIssued')+'"></progress>'+
    line('rwCeiling',unit(ceiling,L))+line('lfMint',unit(seed,L)+' · 1%')+line('rwIssued',unit(s.issued-seed,L))+
    line('rwRemaining',unit(ceiling-s.issued,L))+line('lfBurned','<span id="leafBurned">'+unit(s.burned,L)+'</span>')+
    '<div class="lfCost">'+line('rwEligible',unit(s.credits))+line('rwRate',unit(issued(at+1e6)-issued(at),L))+
    (done?msg('rwCapDone'):line('rwUntil',unit(next)))+'</div>'+msg('rwCurve')
}
function monitor(s){
  const row=(m,n,fee)=>'<div><span>'+route(m)+'</span><span>'+percent(rates[m])+'</span><span>'+number(n)+'</span><span>'+value(fee)+'</span></div>'
  return title('rwRoutes','<span class="rwTag">'+G+'</span>','prices')+
    '<div class="rwTable"><div><span>'+t('lfAction')+'</span><span>'+t('rwFeeRate')+'</span><span>'+t('lfTrades')+'</span><span>'+t('lfFees')+'</span></div>'+
    row('swap',s.swaps-s.limits-s.quick,s.fees-s.limitFees-s.quickFees)+row('limit',s.limits,s.limitFees)+row('quick',s.quick,s.quickFees)+'</div>'+
    (s.address?'<div class="rwPot">'+line('rwMyFees',unit(s.myFees))+line('rwMyFills',number(s.fills))+'</div>':'')+
    msg('rwCreditRule')+msg('rwRatio')
}
function scenario(){
  const slider=(id,key,min,max,step,base)=>'<label for="'+id+'"><span>'+t(key)+'</span><output for="'+id+'" id="'+id+'Out"></output></label>'+
    '<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+base+'">'
  return '<details id="rwScenario"><summary>'+t('rwLab')+'</summary>'+msg('rwSimOnly')+
    '<label for="rwCapChoice">'+t('rwCeiling')+'</label><select id="rwCapChoice">'+[1,21,100].map(k=>
      '<option value="'+k+'">'+unit(k*ceiling,L)+(k===1?' · '+t('rwCurrent'):'')+'</option>').join('')+'</select>'+
    slider('rwEra','rwEra',1,48,1,1)+slider('rwBps','rwFeeRate',5,25,1,5)+slider('rwShare','rwLP',20,80,5,60)+
    '<div class="lfBreak" id="rwProjection" aria-live="polite"></div>'+msg('rwVolume')+'</details>'
}
function project(){
  const n=Number($('rwEra').value)-1,bps=Number($('rwBps').value),share=Number($('rwShare').value)
  const k=Number($('rwCapChoice').value),fee=bps*1000,lp=fee*share/100,bb=fee/5
  const total=projected((n+1)*width,k),start=projected(n*width,k)
  $('rwEraOut').textContent=number(n+1)
  $('rwBpsOut').textContent=percent(bps)
  $('rwShareOut').textContent=share+'%'
  $('rwProjection').innerHTML=line('lfMint',unit(seed*k,L))+line('rwThanks',unit(1000*k,L))+line('rwApp',unit(fee))+line('rwLP',unit(lp))+line('rwReserve',unit(bb))+
    line('lfOps',unit(fee-lp-bb))+line('rwSample',unit(projected(n*width+5000,k)-start,L))+
    line('rwBudget',unit(total-start,L))+line('rwEnd',unit(total,L))
}
function tx(e,who){
  const tip=e.mode==='thanks',initial=e.mode==='seed',buy=e.asset==='GNOT'
  const actor=e.owner===who?t('lfYou'):e.recipient===who?t('rwReceived'):cut(e.owner)
  const delta=e.reward-e.burn+(initial?e.output:0)
  return '<a class="lfTx" href="#'+link(e.id)+'" data-receipt="'+e.id+'"><span class="lfKind">'+
    '<i class="'+(initial?'lfMint':buy||tip?'lfBuy':'lfSell')+'">'+icon(initial||tip?'leaf':buy?'in':'arrow',19)+'</i>'+
    '<span>'+route(e.mode)+'<small>#'+e.id+' · '+esc(formatTime(e.time,true))+'</small></span></span>'+
    '<span>'+unit(e.amount,buy?G:L)+'<small>'+esc(actor)+'</small></span>'+
    '<span class="lfSpent">'+(initial||tip?'—':unit(e.reward,L))+'</span>'+
    '<span class="lfDelta">'+(delta>0?'+ ':delta<0?'− ':'')+unit(Math.abs(delta),L)+'</span>'+icon('more',17)+'</a>'
}
function trading(){
  return title('rwTrade','<span id="lfWho"></span>','swap')+
    '<div id="rwModes" role="group" aria-label="'+t('rwRoutes')+'">'+modes.map(m=>
      '<button type="button" data-mode="'+m+'">'+route(m)+'<small>'+percent(rates[m])+'</small></button>').join('')+'</div>'+
    '<p class="hint" id="rwModeHelp"></p>'+
    '<form id="lfForm"><div class="lfAsset"><div><label for="leafAmount">'+t('lfPay')+'</label><small id="lfFromBalance"></small></div>'+
    '<div><input id="leafAmount" inputmode="decimal" value="10" maxlength="12" autocomplete="off" spellcheck="false" aria-describedby="lfProblem"><b id="lfFrom"></b></div></div>'+
    '<div class="lfTurn"><button type="button" id="leafFlip" aria-label="'+t('lfFlip')+'">'+icon('flip',18)+'</button></div>'+
    '<div class="lfAsset"><div><span>'+t('lfGet')+'</span><small id="lfToBalance"></small></div>'+
    '<div><output id="leafOutput" for="leafAmount"></output><b id="lfTo"></b></div></div>'+
    '<div id="rwBound" hidden><label for="rwMin">'+t('rwMin')+' <span id="rwToken"></span></label>'+
    '<input id="rwMin" inputmode="decimal" maxlength="12" autocomplete="off" aria-describedby="lfProblem"></div>'+
    '<div id="lfEstimate"></div><p id="lfProblem" role="status"></p><button id="leafAction" type="submit" class="main wide"></button>'+
    '<p id="lfScope" class="hint"></p></form><div id="rwWatch" hidden><div id="rwWatching" role="status"></div>'+
    btn('rwCancel','rwCancel','close','secondary wide')+'</div>'
}
function layout(s){
  return '<div class="lfTop"><span>'+t('lfScope')+'</span><div class="lfActions">'+
    (s.legacy?nav('leaf/v1','rwArchive'):'')+nav('leaf/compare','lfCompare')+
    '<button id="leafRefresh">'+icon('refresh',15)+'<span></span></button></div></div>'+
    '<div class="lfNotice" id="lfNotice" role="status"></div><div class="lfLayout rwLayout">'+
    '<section id="lfHero"></section>'+panel('lfSplit')+panel('lfTrade',trading())+'</div>'+
    '<div class="rwColumns">'+panel('rwSupply')+panel('rwStats','<div id="rwMonitor"></div>'+scenario())+'</div>'+
    panel('lfHistory',title('lfHistory','<a class="go" data-receipt="0" href="#'+link(0)+'">'+t('lfMint')+icon('more',14)+'</a>','receipt')+
    '<div id="lfRows"></div><div class="lfPager"><button id="lfLatest">'+t('lfLatest')+'</button>'+
    '<button id="lfOlder">'+t('lfOlder')+icon('more',14)+'</button></div>')
}

export async function mount(){
  featureCSS('leaf')
  featureCSS('rewards')
  const version=ui.version
  const current=()=>ui.version===version&&ui.view==='leaf'
  let s
  try{s=await state()}
  catch(e){
    if(current()){
      $('page').innerHTML=panel('rwError','<p role="alert">'+esc(errorText(e))+'</p>'+
        (e.message==='rewards_upgrade'?nav('leaf/v1','rwArchive'):btn('rwReload','retry','refresh','secondary')))
      if($('rwReload'))$('rwReload').onclick=()=>invoke('leaf')
    }
    return
  }
  if(!current())return
  let asset='GNOT',mode='swap',older=false,reading=false,epoch=0,updated=0,order=null,timer
  const notice=text=>{$('lfNotice').textContent=text}
  const redraw=()=>{closeSheet();invoke('leaf')}
  $('foot').textContent=t('lfScope')
  $('page').innerHTML=layout(s)
  function grid(rows){
    $('lfRows').innerHTML='<div class="lfTx lfHeader"><span>'+t('lfAction')+'</span><span>'+t('lfInput')+'</span><span class="lfSpent">'+t('rwEarn')+
      '</span><span>'+t('lfDelta')+'</span></div>'+rows.map(e=>tx(e,s.address)).join('')
    const last=rows.at(-1).id
    $('lfLatest').hidden=!older
    $('lfOlder').hidden=!last
    $('lfOlder').onclick=async()=>{
      const ticket=++epoch
      $('lfOlder').disabled=true
      try{
        const page=await read('history/'+(last-1))
        if(!current()||epoch!==ticket)return
        older=true
        grid(historyRows(s,page.entries,last-1))
        $('lfHistory').scrollIntoView({block:'nearest'})
      }catch(e){if(current())notice(errorText(e))}
      finally{if(current())$('lfOlder').disabled=false}
    }
  }
  function price(reset=false){
    const buy=asset==='GNOT',from=buy?G:L,to=buy?L:G,active=!!s.address
    const amount=micros($('leafAmount').value),q=quote(s,mode,asset,amount)
    const balance=v=>active?t('balance')+' '+value(v):''
    $('lfWho').innerHTML=active?'<button type="button" id="rwSwitch" title="'+t('rwSwitch')+'" aria-label="'+
      t('rwSwitch')+' · '+walletName(s)+'">'+walletName(s)+icon('flip',14)+'</button>':walletName(s)
    if(active)$('rwSwitch').onclick=()=>{
      if(order||ui.busy)return
      selectActor(1-s.actor)
      invoke('leaf')
    }
    $('lfFrom').innerHTML=coin(from)
    $('lfTo').innerHTML=coin(to)
    $('lfFromBalance').textContent=balance(buy?s.gnot:s.leaf)
    $('lfToBalance').textContent=balance(buy?s.leaf:s.gnot)
    $('leafOutput').textContent=q?value(q.output):'—'
    $('rwBound').hidden=mode==='swap'
    $('rwToken').textContent=to
    if(reset)$('rwMin').value=mode==='swap'||!q?'':raw(mode==='quick'?Math.max(1,Number(BigInt(q.output)*995n/1000n)):q.output)
    const min=mode==='swap'?0:micros($('rwMin').value)
    $('lfEstimate').innerHTML='<div class="rwReward">'+icon('leaf',19)+'<span>'+t('rwEarn')+'</span><b id="rwBonus">'+
      (q?'+ '+unit(q.reward,L):'—')+'</b></div>'+line('rwApp',q?unit(q.fee):'—')+
      line('rwLP',q?unit(q.liquidity):'—')+
      '<details id="rwCosts"><summary>'+t('rwCost')+'</summary>'+costs(s,buy?amount:0)+msg('lfFeesNote')+'</details>'
    let error=''
    if(!buy&&(!active||!s.leaf))error=t('lfFirst')
    else if(!amount||amount>s.max[asset])error=t('lfRange')
    else if(active&&((!buy&&amount>s.leaf)||s.gnot<(buy?amount:0)+s.gasFee+s.depositLimit))error=t('lfBalance')
    else if(!q)error=t('rwDust')
    else if(mode!=='swap'&&!min)error=t('rwMinError')
    $('lfProblem').textContent=error
    $('leafAction').disabled=active&&!!error
    $('leafAction').textContent=t(!active?'lfStart':mode==='swap'?'lfReview':'rwReview')
    $('lfScope').textContent=t(!active?'rwStart':mode==='swap'?'rwShared':'rwTab')
    return error?null:{...q,minimum:min,after:mode==='swap'?0:s.swaps,expires:mode==='swap'?0:clock(s)+300}
  }
  function setMode(name){
    mode=name
    if(mode==='quick')asset='GNOT'
    for(const b of document.querySelectorAll('#rwModes button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
    $('leafFlip').disabled=mode==='quick'
    $('rwModeHelp').textContent=t('rwHelp_'+mode)
    price(true)
  }
  function stamp(){
    updated=Date.now()
    $('leafRefresh').querySelector('span').textContent=t('refresh')+' · '+formatTime(updated/1000)
  }
  function draw(next){
    epoch++
    s=next
    const expanded=$('leafAudit')?.open,cost=$('rwCosts')?.open
    $('lfHero').innerHTML=hero(s)
    $('lfSplit').innerHTML=allocation(s)
    $('leafAudit').open=!!expanded
    $('rwSupply').innerHTML=supply(s)
    $('rwMonitor').innerHTML=monitor(s)
    if(!older)grid(s.recent)
    $('lfOlder').disabled=false
    price()
    $('rwCosts').open=!!cost
    stamp()
  }
  async function refresh(manual){
    if(!current()||reading||order||ui.busy||$('sheet').open)return
    const ticket=epoch
    reading=true
    $('leafRefresh').disabled=true
    const stale=()=>!current()||ticket!==epoch||order||ui.busy||$('sheet').open
    try{
      const head=manual?null:await read('head/'+s.actor)
      if(stale())return
      if(head&&head.issuer===s.issuer&&head.address===s.address&&head.count===s.count&&head.gnot===(s.gnot??null))stamp()
      else{
        const next=await state()
        if(!stale()){draw(next);if(manual)notice('')}
      }
    }catch(e){if(!stale())notice(errorText(e))}
    finally{
      reading=false
      if(current())$('leafRefresh').disabled=!!order
    }
  }
  function dismiss(){
    closeSheet()
    history.replaceState(null,'','#leaf')
  }
  async function receipt(id){
    const ticket=sheet(t('lfProof'),waiting(),false,dismiss)
    try{
      const record=await verify(await read('receipt/'+id),s,id)
      if(!current()||ticket!==ui.sheet)return
      history.replaceState(null,'','#'+link(id))
      proofView(record,false,dismiss)
    }catch(e){
      if(current()&&ticket===ui.sheet)sheet(t('lfProof'),msg(e.message==='missing'?'missing':'mismatch'),false,dismiss)
    }
  }
  async function enroll(){
    if(ui.busy||!current())return
    const at=location.href
    epoch++
    sheet(t('lfSending'),waiting('lfWait'),true)
    try{
      const {users}=await journal('start',{})
      const next=await state()
      if(!next.address||next.address!==users[next.actor])throw Error('wallet')
      if(!unlock(at)||!current())return
      draw(next)
      notice('')
      $('leafAmount').focus()
      $('leafAmount').select()
    }catch(e){if(unlock(at)&&current())failed(e,redraw)}
  }
  async function execute(wallet,q){
    if(ui.busy||!current())return
    epoch++
    const at=location.href
    const body={...terms(wallet)}
    for(const k of ['amount','asset','mode','fee','output','reward','minimum','after','expires'])body[k]=q[k]
    sheet(t('lfSending'),waiting('lfWait'),true)
    try{
      const result=await commit(wallet,'swap',body)
      if(!unlock(at)||!current())return
      older=false
      draw(result.state)
      notice('')
      history.replaceState(null,'','#'+link(result.proof.entry.id))
      proofView(result.proof,true,dismiss)
    }catch(e){if(unlock(at)&&current())failed(e,redraw)}
  }
  function stop(message=''){
    clearTimeout(timer)
    window.removeEventListener('pagehide',leave)
    window.removeEventListener('hashchange',leave)
    order=null
    if(!current())return
    $('rwWatch').hidden=true
    $('lfForm').hidden=false
    $('leafRefresh').disabled=false
    for(const button of document.querySelectorAll('#rwModes button,#rwSwitch'))button.disabled=false
    notice(message)
  }
  function leave(){stop(t('rwStopped'))}
  function arm(q){
    closeSheet()
    const plan=Object.freeze({...q,address:s.address,issuer:s.issuer,actor:s.actor})
    order=plan
    const stillHere=()=>order===plan&&current()&&location.hash==='#leaf'&&currentActor()===plan.actor
    const valid=()=>stillHere()&&!document.hidden&&!ui.busy&&!$('sheet').open
    function status(){
      $('rwWatching').innerHTML='<div class="rwLive">'+icon('time')+t('rwWatching')+'</div>'+
        line('lfAction',route(plan.mode))+line('lfPay',unit(plan.amount,plan.asset==='GNOT'?G:L))+
        line('rwMin',unit(plan.minimum,plan.asset==='GNOT'?L:G))+line('rwExpires',formatTime(plan.expires,true))+
        line('lfTrades',number(s.swaps))+msg('rwTab')
    }
    function lock(){
      for(const button of document.querySelectorAll('#rwModes button,#rwSwitch'))button.disabled=true
      $('leafRefresh').disabled=true
    }
    // There is no stored order, background key, price override or automatic retry.
    // Only this visible tab may submit once, within the approved bounds.
    async function poll(){
      if(!stillHere()){if(order===plan)leave();return}
      const later=()=>{timer=setTimeout(poll,ui.saver?7000:3000)}
      if(clock(s)+5>=plan.expires){stop(t('rwMissed'));return}
      if(!valid()){later();return}
      try{
        const head=await read('head/'+plan.actor)
        if(order!==plan)return
        if(!stillHere()){leave();return}
        if(head.address!==plan.address||head.issuer!==plan.issuer||head.count<s.count)throw Error('wallet')
        if(head.now+5>=plan.expires)throw Error('condition')
        if(head.count===s.count&&head.gnot===s.gnot){
          const unchanged=quote(s,plan.mode,plan.asset,plan.amount)
          if(plan.mode==='quick'&&s.swaps<=plan.after||unchanged?.output<plan.minimum){later();return}
        }
        const next=await state(plan.actor)
        if(order!==plan)return
        if(!stillHere()){leave();return}
        if(next.address!==plan.address||next.issuer!==plan.issuer||next.count<s.count)throw Error('wallet')
        if(clock(next)+5>=plan.expires)throw Error('condition')
        if(!valid()){later();return}
        draw(next)
        lock()
        status()
        const now=quote(next,plan.mode,plan.asset,plan.amount)
        if(!now||now.output<plan.minimum||plan.mode==='quick'&&next.swaps<=plan.after){later();return}
        if(next.gnot<next.gasFee+next.depositLimit+(plan.asset==='GNOT'?plan.amount:0)||
          (plan.asset==='LEAF'&&next.leaf<plan.amount))throw Error('balance')
        stop()
        await execute(next,{...now,minimum:plan.minimum,after:plan.after,expires:plan.expires})
      }catch(e){if(order===plan)stop(errorText(e))}
    }
    window.addEventListener('pagehide',leave)
    window.addEventListener('hashchange',leave)
    $('lfForm').hidden=true
    $('rwWatch').hidden=false
    lock()
    status()
    $('rwCancel').focus()
    timer=setTimeout(poll,1100)
  }
  $('lfForm').onsubmit=e=>{
    e.preventDefault()
    if(ui.busy||$('sheet').open||order||!current())return
    epoch++
    if(!s.address){
      sheet(t('lfStart'),msg('rwStart')+msg('rwCustody')+msg('lfScope')+btn('lfApprove','lfStart','wallet','main wide lfApprove'))
      $('lfApprove').onclick=enroll
      return
    }
    const q=price()
    if(!q)return
    const bot=mode!=='swap'
    sheet(t(bot?'rwReview':'lfReview'),'<div class="lfProof">'+msg('lfScope')+(bot?msg('rwEstimate'):'')+
      details(q)+costs(s,q.asset==='GNOT'?q.amount:0)+msg(bot?'rwTab':'lfExact')+msg('lfFeesNote')+
      btn('lfApprove',bot?'rwArm':'lfConfirm',bot?'time':'swap','main wide lfApprove')+'</div>')
    $('lfApprove').onclick=()=>{
      if(ui.busy||!current())return
      if(bot)arm(q)
      else execute(s,q)
    }
  }
  $('lfHistory').onclick=e=>{
    const a=e.target.closest('a[data-receipt]')
    if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
    e.preventDefault()
    if(!order)receipt(Number(a.dataset.receipt))
    else notice(t('rwTab'))
  }
  $('rwCancel').onclick=()=>{leave();$('leafAction').focus()}
  $('leafAmount').oninput=()=>price(true)
  $('rwMin').oninput=()=>price()
  $('leafFlip').onclick=()=>{
    if(order||mode==='quick')return
    asset=asset==='GNOT'?'LEAF':'GNOT'
    $('leafAmount').value=raw(asset==='GNOT'?10e6:Math.min(s.leaf||10e6,10e6))
    price(true)
  }
  for(const b of document.querySelectorAll('#rwModes button'))b.onclick=()=>{if(!order)setMode(b.dataset.mode)}
  $('leafRefresh').onclick=()=>refresh(true)
  $('lfLatest').onclick=()=>{older=false;grid(s.recent)}
  $('rwScenario').oninput=project
  project()
  draw(s)
  setMode('swap')
  const deep=/^#leaf\/rewards\/(0|[1-9][0-9]{0,11})$/.exec(location.hash)
  if(deep)await receipt(Number(deep[1]))
  else if(location.hash!=='#leaf')history.replaceState(null,'','#leaf')
  if(!ui.saver){
    const tick=()=>{
      if(!current())return
      if(!document.hidden&&navigator.onLine&&!order&&!older&&Date.now()-updated>11000)refresh(false)
      setTimeout(tick,6000)
    }
    setTimeout(tick,12000)
  }
}
