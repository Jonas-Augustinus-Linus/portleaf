import {$,ui,t,esc,cut,icon,number,formatTime,featureCSS,btn,title,panel,line,msg,waiting,sheet,closeSheet,copy,saveBlob} from './widgets.js'
import {quote,micros,validate,verify} from './leaf-math.js'

const l=key=>t('lf'+key)
const g='TEST GNOT',f='LEAF'
const val=n=>number(n/1e6,{maximumFractionDigits:6})
const unit=(n,token=g)=>val(n)+' '+token
const row=(key,value)=>line('lf'+key,value)
const coin=token=>'<span class="lfCoin '+(token===f?'lfGreen':'')+'">'+(token===f?icon('leaf',17):'G')+'</span>'+token
const logo='<svg class="lfArt" viewBox="0 0 250 160" aria-hidden="true" fill="none" stroke="currentColor">'+
  '<g opacity=".26"><circle cx="132" cy="78" r="71"/><circle cx="132" cy="78" r="94"/><circle cx="132" cy="78" r="119"/>'+
  '<path d="M5 78h242M132-10v180M0 147 230 14" stroke-dasharray="2 5"/></g>'+
  '<g stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><path d="M94 112C65 44 143 55 179 24c8 76-34 114-85 88Z" fill="#105469"/>'+
  '<path d="m82 127 75-75m-46 46 37-5m-19-15 2-15"/><circle cx="202" cy="87" r="3" fill="currentColor"/></g></svg>'

async function read(path,body){
  const options={cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(body?60000:12000)}
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Portleaf':'journal'},body:JSON.stringify(body)})
  const r=await fetch('/journal/leaf/'+path,options)
  const data=await r.json()
  if(!r.ok)throw Error(data.error)
  return data
}
function headline(s){
  const stat=(key,v)=>'<div><span>'+l(key)+'</span><b>'+v+'</b></div>'
  return logo+'<div class="lfHeroText"><div class="lfMark">'+icon('leaf',21)+' LEAF <span>Gno · dev</span></div>'+
    '<h2>'+l('Supply')+'</h2><div class="lfFigure" id="leafSupply">'+val(s.supply)+' <small>LEAF</small></div>'+
    '<div class="lfEquation">'+l('Issued')+' '+val(s.initial)+' <span>−</span> '+l('Burned')+' <b id="leafBurned">'+val(s.burned)+'</b></div></div>'+
    '<div class="lfStats">'+stat('Trades',number(s.count))+stat('Fees',val(s.fees)+' <small>'+g+'</small>')+stat('Spent',val(s.spent)+' <small>'+g+'</small>')+'</div>'
}
function allocation(s){
  const bucket=(key,ratio,n)=>'<div><span><i></i>'+l(key)+'</span><strong>'+ratio+'%</strong><b>'+unit(n)+'</b></div>'
  return title('lfSplit','<span class="lfMatch">'+icon('check',16)+l('Match')+'</span>')+
    '<div class="lfBar" aria-hidden="true"><i></i><i></i><i></i></div><div class="lfLegend">'+
    bucket('Buyback',20,s.spent)+bucket('Liquidity',30,s.liquidity)+bucket('Ops',50,s.operations)+'</div>'+
    msg('lfModel')+'<details id="leafAudit"><summary>'+l('Accounts')+'</summary>'+
    row('Pool',unit(s.x)+' · '+unit(s.y,f))+row('Outside',unit(s.supply-s.bankLeaf,f))+
    row('Vault',unit(s.vaultGnot)+' · '+unit(s.vaultLeaf,f))+row('Supply',unit(s.supply,f))+
    '<p class="hint">'+l('Math')+'</p>'+['pool','vault','issuer','realm','denom'].map(k=>'<div class="lfCode">'+l(k)+'<code>'+esc(s[k])+'</code></div>').join('')+'</details>'
}
function txRow(e,who){
  const buy=e.asset==='GNOT',seed=e.id===0
  const direction=seed?l('Mint'):buy?l('Buy'):l('Sell')
  return '<a class="lfTx" href="#leaf/'+e.id+'" data-receipt="'+e.id+'"><span class="lfKind">'+
    '<i class="'+(seed?'lfMint':buy?'lfBuy':'lfSell')+'">'+icon(seed?'leaf':buy?'in':'arrow',19)+'</i>'+
    '<span>'+direction+' <small>#'+e.id+' · '+esc(formatTime(e.time,true))+'</small></span></span>'+
    '<span>'+unit(e.amount,buy||seed?g:f)+'<small>'+esc(e.owner===who?l('You'):cut(e.owner))+'</small></span>'+
    '<span class="lfSpent">'+(seed?'—':unit(e.budget))+'</span><span class="lfDelta">'+
    (seed?'+ '+unit(e.output,f):'− '+unit(e.burn,f))+'</span>'+icon('more',17)+'</a>'
}
function summary(q){
  const buy=q.asset==='GNOT'
  return row('Pay',unit(q.amount,buy?g:f))+row('Get',unit(q.output,buy?f:g))+
    '<div class="lfBreak">'+row('App',unit(q.fee))+row('Budget',unit(q.budget))+
    row('Bought',unit(q.burn,f))+row('Burned',unit(q.burn,f))+'</div>'
}
function showProof(p,s,success,dismiss){
  const e=p.entry,id=e.id
  const details=(id?summary(e):row('Issued',unit(e.output,f))+row('Seed',unit(e.amount)))+
    row('After',unit(s.initial-e.burned,f))+row('Gas',unit(p.gasFee))+row('Locked',unit(p.locked))+
    row('Block','#'+e.height+' · '+esc(formatTime(e.time,true)))
  sheet((success?l('Done'):l('Proof'))+' #'+id,
    '<div class="lfProof"><p class="verified">'+icon('check')+l('Verified')+'</p>'+details+
    '<div class="lfCode">'+l('Signer')+'<code>'+esc(e.owner)+'</code></div><div class="lfCode">'+l('Hash')+
    '<code id="leafHash">'+esc(p.hash)+'</code></div>'+msg('lfTrust')+
    '<div class="lfPair">'+btn('lfCopy','lfCopy','copy','secondary')+btn('lfSave','lfSave','receipt')+'</div></div>',false,dismiss)
  // Share only language and receipt number, even if a prior page carried private query data.
  copy('lfCopy',location.origin+'/?lang='+ui.lang+'#leaf/'+id)
  $('lfSave').onclick=()=>saveBlob('Portleaf-LEAF-dev-'+id+'-'+p.hash.slice(0,10)+'.json',JSON.stringify(p,null,2),'application/json')
}
function trading(){
  return title('lfTest','<span id="lfWho"></span>','swap')+
    '<form id="lfForm"><div class="lfAsset"><div><label for="leafAmount">'+l('Pay')+'</label><small id="lfFromBalance"></small></div>'+
    '<div><input id="leafAmount" inputmode="decimal" value="10" maxlength="12" autocomplete="off" spellcheck="false" aria-describedby="lfProblem"><b id="lfFrom"></b></div></div>'+
    '<div class="lfTurn"><button type="button" id="leafFlip" aria-label="'+l('Flip')+'">'+icon('flip',18)+'</button></div>'+
    '<div class="lfAsset"><div><span>'+l('Get')+'</span><small id="lfToBalance"></small></div>'+
    '<div><output id="leafOutput" for="leafAmount"></output><b id="lfTo"></b></div></div>'+
    '<div id="lfEstimate"></div><p id="lfProblem" role="status"></p>'+
    '<button id="leafAction" type="submit" class="main wide"></button><p id="lfScope" class="hint"></p></form>'
}

export async function mount(){
  featureCSS('leaf')
  const version=ui.version
  const current=()=>ui.version===version&&ui.view==='leaf'
  let state=validate(await read('state'))
  if(!current())return
  let asset='GNOT',reading=false,older=false,epoch=0,updated=Date.now()
  $('foot').textContent=l('Scope')
  $('page').innerHTML='<div class="lfTop"><span>LEAF v1 · '+l('Scope')+'</span><div class="lfActions">'+
    (state.archived?'<a class="go" href="#leaf">LEAF v2'+icon('more',16)+'</a>':'')+'<a class="go" href="#leaf/compare">'+icon('prices',16)+l('Compare')+'</a><button id="leafRefresh">'+icon('refresh',15)+'<span></span></button></div></div>'+
    '<div class="lfNotice" id="lfNotice" role="status"></div>'+
    '<div class="lfLayout"><section id="lfHero"></section>'+panel('lfSplit')+panel('lfTrade',trading())+'</div>'+
    panel('lfHistory',title('lfHistory','<a class="go" data-receipt="0" href="#leaf/0">'+l('Mint')+icon('more',14)+'</a>','receipt')+
    '<div id="lfRows"></div><div class="lfPager"><button id="lfLatest">'+l('Latest')+'</button>'+
    '<button id="lfOlder">'+l('Older')+icon('more',14)+'</button></div>')
  function grid(entries){
    $('lfRows').innerHTML='<div class="lfTx lfHeader"><span>'+l('Action')+'</span><span>'+l('Input')+'</span><span class="lfSpent">'+l('Buyback')+
      '</span><span>'+l('Delta')+'</span></div>'+entries.map(e=>txRow(e,state.address)).join('')
    const last=entries.at(-1).id
    $('lfLatest').hidden=!older
    $('lfOlder').hidden=!last
    $('lfOlder').onclick=()=>historyPage(last-1)
  }
  async function historyPage(n){
    const ticket=++epoch
    $('lfOlder').disabled=true
    try{
      const {entries}=await read('history/'+n)
      if(current()&&ticket===epoch){
        older=true
        grid(entries)
        $('lfHistory').scrollIntoView({block:'nearest'})
      }
    }catch{if(current())$('lfNotice').textContent=t('unavailable')}
    finally{if(current())$('lfOlder').disabled=false}
  }
  function price(){
    if(state.archived)return
    const buy=asset==='GNOT',a=buy?g:f,b=buy?f:g
    const amount=micros($('leafAmount').value)
    const q=quote(state,asset,amount)
    const wallet=!!state.address
    const balance=v=>wallet?t('balance')+' '+val(v):''
    $('lfWho').textContent=wallet?cut(state.address):l('Trial')
    $('lfFrom').innerHTML=coin(a)
    $('lfTo').innerHTML=coin(b)
    $('lfFromBalance').textContent=balance(buy?state.gnot:state.leaf)
    $('lfToBalance').textContent=balance(buy?state.leaf:state.gnot)
    $('leafOutput').textContent=q?val(q.output):'—'
    $('lfEstimate').innerHTML=row('App',q?unit(q.fee):'—')+row('Budget',q?unit(q.budget):'—')+
      row('WillBurn',q?unit(q.burn,f):'—')+'<div class="lfCost">'+row('Gas',unit(state.gasFee))+row('Cap',unit(state.depositLimit))+'</div>'
    let error=''
    if(!buy&&(!wallet||state.leaf===0))error=l('First')
    else if(!amount||amount>(buy?100e6:10000e6))error=l('Range')
    else if(wallet&&((!buy&&amount>state.leaf)||state.gnot<(buy?amount:0)+state.gasFee+state.depositLimit))error=l('Balance')
    else if(!q)error=l('Dust')
    $('lfProblem').textContent=error
    $('leafAction').disabled=wallet&&!!error
    $('leafAction').textContent=wallet?l('Review'):l('Start')
    $('lfScope').textContent=wallet?l('FeesNote'):l('Grant')
    return error?null:q
  }
  function stamp(){
    updated=Date.now()
    $('leafRefresh').querySelector('span').textContent=t('refresh')+' · '+formatTime(updated/1000)
  }
  function draw(s){
    state=validate(s)
    epoch++
    const expanded=$('leafAudit')?.open
    $('lfHero').innerHTML=headline(state)
    $('lfSplit').innerHTML=allocation(state)
    $('leafAudit').open=!!expanded
    if(!older)grid(state.recent)
    $('lfOlder').disabled=false
    price()
    stamp()
  }
  async function refresh(manual){
    if(!current()||reading||ui.busy||$('sheet').open)return
    const ticket=epoch
    reading=true
    $('leafRefresh').disabled=true
    try{
      const s=validate(await read('state'))
      if(!current()||ticket!==epoch||ui.busy||$('sheet').open)return
      if(s.count!==state.count||s.address!==state.address||manual)draw(s)
      else stamp()
      $('lfNotice').textContent=''
    }catch(e){
      if(current()&&ticket===epoch)$('lfNotice').textContent=t(e.message==='mismatch'?'mismatch':'stale')
    }finally{
      reading=false
      if(current())$('leafRefresh').disabled=false
    }
  }
  function dismiss(){
    closeSheet()
    history.replaceState(null,'','#leaf/v1')
  }
  async function receipt(id,proof){
    const ticket=sheet(l('Proof'),waiting(),false,dismiss)
    try{
      const record=await verify(proof||await read('receipt/'+id),state,id)
      if(!current()||ticket!==ui.sheet)return
      history.replaceState(null,'','#leaf/'+id)
      showProof(record,state,!!proof,dismiss)
    }catch(e){
      if(current()&&ticket===ui.sheet)sheet(l('Proof'),msg(e.message==='missing'?'missing':'mismatch'),false,dismiss)
    }
  }
  async function write(body){
    if(ui.busy||!current()||state.archived)return
    epoch++
    sheet(l('Sending'),waiting('lfWait'),true)
    try{
      const result=await read(body?'swap':'start',body||{})
      ui.busy=false
      if(!current())return
      closeSheet()
      older=false
      draw(body?result.state:result)
      $('lfNotice').textContent=''
      if(body){
        await receipt(body.expected+1,result.proof)
      }else{
        asset='GNOT'
        price()
        $('leafAmount').focus()
        $('leafAmount').select()
      }
    }catch(e){
      ui.busy=false
      if(!current())return
      closeSheet()
      const key=({stale:'lfStale',quote:'lfStale',balance:'lfBalance',wallet:'lfSession',rate:'rate',full:'lfFull',amount:'lfRange'})[e.message]
      await refresh(true)
      if(current()){
        $('lfNotice').textContent=t(key||'lfUnknown')
        $('lfNotice').scrollIntoView({block:'nearest'})
      }
    }
  }
  $('lfForm').onsubmit=e=>{
    e.preventDefault()
    if(ui.busy||$('sheet').open)return
    if(!state.address){
      sheet(l('Start'),msg('lfGrant')+msg('lfCustody')+msg('lfScope')+btn('lfApprove','lfActivate','wallet','main wide lfApprove'))
      $('lfApprove').onclick=()=>write(null)
      return
    }
    const q=price()
    if(!q)return
    const body={address:state.address,expected:state.count,asset,amount:q.amount,minimum:q.output}
    sheet(l('Review'),'<div class="lfProof">'+msg('lfScope')+summary(q)+row('Gas',unit(state.gasFee))+
      row('Cap',unit(state.depositLimit))+row('Max',unit((asset==='GNOT'?q.amount:0)+state.gasFee+state.depositLimit))+
      msg('lfExact')+msg('lfFeesNote')+btn('lfApprove','lfConfirm','swap','main wide lfApprove')+'</div>')
    $('lfApprove').onclick=()=>write(body)
  }
  $('lfHistory').onclick=e=>{
    const a=e.target.closest('a[data-receipt]')
    if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
    e.preventDefault()
    receipt(Number(a.dataset.receipt))
  }
  $('leafAmount').oninput=price
  $('leafFlip').onclick=()=>{
    asset=asset==='GNOT'?'LEAF':'GNOT'
    const units=asset==='GNOT'?10e6:Math.min(state.leaf||100e6,100e6)
    $('leafAmount').value=String(units/1e6)
    price()
  }
  $('leafRefresh').onclick=()=>refresh(true)
  $('lfLatest').onclick=()=>{older=false;grid(state.recent)}
  if(state.archived){
    $('lfTrade').innerHTML=title('lfArchive')+row('You',state.address?esc(cut(state.address)):'—')+
      row('V1',state.address?unit(state.leaf,f):'—')+msg('lfArchived')+'<a class="go" href="#leaf">LEAF v2'+icon('more')+'</a>'
  }
  draw(state)
  const deep=/^#leaf\/(0|[1-9][0-9]{0,11})$/.exec(location.hash)
  if(deep)await receipt(Number(deep[1]))
  if(!ui.saver){
    const tick=()=>{
      if(!current())return
      if(!document.hidden&&navigator.onLine&&!older&&Date.now()-updated>11000)refresh(false)
      setTimeout(tick,6000)
    }
    setTimeout(tick,12000)
  }
}
