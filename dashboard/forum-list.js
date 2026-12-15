// Personal reading positions never enter a wallet, post or journal write.
// A saved topic contains no title, post text, address or signed transaction.
import {$,t,icon,number,invoke,ui} from './widgets.js'
import {encode,sha,journal} from './journal.js'
import {address} from './connect.js'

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
export function controls(){
  return '<div class="topicTools"><button id="followTopic" class="text-button" aria-pressed="false"></button>'+
    '<span id="followHint" role="status"></span><a class="go" href="#forum/following">'+t('fFollowing')+icon('more',15)+'</a></div>'
}
function followed(r){
  return saved().find(v=>v.id===r.id&&v.tag===r.tag)
}
function showFollow(r){
  const current=followed(r),star=$('followTopic')
  if(!star)return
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
