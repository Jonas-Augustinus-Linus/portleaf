import {$,ui,t,esc,icon,on,nav,title,panel,cut,btn,msg,warn,waiting,copy,formatTime,number,value,line,invoke,featureCSS,sheet,closeSheet,saveBlob} from './widgets.js'
import {address,units} from './chain-data.js'

export const encode=s=>new TextEncoder().encode(s)
export const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
export const unpack=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
export const pack=b=>btoa(String.fromCharCode(...b))
export const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
const validTx=tx=>/^[a-f0-9]{64}$/.test(tx)
const realm='gno.land/r/demo/portleaf/journal'
export const kindName=k=>t('j_'+k)
export const usd=x=>value(x)+' USD-test'
const coins=n=>value(n)+' TEST GNOT'
export const when=time=>'<time datetime="'+new Date(time*1000).toISOString()+'">'+formatTime(time,true)+'</time>'
const explain={
  amount:'badAmount',recipient:'jRecipientErr',conflict:'jConflict',wallet:'jWalletErr',balance:'jBalanceErr',name:'jNameErr',
  text:'fBodyErr',link:'jLinkErr',size:'jSizeErr',digest:'mismatch',mismatch:'mismatch',missing:'jMissing',topic:'jMissing',
  full:'jFull',busy:'jBusy',rate:'rate',format:'jFormat',unknown:'jUncertain',secret:'jSecret',estimate:'fNoEstimate',reprice:'fReprice'
}
let actor=0
export const currentActor=()=>actor
export function selectActor(index){
  if(index!==0&&index!==1)throw Error('wallet')
  actor=index
}
export const problem=e=>t(explain[e?.message]||'unavailable')
export async function journal(path,body){
  const write=body!==undefined
  try{
    const options={cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(write?95000:25000)}
    if(!write&&path.startsWith('estimate/'))Object.assign(options,{credentials:'omit',signal:AbortSignal.timeout(10000)})
    if(write)Object.assign(options,{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json','X-Portleaf':'journal'}})
    const version=ui.version
    let response=await fetch('/journal/'+path,options)
    // A completed write can leave a busy site just below its read quota.
    // Retry only the view, at most once, if the user is still on that view.
    const retry=Number(response.headers.get('Retry-After'))
    if(!write&&response.status===429&&retry>0&&retry<=8&&
      /^(?:thread|topics|boards|state|entry|rewards\/(?:state|posts|receipt))(?:\/|$)/.test(path)){
      await response.body?.cancel()
      await new Promise(resolve=>setTimeout(resolve,Math.ceil(retry*1000)))
      if(version!==ui.version||document.hidden)throw Error('rate')
      response=await fetch('/journal/'+path,options)
    }
    const result=await response.json().catch(()=>null)
    if(response.status===429)throw Error('rate')
    if(!response.ok||!result)throw Error(result?.error||'unknown')
    return result
  }catch(e){if(write&&!explain[e?.message]&&!(path.startsWith('rewards/')&&['stale','quote','condition','duplicate','rewards_upgrade','rewards_off'].includes(e?.message)))throw Error('unknown');throw e}
}
export async function readState(index=actor){
  const s=await journal('state/'+index)
  if(s.chain!=='dev'||s.realm!==realm||s.limit!==32768||s.actor!==index||s.active&&(s.users?.length!==2||!s.users.every(address)||s.users[s.actor]!==s.address))throw Error('mismatch')
  return s
}
export function warning(s){
  return '<div class="ledgerNote">'+icon('info',18)+'<div><b>'+t('jNetwork')+'</b><p>'+t(s.persistent?'jRetain':'jReset')+'</p>'+nav('about/safety','jRules')+'</div></div>'
}
export function devIdentity(s){
  return '<div class="dev-id">'+icon('user',18)+'<span>'+(s.active?esc(cut(s.address))+ ' · '+(s.actor?'B':'A'):t('jAuto'))+'</span>'+
    (s.active?'<button type="button" class="text-button" id="switchBook">'+t('jSwitch')+'</button>':'')+'</div>'
}
export function bindIdentity(s,change){
  on('switchBook',async e=>{
    const button=e.currentTarget,version=ui.version
    button.disabled=true
    try{
      const fresh=await readState(1-s.actor)
      if(version!==ui.version||!button.isConnected)return
      actor=fresh.actor
      change(fresh)
    }catch(error){
      if(version===ui.version&&button.isConnected){button.disabled=false;$('error').textContent=problem(error)}
    }
  })
}
export function cost(s,action,bytes=0){
  const f=s.fees,fee=action==='save'?(bytes<=f.threshold?f.small:f.large):f[action]
  const cap=f.baseCap+(action==='save'?bytes*f.byteCap:0)
  return '<div class="feeGrid">'+line('gasFee',coins(fee))+line('jCap',coins(cap))+'</div>'+msg('jTestFee')
}
export function shareURL(hash){
  const url=new URL('/',location.origin)
  url.searchParams.set('lang',ui.lang)
  url.hash=hash
  return url.href
}
export function resultID(p){
  return 'record/'+p.entry.id+'/'+p.transaction
}
export function failPage(e,back){
  $('page').innerHTML=panel('bookError',title(back)+'<p class="warning">'+problem(e)+'</p>'+btn('retryBook','retry','refresh','secondary')+' '+nav(back))
  on('retryBook',()=>invoke(location.hash.slice(1)))
}
export async function checkProof(p,expectedID,expectedHash){
  const r=p?.entry
  const compact=p?.format==='portleaf.forum.v1'
  if(compact){
    if(r?.kind!=='post'||p.realm!=='gno.land/r/demo/portleaf/forum'||!Number.isSafeInteger(p.sourceId)||
      p.sourceId<1||p.sourceId>r.id||r.size>4096||r.mime!=='text/plain'||
      !['gasFee','maxDeposit','locked','gasUsed'].every(k=>typeof p[k]==='string'&&/^[1-9][0-9]{0,8}$/.test(p[k]))||
      Number(p.locked)>Number(p.maxDeposit)||Number(p.maxDeposit)>600000||
      Number(p.gasFee)>30000||Number(p.gasUsed)>Number(p.gasFee)*1000)throw Error('mismatch')
  }else if(p?.format!=='portleaf.journal.v1'||p.realm!==realm)throw Error('mismatch')
  if(!r||p.network!=='dev'||!Number.isSafeInteger(r.id)||r.id<1||!address(r.owner)||!Number.isSafeInteger(r.height)||!validTx(p.transaction)||
    (expectedID!=null&&r.id!==expectedID)||(expectedHash&&expectedHash!==p.transaction))throw Error('mismatch')
  if(r.kind==='send'){
    if(!address(r.to)||!/^[1-9]\d{0,12}$/.test(r.amount))throw Error('mismatch')
  }else{
    if(typeof p.content!=='string'||p.content.length>43700||!validTx(r.digest))throw Error('mismatch')
    const data=unpack(p.content)
    if(r.size!==data.length||r.size>32768||await sha(data)!==r.digest)throw Error('mismatch')
  }
  return p
}
async function activate(s){
  const {users}=await journal('start',{})
  const fresh=await readState()
  if(!fresh.active||users?.[s.actor]!==fresh.address)throw Error('wallet')
  return fresh
}
// A wallet is enrolled only after the user explicitly opts into writing on dev.
export function review(s,action,data,summary,done,back=closeSheet,showCost){
  const writing=action!=='send'
  const size=action==='post'?encode(data.text).length:action==='save'?unpack(data.content).length:0
  const meta=action==='post'?'<details class="postDigest"><summary>'+t('jBytes')+' · '+number(size)+' B · SHA-256</summary><code>'+esc(data.digest)+'</code></details>':
    writing?line('jBytes',number(size)+' B')+line('SHA-256','<code>'+esc(data.digest)+'</code>'):''
  const body=(action==='post'?'<div id="reviewCost"></div>':'')+summary+(s.active?line('from','<code>'+esc(s.address)+'</code>'):msg('jNew'))+
    meta+
    (action==='post'?'':cost(s,action,size))+(writing?warn(action==='post'?'fWarning':'jWarning'):warn('noStable'))+
    '<label class="commit-box"><input id="consent" type="checkbox"><span>'+t(writing?'jConsent':'jPractice')+'</span></label>'+
    '<div id="commitError" role="alert"></div>'+btn('commitBook',action==='post'?'fPublish':action==='send'?'usdTest':'jPublish','check','main wide')
  sheet(t('jReview'),body,false,back)
  if(action==='post'){
    $('dismiss').setAttribute('aria-label',t('jBack'))
    showCost($('reviewCost'),data.estimate)
  }
  $('commitBook').disabled=true
  on('consent',()=>{$('commitBook').disabled=!$('consent').checked},'change')
  on('commitBook',async()=>{
    if(ui.busy||!$('consent').checked)return
    const at=location.href
    sheet(t('jReview'),waiting('nWrite'),true)
    let result
    try{
      const me=s.active?s:await activate(s)
      result=await checkProof(await journal(action,{...data,actor:me.actor,address:me.address,nonce:me.nonce}))
      const row=result.entry
      if(row.owner!==me.address)throw Error('mismatch')
      if(action==='send'){
        if(row.kind!=='send'||row.amount!==data.amount||row.to!==data.to)throw Error('mismatch')
      }else{
        if(row.digest!==data.digest||row.size!==size)throw Error('mismatch')
        if(action==='post'){
          if(result.format!=='portleaf.forum.v1'||Number(result.gasFee)!==data.estimate.fee||
            Number(result.maxDeposit)!==data.estimate.cap||result.sourceId!==data.estimate.slot+1||
            row.kind!=='post'||row.board!==data.board||row.topic!==(data.topic||row.id)||
            (!data.topic&&row.title!==data.title)||row.mime!=='text/plain')throw Error('mismatch')
        }else if(!result.duplicate&&(row.kind!==data.kind||row.title!==data.title||row.mime!==data.mime))throw Error('mismatch')
      }
    }catch(e){
      ui.busy=false
      if(location.href!==at){closeSheet();invoke(location.hash.slice(1)||'home');return}
      sheet(t('jCheck'),'<p class="warning">'+problem(e)+'</p>'+btn('backBook','jBack','', 'secondary wide')+nav('record','jHistory'))
      on('backBook',back)
      return
    }
    ui.busy=false
    closeSheet()
    if(location.href!==at){invoke(location.hash.slice(1)||'home');return}
    done(result)
  })
}

function rows(items,who){
  return items.length?items.map(r=>'<a class="entry-link" href="#record/'+r.id+'">'+icon(r.kind==='post'?'forum':r.kind==='send'?'send':'record',19)+
    '<span><b>'+esc(r.kind==='send'?(r.owner===who?'−':'+')+usd(r.amount):r.title)+'</b><small>'+kindName(r.kind)+' · '+when(r.time)+'</small></span>'+icon('more')+'</a>').join(''):msg('jEmpty')
}
export function historyBox(s){
  return panel('bookHistory',title('jHistory',s.active?btn('moreBook','refresh','refresh','text-button'):'')+'<div id="bookRows">'+
    (s.active?rows(s.history.rows,s.address):msg('jEmpty'))+'</div><div id="bookPages" class="pager"></div>')
}
export function historyEvents(s){
  if(!s.active)return
  function pages(p,more){
    $('bookPages').innerHTML=(p?btn('jPrev','nNewer','','secondary'):'')+(more?btn('jNext','nOlder','','secondary'):'')
    on('jNext',()=>load(p+1))
    on('jPrev',()=>load(p-1))
  }
  let seq=0
  async function load(p){
    const version=ui.version,n=++seq,original=$('bookRows')
    try{
      const {rows:entries,more}=await journal('history/'+s.actor+'/'+p)
      if(version!==ui.version||seq!==n||!original.isConnected)return
      original.innerHTML=rows(entries,s.address)
      pages(p,more)
    }catch(e){if(original.isConnected)$('error').textContent=problem(e)}
  }
  pages(0,s.history.more)
  on('moreBook',()=>load(0))
}
export function badge(p){
  return '<div class="confirmed">'+icon('check',20)+'<b>'+t(p.duplicate?'jDuplicate':'jSuccess')+'</b></div>'
}
function proofBody(p){
  const r=p.entry
  if(r.kind==='send')return '<h2>'+usd(r.amount)+'</h2>'+line('to','<code>'+esc(r.to)+'</code>')
  const raw=unpack(p.content)
  let view=''
  if(['copy','file'].includes(r.kind)){
    if(/^image\/(webp|jpeg|png|gif)$/.test(r.mime))view='<img id="proofImage" alt="'+esc(r.title)+'" class="recordPicture">'
    else if(r.mime==='text/plain')view='<pre class="entryText" dir="auto">'+esc(decode(raw))+'</pre>'
  }else{
    const text=decode(raw)
    view='<pre class="entryText" dir="auto">'+esc(text)+'</pre>'
    if((r.kind==='youtube'||r.kind==='link')&&/^https:\/\/[a-z0-9.-]+\//.test(text)){
      view+='<a href="'+esc(text)+'" class="ext" rel="noreferrer noopener" target="_blank">'+t('jVisit')+icon('arrow')+'</a>'+msg('jLinkOnly')
    }
    if(r.kind==='post')view=nav('forum/topic/'+Number(r.topic)+'/post/'+r.id,'fThread')+view
  }
  return '<h2 dir="auto">'+esc(r.title)+'</h2>'+view+line('jBytes',number(r.size)+' B · '+esc(r.mime))+
    line('SHA-256','<code>'+esc(r.digest)+'</code>')+(r.kind==='digest'?msg('jHashOnly'):'')+
    (r.kind==='copy'?msg('jNewPhoto'):'')+
    '<label class="input-label" for="compareBook">'+t('jCompare')+'</label><input type="file" class="entry" id="compareBook">'+
    '<p id="compareResult" role="status"></p>'
}
let lastProof
export function openProof(p){
  lastProof=p
  invoke(resultID(p))
}
async function renderProof(id,tx,version){
  const p=await checkProof(await journal('entry/'+id),id,tx)
  if(version!==ui.version)return
  if(lastProof?.transaction===p.transaction){
    p.duplicate=lastProof.duplicate
    p.locked??=lastProof.locked
    p.gasUsed??=lastProof.gasUsed
  }
  const r=p.entry,go=r.kind==='send'?'transfer':r.kind==='post'?'forum':'record'
  $('page').innerHTML='<div class="module-split proofLayout">'+panel('bookReceipt',badge(p)+
    '<div class="proofTag">#'+r.id+' · '+kindName(r.kind)+' · Gno dev</div>'+proofBody(p)+line('from','<code>'+esc(r.owner)+'</code>')+
    line('nDate',when(r.time))+line('jBlock','#'+number(r.height))+line('nTestTx','<code>'+esc(p.transaction)+'</code>')+
    (p.gasFee?line('fActual',coins(Number(p.gasFee)+Number(p.locked)))+line('gasFee',coins(p.gasFee)):'')+
    (p.locked!=null?line(p.gasFee?'fLocked':'sLocked',coins(p.locked)):'')+(p.gasUsed!=null?line('jGas',number(Number(p.gasUsed))):'')+
    '<code class="proofPath">'+esc(p.realm)+'</code>'+msg('jTrust'))+
    '<div class="stack">'+panel('keepProof',title('jKeep')+btn('copyRecord','jLinkCopy','link','main wide')+
      btn('getProof','jExport','save','secondary wide')+(r.kind!=='send'?btn('getBody','jFile','file','secondary wide'):'')+
      msg('jKeepInfo')+nav(go)+(go==='record'?'':nav('record','jHistory')))+panel('bookGuide',title('jCheck')+msg('jGuide')+nav('about/safety','jRules'))+'</div></div>'
  copy('copyRecord',shareURL(resultID(p)))
  on('getProof',()=>{
    const {duplicate,...bundle}=p
    saveBlob('Portleaf-dev-'+r.id+'.json',JSON.stringify(bundle,null,2),'application/json')
  })
  if(r.kind==='send')return
  const bytes=unpack(p.content)
  if($('proofImage'))$('proofImage').src='data:'+r.mime+';base64,'+p.content
  on('getBody',()=>{
    const suffix=({'image/webp':'webp','image/jpeg':'jpg','image/gif':'gif','image/png':'png','text/plain':'txt','video/mp4':'mp4','video/webm':'webm','application/pdf':'pdf'})[r.mime]||'bin'
    saveBlob('Portleaf-dev-'+r.id+'.'+suffix,bytes,'application/octet-stream')
  })
  on('compareBook',async e=>{
    const file=e.target.files[0],out=$('compareResult')
    if(!file)return
    const active=()=>out.isConnected&&$('compareBook').files[0]===file
    try{
      const marker=r.kind==='digest'&&/^sha256:([0-9a-f]{64})\nbytes:(\d+)$/.exec(decode(bytes))
      const {digest}=await import('./fingerprint.js')
      const ok=file.size===Number(marker?marker[2]:r.size)&&await digest(file,out,active)===(marker?marker[1]:r.digest)
      if(active())out.textContent=t(ok?'fpEqual':'vMismatch')
    }catch{if(active())out.textContent=t('fpError')}
  },'change')
}
function transfer(s){
  const other=s.users[1-s.actor]
  const form=!s.active?'<div class="usdStart"><b>100 USD-test</b>'+msg('jWelcome')+btn('enrolBook','jCreate','wallet','main wide')+'</div>':
    '<div id="bookActor">'+devIdentity(s)+'</div><div class="usdTotal">'+usd(s.balance)+'</div>'+line('from','<code>'+esc(s.address)+'</code>')+
    '<div class="segment">'+btn('practiceTo','jOther','','current')+btn('customTo','jCustom','','')+'</div>'+
    '<form id="sendTest">'+
    '<label class="input-label" for="testTo">'+t('to')+'</label><input class="entry" id="testTo" readonly autocomplete="off" value="'+esc(other)+'">'+
    '<p class="hint" id="otherBalance">'+t('jOther')+' · '+usd(s.other)+'</p>'+
    '<label class="input-label" for="testAmount">'+t('nAmount')+' · USD-test</label><input required class="entry" id="testAmount" inputmode="decimal" maxlength="20" placeholder="0.00" autocomplete="off">'+
    '<div class="fractions">'+[25,50,100].map(n=>'<button type="button" data-percent="'+n+'">'+n+'%</button>').join('')+'</div>'+
    '<div id="sendError" role="alert"></div>'+btn('reviewSend','jReview','send','main wide')+'</form>'
  $('page').innerHTML='<div class="module-split bookLayout"><div class="stack">'+panel('testTransfer',
    title('usdTest',nav('wallet'),'send')+warn('noStable')+form+'<div id="testStartErr" role="alert"></div>')+warning(s)+'</div><div class="stack">'+
    historyBox(s)+panel('testGuide',title('jWhy')+msg('jWhyText')+nav('about/safety','jRules'))+'</div></div>'
  historyEvents(s)
  on('enrolBook',async e=>{
    const button=e.currentTarget
    button.disabled=true
    button.textContent=t('nWrite')
    try{
      const fresh=await activate(s)
      if(button.isConnected)transfer(fresh)
    }catch(err){if(button.isConnected){$('testStartErr').textContent=problem(err);button.disabled=false;button.textContent=t('jCreate')}}
  })
  if(!s.active)return
  bindIdentity(s,transfer)
  function custom(on){
    $('testTo').readOnly=!on
    $('testTo').value=on?'':other
    $('otherBalance').textContent=on?t('jRecipientErr'):t('jOther')+' · '+usd(s.other)
    $('customTo').classList.toggle('current',on)
    $('practiceTo').classList.toggle('current',!on)
    if(on)$('testTo').focus()
  }
  on('practiceTo',()=>custom(false))
  on('customTo',()=>custom(true))
  document.querySelectorAll('[data-percent]').forEach(b=>b.onclick=()=>{
    const n=(BigInt(s.balance)*BigInt(b.dataset.percent)/100n).toString().padStart(7,'0')
    $('testAmount').value=n.slice(0,-6)+'.'+n.slice(-6)
  })
  on('sendTest',e=>{
    e.preventDefault()
    $('sendError').textContent=''
    const to=$('testTo').value.trim()
    if(!address(to)||to===s.address){$('sendError').textContent=t('jRecipientErr');return}
    let amount
    try{amount=units($('testAmount').value.trim().replace(',','.'))}
    catch{$('sendError').textContent=t('badAmount');return}
    if(amount>BigInt(s.balance)){$('sendError').textContent=t('jBalanceErr');return}
    review(s,'send',{to,amount:String(amount)},line('nAmount',usd(String(amount)))+line('to','<code>'+esc(to)+'</code>'),openProof)
  },'submit')
}
export async function mount(){
  featureCSS('journal')
  const version=ui.version
  try{
    if(ui.view==='record'&&location.hash!=='#record'){
      const m=/^#record\/([1-9][0-9]{0,11})(?:\/([0-9a-f]{64}))?$/.exec(location.hash)
      if(!m)throw Error('missing')
      return await renderProof(Number(m[1]),m[2],version)
    }
    const s=await readState()
    if(version!==ui.version)return
    if(ui.view==='transfer')return transfer(s)
    const {compose}=await import('./compose.js')
    if(version===ui.version)compose(s)
  }catch(e){if(version===ui.version)failPage(e,ui.view)}
}
