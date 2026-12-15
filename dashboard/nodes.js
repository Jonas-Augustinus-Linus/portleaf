import {$,ui,t,api,btn,number,ext,formatTime,strings,waiting,failure,on} from './widgets.js'

const docs={
  gno:['https://docs.gno.land/resources/gnoland-networks/','Gno.land'],
  nodely:['https://nodely.io/docs/gno','Nodely'],
  nodeshub:['https://services.nodeshub.net/mainnet/gnoland','NodesHub']
}
const present=n=>Number.isSafeInteger(n)&&n>0
const late=row=>row.syncing||Math.abs(Date.now()/1000-row.time)>20
function peer(row,common){
  const link=ext(...docs[row.name])
  if(!present(row.height)||!present(row.time))return '<div class="kv">'+link+'<span>'+t('unavailable')+'</span></div>'
  const hash=common&&/^[a-f0-9]{64}$/.test(row.hash)?'<details><summary>'+t('nHash')+' #'+number(common)+
    '</summary><code>'+row.hash+'</code></details>':''
  return '<div class="nodeItem"><div class="kv">'+link+'<b>#'+number(row.height)+'</b></div>'+
    '<small id="at-'+row.name+'"></small>'+hash+'</div>'
}

// A valid three-way match can refer to a block that is hours behind the chain.
function setText(item,content){
  if(item.textContent!==content)item.textContent=content
}
function stamp(d,failed,pinned){
  const eligible=d.rows.filter(r=>!r.syncing&&present(r.height)&&present(r.time))
  const anchor=eligible.find(r=>r.height===d.common)
  const span=anchor?Math.max(...eligible.map(r=>r.height))-d.common:0
  const unavailable=failed||d.cachedStale||navigator.onLine===false
  const stale=unavailable||span>3||anchor&&late(anchor)
  const title=$('nodeResult')
  title.classList.toggle('warning',d.matched!==true||!!stale)
  const status=(stale?t('delayed')+' · ':'')+(span?t('nBehind').replace('{n}',number(span)):stale?t('nCheckTime'):'')
  $('nodeSpan').hidden=!status
  setText($('nodeSpan'),status)
  setText($('nodeAt'),formatTime(d.asOf,true)+' · '+t(!navigator.onLine?'offline':pinned?'nHold':'nAuto'))
  for(const row of d.rows){
    const time=$('at-'+row.name)
    if(!time)continue
    time.className=late(row)||unavailable?'late':''
    setText(time,t(row.syncing?'nSyncing':time.className?'delayed':'liveNow')+' · '+formatTime(row.time,true))
  }
}
export async function compare(ticket){
  const box=$('nodeReport')
  if(!box||ui.key!=='main')return
  let data,loading=false,failed=false,due=0
  const active=()=>ticket===ui.sheet&&box.isConnected&&ui.key==='main'
  const pinned=()=>{
    const selection=window.getSelection()
    return !!box.querySelector('details[open]')||!!(selection&&!selection.isCollapsed&&box.contains(selection.anchorNode))
  }
  const update=async manual=>{
    if(!active()||loading)return
    loading=true
    if(!data)box.innerHTML=waiting()
    try{
      const [d]=await Promise.all([api('nodes'),strings('extras')])
      if(!active()||!manual&&pinned())return
      if(d.chain!=='gnoland-1'||!present(d.asOf)||d.rows.length!==3||!Number.isSafeInteger(d.checked)||
         new Set(d.rows.map(r=>r.name)).size!==3||!d.rows.every(r=>Object.hasOwn(docs,r.name)))throw Error('wrongData')
      const verdict=d.matched===true?'nAgree':d.matched===false?'nDiffer':'nMissing'
      const content='<p class="nodeVerdict" id="nodeResult">'+
        (d.common?'#'+number(d.common)+' · ':'')+t(verdict)+' ('+number(d.checked)+'/3)</p>'+
        '<strong id="nodeSpan" class="late" hidden></strong><p class="hint" id="nodeAt"></p>'+
        d.rows.map(row=>peer(row,d.common)).join('')+
        '<p class="hint">'+t('nReadOnly')+'</p>'+btn('retryNodes','refresh','refresh','secondary wide')
      const focus=[...box.querySelectorAll('a,summary,button')].indexOf(document.activeElement)
      box.innerHTML=content
      data=d
      failed=false
      stamp(d,false,false)
      on('retryNodes',()=>update(true))
      if(focus>=0)(manual?$('retryNodes'):box.querySelectorAll('a,summary,button')[focus])?.focus({preventScroll:true})
    }catch(e){
      if(!active())return
      failed=true
      if(data)stamp(data,true,pinned())
      else failure(box,e,()=>update(true))
    }finally{
      loading=false
      due=Date.now()+12000
    }
  }
  // Only poll a visible, open report. Do not change a hash under a reader.
  box.addEventListener('toggle',()=>{if(active()&&data)stamp(data,failed,pinned())},true)
  box.addEventListener('node-tick',()=>{
    if(!active()||document.hidden)return
    const held=pinned()
    if(data)stamp(data,failed,held)
    if(navigator.onLine&&!held&&Date.now()>=due)update(false)
  })
  return update(true)
}
