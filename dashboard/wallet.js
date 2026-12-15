import {$,ui,t,esc,cut,on,icon,btn,sheet,closeSheet,line,nav,title,label,warn,msg,waiting,ext,chainId,networkName,api,err,number,formatTime,value,appName,failure,copy,saveBlob,setAddress,invoke,printButton,storageLines} from './widgets.js'
import {address,connect,submit,sendPlan,units,unpackHash,chains,receiptVersion} from './connect.js'

const sail='<svg viewBox="0 0 170 158" class="sail" aria-hidden="true"><circle cx="85" cy="72" r="65" fill="none" stroke="#96d6ff" stroke-opacity=".24"/><circle cx="127" cy="37" r="21" fill="#ffdb88"/><path d="m8 105 82-96v96z" fill="#a6fff0"/><path d="m8 105 82-96-35 96z" fill="#2cd2bc"/><path d="M97 34l64 71H97z" fill="#9cd6ff"/><path d="M97 34l30 71H97z" fill="#59a5ff"/><path d="M12 113h145l-26 24H42z" fill="#fff"/><path d="M18 146q17-6 35 0t35 0 35 0 34 0" fill="none" stroke="#82eade" stroke-width="3" stroke-linecap="round"/></svg>'

export function identity(){
  const top=$('identity')
  top.disabled=false
  top.innerHTML=ui.address?icon(ui.connected?'wallet':'eye')+cut(ui.address,5,4):icon(ui.preview?'eye':'wallet')+t(ui.preview?'watch':'connect')
  top.setAttribute('aria-label',top.textContent)
  top.title=top.textContent
  top.onclick=()=>openIdentity()
}

export function openIdentity(){
  const existing=ui.address
  const n=sheet(t(ui.preview?'watch':'linkWallet'),'<p class="hint">'+networkName()+' · '+chainId()+'</p>'+
      (existing?'<div class="pub"><small>'+t(ui.connected?'usingAdena':'readOnly')+'</small><code>'+existing+'</code>'+btn('forget','forget','','secondary')+'</div>':'')+
      (ui.preview?msg('previewRead'):btn('connectAdena','adena','wallet','main wide')+
      '<p class="hint">'+t('walletNotice')+' '+ext('https://adena.app/','Adena')+'</p>')+'<hr><label class="input-label" for="address">'+t('watchAddress')+'</label>'+
      '<input class="entry mono" type="text" id="address" value="'+existing+'" placeholder="g1…" autocomplete="off" spellcheck="false" maxlength="60">'+
      '<label class="choice"><input id="remember" type="checkbox">'+t('remember')+'</label>'+msg('addressNotice')+
      '<div id="identityMsg" role="alert"></div>'+btn('watch','watch','eye','secondary wide'))
  on('connectAdena',async()=>{
    const key=ui.key
    $('connectAdena').disabled=true
    try{
      const who=await connect(window.adena,key)
      if(n!==ui.sheet||ui.key!==key)return
      closeSheet()
      setAddress(who,true,false)
    }catch(e){
      if(n!==ui.sheet)return
      $('connectAdena').disabled=false
      $('identityMsg').innerHTML=warn(err(e))
    }
  })
  on('forget',()=>{closeSheet();setAddress('')})
  on('watch',()=>{
    const who=$('address').value.trim()
    if(!address(who)){$('identityMsg').innerHTML=warn('badAddress');return}
    const remember=$('remember').checked
    closeSheet()
    setAddress(who,false,remember)
  })
  on('address',e=>{if(e.key==='Enter')$('watch').click()},'keydown')
}

export function walletPanel(){
  const s=ui.address
  return '<section class="portfolio" id="portfolio">'+(s?
    '<div class="row"><small>'+icon(ui.connected?'wallet':'eye')+t(ui.connected?'usingAdena':'readOnly')+'</small><button id="accountCopy" title="'+t('copy')+'">'+cut(s,9,5)+icon('copy',14)+'</button></div>'+
    '<small id="accountTime"></small><div class="holding"><strong id="balance">—</strong> GNOT</div><div class="tokens" id="holdings">'+waiting()+'</div>'+
    '<div class="p-buttons">'+(ui.connected?btn('pay','send','send','white'):btn('unlock',ui.preview?'watch':'adena','wallet','white'))+btn('receive','receive','in','glass')+'</div>':
    sail+'<small>'+icon('wallet')+' '+t('personal')+'</small><h2>'+t('hello')+'</h2><p>'+t(ui.preview?'previewIntro':'intro')+'</p>'+
    '<div class="p-buttons">'+(ui.preview?'<a id="tryWallet" class="white" href="#native">'+icon('wallet')+t('tryWallet')+'</a>':btn('unlock','connect','wallet','white'))+btn('watchNow','watch','eye','glass')+'</div>')+'</section>'
}

export function historyPanel(){
  return '<section id="history" class="panel">'+title('history',btn('lookup','lookup','search','text-button'))+
    '<div id="newActivity" role="status"></div><div id="myRows">'+(ui.address?waiting():'<div class="zero">'+icon('receipt',30)+'<p>'+t('noHistory')+'</p>'+btn('pasteHash','lookup','search','secondary')+'</div>')+'</div></section>'
}

function direction(v){
  if(!v.ok)return 'close'
  if(v.app==='bank.send')return v.received?'in':'send'
  if(v.app==='gno.land/r/gnoswap/router')return 'swap'
  return 'cube'
}

export function renderRows(container,entries,key=ui.key,back=null){
  if(!container)return
  container.innerHTML=entries.length?entries.map((v,i)=>{
    const incoming=v.app==='bank.send'&&v.direct&&v.ok&&v.direct.incoming!=='0'
    const outgoing=v.app==='bank.send'&&v.direct&&v.ok&&v.direct.outgoing!=='0'
    const single=Boolean(incoming)!==Boolean(outgoing)
    const name=single?t(incoming?'hIn':'hOut')+' · GNOT':appName(v.app)
    const coins=single?(incoming?'+':'−')+value(v.direct[incoming?'incoming':'outgoing'])+' GNOT':/^[0-9]+ugnot$/.test(v.coins||'')?value(v.coins.slice(0,-5))+' GNOT':''
    return '<button class="ledger" data-i="'+i+'"><div class="stampicon '+(v.ok?'':'bad')+'">'+icon(direction(v))+'</div><div><b class="truncate">'+esc(name)+'</b>'+
      '<small class="truncate">'+esc(v.action)+' · #'+number(v.height)+'</small>'+
      (v.blockTimeUtc?'<small class="truncate">'+esc(formatTime(v.blockTimeUtc,true))+'</small>':'')+'</div><div><b class="truncate">'+(coins||cut(esc(v.hash),6,4))+'</b><small class="'+(v.ok?'ok':'bad')+'">'+t(v.ok?'confirmed':'failed')+'</small></div>'+icon('more')+'</button>'
  }).join(''):msg('noMatches')
  container.querySelectorAll('[data-i]').forEach(el=>el.onclick=()=>showReceipt(entries[+el.dataset.i].hash,key,back))
}

export async function loadWallet(){
  if($('myRows')?.dataset.bound){
    if(ui.address)(await import('./tracking.js')).track(renderRows)
    return
  }
  if($('myRows'))$('myRows').dataset.bound='1'
  on('unlock',openIdentity)
  on('watchNow',()=>{openIdentity();$('address')?.focus()})
  on('lookup',lookup)
  on('pasteHash',lookup)
  const who=ui.address
  if(!who)return
  const key=ui.key,version=ui.version
  copy('accountCopy',who)
  on('receive',()=>{
    sheet(t('receive'),'<p>'+networkName()+' · '+chainId()+'</p><code>'+who+'</code>'+warn('onlyGno')+btn('copyAccount','copy','copy','secondary wide'))
    copy('copyAccount',who)
  })
  if($('pay'))$('pay').onclick=send
  try{
    const {track}=await import('./tracking.js')
    if(version===ui.version&&key===ui.key&&who===ui.address)await track(renderRows)
  }catch(e){if(version===ui.version&&$('myRows'))failure($('myRows'),e,()=>invoke(ui.view))}
}

async function receiptAction(method,args){
  const token=sheet(t(method==='lookup'?'lookup':'receipt'),waiting())
  try{
    const reader=await import('./receipt-view.js')
    if(token===ui.sheet)return reader[method](...args)
  }catch(e){if(token===ui.sheet)sheet(t('receipt'),warn(err(e)))}
}
export const lookup=()=>receiptAction('lookup',[])
export const showReceipt=(...args)=>receiptAction('showReceipt',args)

export async function walletSubmit(build,check){
  if(ui.preview)throw Error('wrongChain')
  const key=ui.key,who=ui.address
  if(!ui.connected||!who)return openIdentity()
  const v=sheet(t('checkWallet'),waiting('awaiting'),true)
  try{
    const result=await submit(window.adena,key,who,()=>{
      if(v!==ui.sheet||who!==ui.address||key!==ui.key||!ui.connected)throw Error('walletChanged')
      return build()
    })
    if(v!==ui.sheet)return
    ui.busy=false
    sheet(t('broadcast'),msg('checkIndex')+'<code>'+esc(result.hash)+'</code><div class="group">'+btn('openResult','lookup','search')+'</div>')
    on('openResult',()=>showReceipt(result.hash,key))
    ui.account=null
    if(check)check()
  }catch(e){
    if(v!==ui.sheet)return
    ui.busy=false
    sheet(t('checkWallet'),warn(['walletChanged','wrongChain','expired','badAmount','wrongData'].includes(err(e))?err(e):'notConfirmed')+msg('noResend'))
  }
}

export function send(){
  if(!ui.connected||ui.preview)return openIdentity()
  const who=ui.address,key=ui.key
  if(!ui.connected||!who)return openIdentity()
  sheet(t('send'),msg('sendOnly')+'<label class="input-label">'+t('recipient')+'<input id="recipient" class="entry mono" spellcheck="false" autocomplete="off" placeholder="g1…" maxlength="50"></label>'+
    '<label class="input-label">'+t('sendAmount')+' · GNOT<input id="sendAmount" class="entry" type="text" inputmode="decimal" placeholder="0.00" maxlength="20"></label>'+
    line('balance',value(ui.account?.gnot)+' GNOT')+'<div id="sendError" role="alert"></div>'+btn('reviewSend','reviewTransfer','send','main wide'))
  on('reviewSend',()=>{
    const addr=$('recipient').value.trim(),amount=$('sendAmount').value.trim().replace(',','.')
    try{
      sendPlan(who,addr,amount,key)
      if(ui.account?.gnot==null||BigInt(ui.account.gnot)<=units(amount))throw Error('shortBalance')
      sheet(t('reviewTransfer'),line('networkLabel',networkName()+' · '+chainId())+line('sendAmount',value(units(amount))+' GNOT')+
        '<small>'+t('sender')+'</small><pre>'+who+'</pre><small>'+t('recipient')+'</small><pre>'+addr+'</pre>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('signTransfer','walletReview','wallet','main wide'))
      on('signTransfer',()=>walletSubmit(()=>sendPlan(who,addr,amount,key),()=>loadWallet()))
    }catch(e){$('sendError').innerHTML=warn(err(e))}
  })
}
