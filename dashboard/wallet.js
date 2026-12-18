import {$,ui,t,esc,cut,on,icon,btn,sheet,closeSheet,line,title,warn,msg,waiting,ext,chainId,networkName,err,number,formatTime,value,appName,failure,copy,setAddress,invoke} from './widgets.js'
import {address} from './chain-data.js'

const sail=`<svg viewBox="0 0 216 200" class="sail" aria-hidden="true">
 <circle cx="132" cy="98" r="88" fill="#46c4cc" opacity=".09"/>
 <circle cx="150" cy="63" r="30" fill="#ffda8a"/>
 <path fill="#347892" d="M25 136l50-35 19 9 51-21 16 8 55-34v77H25z"/>
 <path fill="#115876" d="M60 138l111-32 45-19v66z"/>
 <path fill="#208393" d="M2 139q37-6 105 0t109-2v18q-24 5-96 1z"/>
 <path fill="#0b344e" opacity=".5" d="M12 154l68 5 97-6-62 22z"/>
 <path d="M91 14v123M130 42l5 4 8-5M174 22l6 4 8-6" stroke="#c0fff9" stroke-width="2" fill="none"/>
 <path fill="#ffba6a" d="M92 15l23 7-23 6z"/>
 <path fill="#aaffef" d="M86 32Q68 65 14 130l71-8z"/>
 <path fill="#38d6ba" d="M86 32Q45 74 14 130l39-5z"/>
 <path fill="#d0eeff" d="M97 46q32 33 73 79l-73-4z"/>
 <path fill="#5aaff7" d="M97 46q14 53 0 75l51 3z"/>
 <path fill="#fff" d="M17 136l157-6-30 20H46z"/>
 <path fill="#aacfe8" d="M17 136l157-6-64 20H46z"/>
 <path d="M14 151q26-4 52 0t56 0 55 0m-125 9h41m13 5h35m31-5h25m-122 14h50m-25 8h13" stroke="#77eada" stroke-width="3" stroke-linecap="round" fill="none"/>
</svg>`

export function identity(){
  const top=$('identity')
  top.disabled=false
  top.dataset.mode=ui.address?(ui.connected?'connected':'watch'):'idle'
  top.innerHTML=ui.address?icon(ui.connected?'wallet':'eye')+cut(ui.address,5,4):icon(ui.preview?'eye':'wallet')+t(ui.preview?'watch':'connect')
  top.title=top.textContent+(ui.address?' · '+t(ui.connected?'usingAdena':'readOnly')+' · '+networkName():'')
  top.setAttribute('aria-label',top.title)
  top.onclick=()=>openIdentity()
}

export function openIdentity(afterSelect){
  const existing=ui.address,key=ui.key
  const n=sheet(t(ui.preview?'watch':'linkWallet'),'<p class="hint">'+networkName()+' · '+chainId()+'</p>'+
      (existing?'<div class="pub"><small id="watchMode">'+t(ui.connected?'usingAdena':'readOnly')+'</small><code>'+existing+'</code>'+btn('forget','forget','','secondary')+'</div>':'')+
      (ui.preview?msg('previewRead'):btn('connectAdena','adena','wallet','main wide')+
      '<p class="hint">'+t('walletNotice')+' '+ext('https://adena.app/','Adena')+'</p>')+
      '<hr><div id="watchSaved"></div><label class="input-label" for="address">'+t('watchAddress')+'</label>'+
      '<input class="entry mono" type="text" id="address" value="'+existing+'" placeholder="g1…" autocomplete="off" spellcheck="false" maxlength="60" aria-describedby="identityMsg">'+
      '<label class="choice"><input id="remember" type="checkbox" autocomplete="off" disabled><span>'+t('remember')+'</span></label>'+
      '<div id="watchOptions"></div>'+msg('addressNotice')+
      '<div id="identityMsg" role="alert"></div>'+btn('watch','watch','eye','secondary wide'))
  const current=()=>n===ui.sheet&&key===ui.key&&!ui.busy
  function select(who,connected=false,remember=false){
    if(!current())return
    closeSheet()
    if(who&&typeof afterSelect==='function')afterSelect()
    setAddress(who,connected,remember)
    const top=$('identity')
    if(top.hidden||top.disabled)$('tools').focus()
    else top.focus()
  }
  const book=import('./wallet-watch.js').then(m=>current()&&m.mount(current,select)).catch(()=>{
    if(current())$('watchOptions').innerHTML=warn('unavailable')
  })
  on('connectAdena',async()=>{
    $('connectAdena').disabled=true
    try{
      const {connect}=await import('./connect.js')
      if(current())select(await connect(window.adena,key),true)
    }catch(e){
      if(!current())return
      $('connectAdena').disabled=false
      $('identityMsg').innerHTML=warn(err(e))
    }
  })
  on('forget',async()=>{
    const list=await book
    if(!current())return
    if(list)list.forget()
    else{select('');$('error').textContent=t('unavailable')}
  })
  on('watch',async()=>{
    const input=$('address'),who=input.value.trim()
    if(!address(who)){
      $('identityMsg').innerHTML=warn('badWatchAddress')
      input.setAttribute('aria-invalid','true')
      input.focus()
      return
    }
    if($('remember').checked&&!$('remember').disabled)(await book)?.save(who)
    else select(who)
  })
  on('address',e=>{e.target.removeAttribute('aria-invalid');$('identityMsg').replaceChildren()},'input')
  on('address',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('watch').click()}},'keydown')
}

export function walletPanel(){
  const s=ui.address
  return '<section class="portfolio" id="portfolio">'+(s?
    '<div class="row"><small>'+icon(ui.connected?'wallet':'eye')+t(ui.connected?'usingAdena':'readOnly')+'</small><button id="accountCopy" title="'+t('copy')+'">'+cut(s,9,5)+icon('copy',14)+'</button></div>'+
    '<small id="accountTime"></small><div class="holding"><strong id="balance">—</strong> GNOT</div><div class="tokens" id="holdings">'+waiting()+'</div>'+
    '<div class="p-buttons">'+(ui.connected?btn('pay','send','send','white'):btn('unlock',ui.preview?'watch':'adena','wallet','white'))+btn('receive',ui.connected?'receive':'watchAddress',ui.connected?'in':'eye','glass')+'</div>':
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
  const rows=$('myRows'),who=ui.address,key=ui.key,version=ui.version
  if(!rows?.dataset.bound){
    if(rows)rows.dataset.bound='1'
    on('unlock',openIdentity)
    on('watchNow',()=>{openIdentity();$('address')?.focus()})
    on('lookup',lookup)
    on('pasteHash',lookup)
    if(!who)return
    copy('accountCopy',who)
    on('receive',()=>{
      sheet(ui.connected?t('receive'):t('watchAddress')+' · '+t('readOnly'),'<p>'+networkName()+' · '+chainId()+'</p><code>'+who+'</code>'+warn('onlyGno')+btn('copyAccount','copy','copy','secondary wide'))
      copy('copyAccount',who)
    })
    if($('pay'))$('pay').onclick=send
  }
  if(!who)return
  const current=()=>version===ui.version&&key===ui.key&&who===ui.address&&rows===$('myRows')
  try{
    const {track}=await import('./tracking.js')
    if(current())await track(renderRows)
  }catch(e){if(current())failure(rows,e,()=>invoke(ui.view))}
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
  function unlock(){
    ui.busy=false
    if(!ui.pendingAddressReset)return false
    // The account changed while the prompt was locked. Clear its old
    // statement and restore pointer before presenting either wallet result.
    setAddress('')
    $('error').textContent=t('walletChanged')
    return true
  }
  try{
    const {submit}=await import('./connect.js')
    if(v!==ui.sheet||who!==ui.address||key!==ui.key||!ui.connected)throw Error('walletChanged')
    const result=await submit(window.adena,key,who,()=>{
      if(v!==ui.sheet||who!==ui.address||key!==ui.key||!ui.connected)throw Error('walletChanged')
      return build()
    })
    if(v!==ui.sheet)return
    const changed=unlock()
    sheet(t('broadcast'),(changed?warn('walletChanged'):'')+msg('checkIndex')+'<code>'+esc(result.hash)+'</code><div class="group">'+btn('openResult','lookup','search')+'</div>')
    on('openResult',()=>showReceipt(result.hash,key))
    ui.account=null
    if(check&&!changed)check()
  }catch(e){
    if(v!==ui.sheet)return
    const reason=unlock()?'walletChanged':err(e)
    sheet(t('checkWallet'),warn(['walletChanged','wrongChain','expired','badAmount','wrongData'].includes(reason)?reason:'notConfirmed')+msg('noResend'))
  }
}

export async function send(){
  if(!ui.connected||ui.preview||!ui.address)return openIdentity()
  const {address,key,version}=ui
  const ticket=sheet(t('send'),waiting())
  try{
    const form=await import('./transfer-form.js')
    if(ticket===ui.sheet&&version===ui.version&&ui.address===address&&ui.key===key&&ui.connected)form.send()
  }catch(e){
    if(ticket===ui.sheet)failure($('sheetBody').lastElementChild,e,send)
  }
}
