import {$,ui,t,esc,cut,on,icon,btn,sheet,closeSheet,line,nav,title,label,warn,msg,waiting,ext,chainId,networkName,api,err,number,formatTime,value,appName,failure,copy,saveBlob,setAddress,invoke,printButton,storageLines} from './widgets.js'
import {address,connect,submit,sendPlan,units,unpackHash,chains,receiptVersion} from './connect.js'

const sail='<svg viewBox="0 0 160 138" aria-hidden="true" class="sail"><path d="M5 98 81 4v94Z" fill="#69ead7"/><path d="M90 32 151 98H90Z" fill="#78b7fe"/><path d="M5 105h146l-22 25H31Z" fill="#fff"/><path d="M32 98 81 4 5 98Z" fill="#27b99d"/><path d="M90 32v66h44Z" fill="#5084dd"/></svg>'

export function identity(){
  const top=$('identity')
  top.disabled=false
  top.innerHTML=ui.address?icon(ui.connected?'wallet':'eye')+cut(ui.address,5,4):icon('wallet')+t('connect')
  top.onclick=()=>openIdentity()
}

export function openIdentity(){
  const existing=ui.address
  const n=sheet(t('linkWallet'),'<p class="hint">'+networkName()+' · '+chainId()+'</p>'+
      (existing?'<div class="pub"><small>'+t(ui.connected?'usingAdena':'readOnly')+'</small><code>'+existing+'</code>'+btn('forget','forget','','secondary')+'</div>':'')+
      btn('connectAdena','adena','wallet','main wide')+
      '<p class="hint">'+t('walletNotice')+' '+ext('https://adena.app/','Adena')+'</p><hr><label class="input-label" for="address">'+t('watchAddress')+'</label>'+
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
    '<div class="holding"><strong id="balance">—</strong> GNOT</div><div class="tokens" id="holdings">'+waiting()+'</div>'+
    '<div class="p-buttons">'+(ui.connected?btn('pay','send','send','white'):btn('unlock','adena','wallet','white'))+btn('receive','receive','in','glass')+'</div>':
    sail+'<small>'+icon('wallet')+' '+t('personal')+'</small><h2>'+t('hello')+'</h2><p>'+t('intro')+'</p>'+
    '<div class="p-buttons">'+btn('unlock','connect','wallet','white')+btn('watchNow','watch','eye','glass')+'</div>')+'</section>'
}

export function historyPanel(){
  return '<section id="history" class="panel">'+title('history',btn('lookup','lookup','search','text-button'))+
    '<div id="myRows">'+(ui.address?waiting():'<div class="zero">'+icon('receipt',30)+'<p>'+t('noHistory')+'</p>'+btn('pasteHash','lookup','search','secondary')+'</div>')+'</div></section>'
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
    const r=await api('account',{chain:key,address:who,times:ui.view==='wallet'})
    if(version!==ui.version||who!==ui.address||key!==ui.key)return
    if(r.address!==who||r.chain!==chainId())throw Error('wrongData')
    ui.account=r
    if($('balance'))$('balance').textContent=value(r.gnot)
    if($('holdings'))$('holdings').innerHTML=['wugnot','gns'].map(k=>'<span>'+label(k.toUpperCase())+value(r[k])+' '+k.toUpperCase()+'</span>').join('')
    if($('assetTable')){
      $('assetTable').innerHTML=['gnot','wugnot','gns'].map(k=>'<div class="assetLine">'+label(k.toUpperCase())+'<b>'+k.toUpperCase()+'</b><strong>'+value(r[k])+'</strong></div>').join('')+
        '<p class="hint">#'+number(r.height)+' · '+formatTime(r.time)+' · '+t('assetScope')+'</p>'
    }
    const history=$('myRows')
    if(history){
      if(r.activity){
        const lag=r.height-r.activity.height
        const delay=Number.isSafeInteger(lag)&&lag>0?t('hLag')+' '+t('lag')+' '+number(lag)+' · '+t('latestHeight')+' #'+number(r.height):''
        if(ui.view==='wallet'&&r.activity.start!=null){
          const {statement}=await import('./history.js')
          if(version!==ui.version||who!==ui.address||ui.key!==key)return
          statement(history,r.activity,renderRows,delay)
        }else{
          renderRows(history,ui.view==='home'?r.activity.entries.slice(0,5):r.activity.entries)
          if(delay)history.insertAdjacentHTML('afterbegin','<p class="warning">'+esc(delay)+'</p>')
          history.insertAdjacentHTML('beforeend','<div class="note-line">'+(ui.view==='home'?nav('wallet','more'):t('historyScope'))+' · #'+number(r.activity.height)+'</div>')
        }
      }else failure(history,null,()=>invoke(ui.view))
    }
    window.dispatchEvent(new Event('balance-loaded'))
  }catch(e){
    if(version!==ui.version)return
    for(const id of ['holdings','myRows','assetTable'])if($(id))failure($(id),e,()=>invoke(ui.view))
  }
}

export function lookup(){
  sheet(t('lookup'),msg('hashHint')+'<label class="input-label">'+chainId()+'<input id="hashBox" class="entry mono" maxlength="70" spellcheck="false" autocomplete="off"></label><div id="hashIssue"></div>'+btn('findTx','lookup','search','main wide')+
    '<hr><label for="receiptFile" class="input-label">'+t('vSelect')+'</label>'+msg('vHint')+'<input type="file" id="receiptFile" class="entry" accept=".txt,.json,application/json,text/plain"><div id="receiptFileResult" role="status"></div>'+
    '<a class="go" id="offlineTool" href="/Portleaf-offline.html" download="Portleaf-offline.html">'+icon('save',16)+t('vOffline')+'</a>')
  on('receiptFile',async e=>{
    const file=e.currentTarget.files[0],result=$('receiptFileResult')
    result.replaceChildren()
    if(!file)return
    const out=document.createElement('div')
    result.appendChild(out)
    try{
      const verify=await import('./verify.js')
      if(out.isConnected)await verify.inspect(file,out,showReceipt)
    }catch{out.innerHTML=warn('vBad')}
  },'change')
  $('hashBox').focus()
  on('findTx',()=>{
    try{showReceipt(unpackHash($('hashBox').value.trim()))}
    catch{$('hashIssue').innerHTML=warn('badHash')}
  })
  on('hashBox',e=>{if(e.key==='Enter')$('findTx').click()},'keydown')
}

export async function showReceipt(hash,key=ui.key,back=null){
  const v=sheet(t('receipt'),waiting('verifying'))
  try{
    const row=await api('record',{chain:key,hash})
    if(v!==ui.sheet)return
    if(row.hash!==hash||row.chain!==chains[key])throw Error('mismatch')
    receiptVersion(row,'portleaf.gno.v3')
    const swap=row.checks.swap
    const fill=swap?'<div class="filledSwap"><small>'+t('fill')+'</small>'+line('payOut',value(swap.in)+' '+esc(swap.from))+
      line('paidIn',value(swap.out)+' '+esc(swap.to))+'</div>':''
    const data=JSON.stringify(row,null,2),name='Gno-'+row.chain+'-'+row.height+'-'+row.index+'.txt'
    sheet(t('receipt'),(back?btn('toDetail','aBack','','text-button'):'')+'<div class="verified">'+icon('check')+t('included')+'</div>'+
      '<div class="receiptID"><code>'+esc(hash)+'</code><button id="copyHash" aria-label="'+t('copy')+'">'+icon('copy')+'</button></div>'+
      line('networkLabel',row.chain)+line('blockNumber','#'+number(row.height)+' · '+formatTime(Date.parse(row.blockTime)/1000,true))+
      line('outcome','<span class="'+(row.ok?'ok':'bad')+'">'+t(row.ok?'confirmed':'failed')+'</span>')+
      line('application',esc(appName(row.app)))+line('action',esc(row.action))+
      fill+line('aGas',number(row.gas))+line('gasFee',value(row.fee)+' GNOT')+
      storageLines(row.checks.storage).map(([k,v])=>line(k,esc(v))).join('')+line('messages',number(row.messages))+
      (row.signer?line('sender','<code class="rAddress">'+esc(row.signer)+'</code>'):'')+
      (row.to?line('recipient','<code class="rAddress">'+esc(row.to)+'</code>'):'')+
      (row.coins?line('attached',/^[0-9]+ugnot$/.test(row.coins)?value(row.coins.slice(0,-5))+' GNOT':esc(row.coins)):'')+
      '<details class="notes"><summary>'+t('details')+'</summary><pre>'+esc(data)+'</pre></details>'+
      msg('hashScope')+(row.checks.storage&&(row.checks.storage.locked!=='0'||row.checks.storage.unlocked!=='0')?msg('sScope'):'')+'<div class="group">'+btn('downloadReceipt','download','save','secondary')+btn('printReceipt','paper','receipt','secondary')+btn('sendReceipt','telegram','send','secondary')+
      btn('rLink','rLink','link','secondary')+btn('keepReceipt','saveDrive','drive')+'</div><div id="receiptStatus" role="status"></div>')
    if(back)on('toDetail',back)
    copy('copyHash',hash)
    const hex=Array.from(atob(hash),ch=>ch.charCodeAt(0).toString(16).padStart(2,'0')).join('')
    copy('rLink',location.origin+'/?lang='+ui.lang+'&chain='+key+'#tx/'+hex)
    printButton('printReceipt',row)
    on('downloadReceipt',()=>saveBlob(name,data))
    on('keepReceipt',()=>{
      closeSheet()
      ui.importFile=new File([data],name,{type:'text/plain'})
      invoke('drive')
    })
    on('sendReceipt',async e=>{
      const button=e.currentTarget,out=$('receiptStatus')
      button.disabled=true
      try{
        const status=await api('alerts/status',{})
        if(!button.isConnected)return
        if(!status.linked||!status.ready){
          out.innerHTML=msg('linkFirst')+nav('alerts')
          return
        }
        out.innerHTML=msg('shareNotice')+btn('deliver','sendNow','send','secondary')
        on('deliver',async()=>{
          out.innerHTML=waiting()
          try{
            await api('alerts/send',{chain:key,hash})
            out.innerHTML='<p class="success">'+icon('check')+t('sent')+'</p>'
          }catch(e){out.innerHTML=warn(err(e))}
        })
      }catch(e){out.innerHTML=warn(err(e))}
    })
  }catch(e){
    if(v===ui.sheet){
      sheet(t('receipt'),warn(err(e))+'<code>'+esc(hash)+'</code><div class="group">'+btn('again','retry','refresh','secondary')+'</div>')
      on('again',()=>showReceipt(hash,key))
    }
  }
}

export async function walletSubmit(build,check){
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

function send(){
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
