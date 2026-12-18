// Only the full News view loads this module. Search stays in the current tab.
import {$,ui,t,number,esc,icon,ext,btn,on,invoke,panel,title,msg} from './widgets.js'

const category={network:['status','upgrades'],code:['releases','development'],people:['governance','blog','videos']}
let filter='all',source='',query=''
const fold=value=>value.trim().replace(/\s+/g,' ').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').normalize('NFC').replaceAll('ß','ss').replaceAll('œ','oe')

function date(item){
  if(!Number.isSafeInteger(item.time)||!item.time)return ''
  const d=new Date(item.time*1000)
  if(!Number.isFinite(d.getTime()))return ''
  const shown=item.dateOnly?d.toLocaleDateString(ui.lang,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):
    d.toLocaleString(ui.lang,{year:'numeric',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  return '<time datetime="'+(item.dateOnly?d.toISOString().slice(0,10):d.toISOString())+'">'+shown+'</time>'
}
function story(row,tag,index){
  return '<article class="story"><div><p class="lineDate">'+date(row)+tag(row)+'</p>'+
    '<a dir="auto" href="'+esc(row.url)+'" target="_blank" rel="noreferrer noopener">'+esc(row.title)+icon('arrow',14)+'</a></div>'+
    '<button data-linkid="'+index+'" title="'+t('uSave')+'" aria-label="'+t('uSave')+' · '+esc(row.title)+'">'+icon('record',18)+'</button></article>'
}
export function mount(box,{sources,service,tag,stamp,reload}){
  const groups={all:Object.keys(sources),...category}
  box.innerHTML='<div class="newsControls">'+service()+btn('reloadNews','refresh','refresh','text-button')+
    '<div class="newsFilters" role="group" aria-label="'+t('news')+'">'+Object.keys(groups).map(k=>
      '<button data-feed="'+k+'" aria-controls="newsCards">'+t('uTab_'+k)+'</button>').join('')+'</div></div>'+
    '<div class="newsTools"><label class="input-label">'+t('uSource')+
      '<select class="entry" id="newsSource" aria-controls="newsCards"></select></label>'+
      '<label class="input-label">'+t('uSearch')+
      '<input type="search" id="newsQuery" class="entry" aria-controls="newsCards" autocomplete="off" spellcheck="false" maxlength="150" dir="auto"></label></div>'+
    '<div class="newsSummary"><p role="status" id="newsCount" aria-atomic="true"></p>'+
      btn('newsReset','uClearFilters','close','text-button')+'</div>'+
    '<p class="feedHelp">'+t('uHelp')+' <span>'+icon('record',15)+' '+t('uSave')+'</span></p><div id="newsCards"></div>'

  const pick=$('newsSource'),input=$('newsQuery'),count=$('newsCount'),cards=$('newsCards')
  const buttons=box.querySelectorAll('[data-feed]')
  let data,keys,entries,total
  input.value=query
  $('reloadNews').title=t('refresh')

  function controls(){
    for(const b of buttons)b.setAttribute('aria-pressed',String(filter===b.dataset.feed))
    pick.replaceChildren(new Option(t('uAllSources'),''),...groups[filter].map(k=>new Option(t('u_'+k),k)))
    pick.value=source
  }
  function summary(failed){
    const missing=keys.filter(k=>!data[k]).length
    const delayed=keys.filter(k=>data[k]?.delayed).length
    const label=t(source?'u_'+source:'uTab_'+filter)
    let result=t('uShowing').replace('{n}',number(entries.length)).replace('{m}',number(total))
    if(missing===keys.length)result=t('unavailable')
    else if(!entries.length&&fold(query))result=t('uNoMatch')
    const parts=[label,result]
    if(missing&&missing<keys.length)parts.push(t('uMissing').replace('{n}',number(missing)))
    if(delayed)parts.push(t('uDelayed').replace('{n}',number(delayed)))
    if(failed)parts.push(t('uRefreshFailed'))
    const text=parts.join(' · ')
    if(count.textContent!==text)count.textContent=text
  }
  function draw(){
    const term=fold(query)
    keys=source?[source]:groups[filter]
    total=groups.all.reduce((n,k)=>n+(data[k]?.items.length||0),0)
    entries=[]
    cards.innerHTML=keys.map(k=>{
      const s=data[k]
      const items=term?s?.items.filter(row=>fold(row.title).includes(term)):s?.items
      if(term&&!items?.length&&keys.length>1)return ''
      const link=ext(sources[k],new URL(sources[k]).hostname)
      const note=['upgrades','releases'].includes(k)?msg('uTip_'+k):''
      let body
      if(!s)body=msg('unavailable')
      else if(!items.length)body=msg(s.items.length?'uNoMatch':'uClear')
      else body=items.map(row=>{
        entries.push(row)
        return story(row,tag,entries.length-1)
      }).join('')
      const time=s?'<div class="fetched" data-checked="'+k+'"></div>':''
      return panel('news-'+k,title('u_'+k,link)+note+body+time,'newsSection')
    }).join('')
    $('newsReset').hidden=filter==='all'&&!source&&!query
    stamp()
  }
  cards.onclick=e=>{
    const button=e.target.closest('[data-linkid]')
    if(!button)return
    const item=entries[Number(button.dataset.linkid)]
    ui.recordDraft={kind:'link',title:item.title,text:item.url}
    invoke('record')
  }
  for(const b of buttons)b.onclick=()=>{
    filter=b.dataset.feed
    source=''
    controls()
    draw()
  }
  pick.onchange=()=>{source=pick.value;draw()}
  function search(e){
    if(e.isComposing||query===input.value)return
    query=input.value
    draw()
  }
  input.addEventListener('input',search)
  input.addEventListener('compositionend',search)
  on('newsReset',()=>{
    filter='all'
    source=query=input.value=''
    controls()
    input.focus()
    draw()
  })
  on('reloadNews',async e=>{
    const button=e.currentTarget
    if(button.getAttribute('aria-busy')==='true')return
    button.setAttribute('aria-busy','true')
    try{await reload()}finally{button.removeAttribute('aria-busy')}
  })
  controls()
  return {update(incoming){data=incoming;draw()},summary}
}
