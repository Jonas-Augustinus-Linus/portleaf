import {$,ui,t,esc,icon,nav,ext,btn,strings,api,on,invoke,formatTime,failure,panel,title,msg} from './widgets.js'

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
const category={
  all:Object.keys(sources),network:['status','upgrades'],code:['releases','development'],people:['governance','blog','videos']
}
const safe=(k,row)=>{
  try{
    const u=new URL(row.url)
    return u.origin===new URL(sources[k]).origin&&u.hostname!==''&&!u.username&&!u.password
  }catch{return false}
}
const readState=state=>{
  const key='u_'+state
  return t(key)===key?esc(state.replaceAll('_',' ')):t(key)
}
function date(item){
  if(!item.time)return ''
  const date=new Date(item.time*1000)
  const shown=item.dateOnly?date.toLocaleDateString(ui.lang,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):
    date.toLocaleString(ui.lang,{year:'numeric',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  return '<time datetime="'+date.toISOString()+'">'+shown+'</time>'
}
function tag(item){
  return item.state?'<span class="sourceFlag '+(item.state==='preview'?'early':'')+'">'+readState(item.state)+'</span>':''
}
function headline(k,value){
  const item=value?.items[0]
  if(!item||!safe(k,item))return ''
  return '<a href="'+esc(item.url)+'" class="bulletin" target="_blank" rel="noopener noreferrer"><span><small>'+t('u_'+k)+
    (value.cachedStale?' · '+t('delayed'):'')+'</small>'+tag(item)+'</span><b dir="auto">'+esc(item.title)+'</b>'+icon('arrow',15)+'</a>'
}
function list(k,data,entries){
  const link=ext(sources[k],new URL(sources[k]).hostname)
  const items=(data?.items||[]).filter(row=>safe(k,row))
  const note=['upgrades','releases'].includes(k)?msg('uTip_'+k):''
  let body=data?(items.length?'':msg('uClear')):msg('unavailable')
  if(data)body+=items.map(row=>{
    entries.push(row)
    return '<article class="story"><div><p class="lineDate">'+date(row)+tag(row)+'</p>'+
      '<a dir="auto" href="'+esc(row.url)+'" target="_blank" rel="noreferrer noopener">'+esc(row.title)+icon('arrow',14)+'</a></div>'+
      '<button data-linkid="'+(entries.length-1)+'" title="'+t('uSave')+'" aria-label="'+t('uSave')+' · '+esc(row.title)+'">'+icon('record',18)+'</button></article>'
  }).join('')
  return panel('news-'+k,title('u_'+k,link)+note+body+(data?'<div class="fetched">'+t(data.cachedStale?'delayed':'uChecked')+' · '+formatTime(data.asOf,true)+'</div>':''),'newsSection')
}
function status(val,stale){
  const ok=val?.state==='operational'&&!val.cachedStale&&!stale
  return '<a class="serviceStatus '+(ok?'ok':'')+'" href="'+sources.status+'" rel="noreferrer noopener" target="_blank"><i></i>Gno.land · '+
    (val?(val.cachedStale||stale?t('delayed'):readState(val.state)):t('uUnknown'))+icon('arrow',15)+'</a>'
}
let filter='all',sequence=0
export async function news(home){
  const version=ui.version,n=++sequence,box=home?$('topNews'):$('page')
  try{
    const [result]=await Promise.all([api('news'),strings('bulletin')])
    if(!box?.isConnected||version!==ui.version||sequence!==n||box.contains(document.activeElement))return
    const s=result.sources,service=status(s.status,result.cachedStale)
    if(home){
      box.innerHTML=service+['governance','releases','blog','development'].map(k=>headline(k,s[k])).join('')
      return
    }
    box.innerHTML='<div class="newsControls">'+service+
      '<div class="newsFilters">'+Object.keys(category).map(k=>'<button data-feed="'+k+'">'+t('uTab_'+k)+'</button>').join('')+'</div>'+
      btn('reloadNews','refresh','refresh','text-button')+'</div><p class="feedHelp">'+t('uHelp')+'</p><div id="newsCards"></div>'
    function draw(){
      const entries=[]
      for(const b of box.querySelectorAll('[data-feed]'))b.setAttribute('aria-pressed',String(filter===b.dataset.feed))
      $('newsCards').innerHTML=category[filter].map(k=>list(k,s[k],entries)).join('')
      for(const b of box.querySelectorAll('[data-linkid]'))b.onclick=()=>{
        const item=entries[Number(b.dataset.linkid)]
        ui.recordDraft={kind:'link',title:item.title,text:item.url}
        invoke('record')
      }
    }
    for(const b of box.querySelectorAll('[data-feed]'))b.onclick=()=>{filter=b.dataset.feed;draw()}
    on('reloadNews',()=>invoke('news'))
    draw()
  }catch(e){if(version===ui.version&&sequence===n)failure(box,e,()=>news(home))}
}
