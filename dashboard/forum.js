import {$,ui,t,esc,icon,on,cut,btn,msg,copy,number,invoke,featureCSS,nav,sheet,saveBlob,line,strings} from './widgets.js'
import {encode,decode,unpack,sha,journal,readState,selectActor,devIdentity,bindIdentity,review,failPage,when,shareURL,badge,resultID} from './journal.js'
import {address} from './chain-data.js'
import * as lists from './forum-list.js'

const {sections}=lists
const pictures=['forum','info','cube','dex','check']
const topic=id=>'forum/topic/'+id
const permalink=(id,entry)=>topic(id)+'/post/'+entry
const replyLabel=n=>t('fReplyTo').replace('{n}',String(n))
const postLink=n=>t('fLinked').replace('{n}',String(n))
const unsafeChars=s=>/[\p{C}\p{Z}]/u.test(s.replaceAll(' ',''))
const board=k=>'forum/'+k
const label=k=>t('f_'+k)
let watch=null,success=null
const muted=new Set()
try{
  const saved=JSON.parse(localStorage.getItem('leaf.muted')||'[]')
  if(Array.isArray(saved))for(const who of saved)if(address(who))muted.add(who)
}catch{}
function filterAuthor(who){
  if(!address(who))return
  muted.has(who)?muted.delete(who):muted.add(who)
  try{localStorage.setItem('leaf.muted',JSON.stringify([...muted]))}catch{}
}
function route(){
  const [,name,a,b,c,overflow]=location.hash.split('/')
  if(overflow!==undefined)throw Error('missing')
  if(c!==undefined){
    if(name==='topic'&&b==='at'&&/^[1-9][0-9]{0,11}$/.test(a)&&/^[1-9][0-9]{0,7}$/.test(c)){
      const page=Math.floor((Number(c)-1)/8)
      return {path:'thread/'+a+'/'+page,id:Number(a),page,ordinal:Number(c)}
    }
    if(name==='topic'&&b==='post'&&[a,c].every(x=>/^[1-9][0-9]{0,11}$/.test(x))&&Number(c)>=Number(a)){
      return {path:'thread/'+a+'/0',id:Number(a),page:0,target:Number(c)}
    }
    throw Error('missing')
  }
  if(name==='recent'&&a===undefined)return {path:'boards',mode:'recent'}
  if(name==='following'&&b===undefined&&(a===undefined||/^[0-9]{1,7}$/.test(a)))
    return {path:'boards',mode:'following',page:Number(a||0)}
  if(!name&&a===undefined)return {path:'boards'}
  if(name==='topic'&&/^[1-9][0-9]{0,11}$/.test(a)&&(b==null||b==='latest'||/^[0-9]{1,7}$/.test(b))){
    const last=b==='latest',page=last?0:Number(b||0)
    return {path:'thread/'+a+'/'+page,id:Number(a),page,last}
  }
  if(sections.includes(name)&&b===undefined&&(a==null||/^[0-9]{1,12}$/.test(a)))return {path:'topics/'+name+'/'+(a||'0'),section:name,cursor:Number(a||0)}
  throw Error('missing')
}
function initial(who){
  return '<span class="forum-avatar" aria-hidden="true">'+esc(who.slice(2,4).toUpperCase())+'</span>'
}
function author(who,s){
  return '<span class="forum-name" title="'+esc(who)+'">'+esc(cut(who,7,5))+(s.users.includes(who)?' · '+t('fYou'):'')+'</span>'
}
const hiddenTitle=entry=>muted.has(entry.starter||entry.owner)
function topicName(entry){
  return hiddenTitle(entry)?t('fHidden'):esc(entry.title)
}
function latest(r,s){
  if(!r)return '<span class="lastPost noPosts">'+t('fQuiet')+'</span>'
  return '<a class="lastPost" href="#'+topic(r.topic)+'/latest">'+when(r.time)+author(r.owner,s)+'</a>'
}
function boards(data,s){
  return '<div class="forum-table boardRows"><div class="forum-row forum-th"><span>'+t('fBoard')+'</span><span>'+t('fTopics')+'</span><span>'+t('fPosts')+'</span><span>'+t('fLatest')+'</span></div>'+
    data.boards.map(r=>'<div class="forum-row"><a class="board" href="#'+board(r.board)+'"><span class="board-icon">'+icon(pictures[sections.indexOf(r.board)],23)+'</span><span><b>'+label(r.board)+'</b><small>'+t('fDesc_'+r.board)+'</small></span></a>'+
      '<span class="forum-stat">'+number(r.topics)+'<small> '+t('fTopics')+'</small></span><span class="forum-stat">'+number(r.posts)+'<small> '+t('fPosts')+'</small></span>'+
      (!r.latest?latest(null,s):'<a class="lastPost" href="#'+topic(r.latest.topic)+'/latest"><b dir="auto">'+topicName(r.latest)+'</b>'+when(r.latest.time)+'</a>')+
      '</div>').join('')+'</div>'
}
function pageLink(path,k){return '<a class="secondary" href="#'+path+'">'+t(k)+'</a>'}
function subjects(data,state,r){
  const canPage=r.mode==='following'&&r.page
  const noTopics=!data.topics.length
  if(noTopics&&!canPage&&!data.partial){
    const title=r.mode==='following'?'fNoFollows':'fFirst'
    const hint=r.mode==='following'?'fFollowInstructions':r.mode?'fRecentHint':'fDesc_'+r.section
    return '<div class="topic-empty">'+icon(r.mode==='following'?'bookmark':'forum',34)+
      '<h3>'+t(title)+'</h3>'+msg(hint)+'</div>'
  }
  const rows=data.topics.map(row=>{
    if(row.missing)return lists.missingItem(row.missing)
    const {first,latest:item,count,seen}=row
    const next=seen&&count>seen?'<a class="jumpNew" href="#'+topic(first.id)+'/at/'+(seen+1)+'">'+
      t('fFreshCount').replace('{n}',number(count-seen))+icon('right',14)+'</a>':''
    return '<div class="forum-row" data-topic><a class="board" href="#'+topic(first.id)+'">'+initial(first.owner)+
     '<span><b dir="auto">'+topicName(first)+'</b><small>'+(r.mode?label(first.board)+' · ':'')+
     author(first.owner,state)+' · '+when(first.time)+'</small></span></a>'+
     '<span class="forum-stat">'+number(count-1)+'<small> '+t('fReplies')+'</small></span>'+
     '<div class="activityEnd">'+latest(item,state)+next+'</div></div>'
  }).join('')
  const links=r.mode==='following'?lists.pageLinks(r,data):
    (r.cursor?pageLink(board(r.section),'fRecent'):'')+(data.next?pageLink(board(r.section)+'/'+data.next,'nOlder'):'')
  return '<div class="forum-table topicRows"><div class="forum-row forum-th"><span>'+t('fSubject')+'</span><span>'+t('fReplies')+'</span><span>'+t('fLatest')+'</span></div>'+
    rows+'</div><p id="filterNone" hidden>'+t('fNoMatch')+'</p><div class="pager">'+links+'</div>'
}
// Topic order is immutable. Store only a plain-text post number, never
// duplicate another author's content. Only earlier posts in this topic link.
function message(text,r,position){
  const ref=/^>>([1-9][0-9]{0,7})\n(?=\S)/u.exec(text)
  if(!ref||Number(ref[1])>=position)return esc(text)
  return '<a class="postRef" href="#'+topic(r.id)+'/at/'+ref[1]+'" aria-label="'+postLink(ref[1])+'">'+
    '&gt;&gt;'+ref[1]+'</a>'+esc(text.slice(ref[0].length-1))
}
async function thread(data,state,r){
  if(!data.rows?.length)throw Error('missing')
  const posts=await Promise.all(data.rows.map(async({entry:e,content},i)=>{
    const bytes=unpack(content)
    if(e.kind!=='post'||e.topic!==r.id||!Number.isSafeInteger(e.id)||e.id<r.id||e.id>=1e12||
      !address(e.owner)||e.size!==bytes.length||e.size>4096||await sha(bytes)!==e.digest)throw Error('mismatch')
    const hidden=muted.has(e.owner),position=r.page*8+i+1
    return '<article class="post'+(e.id===r.target?' found-post':'')+'" id="post-'+e.id+'"><div class="author">'+initial(e.owner)+author(e.owner,state)+
      '<button data-hide="'+esc(e.owner)+'" class="text-button">'+t(hidden?'fShow':'fHide')+'</button></div>'+
      '<div class="postContent"><div class="postStamp"><a href="#'+permalink(r.id,e.id)+'" title="'+t('fPermalink')+'">#'+number(position)+icon('link',13)+'</a>'+when(e.time)+'</div>'+
      '<p dir="auto">'+(hidden?t('fHidden'):message(decode(bytes),r,position))+'</p>'+
      '<div class="post-end"><a id="proofPost-'+e.id+'" href="#record/'+e.id+'">'+icon('check',15)+t('fProof')+' · #'+number(e.height)+'</a>'+
      '<code>SHA-256 '+esc(cut(e.digest,8))+'</code>'+
      (hidden?'':'<button type="button" id="copyPost-'+e.id+'" class="text-button" aria-live="polite">'+icon('link',15)+t('fCopyTopic')+' #'+number(position)+'</button>'+
        '<span data-thanks="'+e.id+'"></span><button data-reply-to="'+position+'" class="text-button">'+icon('forum',15)+replyLabel(position)+'</button>')+
      '</div></div></article>'
  }))
  const pages=Math.ceil(data.count/8)
  const path=topic(r.id)+'/'
  return posts.join('')+'<div class="pager">'+(r.page?pageLink(path+(r.page-1),'fPrevious'):'')+
    (pages>1?'<span>'+number(r.page+1)+' / '+number(pages)+'</span>':'')+(data.more?pageLink(path+(r.page+1),'fNext'):'')+
    '<span role="status" id="readDone"></span><button class="text-button" hidden id="readToHere">'+icon('check')+t('fReadMark')+'</button>'+
    btn('keepPage','fKeep','save','text-button')+
    (!data.more?btn('replyEnd','fReply','forum','secondary'):'')+'</div>'
}
// Export exactly the visible page from the bytes already checked in thread().
// Hidden bodies are omitted entirely. There are no scripts or online dependencies.
async function keepPage(data,r){
  const version=ui.version,head=esc($('forumTitle').textContent)
  const posts=data.rows.map(({entry:e,content},i)=>{
    if(muted.has(e.owner))return ''
    return '<article><h2>#'+(r.page*8+i+1)+' · <bdi>'+esc(e.owner)+'</bdi></h2>'+
      '<small>'+new Date(e.time*1000).toISOString()+' · '+t('jBlock')+' '+e.height+' · '+t('record')+' #'+e.id+'</small>'+
      '<p dir="auto">'+esc(decode(unpack(content)))+'</p><code>SHA-256 '+esc(e.digest)+'</code></article>'
  }).filter(Boolean)
  if(!posts.length){sheet(t('fKeep'),msg('fHidden'));return}
  const name='Portleaf-topic-'+r.id+'-p'+(r.page+1)+'.html'
  const context=label(r.section)+' · #'+r.id+' · '+(r.page+1)+' / '+Math.ceil(data.count/8)
  const policy="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  const html='<!doctype html><html lang="'+ui.lang+'"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">'+
    '<title>Portleaf · '+head+'</title><style>body{max-width:46rem;margin:auto;padding:4vw;color:#122a46;font:16px/1.6 Ubuntu,system-ui,sans-serif;overflow-wrap:anywhere}'+
    'header,article{padding:1rem 0;border-bottom:1px solid #bdcfe3}b{color:#0a59be}h1{line-height:1.25;margin:.5em 0}h2{margin:0;font-size:1rem}'+
    'article p{white-space:pre-wrap}code,small{font-size:13px;color:#405571}footer{margin:1rem 0}</style>'+
    '<header><b>Portleaf · Gno dev</b><div>'+context+'</div><h1 dir="auto">'+head+'</h1><small>'+t('fCopyHint')+'</small></header>'+
    '<main>'+posts.join('')+'</main><footer><code>gno.land/r/demo/portleaf/journal · gno.land/r/demo/portleaf/forum</code></footer></html>'
  const bytes=encode(html),digest=await sha(bytes)
  if(version!==ui.version||$('sheet').open)return
  sheet(t('fKeep'),msg('fCopyHint')+line('fPosts',number(posts.length))+line('jBytes',number(bytes.length)+' B')+
    '<p>'+t('fChecksum')+'</p><code class="proofPath" id="pageFingerprint">'+digest+'</code>'+
    btn('copyPageSHA','copy','copy','secondary wide')+btn('downloadPage','download','save','main wide'))
  copy('copyPageSHA',digest)
  on('downloadPage',()=>saveBlob(name,bytes,'text/html;charset=utf-8'))
}
function composer(s,r,old,position=0){
  const reply=!!r.id,prefix=position?'>>'+position+'\n':''
  sheet(position?replyLabel(position):t(reply?'fReply':'fNew'),'<form id="forumForm"><label class="input-label" for="boardName">'+t('fBoard')+'</label>'+
    '<select id="boardName" class="entry" '+(r.section?'disabled':'')+'>'+sections.map(k=>'<option value="'+k+'" '+(k===r.section?'selected':'')+'>'+label(k)+'</option>').join('')+'</select>'+
    (reply?'<p class="replyName" dir="auto">'+topicName(r.first)+'</p>':'<label class="input-label" for="fTitle">'+t('fSubject')+'</label><input id="fTitle" class="entry" dir="auto" required maxlength="128" autocomplete="off">'+
    '<small id="titleSize"></small>')+
    (position?'<p class="hint" id="replyRef"><code>&gt;&gt;'+position+'</code> '+t('fRefNote')+'</p>':'')+
    '<label class="input-label" for="fText">'+t('fBody')+'</label><textarea required id="fText" class="entry" rows="5" dir="auto" maxlength="4096"></textarea>'+
    '<small id="bodySize"></small><div id="draftCost" class="costStatus" role="status" aria-atomic="true">'+t('fDraftCost')+'</div><div id="authorSelect">'+devIdentity(s)+'</div>'+msg('fWarning')+
    '<div id="draftErr" role="alert"></div>'+btn('previewPost','fPreview','eye','main wide')+'</form>')
  const out=$('draftCost')
  const pricing=import('./post-cost.js').then(m=>out.isConnected?m.costs(out,journal):null)
    .catch(()=>{if(out.isConnected)out.textContent=t('fNoEstimate');return null})
  function select(fresh){
    s=fresh
    $('authorSelect').innerHTML=devIdentity(s)
    bindIdentity(s,select)
  }
  select(s)
  function counts(){
    const name=reply?'':$('fTitle').value.trim(),text=$('fText').value.trim()
    const n=encode(name).length,k=encode(prefix+text).length
    if(!reply)$('titleSize').textContent=number(n)+' / 128 B'
    $('bodySize').textContent=number(k)+' / '+number(4096)+' B'
    const invalid=unsafeChars(name)||unsafeChars(text.replace(/[\t\n]/g,''))
    $('draftErr').textContent=n>128?t('jNameErr'):k>4096?t('fBodyErr'):invalid?t('fCharacters'):''
    const blocked=invalid||n>128||k>4096||!text||(!reply&&!n)
    $('previewPost').disabled=blocked
    const board=$('boardName').value
    pricing.then(p=>p?.change(board,r.id||0,n,blocked?0:k))
  }
  counts()
  on('forumForm',counts,'input')
  on('forumForm',async e=>{
    e.preventDefault()
    if($('previewPost').disabled)return
    const form=e.currentTarget,title=reply?'':$('fTitle').value.trim(),draft=$('fText').value.trim(),text=prefix+draft,section=$('boardName').value
    const {isRecoveryKey}=await import('/lock.js')
    if(!form.isConnected)return
    if(isRecoveryKey(title,encode(text))||/-----BEGIN [^-\n]*PRIVATE KEY-----/.test(title+'\n'+text)){$('draftErr').textContent=t('jSecret');return}
    const author=s,prices=await pricing
    if(!form.isConnected||!prices)return
    const [digest,estimate]=await Promise.all([sha(encode(text)),prices.load()])
    if(!estimate||author!==s)return
    if(!form.isConnected||draft!==$('fText').value.trim()||(!reply&&title!==$('fTitle').value.trim())||
      section!==$('boardName').value||$('switchBook')?.disabled)return
    const data={board:section,topic:r.id||0,title,text,digest,estimate}
    const shown='<b>'+label(section)+'</b><h3 class="draft-title" dir="auto">'+(reply?topicName(r.first):esc(title))+'</h3><pre dir="auto" class="entryText">'+esc(text)+'</pre>'
    review(s,'post',data,shown,proof=>{
      success=proof
      invoke(topic(proof.entry.topic)+(reply?'/latest':''))
    },()=>composer(s,r,{board:section,title,text:draft},position),prices.review)
  },'submit')
  if(old){
    if(!reply)$('fTitle').value=old.title
    $('fText').value=old.text
    $('boardName').value=old.board
    counts()
  }
  $(reply?'fText':'fTitle').focus()
}
// Optional enrichment. Reading a thread never creates a wallet or depends on the pool.
async function thanksButtons(s,data){
  if(ui.legacyPool)return
  const slots=[...$('forumContent').querySelectorAll('[data-thanks]')]
  if(!slots.length)return
  const ids=slots.map(el=>Number(el.dataset.thanks))
  let response
  try{
    response=await journal('rewards/posts/'+s.actor+'/'+ids.join(','))
    if(response.address!==s.address||response.thanks!==1000)throw Error('mismatch')
  }catch(e){
    if(!slots[0].isConnected||['missing','rewards_off','rewards_upgrade'].includes(e.message))return
    response=null
  }
  // Late Thanks controls can wrap earlier posts on a narrow screen. Keep
  // the focused proof link steady only if the reader still has it in view.
  const focus=document.activeElement
  const top=focus?.matches('.post-end a')?focus.getBoundingClientRect().top:-1
  if(!response){
    slots[0].innerHTML='<button class="text-button" id="rwRetryTips">'+icon('refresh',15)+t('fThanks')+' · '+t('retry')+'</button>'
    $('rwRetryTips').onclick=()=>{
      slots[0].replaceChildren()
      if(slots[0].isConnected)thanksButtons(s,data)
    }
  }else for(const slot of slots){
    const id=Number(slot.dataset.thanks),item=response.posts[id]
    const entry=data.rows.find(row=>row.entry.id===id)?.entry
    if(!slot.isConnected||!item||!entry||!Number.isSafeInteger(item.count)||item.count<0)continue
    const self=s.address===entry.owner
    const count=' · '+number(item.count)
    if(self||item.mine){
      slot.innerHTML='<span class="rwGiven">'+icon('leaf',15)+t(item.mine?'fThanked':'fTips')+count+'</span>'
      continue
    }
    slot.innerHTML='<button class="text-button" data-tip="'+id+'">'+icon('leaf',15)+t('fThanks')+count+'</button>'
    const b=slot.querySelector('button')
    b.onclick=async()=>{
      if(ui.busy||$('sheet').open)return
      b.disabled=true
      try{
        const [module]=await Promise.all([import('./rewards-actions.js'),strings('leaf'),strings('rewards')])
        if(b.isConnected&&!$('sheet').open)await module.tipDialog(s,entry,item)
      }catch{if(b.isConnected&&!$('sheet').open)sheet(t('fThanks'),msg('unavailable'))}
      finally{b.disabled=false}
    }
  }
  if(top>=0&&top<innerHeight&&focus===document.activeElement){
    const shift=focus.getBoundingClientRect().top-top
    if(shift)window.scrollBy({top:shift,behavior:'instant'})
  }
}
function bindRows(s,r,data){
  const boardRows=$('forumContent')
  lists.bindFilters(data,r,hiddenTitle)
  if(r.id){
    lists.bindThread(r)
    for(const {entry} of data.rows){
      lists.bindProof($('proofPost-'+entry.id),r,entry)
      if(!muted.has(entry.owner))copy('copyPost-'+entry.id,shareURL(permalink(r.id,entry.id)))
    }
    thanksButtons(s,data)
  }
  if(r.mode==='following')lists.bindList(data,r)
  on('replyEnd',()=>composer(s,r))
  for(const el of boardRows.querySelectorAll('[data-reply-to]')){
    el.onclick=()=>composer(s,r,null,Number(el.dataset.replyTo))
  }
  on('keepPage',()=>keepPage(data,r).catch(()=>{if(boardRows.isConnected)sheet(t('fKeep'),msg('unavailable'))}))
  for(const el of boardRows.querySelectorAll('[data-hide]'))el.onclick=async()=>{
    filterAuthor(el.dataset.hide)
    if(!el.isConnected)return
    const fragment=await thread(data,s,r)
    if(!el.isConnected)return
    const focused=document.activeElement===el?el.closest('.post').id:null
    boardRows.innerHTML=fragment
    $('forumTitle').textContent=muted.has(r.first.owner)?t('fHidden'):r.first.title
    bindRows(s,r,data)
    if(focused)$(focused)?.querySelector('[data-hide]')?.focus({preventScroll:true})
  }
}
async function paint(s,r,data,version){
  if(r.id){
    r.section=r.first.board
    r.count=data.count
    r.end=r.page*8+data.rows.length
    r.tag=await lists.threadTag(r.first)
  }
  const name=r.id?topicName(r.first):r.section?label(r.section):t(r.mode==='recent'?'fRecent':r.mode?'fFollowing':'fIndex')
  const html=r.id?await thread(data,s,r):r.section||r.mode?subjects(data,s,r):boards(data,s)
  if(version!==ui.version)return
  const banner=success&&success.entry.topic===r.id?badge(success)+'<a class="go" href="#'+resultID(success)+'">'+t('fProof')+icon('more')+'</a>':''
  const reader='/r/demo/portleaf/journal:'+ui.lang+'/'+r.path
  const intro='<div class="forum-heading"><div><div class="breadcrumbs">'+(r.section?'<a href="#forum">'+t('forum')+'</a>'+icon('more',13):'')+
    (r.id?'<a href="#'+board(r.section)+'">'+label(r.section)+'</a>'+icon('more',13):'')+
    '<span id="forumLive">Gno dev · #'+number(s.height)+'</span></div><h2 id="forumTitle" dir="auto">'+name+'</h2></div>'+
    '<div class="forum-buttons">'+(r.mode?'':'<a class="text-button" title="'+t('fReaderNote')+'" href="'+reader+'">'+t('fReader')+icon('arrow',14)+'</a>')+(r.id?btn('copyTopic','fCopyTopic','link','secondary'):'')+
    btn('newTopic',r.id?'fReply':'fNew','forum')+'</div></div>'
  $('page').innerHTML='<div class="forumLayout">'+intro+(banner?'<div class="forumNotify">'+banner+'</div>':'')+
    '<div class="forumNotice">'+icon('info')+'<p>'+t('fWarning')+' '+t('fHideInfo')+'</p>'+nav('about/safety','jRules')+'</div>'+
    (r.id?lists.controls():r.section?'':lists.menu(r.mode))+
    (r.mode&&data.topics.length?'<p class="listHint">'+t(r.mode==='recent'?'fRecentHint':'fFollowHint')+'</p>':'')+
    '<div id="followError" role="alert"></div>'+
    (data.partial?'<div class="lostTopic">'+t('fPartial')+btn('retryTopics','retry','refresh','text-button')+'</div>':'')+
    (data.topics?.some(row=>row.first)?lists.filters(r):'')+
    '<div id="forumRefresh" hidden>'+btn('loadPosts','fUpdate','refresh','secondary')+'</div>'+
    '<section id="forumContent" aria-labelledby="forumTitle">'+html+'</section>'+
    '<div class="forumFoot">'+(s.active?'<span>'+t('fYou')+' · '+author(s.address,s)+'</span>':'')+
    nav('leaf','fEarn')+(r.id&&s.active?btn('rwForumSwitch','jSwitch','flip','text-button'):'')+nav('record','jHistory')+'<span>'+t(s.persistent?'jRetain':'jReset')+'</span></div></div>'
  success=null
  on('rwForumSwitch',()=>{selectActor(1-s.actor);invoke(location.hash.slice(1))})
  if(r.id)copy('copyTopic',shareURL(r.target?permalink(r.id,r.target):topic(r.id)+(r.page?'/'+r.page:'')))
  on('newTopic',()=>composer(s,r))
  on('retryTopics',()=>invoke('forum/recent'))
  on('loadPosts',()=>invoke(r.id?topic(r.id)+'/latest':location.hash.slice(1)))
  bindRows(s,r,data)
  if(r.last||r.ordinal){
    const url=new URL(location.href)
    url.hash=r.ordinal?permalink(r.id,r.target):topic(r.id)+'/'+r.page
    history.replaceState(null,'',url)
  }
  if(r.id)lists.resumeProof(r,data)
  if(r.last||r.target){
    const post=$('post-'+(r.target||data.rows.at(-1).entry.id))
    // Do not scroll an already focused control out of view on a slow read.
    if(post&&document.activeElement===document.body&&!$('sheet').open){
      post.tabIndex=-1
      post.focus({preventScroll:true})
      const rect=post.getBoundingClientRect()
      if(rect.bottom>innerHeight||rect.top<0)post.scrollIntoView({block:rect.height>innerHeight?'start':'center'})
    }
  }
  watch={version,r,s,stamp:signature(data,r),tickAt:Date.now(),polling:false}
}
// The immutable sequence in each topic is sorted by ledger entry ID. A
// permalink can jump to a particular reply without loading the whole topic.
async function resolveThread(r,initial,version){
  r.first=r.page?(await journal('entry/'+r.id)).entry:initial.rows[0].entry
  if(r.first.id!==r.id||r.first.topic!==r.id||r.first.kind!=='post'||!address(r.first.owner))throw Error('mismatch')
  const read=async page=>{
    if(version!==ui.version)throw Error('missing')
    r.page=page
    r.path='thread/'+r.id+'/'+page
    return journal(r.path)
  }
  const end=Math.floor((initial.count-1)/8)
  if(r.ordinal){
    if(initial.page!==r.page||r.ordinal>initial.count)throw Error('missing')
    r.target=initial.rows[(r.ordinal-1)%8]?.entry.id
    if(!Number.isSafeInteger(r.target))throw Error('missing')
    return initial
  }
  if(r.last&&end>0)return read(end)
  if(!r.target)return initial
  let lo=1,hi=end,page=initial
  while(true){
    if(page.rows.some(row=>row.entry.id===r.target))return page
    if(r.target<page.rows[0].entry.id)hi=r.page-1
    else lo=r.page+1
    if(hi<lo)throw Error('missing')
    page=await read(Math.floor((hi+lo)/2))
  }
}
export async function mount(){
  const version=ui.version
  featureCSS('journal')
  watch=null
  try{
    const r=route()
    const [s,initial]=await Promise.all([readState(),journal(r.path)])
    if(version!==ui.version)return
    const data=r.id?await resolveThread(r,initial,version):initial
    if(r.mode)await lists.loadList(data,r)
    else if(data.boards&&muted.size){
      // The latest reply can have a different author from the title.
      await Promise.all(data.boards.map(async({latest})=>{
        if(latest&&latest.id!==latest.topic)latest.starter=(await journal('entry/'+latest.topic)).entry.owner
      }))
    }
    if(version===ui.version)await paint(s,r,data,version)
  }catch(e){if(version===ui.version)failPage(e,'forum')}
}
function signature(data,r){
  return r.id?data.count:r.section?data.topics[0]?.latest.id:data.boards.map(b=>b.posts).join(',')
}
lists.onChange(()=>{
  if(watch?.version!==ui.version)return
  if(watch.r.id)lists.bindThread(watch.r)
  if(watch.r.mode==='following'){
    $('forumRefresh').hidden=false
    $('loadPosts').textContent=t('refresh')
  }
})
// Announce new activity without interrupting reading, selection or a reply.
window.addEventListener('forum-tick',async()=>{
  // A slow request can span several ticks. A previous page's read must
  // neither block a new page nor overwrite a more recent head.
  const current=watch
  if(!current||current.polling||current.version!==ui.version||Date.now()-current.tickAt<9000||$('sheet').open||document.hidden)return
  const {version,r,s,stamp}=current
  current.tickAt=Date.now()
  current.polling=true
  try{
    const head=await journal('head')
    if(current!==watch||version!==ui.version||$('sheet').open)return
    $('forumLive').textContent='Gno dev · #'+number(head.height)
    if(head.last!==s.last){
      const data=await journal(r.path)
      if(current!==watch||version!==ui.version)return
      if(signature(data,r)!==stamp)$('forumRefresh').hidden=false
      s.last=head.last
    }
  }catch{
    if(current===watch&&version===ui.version)$('forumLive').textContent='Gno dev · '+t('delayed')
  }finally{current.polling=false}
})
