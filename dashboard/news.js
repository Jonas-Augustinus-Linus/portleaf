import {$,ui,t,esc,icon,strings,api,formatTime,failure,featureCSS} from './widgets.js'

const repo='https://github.com/gnolang/gno'
const sources={
  status:'https://status.gno.land/',
  upgrades:repo+'/blob/master/misc/deployments/mainnet.gno.land/upgrades.json',
  releases:repo+'/releases',
  governance:'https://gno.land/r/gov/dao',
  blog:'https://gno.land/r/gnoland/blog',
  videos:'https://www.youtube.com/channel/UCHlHaup7HEDQFQrb1goxAkg',
  development:repo+'/commits/master/'
}
// Source cache lifetimes from hub/updates.py, independent of the summary cache.
const lifetime={status:120,upgrades:900,releases:900,governance:300,blog:1800,videos:1800,development:900}
function safe(k,row){
  try{
    const u=new URL(row.url)
    return u.origin===new URL(sources[k]).origin&&u.hostname!==''&&!u.username&&!u.password&&
      typeof row.title==='string'&&row.title.trim()
  }catch{return false}
}
function snapshot(result){
  if(!result?.sources||typeof result.sources!=='object'||Array.isArray(result.sources))throw Error('wrongData')
  const data={}
  for(const k of Object.keys(sources)){
    const s=result.sources[k]
    if(!Array.isArray(s?.items))continue
    const items=s.items.filter(row=>safe(k,row)).slice(0,5)
    // Only the status feed can legitimately contain no items.
    if(!items.length&&(k!=='status'||s.items.length))continue
    const asOf=Number.isSafeInteger(s.asOf)&&s.asOf>0&&s.asOf<=8640000000000?s.asOf:null
    data[k]={items,asOf,state:s.state,cachedStale:result.cachedStale||s.cachedStale}
  }
  return data
}
function readState(state){
  const key='u_'+state
  return t(key)===key?String(state).replaceAll('_',' '):t(key)
}
function tag(item){
  return item.state?'<span class="sourceFlag '+(item.state==='preview'?'early':'')+'">'+esc(readState(item.state))+'</span>':''
}
function headline(k,value){
  const item=value?.items[0]
  if(!item)return ''
  return '<a href="'+esc(item.url)+'" class="bulletin" target="_blank" rel="noopener noreferrer"><span><small data-checked="'+k+'"></small>'+
    tag(item)+'</span><b dir="auto">'+esc(item.title)+'</b>'+icon('arrow',15)+'</a>'
}
function service(){
  return '<a class="serviceStatus" href="'+sources.status+'" rel="noreferrer noopener" target="_blank"><i></i><span></span>'+icon('arrow',15)+'</a>'
}
let view,timer,sequence=0
const active=()=>view?.version===ui.version&&view.box.isConnected
// Update only labels when a source ages out, including in a focused card.
// One expiry timer per displayed snapshot. No requests or background polling.
function stamp(){
  clearTimeout(timer)
  if(!active()){view=null;return}
  if(document.hidden)return
  const {box,data,failed,interrupted,home}=view
  const now=Date.now()/1000
  let next=Infinity
  for(const [k,s] of Object.entries(data)){
    const age=now-s.asOf
    s.delayed=!!(failed||interrupted||navigator.onLine===false||s.cachedStale||!s.asOf||age<0||age>=lifetime[k])
    if(!s.delayed)next=Math.min(next,lifetime[k]-age)
  }
  if(Number.isFinite(next))timer=setTimeout(stamp,Math.ceil(next*1000))
  const status=data.status,badge=box.querySelector('.serviceStatus')
  const text=!status?.state?t('uUnknown'):status.delayed?t('delayed'):readState(status.state)
  badge.classList.toggle('ok',status?.state==='operational'&&!status.delayed)
  badge.querySelector('span').textContent='Gno.land · '+text
  for(const el of box.querySelectorAll('[data-checked]')){
    const k=el.dataset.checked,s=data[k]
    el.classList.toggle('late',s.delayed)
    const at=s.asOf&&(!home||s.delayed)?' · '+formatTime(s.asOf,true):''
    el.textContent=home?t('u_'+k)+(s.delayed?' · '+t('delayed')+at:''):t(s.delayed?'delayed':'uChecked')+at
  }
  const empty=box.querySelector('#news-status .hint')
  if(empty&&status&&!status.items.length)empty.textContent=t(status.delayed?'uUnknown':'uClear')
  view.summary?.(failed)
}
window.addEventListener('offline',()=>{if(active())view.interrupted=true;stamp()})
document.addEventListener('visibilitychange',stamp)

export async function news(home){
  const version=ui.version,box=home?$('topNews'):$('page')
  const held=()=>active()&&(home?box:$('newsCards'))?.contains(document.activeElement)
  if(!box?.isConnected||held())return
  const n=++sequence
  const valid=()=>version===ui.version&&sequence===n&&box.isConnected
  try{
    if(navigator.onLine===false)throw Error('unavailable')
    if(!home)featureCSS('network-news')
    const [result,,board]=await Promise.all([api('news'),strings('bulletin'),home?null:import('./network-news.js')])
    if(!valid()||held())return
    const data=snapshot(result)
    const retry=box.querySelector('.load-error button')===document.activeElement
    if(home){
      box.innerHTML=service()+['governance','releases','blog','development'].map(k=>headline(k,data[k])).join('')
      view={version,box,home,data}
      stamp()
    }else{
      if(!active())view={version,box,home,...board.mount(box,{sources,service,tag,stamp,reload:()=>news(false)})}
      view.data=data
      view.failed=false
      view.interrupted=false
      view.update(data)
    }
    if(retry)box.querySelector(home?'.serviceStatus':'[data-feed][aria-pressed=true]').focus({preventScroll:true})
  }catch(e){
    if(!valid())return
    if(active()){
      view.failed=true
      stamp()
    }else if(!box.querySelector('.load-error button'))failure(box,e,()=>news(home))
  }
}
