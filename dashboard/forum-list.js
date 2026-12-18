// Personal reading positions never enter a wallet, post or journal write.
// A saved topic contains no title, post text, address or signed transaction.
import {$,t,icon,number,invoke,ui,cut,on} from './widgets.js'
import {encode,sha,journal} from './journal.js'
import {address} from './chain-data.js'

export const sections=['general','help','builders','markets','governance']
const key='leaf.following.v1'
const pageSize=8
const link=page=>'forum/following'+(page?'/'+page:'')
const id=n=>Number.isSafeInteger(n)&&n>0&&n<1e12
// A fresh development chain may reuse an entry number. Never follow a
// different conversation just because its number is the same.
export const threadTag=e=>sha(encode(JSON.stringify([e.id,e.owner,e.board,e.title,e.digest,e.time,e.height])))

function saved(){
  try{
    const list=JSON.parse(localStorage.getItem(key)||'[]')
    if(!Array.isArray(list))return []
    const known=new Set()
    return list.filter(v=>{
      if(!v||!id(v.id)||known.has(v.id)||!sections.includes(v.board)||!id(v.seen)||
        typeof v.tag!=='string'||!/^[0-9a-f]{64}$/.test(v.tag))return false
      known.add(v.id)
      return true
    }).map(({id,board,tag,seen})=>({id,board,tag,seen}))
  }catch{return []}
}
function store(list){
  try{
    if(list.length)localStorage.setItem(key,JSON.stringify(list))
    else localStorage.removeItem(key)
    return true
  }catch{
    if($('followError'))$('followError').textContent=t('fLocalError')
    return false
  }
}
export function menu(mode){
  return '<div class="forumMenu" role="group" aria-label="'+t('forum')+'">'+
    [['','fBoards'],['recent','fRecent'],['following','fFollowing']].map(([name,label])=>
      '<a href="#forum'+(name?'/'+name:'')+'"'+((mode||'')===name?' aria-current="page"':'')+'>'+
      (name==='following'?icon('bookmark',16):'')+t(label)+'</a>').join('')+'</div>'
}
const filterText={
  en:{label:'Title or author address (first or latest post)',count:'Showing {n} of {total} on this page',unanswered:'Without replies',fresh:'New replies only',reset:'Reset'},
  ko:{label:'제목 또는 첫 글·최근 글의 작성자 주소',count:'이 페이지에서 {total}개 중 {n}개 표시',unanswered:'답글이 없는 주제만',fresh:'새 답글이 있는 주제만',reset:'초기화'},
  fr:{label:'Titre ou adresse de l’auteur du premier ou du dernier message',count:'Sur cette page · {n} sur {total}',unanswered:'Sans réponse',fresh:'Avec de nouvelles réponses',reset:'Réinitialiser'},
  de:{label:'Titel oder Adresse des ersten oder letzten Verfassers',count:'Auf dieser Seite · {n} von {total}',unanswered:'Ohne Antworten',fresh:'Nur mit neuen Antworten',reset:'Zurücksetzen'},
  es:{label:'Título o dirección del autor del primer o último mensaje',count:'En esta página · {n} de {total}',unanswered:'Sin respuestas',fresh:'Solo con respuestas nuevas',reset:'Restablecer'}
}
export function filters(r){
  const words=filterText[ui.lang]
  return '<div class="topicSearch"><div class="filterMeta"><label for="subjectFilter">'+words.label+'</label>'+
    '<span id="filterStatus" role="status" aria-atomic="true"></span></div>'+
    '<div class="filterBox">'+icon('search')+'<input type="search" id="subjectFilter" title="'+t('fFilter')+'" aria-controls="forumContent" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="128" dir="auto"></div>'+
    '<label class="filterFlag"><input type="checkbox" id="filterReply" aria-controls="forumContent">'+
    (r.mode==='following'?words.fresh:words.unanswered)+'</label>'+
    '<button type="button" class="text-button" id="filterReset">'+words.reset+'</button></div>'
}
// One list and one proof detour, in memory only. Page zero may be omitted.
let search,proof
const listKey=()=>location.hash.replace(/\/(\d{1,12})$/,(_,n)=>Number(n)?'/'+Number(n):'')
function navigate(){
  if(!proof&&!search)return
  if(proof&&location.hash==='#record/'+proof.id){
    proof.away=true
    if(search)search.value='' // Only the checkbox and list page cross into Records.
    return
  }
  if(location.hash.startsWith('#forum/topic/')){
    if(proof&&Number(location.hash.split('/')[2])!==proof.topic)proof=null
    return
  }
  proof=null
  if(search&&search.key!==listKey())search=null
}
window.addEventListener('popstate',navigate)
window.addEventListener('hashchange',navigate)

// A normal click or Enter keeps its native link and browser history behavior.
const sameTab=e=>!e.defaultPrevented&&!e.button&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey
document.addEventListener('click',e=>{
  // Open discussion starts at the post. Back resumes at its proof link.
  if(proof?.away&&sameTab(e)&&e.target.closest?.('#bookReceipt a[href^="#forum/topic/"]'))proof.away=false
})
export function bindProof(anchor,r,entry){
  anchor.onclick=e=>{
    if(!sameTab(e))return
    proof={topic:r.id,page:r.page,target:r.target,tag:r.tag,id:entry.id,digest:entry.digest,
      height:entry.height,top:anchor.getBoundingClientRect().top}
  }
}
export function resumeProof(r,data){
  if(!proof?.away)return
  proof.away=false
  // An explicit permalink to a different reply has its own focus target.
  if(r.id!==proof.topic||r.page!==proof.page||r.target!==proof.target)return
  const entry=data.rows.find(row=>row.entry.id===proof.id)?.entry
  if(!entry||r.tag!==proof.tag||entry.digest!==proof.digest||entry.height!==proof.height){
    proof=null
    search=null
    return
  }
  const anchor=$('proofPost-'+proof.id)
  if(!anchor||document.activeElement!==document.body||document.querySelector('dialog[open]'))return
  anchor.focus({preventScroll:true})
  const rect=anchor.getBoundingClientRect()
  const top=Math.max(8,Math.min(proof.top,innerHeight-rect.height-8))
  window.scrollBy({top:rect.top-top,behavior:'instant'})
}
// Fold Latin accents for lookup only. Recompose Hangul before matching.
const fold=s=>String(s??'').normalize('NFKD').toLowerCase().replace(/(\p{Script=Latin})\p{M}+/gu,'$1')
  .normalize('NFC').replace(/ß/g,'ss').replace(/œ/g,'oe')
export function bindFilters(data,r,hiddenTitle){
  const input=$('subjectFilter'),flag=$('filterReply'),status=$('filterStatus')
  if(!input)return
  const key=listKey(),following=r.mode==='following'?r.page:0
  // Unavailable follows have their own removal controls, outside this list.
  const rows=$('forumContent').querySelectorAll('[data-topic]')
  const items=data.topics.filter(row=>row.first).map(({first,latest,count,seen},i)=>{
    const fields=[first.owner,latest?.owner].filter(Boolean).flatMap(who=>[who,cut(who)])
    if(!hiddenTitle(first))fields.push(first.title)
    return {row:rows[i],values:fields.map(fold),matches:r.mode==='following'?count>seen:count===1}
  })
  if(search?.key===key){
    input.value=search.value
    flag.checked=search.checked
  }
  function apply(e){
    if(e?.isComposing)return
    const value=input.value.slice(0,input.maxLength),checked=flag.checked
    search={key,value,checked,following}
    $('filterReset').disabled=!value&&!checked
    const terms=fold(value).trim().split(/\s+/).filter(Boolean)
    let shown=0
    for(const {row,values,matches} of items){
      const hide=(checked&&!matches)||!terms.every(term=>values.some(field=>field.includes(term)))
      if(row.hidden!==hide)row.hidden=hide
      if(!hide)shown++
    }
    $('filterNone').hidden=shown>0||(!terms.length&&!checked)
    const text=filterText[ui.lang].count.replace('{n}',number(shown)).replace('{total}',number(items.length))
    if(status.textContent!==text)status.textContent=text
  }
  on('subjectFilter',apply,'input')
  on('subjectFilter',apply,'compositionend')
  on('filterReply',apply,'change')
  on('filterReset',()=>{
    input.value=''
    flag.checked=false
    apply()
    input.focus()
  })
  apply()
}
export function controls(){
  return '<div class="topicTools"><button id="followTopic" class="text-button" aria-pressed="false"></button>'+
    '<span id="followHint" role="status"></span><a class="go" id="backFollowing" href="#forum/following">'+t('fFollowing')+icon('more',15)+'</a></div>'
}
function followed(r,list=saved()){
  return list.find(v=>v.id===r.id&&v.tag===r.tag)
}
function showFollow(r){
  const list=saved(),current=followed(r,list),star=$('followTopic')
  if(!star)return
  const page=Math.min(search?.following||0,Math.max(0,Math.ceil(list.length/pageSize)-1))
  $('backFollowing').href='#'+link(page)
  star.setAttribute('aria-pressed',String(!!current))
  star.innerHTML=icon('bookmark',16)+t(current?'fUnfollow':'fFollow')
  $('followHint').textContent=t(current?'fKeptHere':'fHere')
  $('readToHere').hidden=!current||current.seen>=r.end
}
export function bindThread(r){
  showFollow(r)
  $('followTopic').onclick=()=>{
    $('followError').textContent=''
    const current=followed(r)
    const list=saved().filter(v=>v.id!==r.id)
    if(!current)list.unshift({id:r.id,board:r.section,tag:r.tag,seen:r.count})
    if(store(list))showFollow(r)
  }
  $('readToHere').onclick=()=>{
    const list=saved(),target=list.find(v=>v.id===r.id&&v.tag===r.tag)
    if(!target)return showFollow(r)
    target.seen=Math.max(target.seen,r.end)
    if(store(list)){
      showFollow(r)
      $('readDone').textContent=t('fReadDone').replace('{n}',number(target.seen))
    }
  }
}
function validTopic(row,section){
  const {first:f,latest:l,count:n}=row||{}
  return id(n)&&id(f?.id)&&id(l?.id)&&l.id>=f.id&&n<=l.id-f.id+1&&[f,l].every(e=>
    e.kind==='post'&&e.topic===f.id&&e.board===section&&address(e.owner)&&
    typeof e.title==='string'&&Number.isSafeInteger(e.time)&&/^[a-f0-9]{64}$/.test(e.digest))
}
async function recent(data){
  // The realm sorts every board by its latest reply. A ninth topic in
  // any board cannot be in the first eight across all boards.
  const boards=sections.filter(k=>data.boards.some(b=>b.board===k&&b.topics))
  const sets=await Promise.allSettled(boards.map(async section=>{
    const result=await journal('topics/'+section+'/0')
    if(!Array.isArray(result.topics)||result.topics.length>pageSize||
       !result.topics.every(v=>validTopic(v,section)))throw Error('mismatch')
    return result.topics
  }))
  const topics=sets.flatMap(s=>s.status==='fulfilled'?s.value:[])
  data.topics=topics.sort((a,b)=>b.latest.id-a.latest.id).slice(0,pageSize)
  data.partial=sets.some(s=>s.status==='rejected')
}
async function following(data,r){
  const list=saved()
  const page=list.slice(r.page*pageSize,(r.page+1)*pageSize)
  // The board cursor accepts any first post on that board. Ask only for
  // metadata on this page. An unavailable item is removable without a read.
  const rows=await Promise.all(page.map(async item=>{
    try{
      const response=await journal('topics/'+item.board+'/'+item.id)
      const row=response.topics[0]
      if(validTopic(row,item.board)&&row.first.id===item.id&&await threadTag(row.first)===item.tag&&row.count>=item.seen)
        return {...row,seen:item.seen}
    }catch{}
    return {missing:item}
  }))
  data.topics=rows
  data.next=list.length>(r.page+1)*pageSize
  data.followed=page
}
export function loadList(data,r){
  return r.mode==='recent'?recent(data):following(data,r)
}
export function missingItem(item){
  return '<div class="lostTopic"><span>#'+number(item.id)+' · '+t('fMissingTopic')+'</span>'+
    '<button class="text-button" data-drop="'+item.id+'">'+t('fUnfollow')+'</button></div>'
}
export function bindList(data,r){
  for(const button of document.querySelectorAll('[data-drop]'))button.onclick=()=>{
    const old=data.followed.find(item=>item.id===Number(button.dataset.drop))
    if(!old)return
    const next=saved().filter(item=>item.id!==old.id||item.tag!==old.tag)
    if(store(next))invoke(link(Math.min(r.page,Math.max(0,Math.ceil(next.length/pageSize)-1))))
  }
}
export function pageLinks(r,data){
  const page=(n,k)=>'<a class="secondary" href="#'+link(n)+'">'+t(k)+'</a>'
  return (r.page?page(r.page-1,'fPrevious'):'')+(data.next?page(r.page+1,'fNext'):'')
}
export function onChange(callback){
  window.addEventListener('storage',e=>{
    if(ui.view==='forum'&&(e.key===null||e.key===key))callback()
  })
}
