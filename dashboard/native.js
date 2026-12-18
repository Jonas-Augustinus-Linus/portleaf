// Dedicated devnet. No wallet extension and no RPC/chain parameters in this module.
import {$,ui,t,esc,cut,on,icon,btn,sheet,closeSheet,line,title,warn,msg,waiting,ext,
        number,formatTime,value,failure,copy,saveBlob,invoke,api,nav,err,printButton} from './widgets.js'
import {units,address} from './chain-data.js'
import {isSealed,isRecoveryKey,inputLimit} from './lock.js'
import {checkRequest,checkLocalReceipt} from './reference.js'
import {newFingerprint,parseMarker,compareFile} from './fingerprint.js'

const root='/r/demo/portleaf/v1:'
const hex=/^[a-f0-9]{64}$/
const ident=/^[a-f0-9]{32}$/
const code={paid:'nPaid',open:'nOpen',expired:'nExpired',cancelled:'nCancelled'}
const filterText={
  en:{search:'Search this page',hint:'Try #123, a reference, an address or 1.25 GNOT.',page:'Page {n}',reset:'Reset filters',none:'No matches on this page.',
    changed:'This test request or file is unavailable or has changed. Check the latest details.'},
  ko:{search:'이 페이지에서 검색',hint:'요청 번호(#123), 참조값, 주소 또는 금액(1.25 GNOT)을 입력하세요.',page:'{n}페이지',reset:'필터 초기화',none:'이 페이지에 일치하는 내역이 없습니다.',
    changed:'테스트 요청이나 파일을 찾을 수 없거나 내용이 변경되었습니다. 최신 내역을 확인하세요.'},
  fr:{search:'Chercher sur cette page',hint:'Indiquez un numéro (#123), une référence, une adresse ou un montant (1,25 GNOT).',page:'Page {n}',reset:'Réinitialiser les filtres',none:'Aucun résultat sur cette page.',
    changed:'Cette demande de test ou ce fichier a changé ou est indisponible. Vérifiez les dernières informations.'},
  de:{search:'Diese Seite durchsuchen',hint:'Geben Sie eine Nummer (#123), Referenz, Adresse oder einen Betrag (1,25 GNOT) ein.',page:'Seite {n}',reset:'Filter zurücksetzen',none:'Keine Treffer auf dieser Seite.',
    changed:'Die Testanfrage oder die Datei wurde geändert oder ist nicht verfügbar. Prüfen Sie die aktuellen Angaben.'},
  es:{search:'Buscar en esta página',hint:'Introduce un número (#123), una referencia, una dirección o un importe (1,25 GNOT).',page:'Página {n}',reset:'Restablecer filtros',none:'Sin resultados en esta página.',
    changed:'La solicitud de prueba o el archivo ha cambiado o no está disponible. Comprueba los datos actuales.'}
}
const local=()=>filterText[ui.lang]||filterText.en
const params=()=>new URLSearchParams(location.search)
const link=path=>root+ui.lang+'/'+path
const key=p=>esc(p.id)+'/'+esc(p.revision)
const amount=x=>value(x)+' GNOT'
const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
const reader=(path,label='nNative')=>ext(link(path),t(label))
const token=()=>ui.nativeActor===1?1:0
const limits=['60','1440','10080']
const idText=v=>/^[1-9][0-9]{0,11}$/.test(String(v))
const seat=d=>({actor:d.actor,address:d.address})
const current=v=>v===ui.version&&ui.view==='native'
const label=(id,k)=>'<label for="'+id+'" class="input-label">'+t(k)+'</label>'
const subject=ticket=>'<span class="nBadge '+(ticket.status==='paid'?'complete':'')+'">'+t(code[ticket.status])+'</span>'
const manual=()=>'<div class="nWarning" role="alert">'+warn(local().changed)+'</div>'

async function data(path,body){
  const opts={redirect:'error',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(body?175000:17000)}
  if(body)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json','X-Portleaf':'native'},body:JSON.stringify(body)})
  let r=await fetch('/native/'+path,opts)
  // Retry only safe reads. A submitted payment is never sent a second time.
  if(!body&&r.status===429){
    const ms=Math.min(6000,Math.max(1000,(Number(r.headers.get('Retry-After'))||4)*1000))
    await new Promise(resolve=>setTimeout(resolve,ms))
    r=await fetch('/native/'+path,opts)
  }
  if(r.ok&&path.startsWith('content/'))return r.arrayBuffer()
  const val=await r.json()
  if(!r.ok)throw Error(val.error)
  return val
}
function reroute(p=null,doc=null){
  const url=new URL(location.href)
  for(const k of ['bill','ref','doc','rev','compose','file','v'])url.searchParams.delete(k)
  if(p){
    ui.nativeForm=null
    url.searchParams.set('bill',p.id)
    url.searchParams.set('ref',p.reference)
  }else if(doc){
    url.searchParams.set('doc',doc.id)
    url.searchParams.set('rev',doc.revision)
  }
  history.replaceState(null,'',url)
  invoke('native')
}
function ticketLink(p){
  return location.origin+'/?lang='+ui.lang+'&bill='+p.id+'&ref='+p.reference+'#native'
}
function valid(p){
  if(!p||!Number.isSafeInteger(p.id)||p.id<=0||!hex.test(p.reference)||!address(p.recipient)||
     !Object.hasOwn(code,p.status)||!/^[1-9][0-9]{0,12}$/.test(p.ugnot)||
     (p.status==='paid'&&!address(p.payer))||(p.file&&(!ident.test(p.file)||!hex.test(p.sha256))))throw Error('mismatch')
  return p
}
async function write(path,payload,next){
  if(ui.busy)return
  sheet(t('nTestTx'),waiting('nWrite')+msg('nTest'),true)
  try{
    const response=await data(path,payload)
    ui.busy=false
    closeSheet()
    if(location.hash==='#native')next(response)
    else window.dispatchEvent(new Event('hashchange'))
  }catch(e){
    ui.busy=false
    const key=({balance:'shortBalance',conflict:local().changed,wallet:'walletChanged',format:'nFileErr',size:'nFileErr',name:'nFileErr',file:'nFileErr',amount:'badAmount',rate:'rate'})[e.message]||'notConfirmed'
    sheet(t('nTestTx'),warn(key)+msg('noResend')+btn('readAgain','refresh','refresh','secondary wide'))
    on('readAgain',()=>invoke('native'))
  }
}
function start(){
  write('start',{},()=>invoke('native'))
}
function change(i){
  if(ui.busy)return
  ui.nativeActor=i
  ui.nativeForm=null
  try{sessionStorage.setItem('leaf.demo.actor',String(i))}catch{}
  if($('nChoose')&&params().has('doc'))reroute()
  else invoke('native')
}
function desk(d){
  const ready=!!d.address
  return '<section class="nDesk"><div class="nRow"><small>'+icon('wallet')+t('nDesk')+'</small><b>dev · #'+number(d.height)+'</b></div>'+
    (ready?'<div class="nSeats">'+d.users.map((who,i)=>'<button id="seat'+i+'" aria-pressed="'+(d.actor===i)+'"><strong>'+('AB'[i])+'</strong><code>'+cut(who,6,4)+'</code></button>').join('')+'</div>'+
      '<div class="nRow"><strong class="nBalance">'+amount(d.balance)+'</strong><button id="nCopy" title="'+t('copy')+'" aria-label="'+t('copy')+'">'+icon('copy')+'</button></div>'+
      '<div class="nRow"><code>'+cut(d.address,12,7)+'</code>'+reader('wallet/'+d.address)+'</div>':
      '<h2>'+t('nTest')+'</h2><p>'+t('nHint')+'</p>'+(ui.incomingDoc?'<p id="nWaitingDoc">'+esc(ui.incomingDoc.file.name)+' · v'+ui.incomingDoc.revision+'<br>'+t('nPendingDoc')+'</p>':'')+btn('nStart','nStart','wallet','white wide')+
      (ui.incomingDoc?'':'<a class="nExample" href="/check?lang='+ui.lang+'">'+t('nExample')+'</a>'))+'</section>'
}
function choose(d,f){
  if(f&&f.owner!==d.address)return
  reroute(null,f)
}
function form(d,doc){
  const files=d.owned?.files||[]
  if(doc&&!files.some(f=>f.id===doc.id&&f.revision===doc.revision))files.unshift(doc)
  const options=files.map(f=>'<option value="'+key(f)+'" '+(doc?.id===f.id&&doc?.revision===f.revision?'selected':'')+'>'+esc(f.name)+' · v'+f.revision+'</option>').join('')
  const model=ui.nativeForm||{raw:'1',duration:'1440'}
  const intervals=[['60','nHour'],['1440','nDay'],['10080','nWeek']]
  return title('nFresh',reader(''),'file')+msg('nHelp')+
    '<fieldset class="nFields" '+(!d.address?'disabled':'')+'><div class="trade-field">'+label('nAmount','nAmount')+
    '<div class="row"><input id="nAmount" inputmode="decimal" maxlength="18" value="'+esc(model.raw)+'" autocomplete="off"><b>GNOT</b></div></div>'+
    label('nDuration','nDuration')+'<select class="entry" id="nDuration">'+intervals.map(([v,k])=>'<option value="'+v+'" '+(model.duration===v?'selected':'')+'>'+t(k)+'</option>').join('')+'</select>'+
    label('nChoose','nDoc')+'<select class="entry" id="nChoose"><option value="">'+t('nNone')+'</option>'+options+'</select>'+
    '<div class="nButtons">'+btn('nUpload','nUpload','file','secondary')+btn('nNote','nNote','link','secondary')+'</div>'+
    btn('nHash','fpTitle','check','text-button')+msg('fpShort')+
    '<div id="nIssue" role="alert"></div>'+btn('nReview','nReview','right','main wide')+'</fieldset>'
}
function review(d){
  let n
  try{
    n=units($('nAmount').value.trim().replace(',','.'))
    if(n>1000000000000n)throw Error('badAmount')
  }catch{$('nIssue').innerHTML=warn('badAmount');$('nAmount').focus();return}
  const duration=$('nDuration')
  if(!limits.includes(duration.value))return
  const file=d.owned.files.find(f=>key(f)===$('nChoose').value)
  if($('nChoose').value&&!file){$('nIssue').innerHTML=warn('mismatch');return}
  const body={...seat(d),ugnot:String(n),minutes:Number(duration.value)}
  if(file)Object.assign(body,{file:file.id,revision:file.revision})
  sheet(t('nReview'),msg('nTest')+line('nAmount',amount(body.ugnot))+line('recipient',d.address)+
    line('nDuration',duration.selectedOptions[0].textContent)+(file?line('nDoc',esc(file.name)+' · v'+file.revision)+'<code>'+file.digest+'</code>':'')+
    msg('nReviewNotice')+msg('nShare')+btn('nMake','nMake','check','main wide'))
  on('nMake',()=>write('request',body,r=>{ui.nativeForm=null;reroute(valid(r.invoice))}))
}
// Preserve only this tab's draft while the same issuer edits the request.
function rememberDraft(d){
  if(!$('nAmount'))return
  const file=d.owned.files.find(f=>key(f)===$('nChoose').value)
  ui.nativeForm={...seat(d),raw:$('nAmount').value,duration:$('nDuration').value,
    file:file?{id:file.id,revision:file.revision,digest:file.digest}:null}
}
function changeAttachment(d){
  // Clearing a document also clears the old deep link. A locale change must
  // never silently attach it again. The replacement stays in memory.
  const url=new URL(location.href)
  url.searchParams.delete('doc')
  url.searchParams.delete('rev')
  history.replaceState(null,'',url)
  rememberDraft(d)
}
async function toBase64(file){
  const bytes=new Uint8Array(await file.arrayBuffer())
  let raw=''
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(raw)
}
function makeFingerprint(d){
  rememberDraft(d)
  newFingerprint(async result=>{
    const currentSheet=ui.sheet
    const content=await toBase64(result.file)
    if(currentSheet!==ui.sheet||ui.view!=='native')return
    await write('document',{...seat(d),name:result.file.name,mime:'text/plain',content},r=>{
      if(r.file?.digest!==result.digest){sheet(t('nVerify'),warn('mismatch'));return}
      choose(d,r.file)
    })
  })
}
function addDoc(d,mode,old=null,incoming=null){
  rememberDraft(d)
  const note=mode==='note'
  const seq=sheet(t(old?'nUpdate':note?'nNote':'nUpload'),warn(d.persistent?'nSaved':'nScope')+
    (old?line('nDoc',esc(old.name)+' · v'+old.revision):'')+
    (note?label('docName','nName')+'<input id="docName" class="entry" maxlength="120" value="Note.txt">'+
      label('docText','nText')+'<textarea id="docText" rows="5" class="entry" maxlength="8000"></textarea>':
      incoming?line('nDoc',esc(incoming.file.name)+' · v'+incoming.revision+' · '+number(incoming.file.size)+' B')+'<code>'+incoming.digest+'</code>'+msg('nPendingDoc'):
      label('docFile','nUpload')+'<input id="docFile" class="entry" type="file" accept=".png,.webp,.gif,.jpg,.jpeg,.txt,.mp4,.webm,.pdf,.bin">')+
    (!incoming?'<label class="choice"><input type="checkbox" id="nProtect" '+(old&&isSealed(old.name)?'checked disabled':'')+'>'+t('nEncrypt')+'</label>':'')+
    (incoming&&isSealed(incoming.file.name)?msg('nSealed'):'')+
    msg('nFileHelp')+'<div id="docError" role="alert"></div>'+btn('docSubmit','nStore','save','main wide'))
  on('docSubmit',async()=>{
    const file=note?new File([$('docText').value],$('docName').value.trim(),{type:'text/plain'}):incoming?.file||$('docFile').files[0]
    if(!file||file.size<1||file.size>262144||!file.name.trim()||new TextEncoder().encode(file.name).length>128){
      $('docError').innerHTML=warn('nFileErr')
      return
    }
    $('docSubmit').disabled=true
    try{
      const protect=!incoming&&($('nProtect').checked||(old&&isSealed(old.name)))
      const initial=await file.arrayBuffer()
      if(ui.sheet!==seq)return
      if(isRecoveryKey(file.name,initial)){
        $('docError').innerHTML=warn('nKeepKey')
        $('docSubmit').disabled=false
        return
      }
      if(incoming&&await sha(initial)!==incoming.digest)throw Error('mismatch')
      const persist=async (input,ticket)=>{
        const content=await toBase64(input)
        if(ui.sheet!==ticket||!$('sheet').open)return
        const body={...seat(d),name:input.name,mime:input.type||'application/octet-stream',content}
        if(old)Object.assign(body,{file:old.id,revision:old.revision})
        await write('document',body,r=>{
          if(incoming&&r.file?.digest!==incoming.digest){sheet(t('nVerify'),warn('mismatch'));return}
          choose(d,r.file)
        })
      }
      if(protect){
        if(file.size>inputLimit){
          $('docError').innerHTML=warn('nEncrypt')
          $('docSubmit').disabled=false
          return
        }
        const {preparePanel}=await import('./lock-ui.js')
        if(ui.sheet!==seq||!$('sheet').open)return
        const next=sheet(t('nEncrypt'),'<div id="protect"></div>')
        await preparePanel($('protect'),file,ui.lang,encrypted=>persist(encrypted,next))
      }else await persist(new File([initial],file.name,{type:file.type}),seq)
    }catch{if(seq===ui.sheet){$('docError').innerHTML=warn('nFileErr');$('docSubmit').disabled=false}}
  })
}

async function verifiedDocument(doc){
  const resource=doc.id+'/'+doc.revision
  const [manifest,bytes]=await Promise.all([data('manifest/'+resource),data('content/'+resource)])
  const digest=await sha(bytes)
  if(digest!==doc.digest||digest!==manifest.digest||manifest.owner!==doc.owner||
     manifest.id!==doc.id||manifest.revision!==doc.revision||manifest.size!==bytes.byteLength||
     !bytes.byteLength||bytes.byteLength>262144)throw Error('mismatch')
  const marker=manifest.mime==='text/plain'&&bytes.byteLength<256?parseMarker(new TextDecoder().decode(bytes)):null
  const protectedFile=manifest.mime==='application/octet-stream'&&isSealed(manifest.name)
  return {manifest,bytes,digest,marker,protectedFile,resource}
}
async function offlineCopy(item,v){
  const id=sheet(t('nArchive'),waiting('verifying'))
  try{
    const {archive}=await import('./archive.js')
    if(!current(v)||id!==ui.sheet)return
    const kit=await archive(item,ui.lang,verifiedDocument)
    if(!current(v)||id!==ui.sheet)return
    sheet(t('nArchive'),line('blockNumber','dev · #'+number(item.height))+
      '<ul class="zip-list">'+kit.names.map(k=>'<li>'+esc(k)+'</li>').join('')+'</ul>'+
      kit.notes.map((q,i)=>'<p class="'+(i?'hint':'warning')+'">'+esc(q)+'</p>').join('')+
      '<div class="hint">'+esc(kit.name)+' · '+number(kit.blob.size)+' B</div>'+
      btn('nZipSave','nZip','save','main wide')+
      '<div class="nRow"><small>ZIP · SHA-256</small><button id="nZipCopy" class="text-button" aria-label="'+t('copy')+' · ZIP SHA-256">'+icon('copy')+t('copy')+'</button></div>'+
      '<code id="nZipHash">'+esc(kit.sha256)+'</code>')
    copy('nZipCopy',kit.sha256)
    on('nZipSave',()=>saveBlob(kit.name,kit.blob,'application/zip'))
  }catch(e){
    if(id===ui.sheet&&current(v)){
      sheet(t('nArchive'),warn(e.message==='mismatch'?'mismatch':'unavailable')+btn('nZipAgain','retry','refresh','secondary wide'))
      on('nZipAgain',()=>offlineCopy(item,v))
    }
  }
}
async function inspect(doc){
  const seq=sheet(t('nVerify'),waiting('verifying'))
  try{
    const {manifest,bytes,digest,marker,protectedFile,resource}=await verifiedDocument(doc)
    if(ui.sheet!==seq)return
    const text=protectedFile?msg('nSealed')+'<div id="decryptBox"></div>':marker?line('fpBytes',number(marker.bytes)+' B')+'<small>SHA-256</small><code>'+marker.sha256+'</code>'+msg('fpKeep')+'<div id="pinnedMarker"></div>':
      manifest.mime==='text/plain'?'<pre>'+esc(new TextDecoder().decode(bytes.slice(0,2048)))+(bytes.byteLength>2048?'…':'')+'</pre>':''
    sheet(t('nVerify'),'<div class="verified">'+icon('check')+t(marker?'fpSaved':'nOK')+'</div>'+line('nDoc',esc(manifest.name)+' · v'+manifest.revision)+
      '<code>'+digest+'</code>'+text+reader('file/'+resource)+btn('nDownload','download','save','secondary wide'))
    if(marker)compareFile($('pinnedMarker'),digest,marker)
    on('nDownload',()=>saveBlob(manifest.name,bytes,'application/octet-stream'))
    if(protectedFile){
      const box=$('decryptBox')
      try{
        const {unlockPanel}=await import('./lock-ui.js')
        if(box?.isConnected)unlockPanel(box,new Blob([bytes]),ui.lang)
      }catch{if(box?.isConnected)box.textContent=t('unavailable')}
    }
  }catch(e){if(ui.sheet===seq)sheet(t('nVerify'),warn(e.message==='mismatch'?'mismatch':'unavailable'))}
}
function approve(d,p,cancel){
  const body={...seat(d),id:p.id,reference:p.reference,recipient:p.recipient,ugnot:p.ugnot}
  sheet(t(cancel?'nCancel':'reviewTransfer'),msg('nTest')+line('nAmount',amount(p.ugnot))+
      (cancel?'':line('sender',esc(d.address)))+line('recipient',esc(p.recipient))+
      line('expiresAt',formatTime(p.expires,true))+(p.file?line('nDoc','v'+p.revision)+'<code>'+p.sha256+'</code>':'')+
      '<code>#'+p.id+' · '+p.reference+'</code>'+msg('nReviewNotice')+btn('nConfirm',cancel?'nCancel':'nPay','check','main wide'))
  on('nConfirm',()=>write(cancel?'cancel':'pay',body,r=>reroute(valid(r.invoice))))
}
async function proof(d,p,v){
  const target=$('nProof')
  try{
    const item=await data('proof/'+p.id)
    await checkLocalReceipt(item)
    if(!current(v))return
    if(item.network!=='dev'||item.realm!==d.realm||item.invoice.reference!==p.reference||
       item.height!==p.height||!hex.test(item.hex)||item.invoice.payer!==p.payer||item.invoice.paid!==p.paid)throw Error('mismatch')
    target.innerHTML='<div class="verified">'+icon('check')+t('nCheck')+'</div>'+
      line('blockNumber','#'+number(item.height))+'<code class="pub">'+item.hex+'</code>'+
      '<div class="nButtons">'+btn('proofCopy','copy','copy','secondary')+
        btn('proofSave','JSON','save','secondary')+btn('proofPrint','paper','receipt','secondary')+(ui.preview?'':btn('proofChat','telegram','send','secondary'))+'</div>'+btn('proofArchive','nArchive','save','main wide')
    copy('proofCopy',item.hex)
    on('proofChat',async()=>{
      const seq=sheet(t('telegram'),waiting())
      try{
        const status=await api('alerts/status',{})
        if(ui.sheet!==seq)return
        if(!status.ready||!status.linked){
          sheet(t('telegram'),msg('linkFirst')+nav('alerts'))
          return
        }
        sheet(t('telegram'),warn('devShare')+line('nAmount',amount(p.ugnot))+line('blockNumber','dev · #'+number(p.height))+
          '<code>'+esc(item.hash)+'</code>'+btn('sendProof','sendNow','send','main wide')+'<div id="proofStatus" role="status"></div>')
        on('sendProof',async e=>{
          const result=$('proofStatus')
          e.currentTarget.disabled=true
          result.innerHTML=waiting()
          try{
            await api('alerts/send',{chain:'dev',hash:item.hash,id:p.id,reference:p.reference})
            result.innerHTML='<div class="verified">'+icon('check')+t('sent')+'</div>'
          }catch(error){result.innerHTML=warn(err(error))}
        })
      }catch(error){if(ui.sheet===seq)sheet(t('telegram'),warn(err(error)))}
    })
    printButton('proofPrint',item)
    on('proofArchive',()=>offlineCopy(item,v))
    on('proofSave',()=>saveBlob('Portleaf-dev-'+p.id+'-'+p.reference.slice(0,8)+'.json',JSON.stringify(item,null,2),'application/json'))
  }catch(e){if(current(v))failure(target,e,()=>proof(d,p,v))}
}
async function paymentAlert(d,p){
  const stamp=sheet(t('nAlert'),waiting())
  try{
    const info=await api('alerts/status',{})
    if(stamp!==ui.sheet)return
    const following=info.bills?.some(r=>r.id===p.id&&r.reference===p.reference)
    if(!info.linked||!following&&!info.ready){
      sheet(t('nAlert'),msg('linkFirst')+nav('alerts'))
      return
    }
    const view=sheet(t('nAlert'),line('nAmount',amount(p.ugnot))+line('nDetail','dev · #'+p.id)+
        msg(following?'nAlertOn':'nAlertHint')+warn('devShare')+
        btn('nSubscribe',following?'nAlertStop':'nAlertEnable','alerts','main wide')+'<div id="nAlertMessage" role="status"></div>')
    on('nSubscribe',async e=>{
      e.currentTarget.disabled=true
      const result=$('nAlertMessage')
      result.innerHTML=waiting()
      try{
        const response=await api('alerts/bill',{id:p.id,reference:p.reference,enabled:!following,actor:d.actor})
        if(view!==ui.sheet)return
        if(response.enabled!==!following)throw Error('wrongData')
        sheet(t('nAlert'),'<div class="verified" id="nAlertDone">'+icon('check')+t(following?'nAlertOff':'nAlertOn')+'</div>'+nav('alerts'))
      }catch{
        if(view===ui.sheet)result.innerHTML=warn('nAlertError')
      }
    })
  }catch{if(stamp===ui.sheet)sheet(t('nAlert'),warn('unavailable'))}
}
function bill(d,p,v){
  const owner=p.recipient===d.address
  const open=p.status==='open'
  const target=$('nRight')
  target.innerHTML=title(p.status==='paid'?'receipt':'nDetail',btn('nFresh','nFresh','right','text-button'),'file')+
    '<div class="nRow nFace"><strong>'+amount(p.ugnot)+'</strong>'+subject(p)+'</div>'+
    '<div class="nRow nRef"><small>dev · #'+p.id+'</small>'+reader('request/'+p.id)+'</div>'+
    line('recipient','<code>'+esc(p.recipient)+'</code>')+(p.payer?line('sender','<code>'+esc(p.payer)+'</code>'):'')+
    line(p.paid?'nDate':'expiresAt',formatTime(p.paid||p.expires,true))+
    (p.file?'<hr><div class="nRow"><span>'+t('nDoc')+' · v'+p.revision+'</span>'+btn('nVerify','nVerify','check','text-button')+'</div><code class="pub">'+p.sha256+'</code>':'')+
    '<details class="nDetails"><summary>'+t('nRef')+'</summary><code>'+p.reference+'</code></details>'+
    (p.status==='paid'?'<div id="nProof">'+waiting('verifying')+'</div>':'')+
    (open&&owner?msg('nCannot')+btn('nSwitch',d.actor?'nAsA':'nAsB','wallet','main wide'):'')+
    (open&&!owner&&d.address?btn('nPay','nPay','send','main wide'):'')+
    (open&&!d.address?msg('nHint'):'')+
    '<div class="nButtons">'+btn('nLink','nCopy','link','secondary')+(open&&owner?btn('nCancel','nCancel','','secondary'):'')+'</div>'+
    (open&&owner&&!ui.preview?btn('nWatch','nAlert','alerts','secondary wide'):'')+msg('nShare')
  on('nWatch',()=>paymentAlert(d,p))
  copy('nLink',ticketLink(p))
  on('nSwitch',()=>change(1-d.actor))
  on('nPay',()=>approve(d,p,false))
  on('nCancel',()=>approve(d,p,true))
  on('nFresh',()=>reroute())
  on('nVerify',()=>inspect({id:p.file,revision:p.revision,digest:p.sha256,owner:p.recipient}))
  if(p.status==='paid')proof(d,p,v)
}
function paymentBody(kind,item){
  const sent=kind==='sent',peer=sent?item.recipient:item.payer
  return '<span><span class="nTicketHead"><span>#'+esc(item.id)+' · '+amount(item.ugnot)+'</span>'+subject(item)+'</span>'+
    '<small>'+formatTime(item.paid||item.created,true)+' · '+t('nRef')+' '+esc(item.reference.slice(0,8))+'</small>'+
    (peer?'<small>'+t(sent?'recipient':'sender')+' · '+esc(cut(peer,6,4))+'</small>':'')+'</span>'+
    icon('more',16)
}
function paymentFilters(kind){
  const text=local()
  const states=['','open','paid','expired','cancelled']
  return '<div class="nFilters"><label class="input-label" for="'+kind+'Search"><span id="'+kind+'Label">'+text.search+'</span>'+
    '<input id="'+kind+'Search" class="entry" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" '+
    'aria-labelledby="'+kind+'Title '+kind+'Label" aria-describedby="'+kind+'Hint"></label>'+
    (kind==='received'?'<label class="input-label">'+t('outcome')+'<select class="entry" id="receivedStatus">'+
      states.map(k=>'<option value="'+k+'">'+t(k?code[k]:'hAll')+'</option>').join('')+'</select></label>':'')+'</div>'+
    '<small id="'+kind+'Hint">'+text.hint.replace(' GNOT','&nbsp;GNOT')+'</small>'+
    '<div class="nRow"><small id="'+kind+'Matches" role="status" aria-atomic="true"></small>'+
    btn(kind+'Reset',text.reset,'','text-button')+'</div>'
}
function paymentMatch(query){
  const q=query.trim().toLowerCase()
  if(!q)return ()=>true
  if(/^#\d+$/.test(q))return p=>String(p.id)===q.slice(1)
  // Match the localized amount as displayed. A unit suffix disambiguates whole GNOT
  // from request numbers. Never round through Number or guess a grouping separator.
  if(q.endsWith('gnot')){
    const separator=new Intl.NumberFormat(ui.lang).formatToParts(1.5).find(part=>part.type==='decimal').value
    const parts=q.slice(0,-4).trim().split(separator)
    const whole=parts[0].replace(/\D/g,'')
    if(!whole||parts.length>2||(whole!==parts[0]&&number(BigInt(whole))!==parts[0]))return ()=>false
    try{
      const raw=String(units(whole+(parts.length===2?'.'+parts[1]:'')))
      return p=>p.ugnot===raw
    }catch{return ()=>false}
  }
  // A displayed eight-character reference can itself consist entirely of digits.
  if(/^\d{1,7}$/.test(q))return p=>String(p.id)===q
  return p=>String(p.id)===q||p.reference.includes(q)||[p.recipient,p.payer].some(a=>a&&(a.includes(q)||cut(a,6,4)===q))
}
function bindPaymentFilters(target,kind,entries,tickets,n,filters){
  const input=$(kind+'Search'),status=$(kind+'Status'),reset=$(kind+'Reset'),summary=$(kind+'Matches')
  target.querySelector('h2').id=kind+'Title'
  input.value=filters.query
  if(status)status.value=filters.status
  function render(){
    const match=paymentMatch(filters.query)
    let count=0
    entries.forEach((p,i)=>{
      const visible=(!filters.status||filters.status===p.status)&&match(p)
      tickets[i].hidden=!visible
      if(visible)count++
    })
    const info=local().page.replace('{n}',number(n+1))+' · '+number(count)+' / '+number(entries.length)+(count?'':' · '+local().none)
    if(summary.textContent!==info)summary.textContent=info
    reset.disabled=!filters.query&&!filters.status
  }
  function apply(e){
    if(e?.isComposing)return
    filters.query=input.value
    filters.status=status?.value||''
    render()
  }
  input.oninput=apply
  input.addEventListener('compositionend',apply)
  input.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing&&input.value){e.preventDefault();input.value='';apply()}
  }
  if(status)status.onchange=apply
  reset.onclick=()=>{
    input.value=''
    if(status)status.value=''
    input.focus({preventScroll:true})
    apply()
  }
  render()
  return render
}
// The detail read can observe a payment, cancellation or expiry after the page
// snapshot. Update only the same open request on the currently mounted page.
function reconcile(view){
  const {invoice,entries,tickets,refresh}=view
  if(!invoice||!entries)return
  const i=entries.findIndex(p=>p.status==='open'&&p.id===invoice.id&&p.reference===invoice.reference)
  const ticket=tickets[i]
  if(!ticket?.isConnected)return
  const focused=document.activeElement===ticket
  entries[i]=invoice
  ticket.innerHTML=paymentBody('received',invoice)
  refresh?.()
  if(focused&&ticket.hidden)$('receivedSearch').focus({preventScroll:true})
}
// One filter per list, carried only through explicit page changes in this mount.
function listing(d,kind,rows,n,v,view={query:'',status:''}){
  const target=$('n-'+kind)
  const docs=kind==='files'
  const entries=docs?rows.files:rows.items
  const keyList={sent:'nOutgoing',received:'nCreated',files:'nDocs'}
  const searchable=!docs&&(entries.length>1||n>0||rows.more||view.query||view.status)
  target.innerHTML=title(keyList[kind],docs?btn('newAttach','nUpload','file','text-button'):'')+
    (searchable?paymentFilters(kind):'')+
    (entries.length?entries.map((item,i)=>docs?
      '<div class="nItem"><button id="nFile'+i+'" class="nName">'+icon('file')+'<span>'+esc(item.name)+'</span></button><small>v'+item.revision+' · '+number(item.size)+' B</small>'+
      '<div class="nRow">'+btn('nUse'+i,'nSelect','','text-button')+btn('nRev'+i,'nUpdate','','text-button')+'</div></div>':
      '<button class="nTicket" id="n-'+kind+i+'">'+paymentBody(kind,item)+'</button>').join(''):searchable?'':msg('nEmpty'))+
    '<div class="nRow">'+(n>0?btn(kind+'prev','nNewer','','text-button'):'')+(rows.more?btn(kind+'next','nOlder','','text-button'):'')+'</div>'
  if(!docs){
    const tickets=target.querySelectorAll('.nTicket')
    const refresh=searchable?bindPaymentFilters(target,kind,entries,tickets,n,view):null
    if(kind==='received'){
      Object.assign(view,{entries,tickets,refresh})
      reconcile(view)
    }
  }
  if(docs)on('newAttach',()=>addDoc(d,'file'))
  entries.forEach((item,i)=>{
    if(docs){
      on('nFile'+i,()=>inspect(item))
      on('nUse'+i,()=>{rememberDraft(d);choose(d,item)})
      on('nRev'+i,()=>addDoc(d,'file',item))
    }else on('n-'+kind+i,()=>reroute(valid(entries[i])))
  })
  const load=async page=>{
    const restore=target.contains(document.activeElement)
    target.innerHTML=waiting()
    try{
      const result=await data(kind+'/'+d.actor+'/'+page)
      if(!current(v))return
      listing(d,kind,result,page,v,view)
      if(restore&&document.activeElement===document.body){
        const heading=target.querySelector('h2')
        heading.tabIndex=-1
        heading.focus()
      }
    }catch(e){if(current(v))failure(target,e,()=>load(page))}
  }
  on(kind+'prev',()=>load(n-1))
  on(kind+'next',()=>load(n+1))
}
export async function mountNative(){
  const v=ui.version
  const target=$('page')
  target.innerHTML=waiting()
  if(ui.nativeActor===undefined){
    try{ui.nativeActor=sessionStorage.getItem('leaf.demo.actor')==='1'?1:0}catch{}
  }
  try{
    const d=await data('state/'+token())
    if(!current(v))return
    if(d.chain!=='dev'||d.realm!=='gno.land/r/demo/portleaf/v1'||d.address&&(!address(d.address)||d.address!==d.users[d.actor]))throw Error('wrongChain')
    const q=params()
    const draft=ui.nativeForm
    if(draft&&(draft.actor!==d.actor||draft.address!==d.address||q.has('bill')||!d.address))ui.nativeForm=null
    const scope=d.persistent?'nSaved':'nScope'
    $('foot').textContent=t(d.address?scope:'nTest')
    target.innerHTML='<div class="nGrid">'+desk(d)+'<section id="nRight" class="panel">'+waiting()+'</section>'+
      '<div class="stack nHistory">'+(d.address?['received','sent','files'].map(k=>'<section class="panel" id="n-'+k+'"></section>').join(''):
        '<section class="panel">'+title('nStorage',reader(''),'cube')+msg(scope)+'</section>')+'</div></div>'
    on('nStart',start)
    const requests={query:'',status:''}
    if(d.address){
      on('seat0',()=>change(0));on('seat1',()=>change(1))
      copy('nCopy',d.address)
      listing(d,'sent',d.paid,0,v)
      listing(d,'received',d.created,0,v,requests)
      listing(d,'files',d.owned,0,v)
    }
    const r=$('nRight')
    try{
      if(q.has('bill')){
        if(!idText(q.get('bill')))throw Error('missing')
        const p=await checkRequest(valid(await data('invoice/'+q.get('bill'))))
        if(!current(v))return
        if(String(p.id)!==q.get('bill')||(q.has('ref')&&p.reference!==q.get('ref')))throw Error('mismatch')
        if(p.recipient===d.address&&p.status!=='open'){
          requests.invoice=p
          reconcile(requests)
        }
        bill(d,p,v)
        return
      }
      let doc=null
      const pinned=q.has('doc'),prior=ui.nativeForm?.file
      if((pinned||prior)&&d.address){
        const id=pinned?q.get('doc'):prior.id
        const rev=pinned?q.get('rev'):String(prior.revision)
        if(!ident.test(id)||!/^[1-9][0-9]{0,8}$/.test(rev))throw Error('missing')
        const listed=d.owned.files.find(f=>f.id===id&&String(f.revision)===rev)
        doc=(!pinned&&listed)||await data('manifest/'+id+'/'+rev)
        if(!current(v))return
        if(!doc||doc.owner!==d.address||doc.id!==id||String(doc.revision)!==rev||
           !hex.test(doc.digest)||(listed&&doc.digest!==listed.digest)||
           (prior&&prior.id===id&&prior.revision===doc.revision&&prior.digest!==doc.digest))throw Error('mismatch')
      }
      r.innerHTML=form(d,doc)
      if(d.address){
        on('nAmount',()=>rememberDraft(d),'input')
        on('nDuration',()=>rememberDraft(d),'change')
        on('nChoose',()=>changeAttachment(d),'change')
        on('nUpload',()=>addDoc(d,'file'))
        on('nNote',()=>addDoc(d,'note'))
        on('nHash',()=>makeFingerprint(d))
        on('nReview',()=>review(d))
        if(ui.incomingDoc){
          const file=ui.incomingDoc
          ui.incomingDoc=null
          addDoc(d,'file',null,file)
        }else if(q.get('compose')==='note'||q.get('compose')==='save'){
          addDoc(d,q.get('compose'))
          const url=new URL(location.href)
          url.searchParams.delete('compose')
          history.replaceState(null,'',url)
        }
      }
    }catch(e){
      if(!current(v))return
      if(['rate','busy','unavailable'].includes(e?.message)){
        failure(r,e,()=>invoke('native'))
        return
      }
      r.innerHTML=manual()+btn('nFresh','nFresh','right','secondary wide')
      on('nFresh',()=>reroute())
    }
  }catch(e){if(current(v))failure(target,e,()=>invoke('native'))}
}
