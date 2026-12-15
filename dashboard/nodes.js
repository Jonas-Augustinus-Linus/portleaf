import {$,ui,t,api,btn,number,ext,formatTime,strings,waiting,failure,on} from './widgets.js'

const docs={
  gno:['https://docs.gno.land/resources/gnoland-networks/','Gno.land'],
  nodely:['https://nodely.io/docs/gno','Nodely'],
  nodeshub:['https://services.nodeshub.net/mainnet/gnoland','NodesHub']
}

function peer(row,common){
  if(!Object.hasOwn(docs,row.name))throw Error('wrongData')
  const link=ext(...docs[row.name])
  const available=Number.isSafeInteger(row.height)&&Number.isSafeInteger(row.time)
  if(!available)return '<div class="kv">'+link+'<span>'+t('unavailable')+'</span></div>'
  const late=row.syncing||Math.abs(Date.now()/1000-row.time)>20
  const state=row.syncing?t('nSyncing'):late?t('delayed'):t('liveNow')
  const stamp='<small class="'+(late?'late':'')+'">'+state+' · '+formatTime(row.time,true)+'</small>'
  const hash=common&&/^[a-f0-9]{64}$/.test(row.hash)?'<details><summary>'+t('nHash')+' #'+number(common)+
    '</summary><code>'+row.hash+'</code></details>':''
  return '<div class="nodeItem"><div class="kv">'+link+'<b>#'+number(row.height)+'</b></div>'+stamp+hash+'</div>'
}
export async function compare(ticket){
  const box=$('nodeReport')
  if(!box||ui.key!=='main')return
  box.innerHTML=waiting()
  try{
    const [d]=await Promise.all([api('nodes'),strings('extras')])
    if(ticket!==ui.sheet||!box.isConnected)return
    if(d.chain!=='gnoland-1'||d.rows.length!==3||!Number.isSafeInteger(d.checked))throw Error('wrongData')
    const verdict=d.matched===true?'nAgree':d.matched===false?'nDiffer':'nMissing'
    box.innerHTML='<p class="nodeVerdict '+(d.matched===true?'':'warning')+'">'+
      (d.common?'#'+number(d.common)+' · ':'')+t(verdict)+' ('+number(d.checked)+'/3)</p>'+
      '<p class="hint">'+(d.cachedStale?t('delayed')+' · ':'')+formatTime(d.asOf,true)+' · gnoland-1</p>'+
      d.rows.map(row=>peer(row,d.common)).join('')+
      '<p class="hint">'+t('nReadOnly')+'</p>'+btn('retryNodes','refresh','refresh','secondary wide')
    on('retryNodes',()=>compare(ticket))
  }catch(e){
    if(ticket===ui.sheet)failure(box,e,()=>compare(ticket))
  }
}
