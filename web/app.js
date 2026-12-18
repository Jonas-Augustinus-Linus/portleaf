const $=id=>document.getElementById(id)
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const cut=(s,n=6)=>s.slice(0,n)+'…'+s.slice(-4)
const langs=['en','ko','fr','de','es']
const query=new URLSearchParams(location.search)
let lang=langs.includes(query.get('lang'))?query.get('lang'):'en'
let text,state,filter='all',layout='cards',token='PORT',amount='100',pending=null,dialogId=0,refreshId=0
const savedLabels={demo:'demoSaved',accountNote:'accountSaved'}
const t=k=>text[state?.persistent&&savedLabels[k]||k]
const amountFmt=n=>n.toLocaleString(lang)
const bytesLabel=n=>amountFmt(n)+(lang==='fr'?' o':' B')
const size=n=>n<1024?bytesLabel(n):(n/1024).toLocaleString(lang,{maximumFractionDigits:1})+(lang==='fr'?' Kio':' KiB')
const reviewSize=n=>size(n)+(n>=1024?' ('+bytesLabel(n)+')':'')
const paths={
 workspace:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 files:'M2 6a2 2 0 012-2h5l3 3h8a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2z',
 swap:'M4 7h16l-4-4M20 17H4l4 4',flip:'M7 4v16l-4-4M17 20V4l4 4',
 wallet:'M20 8V5H5a2 2 0 000 4h16v11H5a2 2 0 01-2-2V7m18 5h-5v4h5',
 activity:'M3 12h4l3-8 4 16 3-8h4', info:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 11v5M12 8h.01',
 locked:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 upload:'M12 16V3M7 8l5-5 5 5M4 15v5h16v-5',download:'M12 3v13M7 11l5 5 5-5M4 17v4h16v-4',
 grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
 image:'M3 4h18v16H3zM4 17l5-5 5 5 3-3 4 4M17 9a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0',
 video:'M3 5h13v14H3zM16 10l5-3v10l-5-3',play:'M8 4l12 8-12 8z',
 other:'M5 3h10l4 4v14H5zM9 11h6m-6 4h6',
 note:'M12 4H4v16h16v-8M17 3l4 4-9 9H8v-4z',
 close:'M6 6l12 12M6 18L18 6',check:'M5 12l4 4 10-10',arrow:'M5 12h14M13 6l6 6-6 6',
 link:'M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-2 2M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l2-2',
 back:'M15 6l-6 6 6 6',more:'M9 6l6 6-6 6',refresh:'M20 10a8 8 0 10-1 7M20 4v6h-6',
 cube:'M12 2l9 5v10l-9 5-9-5V7zm0 20V12L3 7m9 5 9-5',
 PORT:'M6 19V5h8a5 5 0 010 10H6M10 19V9h4',TIDE:'M3 8q4-4 9 0t9 0M3 13q4-4 9 0t9 0M3 18q4-4 9 0t9 0'
}
const icon=(key,n=18)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none" aria-hidden="true"><path d="'+paths[key]+'"/></svg>'
const button=(id,label,cls='main',symbol='')=>'<button id="'+id+'" class="'+cls+'">'+(symbol?icon(symbol):'')+label+'</button>'
const square=(id,symbol,title)=>'<button id="'+id+'" class="icon" aria-label="'+t(title)+'" title="'+t(title)+'">'+icon(symbol)+'</button>'
const coin=asset=>'<div class="asset"><span class="coin '+asset.toLowerCase()+'">'+icon(asset)+'</span>'+asset+'</div>'
const pair=(k,value)=>'<div class="row"><span class="dim">'+k+'</span><strong>'+value+'</strong></div>'
const busy=label=>'<div class="spinner"></div><p class="dim">'+label+'</p>'
let embedded=null,driveReturn=null
// The payment screen replaces Drive's DOM. Keep a single return point in this
// tab, never in the link or storage, and drop it if the user goes elsewhere.
if(document.documentElement.dataset.site){
  const leave=()=>{if(!['#native','#drive','#files'].includes(location.hash))driveReturn=null}
  window.addEventListener('popstate',leave)
  window.addEventListener('hashchange',leave)
}
const sameDrive=(a,b)=>a&&a.address===b.address&&a.chain===b.chain&&a.realm===b.realm
const route=()=>embedded?embedded.kind:['files','swap','activity'].includes(location.hash.slice(1))?location.hash.slice(1):'workspace'
const type=m=>['video','image'].includes(m.split('/')[0])?m.split('/')[0]:'other'
const receiptSummary=evt=>evt.kind==='swap'?amountFmt(evt.amount)+' '+evt.asset+' → '+amountFmt(evt.out)+' '+(evt.asset==='PORT'?'TIDE':'PORT'):esc(evt.name)
const disabled=x=>x?' disabled':''
const modal=$('modal')
let timer
function notify(s){
  $('snack').hidden=false
  $('snack').textContent=s
  clearTimeout(timer)
  timer=setTimeout(()=>$('snack').hidden=true,3500)
}
function dialog(title,body,lock=false){
  dialogId++
  $('inside').innerHTML='<div class="title"><h2 id="title">'+esc(title)+'</h2>'+(lock?'':square('close','close','close'))+'</div>'+body
  if(!lock)$('close').onclick=()=>modal.close()
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
  return dialogId
}
modal.oncancel=e=>{if(pending)e.preventDefault()}
modal.onclose=()=>{
  if(modal.open)return
  dialogId++
  $('inside').replaceChildren()
}
async function request(path,data){
  const reply=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Portleaf':'dev'},body:JSON.stringify(data)}:{cache:'no-store'})
  if(path.startsWith('content/') && reply.ok)return reply.arrayBuffer()
  const result=await reply.json()
  if(!reply.ok)throw Error(result.error)
  return result
}
async function refresh(){
  if(pending)return
  const id=++refreshId
  try{
    const now=await request('state')
    if(id!==refreshId||(embedded&&!embedded.target.isConnected))return
    const sameWallet=sameDrive(state,now)
    const search=$('driveSearch')
    let criteria=sameWallet&&search?{query:search.value,order:$('driveSort').value}:null
    if(criteria&&document.activeElement===search){
      criteria.selection=[search.selectionStart,search.selectionEnd,search.selectionDirection]
    }
    if(!sameWallet)pageNumber=0
    if(!state&&driveReturn){
      const prior=driveReturn
      driveReturn=null
      if(sameDrive(prior,now)&&now.height>=prior.height){
        filter=prior.filter
        pageNumber=prior.page
        layout=prior.layout
        criteria=prior
      }
    }
    state=now
    $('error').textContent=''
    render(criteria)
  }catch{
    if(id!==refreshId||(embedded&&!embedded.target.isConnected))return
    $('error').textContent=t('disconnected')+' '
    const retry=document.createElement('button')
    retry.textContent=t('refresh')
    retry.onclick=refresh
    $('error').append(retry)
  }
}
async function send(action,body,success){
  if(pending)return
  ++refreshId
  // A new Drive mount waits for the pending write, then reads fresh state.
  // Only its initiating view may present the result. Never replay the write.
  const origin=embedded
  const current=()=>embedded===origin&&(!origin||origin.target.isConnected)
  let finish
  pending=new Promise(resolve=>{finish=resolve})
  let result
  try{
    dialog(t(action==='files'?'upload':action==='start'?'wallet':'swap'),busy(t(action==='files'?'saving':'working')),true)
    result=await request(action,body)
    if(!current())return
    state=result.state||result
    if(action==='files'&&body.expected===0)pageNumber=0
  }catch(e){
    if(!current())return
    const k=({amount:'amount',quote:'stale',conflict:'stale',balance:'balanceError',wallet:'reset',format:'fileError',name:'fileError',size:'fileError',digest:'invalid'})[e.message]||'submitError'
    dialog('Portleaf','<p class="warning">'+t(k)+'</p>'+button('retry',t('refresh'),'secondary'))
    $('retry').onclick=()=>{modal.close();refresh()}
    return
  }finally{pending=null;finish()}
  $('error').textContent=''
  render()
  success(result)
}
function wallet(next){
  if(state.address && next)return next()
  if(state.address){
    dialog(t('myWallet'),'<small>'+t('address')+'</small><pre>'+state.address+'</pre><div class="rates">'+
      ['port','tide'].map(code=>pair(code.toUpperCase(),amountFmt(state.swap[code]))).join('')+'</div><p class="hint">'+t('accountNote')+'</p>')
    return
  }
  dialog(t('wallet'),'<p>'+t('funds')+'</p><p class="warning">'+t('accountNote')+'</p>'+button('open',t('open'),'main wide','wallet'))
  $('open').onclick=()=>send('start',{},()=>{if(next)next();else modal.close()})
}
function render(criteria){
  if(!state)return
  if(embedded){
    if(!embedded.target.isConnected)return
    const root=embedded.target
    const practice=embedded.kind==='swap'
    root.innerHTML='<div class="lab-banner"><div><b>'+t('devchain')+' · #'+state.height+'</b><small>'+t('demo')+'</small></div><div class="lab-actions">'+square('labRefresh','refresh','refresh')+button('labWallet',state.address?cut(state.address):t('wallet'),'secondary','wallet')+'</div></div>'+
      (practice?'<div class="module-split"><section class="exchange" id="exchange"></section><section class="panel" id="feed"></section></div>':
      '<section id="library" class="drive-library"></section><section id="feed" class="panel drive-log"></section>')
    $('labRefresh').onclick=refresh
    $('labWallet').onclick=()=>wallet()
    if(practice)swap()
    else library(criteria)
    feed()
    return
  }
  const view=route()
  $('lang').value=lang
  $('lang').setAttribute('aria-label',t('lang'))
  document.documentElement.lang=lang
  document.title='Portleaf · '+t(view)
  $('nav').innerHTML=['workspace','files','swap','activity'].map(k=>'<a href="#'+k+'" '+(view===k?'class="active" aria-current="page"':'')+'>'+icon(k,17)+t(k)+'</a>').join('')
  const btn=$('wallet')
  btn.innerHTML=state.address?'<span class="wallet-dot"></span>'+cut(state.address):icon('wallet')+t('wallet')
  btn.toggleAttribute('data-ready',!!state.address)
  btn.disabled=false
  btn.onclick=()=>wallet()
  $('network').innerHTML='<span class="live"></span><strong>'+t('devchain')+'</strong><span class="sep"></span><span>'+t('block')+' #'+state.height+'</span>'+square('refresh','refresh','refresh')
  $('refresh').onclick=refresh
  $('info').innerHTML=icon('info',16)+t('demo')
  $('info').onclick=()=>dialog(t('help'),'<p>'+t('accountNote')+'</p><p>'+t('demoAssets')+'</p><p>'+t('public')+'</p><code>'+state.realm+'</code>')
  $('footer').textContent=t('demo')
  const main=$('surface')
  main.className=view==='workspace'?'':'single '+view
  main.innerHTML=(view==='workspace'||view==='files'?'<div class="left"><section id="library"></section>'+(view==='workspace'?'<section class="feed" id="feed"></section>':'')+'</div>':view==='activity'?'<section id="feed"></section>':'')+
    (view==='workspace'||view==='swap'?'<section class="exchange" id="exchange"></section>':'')
  if($('library'))library(criteria)
  if($('feed'))feed()
  if($('exchange'))swap()
  main.setAttribute('aria-busy','false')
}
const pool=new Map()
async function read(meta){
  const key=meta.id+'/'+meta.revision
  const cacheKey=meta.digest+'/'+meta.mime
  if(!pool.has(cacheKey)){
    const task=(async()=>{
      const bytes=await request('content/'+key)
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
      if(bytes.byteLength!==meta.size || digest!==meta.digest)throw Error()
      const blob=new Blob([bytes],{type:meta.mime})
      return {blob,url:URL.createObjectURL(blob)}
    })()
    if(pool.size>=40){
      const oldest=pool.keys().next().value
      pool.get(oldest).then(result=>URL.revokeObjectURL(result.url),()=>{})
      pool.delete(oldest)
    }
    pool.set(cacheKey,task)
    task.catch(()=>pool.delete(cacheKey))
  }
  return pool.get(cacheKey)
}
async function preview(box,file,detail=false){
  const media=type(file.mime)
  const {url,blob}=await read(file)
  if(!box.isConnected)return
  box.replaceChildren()
  if(media==='other'){
    if(detail && file.mime==='text/plain'){
      const pre=document.createElement('pre')
      pre.textContent=await blob.text()
      box.append(pre)
    }else box.innerHTML=icon('other',40)
  }else{
    const item=document.createElement(media==='image'?'img':'video')
    if(media==='video'){
      item.playsInline=true
      item.muted=true
      item.loop=true
      item.controls=detail
      item.preload='metadata'
    }else item.alt=file.name
    item.src=url
    box.append(item)
    if(media==='video'&&!detail)box.insertAdjacentHTML('beforeend','<span class="play">'+icon('play',21)+'</span>')
  }
  if(!detail&&file.revision>1)box.insertAdjacentHTML('beforeend',versionBadge(file))
  return url
}
const versionBadge=f=>f.revision>1?'<span class="stamp">v'+f.revision+'</span>':''
const fileIcon=f=>f.mime==='application/octet-stream'&&sealedName(f.name)?'locked':type(f.mime)
const fileLabel=f=>fileIcon(f)==='locked'?t('encrypted')+' · '+f.name.slice(9,17):f.name
// Canonically equivalent names compare alike, including composed Hangul and accents.
const fold=s=>s.normalize().toLowerCase().toUpperCase()

// Keep the source order and card bindings intact. Searching only changes which
// buttons are visible, so the caret, loaded previews and page controls survive.
function fileList(items,box,search,sort,status,prior){
  const slim=document.documentElement.dataset.saver==='on'||(!document.documentElement.dataset.saver&&(navigator.connection?.saveData||/2g/.test(navigator.connection?.effectiveType)))
  const dates=new Intl.DateTimeFormat(lang,{dateStyle:'short',timeStyle:'short'})
  box.innerHTML=items.map(f=>'<button class="file" data-file="'+esc(f.id)+'"><div class="preview">'+icon(fileIcon(f),30)+versionBadge(f)+'</div>'+
    '<div class="file-body"><div class="file-label">'+icon(fileIcon(f),16)+'<span>'+esc(fileLabel(f))+'</span></div>'+
    '<div class="cardline"><span>'+size(f.size)+'</span><span>'+esc(cut(f.owner,5))+'</span></div>'+
    (f.created?'<small class="drive-date">'+dates.format(f.created*1000)+'</small>':'')+'</div></button>').join('')+
    '<div class="empty" hidden><p id="driveAdvice"></p><button id="driveLookup" class="secondary" type="button" aria-describedby="driveAdvice" hidden>'+t('driveLookup')+'</button></div>'
  const empty=box.lastElementChild,advice=$('driveAdvice'),lookup=$('driveLookup')
  const cards=items.map((file,i)=>{
    const node=box.children[i]
    node.onclick=()=>details(file)
    const names=[file.name,fileLabel(file),cut(file.owner,5)].map(fold)
    return {file,node,names}
  })
  const apply=()=>{
    const raw=search.value.trim().toLowerCase(),term=fold(raw)
    let count=0,bytes=0
    for(const {node,file,names,wrapper} of cards){
      // Avoid matching single characters buried in long, undisplayed IDs.
      const matches=names.some(s=>s.includes(term))||raw===file.digest||
        (raw.length>=4&&(file.id.includes(raw)||file.owner.includes(raw)))
      node.hidden=!matches
      if(wrapper)wrapper.hidden=node.hidden
      if(matches){count++;bytes+=file.size}
    }
    // A name containing an ID can match even when that file is elsewhere.
    // Only a separate click may send a complete ID to the development server.
    const byFileId=/^[a-f0-9]{32}$/.test(raw)&&!items.some(f=>f.id===raw)
    empty.hidden=count>0&&!byFileId
    advice.textContent=t(byFileId?'driveLookupHint':items.length?'driveNoMatch':'noFiles')
    lookup.hidden=!byFileId
    lookup.onclick=byFileId?()=>byId(raw):null
    const summary=t(filter==='mine'?'driveMineCount':'driveCount').replace('{page}',pageNumber+1)
      .replace('{shown}',count).replace('{total}',items.length)+' · '+size(bytes).replace(' ','\u00a0')
    if(status.textContent!==summary)status.textContent=summary
  }
  // My files is paged in first-publication order. created refers to the
  // selected revision, so sorting by recent updates can reorder this page.
  function order(){
    const sorted=cards.slice()
    if(sort.value==='name'){
      const collator=new Intl.Collator(lang,{numeric:true,sensitivity:'accent'})
      sorted.sort((a,b)=>collator.compare(fileLabel(a.file),fileLabel(b.file)))
    }else if(sort.value==='size')sorted.sort((a,b)=>b.file.size-a.file.size)
    else if(sort.value==='updated')sorted.sort((a,b)=>b.file.created-a.file.created)
    box.dataset.order=sort.value
    box.replaceChildren(...sorted.map(c=>c.wrapper||c.node),empty)
  }
  sort.onchange=order
  if(sort.value!=='default')order()
  apply()
  if(prior?.id&&search.value===prior.query&&sort.value===prior.order&&layout===prior.layout){
    resumeDrive(prior,cards,status)
  }
  if(!slim)for(const {node,file} of cards){
    if(type(file.mime)==='other')continue
    const slot=node.querySelector('.preview')
    const load=()=>preview(slot,file).catch(()=>{slot.textContent=t('invalid')})
    if('IntersectionObserver' in window){
      const observer=new IntersectionObserver(entries=>{
        if(!node.isConnected)observer.disconnect()
        else if(!node.hidden&&entries.some(e=>e.isIntersecting)){observer.disconnect();load()}
      },{rootMargin:'80px'})
      observer.observe(node)
    }else load()
  }
  return apply
}

function rememberDrive(meta){
  const search=$('driveSearch')
  if(!search)return
  const card=[...$('items').querySelectorAll('[data-file]')].find(b=>!b.hidden&&b.dataset.file===meta.id)
  const {address,chain,realm,height}=state
  driveReturn={address,chain,realm,height,filter,page:pageNumber,layout,
    query:search.value,order:$('driveSort').value,offset:card?.getBoundingClientRect().top,
    id:meta.id,revision:meta.revision,digest:meta.digest,name:fileLabel(meta)}
  // A direct file link can omit its hash. The shell clears file/v before
  // opening payment review, so retain a Drive history entry for Back.
  if(!['#drive','#files'].includes(location.hash))history.replaceState(history.state,'','#drive')
}

function resumeDrive(prior,cards,status){
  const current=cards.find(c=>!c.node.hidden&&c.file.id===prior.id)
  const card=current?.node
  // The owner page may have shifted or the file may have a newer revision.
  // Never scan pages or silently substitute the latest version for the original.
  let target=card
  if(!current||current.file.revision!==prior.revision||current.file.digest!==prior.digest){
    target=document.createElement('button')
    target.id='driveReopen'
    target.className='backup-link'
    target.textContent=t('driveReopen').replace('{version}','v'+prior.revision)+' · '+prior.name
    target.onclick=()=>byId(prior.id,prior.revision,prior.digest)
    if(card){
      // A separate button, kept next to its card through sorting and filtering.
      current.wrapper=document.createElement('div')
      current.wrapper.className='drive-source'
      card.replaceWith(current.wrapper)
      current.wrapper.append(card,target)
    }else status.parentElement.after(target)
  }
  if(modal.open||document.activeElement!==document.body)return
  target.focus({preventScroll:true})
  if(card&&prior.offset!==undefined){
    window.scrollBy({top:card.getBoundingClientRect().top-prior.offset,behavior:'instant'})
  }
  const rect=target.getBoundingClientRect()
  if(rect.top<0||rect.bottom>innerHeight)target.scrollIntoView({block:'nearest',behavior:'instant'})
}

let pageNumber=0,libraryId=0
async function library(criteria){
  const job=++libraryId,address=state.address
  const root=$('library')
  root.innerHTML='<div class="title"><h1>'+t('library')+'</h1><div class="tools">'+square('note','note','newNote')+button('upload',t('upload'),'main','upload')+'</div></div>'+
    '<div class="tabs" role="group" aria-label="'+t('filter')+'">'+['all','mine','image','video','other'].map(k=>'<button data-filter="'+k+'" aria-pressed="'+(k===filter)+'">'+t(k)+'</button>').join('')+
    '</div>'+
    '<div class="drive-tools"><div class="drive-find"><label for="driveSearch">'+t('driveSearch')+'</label>'+
    '<div><input id="driveSearch" type="search" placeholder="'+esc(t('driveSearchHint'))+'" aria-description="'+esc(t('driveSearchHint'))+'" aria-controls="items" maxlength="128" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">'+
    '<button type="button" id="driveReset" aria-label="'+t('driveClear')+'" title="'+t('driveClear')+'" hidden>'+icon('close')+'</button></div></div>'+
    '<label>'+t('driveSort')+'<select id="driveSort" aria-controls="items">'+
    Object.entries({default:'driveDefault',name:'driveName',size:'driveLargest',updated:'driveUpdated'}).map(([mode,label])=>'<option value="'+mode+'">'+t(label)+'</option>').join('')+
    '</select></label></div><div class="tabs drive-summary"><p id="driveCount" role="status" aria-atomic="true"></p>'+
    '<div class="layout"><button id="grid" aria-label="'+t('grid')+'" aria-pressed="'+(layout==='cards')+'">'+icon('grid',17)+'</button><button id="list" aria-label="'+t('list')+'" aria-pressed="'+(layout==='rows')+'">'+icon('list',17)+'</button></div></div>'+
    '<div id="items" class="'+layout+'"></div><div class="drive-foot"><div class="footnote" id="pages">'+icon('cube',16)+t('chainNote')+'</div>'+button('backupOpen',t('backupOpen'),'backup-link','files')+'</div>'
  const box=$('items'),search=$('driveSearch'),sort=$('driveSort'),clear=$('driveReset'),status=$('driveCount')
  let apply
  function find(){
    clear.hidden=!search.value
    apply?.()
  }
  const selection=()=>({query:search.value,order:sort.value})
  if(criteria){
    search.value=criteria.query
    sort.value=criteria.order
    find()
    if(criteria.selection){
      search.focus({preventScroll:true})
      search.setSelectionRange(...criteria.selection)
    }else if(criteria.paging)search.focus()
  }
  search.oninput=e=>{if(!e.isComposing)find()}
  search.addEventListener('compositionend',find)
  clear.onclick=()=>{search.value='';search.focus();find()}
  $('backupOpen').onclick=()=>backups()
  function arrange(next){
    layout=next
    box.className=layout
    $('grid').setAttribute('aria-pressed',layout==='cards')
    $('list').setAttribute('aria-pressed',layout==='rows')
  }
  $('grid').onclick=()=>arrange('cards')
  $('list').onclick=()=>arrange('rows')
  $('note').onclick=()=>wallet(()=>upload(null,true))
  $('upload').onclick=()=>wallet(()=>upload())
  root.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{
    const change=()=>{
      if(!$('library'))return
      pageNumber=0
      filter=b.dataset.filter
      library(selection())
      $('library').querySelector('[aria-pressed=true][data-filter]').focus({preventScroll:true})
    }
    if(b.dataset.filter==='mine'&&!state.address)wallet(()=>{modal.close();change()})
    else change()
  })
  let items=state.files.filter(f=>filter==='all'||type(f.mime)===filter)
  if(filter==='mine'){
    $('pages').textContent=''
    status.textContent=t('loading')
    if(!address){filter='all';return library()}
    try{
      const response=await request('mine/'+pageNumber)
      if(job!==libraryId||!box.isConnected)return
      items=response.files
      if(items.some(f=>f.owner!==address)){status.textContent=t('reset');return}
      $('pages').innerHTML=(pageNumber?square('prevPage','back','prev'):'')+t('mine')+' · '+(pageNumber+1)+(response.more?square('nextPage','more','next'):'')
      const turn=step=>{
        pageNumber+=step
        library({...selection(),paging:true})
      }
      if(pageNumber)$('prevPage').onclick=()=>turn(-1)
      if(response.more)$('nextPage').onclick=()=>turn(1)
    }catch(e){
      if(job===libraryId&&box.isConnected)status.textContent=t(e.message==='wallet'?'reset':'disconnected')
      return
    }
  }
  apply=fileList(items,box,search,sort,status,criteria)
}
function completed(result){
  const evt=result.state.activity[0]
  receipt(evt,true)
}
const testAmount=micro=>(micro/1000000).toLocaleString(lang,{maximumFractionDigits:6})
function uploadCosts(bytes){
  const plan=state.uploadTerms
  const parts=Math.ceil(bytes/(plan?.part||12288))
  const count=pair(t('txs'),amountFmt(parts+2))
  // A former gateway only published the payload rate. Never invent a fee
  // schedule or a reservation for that installation.
  if(!plan)return '<div class="rates">'+count+pair(t('deposit'),testAmount(bytes*100)+' TEST GNOT')+'</div><p class="hint">'+t('estimate')+'</p>'
  const gas=(parts+2)*plan.fee
  const cap=plan.fixedCap+plan.partCap*parts+plan.perByte*bytes
  const needed=gas+cap+plan.cancelReserve
  const known=Number.isSafeInteger(plan.balance)
  return '<section class="file-cost" data-required="'+needed+'"><b>TEST GNOT</b>'+
    '<div class="rates">'+count+pair(t('fileGas'),testAmount(gas))+pair(t('fileNeeded'),testAmount(needed))+
    (known?pair(t('fileAvailable'),testAmount(plan.balance)):'')+'</div>'+
    (known&&plan.balance<needed?'<p class="warning">'+t('fileLow')+'</p>':'')+
    '<details><summary>'+t('fileLimits')+'</summary><div class="rates">'+
    pair(t('chunks'),amountFmt(parts))+pair(t('fileCap'),testAmount(cap))+pair(t('fileCancel'),testAmount(plan.cancelReserve))+
    '</div><p class="hint">'+t('fileExplain')+'</p></details></section>'
}
function uploadPaid(cost){
  if(!cost)return ''
  return '<section class="file-cost" data-paid="'+cost.debit+'"><b>TEST GNOT</b><div class="rates">'+
    pair(t('fileGas'),testAmount(cost.fee))+pair(t('fileLocked'),testAmount(cost.deposit))+
    pair(t('fileDebited'),testAmount(cost.debit))+'</div></section>'
}
function receipt(evt,fresh){
  const isSwap=evt.kind==='swap'
  const primary=isSwap?button('saveReceipt',t('saveReceipt'),'main','files'):button('openFile',t('openFile'),'main','more')
  dialog(fresh?t(isSwap?'swapped':'saved'):t('receipt'),'<p class="success">'+icon('check')+receiptSummary(evt)+'</p>'+
    (isSwap?'':uploadPaid(evt.cost))+
    '<details><summary>'+t('txs')+' · '+evt.receipts.length+'</summary>'+evt.receipts.map(r=>'<div class="receipt"><b>'+r.action+'</b> '+t('block')+' #'+r.height+'<code>'+esc(r.hash)+'</code></div>').join('')+'</details>'+
    '<div class="group">'+button('done',t('done'),'secondary')+primary+'</div>')
  $('done').onclick=()=>modal.close()
  if(isSwap)$('saveReceipt').onclick=()=>{
    const note=JSON.stringify({format:'portleaf.swap.v1',chain:state.chain,realm:state.realm,id:evt.id,owner:state.address,asset:evt.asset,amount:evt.amount,out:evt.out},null,2)
    upload(null,false,new File([note],'Swap-'+evt.receipts[0].height+'.txt',{type:'text/plain'}))
  }
  else $('openFile').onclick=()=>byId(evt.id,evt.revision)
}
function feed(){
  const log=state.activity.slice(0,route()==='workspace'?3:20)
  const view=route()==='workspace'
  $('feed').innerHTML='<div class="title"><h2>'+t('latest')+'</h2>'+(view&&state.activity.length>3?'<a href="#activity">'+t('showMore')+icon('arrow')+'</a>':'')+'</div>'+
    (log.length?'<div class="feed-body">'+log.map((e,i)=>'<button class="activity" data-event="'+i+'"><div>'+icon(e.kind==='swap'?'swap':'upload')+'</div><div class="grow"><span class="truncate">'+receiptSummary(e)+'</span><small>'+t('block')+' #'+e.receipts.at(-1).height+' · '+new Date(e.time*1000).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'})+'</small></div><span class="right">'+icon('more')+'</span></button>').join('')+'</div><p class="footnote">'+t('historyNote')+'</p>':'<div class="empty">'+t('empty')+'</div>')
  document.querySelectorAll('[data-event]').forEach(b=>b.onclick=()=>receipt(log[+b.dataset.event]))
}
function swap(){
  const s=state.swap
  const other=token==='PORT'?'TIDE':'PORT'
  const poolIn=token==='PORT'?s.poolPort:s.poolTide
  const poolOut=token==='PORT'?s.poolTide:s.poolPort
  const balance=k=>state.address?t('balance')+' '+amountFmt(s[k.toLowerCase()]):''
  $('exchange').innerHTML='<div class="title"><h2>'+t('quick')+'</h2><span class="mark">'+icon('swap',21)+'</span></div>'+
    '<div class="currency"><div class="row"><label for="amount" class="label">'+t('pay')+'</label><small>'+balance(token)+(state.address?' <button id="max">'+t('max')+'</button>':'')+'</small></div>'+
    '<div class="row"><input id="amount" inputmode="numeric" autocomplete="off" maxlength="7" value="'+esc(amount)+'" placeholder="0">'+coin(token)+'</div></div>'+
    square('flip','flip','flip')+
    '<div class="currency"><div class="row"><label for="due" class="label">'+t('receive')+'</label><small>'+balance(other)+'</small></div><div class="row"><output id="due" for="amount"></output>'+coin(other)+'</div></div>'+
    '<div id="rates" class="rates"></div>'+button('review','','main wide')+'<p class="disclaimer">'+t('demoAssets')+'</p>'
  $('flip').onclick=()=>{token=other;swap()}
  if($('max'))$('max').onclick=()=>{$('amount').value=String(s[token.toLowerCase()]);calc()}
  function calc(){
    amount=$('amount').value.trim()
    const input=/^[0-9]{1,7}$/.test(amount)&&Number(amount)<=1000000?Number(amount):0
    const net=BigInt(input)*997n
    const output=Number(BigInt(poolOut)*net/(BigInt(poolIn)*1000n+net))
    const min=output?Math.ceil(output*995/1000):0
    const valid=output>0
    const enough=!state.address||s[token.toLowerCase()]>=input
    const show=(n,k)=>n?amountFmt(n)+' '+k:'—'
    const costs=pair(t('minimum'),show(min,other))+pair(t('poolFee'),amountFmt(s.feeBps/100)+'%')
    $('due').value=output?amountFmt(output):'—'
    $('rates').innerHTML=pair(t('price'),valid?'1 '+token+' ≈ '+(output/input).toLocaleString(lang,{maximumSignificantDigits:5})+' '+other:'—')+costs
    $('review').disabled=!valid||!enough
    $('review').textContent=t(!input?'amount':!output?'tooSmall':!enough?'balanceError':state.address?'swapButton':'wallet')
    $('review').onclick=()=>wallet(()=>{
      if(!valid||state.swap[token.toLowerCase()]<input)return modal.close()
      dialog(t('swapButton'),'<div class="rates">'+pair(t('pay'),show(input,token))+pair(t('receive'),show(output,other))+costs+pair(t('allowance'),'≤ '+amountFmt(.5)+'%')+'</div>'+
        '<p class="warning">'+t('demoAssets')+'</p>'+button('confirmSwap',t('confirmSwap'),'main wide','swap'))
      $('confirmSwap').onclick=()=>send('swap',{asset:token,amount:input,minimum:min},completed)
    })
  }
  $('amount').oninput=calc
  calc()
}
async function byId(id,rev=0,digest){
  const choosing=document.activeElement===$('revision')
  const stamp=dialog(t('files'),busy(t('load')))
  try{
    const latest=await request('manifest/'+id+'/0')
    if(!latest){
      if(stamp===dialogId)dialog(t('files'),'<p class="warning">'+t('driveMissing')+'</p>')
      return
    }
    const meta=!rev||rev===latest.revision?latest:await request('manifest/'+id+'/'+rev)
    if(!meta||meta.id!==id||(rev&&meta.revision!==rev)||(digest&&meta.digest!==digest))throw Error()
    if(stamp!==dialogId)return
    const restore=choosing&&(document.activeElement===document.body||document.activeElement===modal)
    details(meta,latest)
    if(restore)$('revision').focus({preventScroll:true})
  }catch{
    if(stamp===dialogId)dialog(t('files'),'<p class="warning">'+t('invalid')+'</p>')
  }
}
async function details(meta,latest=meta){
  const update=latest.owner===state.address && meta.revision===latest.revision
  const options=Array.from({length:latest.revision},(_,i)=>{
    const v=latest.revision-i
    return '<option value="'+v+'"'+(meta.revision===v?' selected':'')+'>v'+v+(!i?' · '+t('latestVersion'):'')+'</option>'
  }).join('')
  const stamp=dialog(meta.name,'<div id="visual" class="visual">'+busy(t('load'))+'</div>'+
    '<div class="version"><select id="revision" aria-label="'+t('versions')+'">'+options+'</select><span class="dim">'+size(meta.size)+' · '+esc(meta.mime)+'</span></div>'+
    '<div id="verified" role="status"></div><details><summary>'+t('details')+'</summary>'+
    '<div class="receipt">'+t('owner')+'<code>'+esc(meta.owner)+'</code></div><div class="receipt">ID<code>'+meta.id+'</code></div>'+
    '<div class="receipt">SHA-256<code>'+meta.digest+'</code></div></details>'+
    '<div class="group">'+button('copy',t('copy'),'secondary','link')+'<a hidden id="download" class="secondary">'+icon('download')+t('download')+'</a>'+(update?button('update',t('update'),'main','upload'):'')+'</div>')
  $('revision').onchange=e=>byId(meta.id,+e.target.value)
  if(update)$('update').onclick=()=>upload(latest)
  $('copy').onclick=async e=>{
    const url=new URL('/',location.origin)
    if(!embedded&&location.pathname==='/lab')url.pathname='/lab'
    url.search=new URLSearchParams({lang,file:meta.id,v:meta.revision})
    if(embedded)url.hash='drive'
    try{
      const btn=e.currentTarget
      await navigator.clipboard.writeText(url.href)
      btn.textContent=t('copied')
    }catch{window.prompt(t('copy'),url.href)}
  }
  try{
    const url=await preview($('visual'),meta,true)
    if(stamp!==dialogId||!url)return
    $('verified').innerHTML='<p class="success">'+icon('check')+t('readback')+'</p>'
    if(meta.mime==='text/plain')checkReceipt($('visual').textContent,meta,stamp)
    const link=$('download')
    link.href=url
    link.download=meta.name
    link.hidden=false
    if(meta.mime==='application/octet-stream'&&sealedName(meta.name)){
      const box=$('visual')
      box.innerHTML='<div class="lockMark">'+icon('locked',30)+'<b>'+t('encrypted')+'</b></div>'
      const extra=document.createElement('div')
      extra.id='decryptBox'
      $('verified').after(extra)
      try{
        const {unlockPanel}=await import('./lock-ui.js')
        const {blob}=await read(meta)
        if(stamp!==dialogId||!extra.isConnected)return
        unlockPanel(extra,blob,lang)
      }catch{if(extra.isConnected)extra.textContent=t('lockMissing')}
    }
    link.parentElement.insertAdjacentHTML('afterend','<div class="backup-actions">'+button('driveBackup',t('backupTitle'),'backup-link','files')+'</div>')
    $('driveBackup').onclick=()=>backups(meta)
    if(embedded?.invoice){
      const invoice=embedded.invoice
      const label=t('attachRequest').replace('{version}','v'+meta.revision)
      link.parentElement.insertAdjacentHTML('afterend','<div class="group">'+button('attachRequest',label,'secondary wide','wallet')+'</div>')
      $('attachRequest').onclick=async()=>{
        const {blob}=await read(meta)
        if(stamp!==dialogId||!modal.open||!embedded?.target.isConnected)return
        const file=new File([blob],meta.name,{type:meta.mime})
        rememberDrive(meta)
        modal.close()
        invoice({file,digest:meta.digest,revision:meta.revision})
        if(location.hash!=='#native')driveReturn=null
      }
    }
  }catch{
    if(stamp===dialogId)$('visual').textContent=t('invalid')
  }
}
const sealedName=name=>/^Portleaf-[A-Za-z0-9_-]{22}\.jwe$/.test(name)
async function postFile(file,old,valid,encrypted=false){
  const {isRecoveryKey,isSealed}=await import('./lock.js')
  if(!valid())return
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(!valid())return
  if(bytes.length!==file.size||isRecoveryKey(file.name,bytes))throw Error('key')
  if(old&&isSealed(old.name)&&!encrypted)throw Error()
  if(encrypted&&!isSealed(file.name))throw Error()
  const mime=file.type||'application/octet-stream'
  let raw=''
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return send('files',{name:file.name,mime,data:btoa(raw),id:old?.id||'',expected:old?.revision||0},result=>{
    if(filter!=='mine'&&filter!=='all'&&filter!==type(mime)){filter='all';if($('library'))library()}
    completed(result)
  })
}
async function protect(file,old){
  const stamp=dialog(t('lock'),'<div id="protect">'+busy(t('load'))+'</div>')
  const box=$('protect')
  const valid=()=>stamp===dialogId&&modal.open&&box.isConnected
  try{
    const {preparePanel}=await import('./lock-ui.js')
    if(valid())await preparePanel(box,file,lang,encrypted=>postFile(encrypted,old,valid,true),encrypted=>{
      const panel=document.createElement('div')
      panel.innerHTML=uploadCosts(encrypted.size)
      return panel
    })
    if(valid())$('saveRecovery')?.focus()
  }catch{if(valid())box.textContent=t('lockMissing')}
}
const supported=['image/webp','image/png','image/jpeg','image/gif','video/mp4','video/webm','text/plain','application/pdf','application/octet-stream']
async function backups(meta=null){
  const stamp=dialog(t(meta?'backupTitle':'backupOpen'),'<div id="backupBody">'+busy(t('load'))+'</div>')
  const box=$('backupBody')
  const valid=()=>stamp===dialogId&&modal.open&&box.isConnected&&(!embedded||embedded.target.isConnected)
  try{
    if(state.chain!=='dev'||state.realm!=='gno.land/r/demo/portleaf')throw Error()
    // Load optional recovery before showing the ZIP picker so it also works
    // after disconnecting. Ordinary extraction does not require the panel.
    const [{backupPanel},lock]=await Promise.all([
      import('./backup-ui.js'),meta?null:import('./lock-ui.js').catch(()=>null)
    ])
    if(valid())backupPanel(box,meta,{valid,t,size,button,icon,esc,request,read,lang,unlockPanel:lock?.unlockPanel,
      review:(file,version)=>wallet(()=>upload(null,false,file,version))})
  }catch{if(valid())box.innerHTML='<p class="warning">'+t('backupFailed')+'</p>'}
}
function upload(old=null,note=false,provided=null,backupVersion=0){
  const ciphertext=backupVersion>0&&sealedName(provided.name)
  const stamp=dialog(t(backupVersion?'restoreReview':old?'update':note?'newNote':'uploadFile'),
    (backupVersion?'<p class="hint">v'+backupVersion+' → v1 · '+t('restoreCopy')+'</p>':'')+
    (old?'<p>'+esc(old.name)+' · v'+old.revision+' → v'+(old.revision+1)+'</p><p class="hint">'+t('keep')+'</p>':'')+
    (note?'<div class="note"><label>'+t('noteName')+'<input id="filename" value="'+t('note')+'.txt" maxlength="110"></label><label>'+t('note')+'<textarea rows="5" id="writing" placeholder="'+t('notePlaceholder')+'"></textarea></label></div>':
       provided?'':'<input id="picker" type="file" hidden accept="'+supported.join(',')+',image/avif,video/quicktime"><button class="drop" id="drop">'+icon('upload',24)+'<b>'+t('choose')+'</b><small>'+t('drop')+'</small><small>'+t('size')+'</small></button>')+
    '<div id="reviewFile" aria-live="polite"></div><p class="warning">'+t('public')+'</p>'+
    '<div class="group">'+button('cancel',t('cancel'),'secondary')+button('save',t(ciphertext?'restoreSealed':'plainSave'),'main','upload')+'</div>')
  $('cancel').onclick=()=>modal.close()
  $('save').disabled=true
  const summary=$('reviewFile')
  let gen=0
  let transient=''
  function release(){
    if(transient)URL.revokeObjectURL(transient)
    transient=''
  }
  modal.addEventListener('close',release,{once:true})
  function review(file,original){
    if(stamp!==dialogId)return
    const n=++gen
    release()
    $('save').disabled=true
    if(!file||note&&!file.size){summary.replaceChildren();return}
    const name=file.name
    if(/\.jwk(?:\.json)?$/i.test(name)){summary.innerHTML='<p class="warning">'+t('lockKey')+'</p>';return}
    const mime=file.type||'application/octet-stream'
    const ext=type(mime)
    const headline='<p><b>'+esc(name)+'</b> · '+(original?reviewSize(original.size)+' → ':'')+reviewSize(file.size)+'</p>'
    if(file.size>state.limit||!supported.includes(mime)){
      const convertible=!original&&/^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime))$/.test(mime)
      summary.innerHTML=headline+(convertible?'<p class="hint">'+t('size')+'</p>'+button('fit',t(ext==='image'?'bigPhoto':'shortVideo'),'soft'): '<p class="warning">'+t('fileError')+'</p>')
      if(convertible)$('fit').onclick=async()=>{
        summary.innerHTML=busy(t('mediaWorking'))
        try{
          const {fit}=await import('./fit.js')
          const small=await fit(file)
          if(n===gen)review(small,file)
        }catch{if(n===gen)summary.innerHTML=headline+'<p class="warning">'+t('fileError')+'</p>'}
      }
      return
    }
    if(!file.size||!name.trim()||new TextEncoder().encode(name).length>128||/[/\\"\p{C}]/u.test(name)||name==='.'||name==='..'){
      summary.innerHTML='<p class="warning">'+t('fileError')+'</p>'
      return
    }
    summary.innerHTML=(note?'<small>'+reviewSize(file.size)+'</small>':headline)+
      (original?'<p class="success">'+t(ext==='image'?'converted':'clip')+'</p>':'')+
      (ext==='image'||ext==='video'?'<div class="visual" id="sample"></div>':'')+
      uploadCosts(file.size)
    if(ext==='image'||ext==='video'){
      transient=URL.createObjectURL(file)
      const media=document.createElement(ext==='image'?'img':'video')
      media.src=transient
      if(ext==='video'){media.controls=true;media.playsInline=true}
      else media.alt=name
      $('sample').append(media)
    }
    const previousLocked=old&&sealedName(old.name)
    const canLock=file.size<=191*1024
    if(ciphertext){
      summary.insertAdjacentHTML('beforeend','<p class="hint">'+t('backupKey')+'</p>')
    }else if(canLock){
      summary.insertAdjacentHTML('beforeend','<div class="lockChoice">'+button('encryptDoc',t('lock'),'secondary wide')+
        '<p class="hint">'+t(previousLocked?'lockUpdate':'lockHint')+'</p></div>')
      $('encryptDoc').onclick=()=>{
        if(n!==gen||stamp!==dialogId)return
        ++gen
        release()
        protect(file,old)
      }
    }else summary.insertAdjacentHTML('beforeend','<p class="hint">'+t(previousLocked?'lockUpdateLimit':'lockLimit')+'</p>')
    $('save').hidden=Boolean(previousLocked)
    $('save').disabled=Boolean(previousLocked)
    $('save').onclick=async()=>{
      $('save').disabled=true
      try{
        release()
        await postFile(file,old,()=>n===gen&&stamp===dialogId&&modal.open,ciphertext)
      }catch(e){if(stamp===dialogId&&n===gen)summary.innerHTML='<p class="warning">'+t(e.message==='key'?'lockKey':'fileError')+'</p>'}
    }
  }
  if(note){
    $('writing').oninput=$('filename').oninput=()=>review(new File([$('writing').value],$('filename').value,{type:'text/plain'}))
    $('writing').focus()
  }else if(provided)review(provided)
  else{
    $('drop').onclick=()=>$('picker').click()
    $('drop').ondragover=e=>e.preventDefault()
    $('drop').ondrop=e=>{e.preventDefault();review(e.dataTransfer.files[0])}
    $('picker').onchange=e=>review(e.target.files[0])
  }
}
async function changeLanguage(value){
  const response=await fetch('/'+value+'.json')
  if(!response.ok)throw Error()
  text=await response.json()
  lang=value
  render()
}
if(!document.documentElement.dataset.site){
$('lang').onchange=async e=>{
  const value=e.target.value
  if(!langs.includes(value))return
  try{
    $('lang').disabled=true
    await changeLanguage(value)
    const url=new URL(location.href)
    url.searchParams.set('lang',lang)
    history.replaceState(null,'',url)
  }catch{notify(t('disconnected'))}
  finally{$('lang').disabled=false}
}
window.onhashchange=()=>{if(!pending&&modal.open)modal.close();render()}
async function boot(){
  try{
    await changeLanguage(lang)
    await refresh()
    const id=query.get('file')
    const v=query.get('v')||'0'
    if(state&&/^[a-f0-9]{32}$/.test(id)&&/^[0-9]{1,9}$/.test(v))await byId(id,+v)
  }catch{$('error').textContent='Portleaf · Unable to load. Reload to retry.'}
}
boot()
}

export async function mountDrive(target,kind,language,provided,showLink,invoice){
  const ref={target,kind,invoice}
  ++refreshId
  ++libraryId
  embedded=ref
  pageNumber=0
  filter='all'
  if(kind!=='files'||provided||new URLSearchParams(location.search).has('file'))driveReturn=null
  let languageText=lang===language&&text
  if(!languageText){
    const response=await fetch('/'+language+'.json')
    if(embedded!==ref||!target.isConnected)return
    if(!response.ok)throw Error()
    languageText=await response.json()
  }
  if(pending)await pending
  if(embedded!==ref||!target.isConnected)return
  lang=language
  text=languageText
  state=null
  await refresh()
  if(!state||embedded!==ref||!target.isConnected)return
  if(provided){
    wallet(()=>upload(null,false,provided))
  }else if(showLink){
    const search=new URLSearchParams(location.search)
    const id=search.get('file')
    const v=search.get('v')||'0'
    if(/^[a-f0-9]{32}$/.test(id)&&/^[0-9]{1,9}$/.test(v))byId(id,+v)
  }
}

// Check the exact receipt fields and publisher against an independent realm lookup.
async function checkReceipt(raw,meta,stamp){
  let note
  try{note=JSON.parse(raw)}catch{return}
  if(['portleaf.gno.v1','portleaf.gno.v2','portleaf.gno.v3'].includes(note?.format)&&embedded){
    return verifyPublic(note,raw,stamp)
  }
  if(note?.format!=='portleaf.swap.v1')return
  const badge=document.createElement('p')
  badge.id='audit'
  badge.className='hint'
  badge.textContent=t('load')
  $('verified').append(badge)
  try{
    let ok=false
    if(Number.isSafeInteger(note.id)&&note.id>0&&note.id<1e12&&note.owner===meta.owner){
      const ref=await request('record/'+note.id)
      if(stamp!==dialogId)return
      if(ref){
        const expected={format:'portleaf.swap.v1',chain:state.chain,realm:state.realm,id:ref.id,owner:ref.owner,asset:ref.asset,amount:ref.amount,out:ref.out}
        ok=JSON.stringify(expected,null,2)===raw
      }
    }
    badge.dataset.result=ok?'match':'mismatch'
    badge.className=ok?'success':'warning'
    badge.textContent=ok?t('match')+' · #'+note.id:t('mismatch')
  }catch{badge.className='warning';badge.textContent=t('unverified')}
}

async function verifyPublic(note,raw,stamp){
  // Only the explicit verification button shares the public transaction ID with the gateway.
  const block=document.createElement('p')
  block.id='publicAudit'
  $('verified').append(block)
  const chain=note.chain==='gnoland-1'?'main':note.chain==='onyx-1'?'onyx':null
  if(!chain||typeof note.hash!=='string'||!/^[a-zA-Z0-9+/]{43}=$/.test(note.hash)){
    block.className='warning'
    block.textContent=t('publicMismatch')
    return
  }
  block.innerHTML=button('verifyPublic',t('publicCheck'),'secondary','check')
  $('verifyPublic').onclick=async()=>{
    block.textContent=t('load')
    try{
      const response=await fetch('/live/record',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Portleaf':'dashboard'},body:JSON.stringify({chain,hash:note.hash})})
      if(!response.ok)throw Error()
      const ref=await response.json()
      if(stamp!==dialogId)return
      const {receiptVersion}=await import('/connect.js')
      if(stamp!==dialogId)return
      const same=JSON.stringify(receiptVersion(ref,note.format),null,2)===raw
      block.dataset.result=same?'match':'mismatch'
      block.className=same?'success':'warning'
      block.textContent=t(same?'publicMatch':'publicMismatch')
    }catch{
      block.className='warning'
      block.textContent=t('unverified')
    }
  }
}
