import {$,ui,t,esc,icon,on,nav,title,panel,btn,msg,line,number} from './widgets.js'
import {kindName,warning,devIdentity,bindIdentity,review,cost,checkProof,journal,historyBox,historyEvents,openProof,problem,encode,decode,sha,pack} from './journal.js'
import {isRecoveryKey} from '/lock.js'

const textTypes=['note','link','snapshot']
const photos=['image/jpeg','image/webp','image/png','image/gif','image/avif']
const known=['image/jpeg','image/png','image/webp','image/gif','video/webm','video/mp4','text/plain','application/pdf']
const validTitle=s=>s.length>0&&encode(s).length<=128&&!/[\\/"\p{C}]/u.test(s)
const checkSecret=(name,data)=>{
  if(isRecoveryKey(name,data)||/-----BEGIN [^-\n]*PRIVATE KEY-----/.test(new TextDecoder().decode(data)))throw Error('secret')
}
function safeTitle(s){
  const full=String(s).replace(/[\\/"\p{C}]/gu,' ').replace(/\s+/g,' ').trim()
  let short=''
  for(const c of full){
    if(encode(short+c).length>128)break
    short+=c
  }
  return short.trim()
}
export function canonical(value){
  let u
  try{u=new URL(value.trim())}catch{throw Error('link')}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||!/^[a-z0-9.-]+$/.test(u.hostname)||u.hostname.endsWith('.')||u.hostname.includes('..'))throw Error('link')
  const video=['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com','youtu.be']
  if(video.includes(u.hostname)){
    const path=u.pathname.split('/')
    const id=u.hostname==='youtu.be'?path[1]:u.pathname==='/watch'?u.searchParams.get('v'):['shorts','embed','live'].includes(path[1])?path[2]:''
    if(id&&/^[a-zA-Z0-9_-]{11}$/.test(id))return {kind:'youtube',text:'https://www.youtube.com/watch?v='+id}
    if(u.hostname==='youtu.be'||u.pathname==='/watch'||['shorts','embed','live'].includes(path[1]))throw Error('link')
  }
  u.hash=''
  u.search=''
  if(u.href.length>1200)throw Error('link')
  return {kind:'link',text:u.href}
}
const asBlob=(canvas,type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality))
async function resize(file,limit,active){
  if(!photos.includes(file.type)||file.size>36*1024*1024)throw Error('size')
  const image=await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  try{
    if(!image.width||image.width*image.height>80000000)throw Error('size')
    const type='image/webp'
    for(const edge of [1024,800,600,420,300,200]){
      if(!active())return null
      const ratio=Math.min(1,edge/Math.max(image.width,image.height))
      canvas.width=Math.max(1,Math.round(image.width*ratio))
      canvas.height=Math.max(1,Math.round(image.height*ratio))
      const ctx=canvas.getContext('2d',{alpha:false})
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.imageSmoothingEnabled=true
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(image,0,0,canvas.width,canvas.height)
      for(const quality of [.85,.68,.52]){
        let blob=await asBlob(canvas,type,quality)
        if(blob?.type!==type)blob=await asBlob(canvas,'image/jpeg',quality)
        if(blob?.size&&blob.size<=limit&&['image/webp','image/jpeg'].includes(blob.type))
          return {data:new Uint8Array(await blob.arrayBuffer()),mime:blob.type,info:canvas.width+' × '+canvas.height}
      }
    }
    throw Error('size')
  }finally{
    canvas.width=canvas.height=1
    image.close()
  }
}
async function fileBytes(file,kind,limit,progress,active){
  if(!file?.size)throw Error('size')
  if(kind==='copy')return resize(file,limit,active)
  if(kind==='digest'){
    const {digest}=await import('./fingerprint.js')
    const hash=await digest(file,progress,active)
    if(hash)return {data:encode('sha256:'+hash+'\nbytes:'+file.size),mime:'text/plain'}
    return null
  }
  if(file.size>limit)throw Error('size')
  const raw=new Uint8Array(await file.arrayBuffer())
  checkSecret(file.name,raw)
  return {data:raw,mime:known.includes(file.type)?file.type:'application/octet-stream'}
}
function input(k){
  if(k==='file'){
    return '<label class="input-label" for="jSource">'+t('jChoose')+'</label><input id="jSource" type="file" class="entry">'+
      '<div class="pickerModes" id="jModes" hidden></div><p class="hint" id="fileInfo">'+t('jAllowed')+'</p>'
  }
  if(k==='link')return '<label class="input-label" for="jText">'+t('jURL')+'</label><input id="jText" type="url" class="entry" placeholder="https://" autocomplete="off" maxlength="2048">'+msg('jLinkOnly')
  return '<label class="input-label" for="jText">'+kindName(k)+'</label><textarea class="entry" id="jText" rows="5" dir="auto" '+(k==='snapshot'?'readonly':'maxlength="32768"')+'></textarea>'+(k==='snapshot'?msg('jSnapshotNote'):'')
}
function preview(row){
  if(row.mime==='text/plain'){
    const text=decode(row.data)
    return '<pre class="entryText" dir="auto">'+esc(text)+'</pre>'
  }
  return /^image\/(jpeg|png|gif|webp)$/.test(row.mime)?
    '<img alt="'+esc(t('jPreview'))+'" src="data:'+row.mime+';base64,'+row.content+'" class="recordPicture">':''
}
function verifier(){
  return panel('verifyBook',title('jRestore', '', 'check')+msg('jCheckFile')+
    '<label class="input-label" for="localBook">'+t('jBundle')+'</label><input id="localBook" class="entry" type="file" accept=".json"><p id="localResult" role="status"></p>')
}
function verifyEvents(){
  on('localBook',async e=>{
    const file=e.target.files[0],out=$('localResult')
    if(!file)return
    const active=()=>out.isConnected&&$('localBook').files[0]===file
    try{
      if(!file.size||file.size>60000)throw Error()
      const saved=await checkProof(JSON.parse(await file.text()))
      if(!active())return
      out.textContent=t('loading')
      const original=await checkProof(await journal('entry/'+saved.entry.id),saved.entry.id,saved.transaction)
      if(!active())return
      if(['format','realm','sourceId','content','blockTime','gasFee','maxDeposit','gasUsed','locked'].some(k=>saved[k]!==original[k])||
          Object.keys(original.entry).length!==Object.keys(saved.entry).length||
          Object.keys(original.entry).some(k=>saved.entry[k]!==original.entry[k]))throw Error('mismatch')
      out.innerHTML='<a class="go" href="#record/'+original.entry.id+'/'+original.transaction+'">'+icon('check')+t('jMatches')+'</a>'
    }catch{if(active())out.textContent=t('jUnverified')}
  },'change')
}
export function compose(start){
  let s=start,mode='file',choice='file',draft=ui.recordDraft,payload=null,job=0,timer
  ui.recordDraft=null
  if(textTypes.includes(draft?.kind))mode=draft.kind
  const modes=['file','link','note',...(mode==='snapshot'?['snapshot']:[])]
  $('page').innerHTML='<div class="module-split bookLayout"><div class="stack">'+panel('compose',
    title('newRecord',nav('drive'),'record')+'<div class="recordTabs">'+modes.map(k=>'<button data-format="'+k+'">'+icon(k==='file'?'record':k==='link'?'link':k==='snapshot'?'prices':'file')+
      t('jTab_'+k)+'</button>').join('')+'</div><div id="bookActor"></div><div id="sourceBook"></div>'+
    '<label for="jTitle" class="input-label">'+t('jTitle')+'</label><input class="entry" id="jTitle" maxlength="128" dir="auto" autocomplete="off">'+
    '<div id="jMessage" role="status"></div><div id="jDetails"></div>'+btn('jReview','jReview','eye','main wide')+
    '<p class="hint">'+t('jWarning')+'</p>')+warning(s)+'</div><div class="stack"><div id="jActivity"></div>'+verifier()+
    panel('recordMore',title('jMore')+msg('jDrive')+nav('drive')+' '+nav('about/records','jRules'))+'</div></div>'
  const form=$('compose')
  verifyEvents()
  function identity(fresh){
    s=fresh
    $('bookActor').innerHTML=devIdentity(s)
    $('jActivity').innerHTML=historyBox(s)
    bindIdentity(s,identity)
    historyEvents(s)
  }
  identity(s)
  function validate(){
    const name=$('jTitle').value.trim()
    const ok=validTitle(name)
    $('jReview').disabled=!ok||!payload
    if(payload)$('jMessage').textContent=ok?'':t('jNameErr')
  }
  function refresh(wait=0){
    const me=++job
    clearTimeout(timer)
    payload=null
    $('jReview').disabled=true
    $('jDetails').replaceChildren()
    $('jMessage').textContent=''
    if(mode!=='file'&&!$('jText').value.trim()||mode==='file'&&!$('jSource').files.length)return
    timer=setTimeout(()=>prepare(me),wait)
  }
  async function prepare(me){
    const active=()=>job===me&&form.isConnected
    if(!active())return
    const progress=$('jMessage')
    progress.textContent=t('loading')
    let row,kind=mode,note=''
    try{
      if(mode==='file'){
        const f=$('jSource').files[0]
        kind=choice
        row=await fileBytes(f,kind,s.limit,progress,active)
        if(!row||!active())return
        note=kind==='copy'?t('jNewPhoto'):kind==='digest'?t('jHashOnly'):t('jOriginal')
      }else{
        let text=$('jText').value
        if(mode==='link'){
          const result=canonical(text)
          kind=result.kind
          text=result.text
          if(!$('jTitle').value.trim())$('jTitle').value=kind==='youtube'?'YouTube · '+text.slice(-11):new URL(text).hostname
        }
        row={data:encode(text),mime:'text/plain'}
        if(/[\u0000\p{Cf}]/u.test(text))throw Error('format')
      }
      if(!row.data.length||row.data.length>s.limit)throw Error('size')
      checkSecret($('jTitle').value.trim(),row.data)
      const digest=await sha(row.data)
      if(!active())return
      row.content=pack(row.data)
      const shown=preview(row)
      const summary=line('jType',kindName(kind))+(note?msg(note):'')+shown
      $('jDetails').innerHTML=summary+line('jBytes',number(row.data.length)+' B'+(row.info?' · '+row.info:''))+
        cost(s,'save',row.data.length)
      payload={body:{kind,digest,mime:row.mime,content:row.content},summary}
      validate()
    }catch(e){if(active())progress.textContent=e instanceof TypeError?t('jFormat'):problem(e)}
  }
  function fileOptions(){
    const f=$('jSource').files[0],box=$('jModes')
    if(!f){box.hidden=true;refresh();return}
    const options=[...(f.size<=s.limit?['file']:[]),...(photos.includes(f.type)&&f.size<=36*1024*1024?['copy']:[]),'digest']
    choice=options[0]
    box.hidden=false
    box.innerHTML=options.map((k,i)=>'<label><input name="store" value="'+k+'" type="radio" '+(i?'':'checked')+'>'+kindName(k)+'</label>').join('')
    $('fileInfo').textContent=number(f.size)+' B · '+t('jAllowed')
    function name(){
      $('jTitle').value=choice==='digest'?t('j_digest'):safeTitle(choice==='copy'?f.name.replace(/\.[^.]+$/,''):f.name)
      refresh()
    }
    box.onchange=e=>{choice=e.target.value;name()}
    name()
  }
  const saved={}
  function setup(k){
    mode=k
    for(const b of form.querySelectorAll('[data-format]'))b.setAttribute('aria-pressed',String(mode===b.dataset.format))
    $('sourceBook').innerHTML=input(k)
    $('jTitle').value=saved[k]?.title||''
    if(k==='file'){
      on('jSource',fileOptions,'change')
    }else{
      $('jText').value=saved[k]?.text||''
      on('jText',()=>refresh(240),'input')
    }
    refresh()
  }
  if(draft)saved[mode]={title:safeTitle(draft.title||''),text:draft.text||''}
  for(const b of form.querySelectorAll('[data-format]'))b.onclick=()=>{
    if(mode===b.dataset.format)return
    if(mode!=='file')saved[mode]={title:$('jTitle').value,text:$('jText').value}
    setup(b.dataset.format)
  }
  setup(mode)
  on('jTitle',validate,'input')
  on('jReview',()=>{
    const name=$('jTitle').value.trim()
    if(!payload||!validTitle(name))return
    if(isRecoveryKey(name,[])){$('jMessage').textContent=t('jSecret');return}
    review(s,'save',{...payload.body,title:name},'<h3 dir="auto">'+esc(name)+'</h3>'+payload.summary,openProof)
  })
}
