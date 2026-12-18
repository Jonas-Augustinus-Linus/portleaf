import {$,ui,t,api,btn,number,ext,formatTime,strings,waiting,failure,on} from './widgets.js'

const docs={
  gno:['https://docs.gno.land/resources/gnoland-networks/','Gno.land'],
  nodely:['https://nodely.io/docs/gno','Nodely'],
  nodeshub:['https://services.nodeshub.net/mainnet/gnoland','NodesHub']
}
const copy={
  en:{recent:'Synced nodes with a recent block (±{n} s)',previous:'Previous reading',gap:'Blocks behind',missing:'Hash unavailable at block #{n}'},
  fr:{recent:'Nœuds synchronisés avec un bloc récent (±{n} s)',previous:'Relevé précédent',gap:'Blocs de retard',missing:'Empreinte indisponible au bloc nº {n}'},
  de:{recent:'Synchronisierte Knoten mit aktuellem Block (±{n} s)',previous:'Letzter Messwert',gap:'Rückstand in Blöcken',missing:'Hash für Block #{n} nicht verfügbar'},
  es:{recent:'Nodos sincronizados con un bloque reciente (±{n} s)',previous:'Lectura anterior',gap:'Bloques de retraso',missing:'Hash no disponible para el bloque n.º {n}'},
  ko:{recent:'최신 블록을 보고한 동기화 노드 (±{n}초)',previous:'이전 조회 결과',gap:'뒤처진 블록 수',missing:'{n}번 블록 해시 확인 불가'}
}
const freshness=20
const present=n=>Number.isSafeInteger(n)&&n>0
const late=row=>row.syncing||Math.abs(Date.now()/1000-row.time)>freshness
const hasHash=row=>typeof row.hash==='string'&&/^[a-f0-9]{64}$/.test(row.hash)
function peer(row,common){
  const link=ext(...docs[row.name])
  if(!present(row.height)||!present(row.time))return '<div class="kv">'+link+'<span>'+t('unavailable')+'</span></div>'
  const hash=common&&hasHash(row)?'<details><summary>'+t('nHash')+' #'+number(common)+
    '</summary><code>'+row.hash+'</code></details>':''
  return '<div class="nodeItem"><div class="kv">'+link+'<b>#'+number(row.height)+'</b></div>'+
    '<small id="at-'+row.name+'"></small>'+hash+'</div>'
}

// The reading hold also protects selected text as the timestamps age.
function selected(item){
  const selection=window.getSelection()
  if(!selection||selection.isCollapsed)return false
  for(let i=0;i<selection.rangeCount;i++)if(selection.getRangeAt(i).intersectsNode(item))return true
  return false
}
function setText(item,content){
  if(item.textContent!==content&&!selected(item))item.textContent=content
}
// A valid three-way match can refer to a block that is hours behind the chain.
function stamp(d,failed,pinned){
  const labels=copy[ui.lang]||copy.en
  const eligible=d.rows.filter(r=>!r.syncing&&present(r.height)&&present(r.time))
  const highest=Math.max(0,...eligible.map(r=>r.height))
  const span=d.common?Math.max(0,highest-d.common):0
  const recent=eligible.filter(r=>!late(r)).length
  const unavailable=failed||d.cachedStale||navigator.onLine===false
  const stale=unavailable||span>3||eligible.some(row=>row.height===d.common&&late(row))
  const title=$('nodeResult')
  title.classList.toggle('warning',d.matched!==true||!!stale)
  const status=(stale?t('delayed')+' · ':'')+(span?t('nBehind').replace('{n}',number(span)):stale?t('nCheckTime'):'')
  $('nodeSpan').hidden=!status
  setText($('nodeSpan'),status)
  setText($('nodeRecent'),unavailable?labels.previous:labels.recent.replace('{n}',number(freshness))+' · '+number(recent)+'/3')
  setText($('nodeAt'),formatTime(d.asOf,true)+' · '+t(!navigator.onLine?'offline':pinned?'nHold':'nAuto'))
  for(const row of d.rows){
    const time=$('at-'+row.name)
    if(!time)continue
    time.className=late(row)||unavailable?'late':''
    const notes=[t(row.syncing?'nSyncing':time.className?'delayed':'liveNow'),formatTime(row.time,true)]
    if(!row.syncing&&row.height<highest)notes.push(labels.gap+' · '+number(highest-row.height))
    if(!row.syncing&&d.common&&!hasHash(row))notes.push(labels.missing.replace('{n}',number(d.common)))
    setText(time,notes.join(' · '))
  }
}
export async function compare(ticket){
  const box=$('nodeReport')
  if(!box||ui.key!=='main')return
  let data,loading=false,failed=false,due=0
  const active=()=>ticket===ui.sheet&&box.isConnected&&ui.key==='main'
  const pinned=()=>!!box.querySelector('details[open]')||selected(box)
  const update=async manual=>{
    if(!active()||loading||document.hidden)return
    if(navigator.onLine===false){
      if(data)stamp(data,true,pinned())
      else if(!$('retryNodes')){
        box.innerHTML='<p class="hint">'+t('offline')+'</p>'+btn('retryNodes','retry','refresh','secondary wide')
        on('retryNodes',()=>update(true))
      }
      return
    }
    loading=true
    if(!data&&!box.querySelector('button'))box.innerHTML=waiting()
    try{
      const [d]=await Promise.all([api('nodes'),strings('extras')])
      if(!active()||!manual&&pinned())return
      if(d.chain!=='gnoland-1'||!present(d.asOf)||d.rows.length!==3||!Number.isSafeInteger(d.checked)||
         new Set(d.rows.map(r=>r.name)).size!==3||!d.rows.every(r=>Object.hasOwn(docs,r.name)))throw Error('wrongData')
      const verdict=d.matched===true?'nAgree':d.matched===false?'nDiffer':'nMissing'
      const content='<p class="nodeVerdict" id="nodeResult">'+
        (d.common?'#'+number(d.common)+' · ':'')+t(verdict)+' ('+number(d.checked)+'/3)</p>'+
        '<strong id="nodeSpan" class="late" hidden></strong><p class="hint"><span id="nodeRecent"></span><br><span id="nodeAt"></span></p>'+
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
      else{
        const focused=box.contains(document.activeElement)
        failure(box,e,()=>update(true))
        if(focused)box.querySelector('button')?.focus({preventScroll:true})
      }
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
