import {$,ui,t,btn,nav,label,chainId,api,number,formatTime,value,failure,invoke} from './widgets.js'

// Poll a watched account only while its own page is in use. Balances may advance
// while the user is filtering or exporting an earlier, internally consistent page.
export function track(draw){
  const who=ui.address,key=ui.key,version=ui.version
  const history=$('myRows'),stamp=$('accountTime'),banner=$('newActivity')
  let busy=false,checked=0,printed=null,dirty=false,previous=0
  let newest=null,notice=''
  const current=()=>version===ui.version&&key===ui.key&&who===ui.address&&ui.watchHead===receive
  const ready=()=>!document.hidden&&!ui.busy&&!$('sheet').open&&!$('modal').open
  function receive(head){
    if(!current()||head.chain!==chainId()||head.cachedStale||!ready())return
    const n=head.indexed
    if(!n||n<=previous)return
    const span=n-previous
    dirty||=span>head.blocks?.length||!Array.isArray(head.blocks)||head.blocks.slice(0,span).some(b=>b[2]>0)
    previous=n
    const elapsed=Date.now()-checked
    if(!busy&&elapsed>=(dirty?(ui.saver?21000:10500):45000))refresh()
  }
  // A statement owns its original export snapshot. Keep a single live
  // index-lag notice in the page, separate from the explicit refresh button.
  function showNotice(){
    let line=$('hLag')
    if(!line){
      if(!notice)return
      line=document.createElement('p')
      line.id='hLag'
      line.className='warning'
      line.setAttribute('role','status')
      history.prepend(line)
    }
    line.hidden=!notice
    if(line.textContent!==notice)line.textContent=notice
  }
  async function updateHistory(r,explicit=false){
    if(!history||!current())return
    const a=r.activity
    // Balance and history come from independent heads. A lower index height
    // must not replace an already displayed or offered statement.
    if(!Number.isSafeInteger(a?.height)||a.height<1||!Array.isArray(a.entries)||a.height<newest?.height){
      notice=t('hLag')
      if(!printed)failure(history,null,()=>invoke(ui.view))
      else showNotice()
      return
    }
    const lag=r.height-a.height
    const delay=Number.isSafeInteger(lag)&&lag>0?t('hLag')+' '+t('lag')+' '+number(lag)+' · '+t('latestHeight')+' #'+number(r.height):''
    if(!explicit){newest=a;notice=delay}
    const first=a.entries[0]?.hash||''
    const detailed=ui.view==='wallet'&&a.start!=null
    if(!explicit&&printed&&(detailed||history.contains(document.activeElement))){
      if(first===printed.first&&(!printed.lag||lag>0)){
        showNotice()
        return
      }
      if(history.dataset.engaged||history.contains(document.activeElement)||!ready()){
        showNotice()
        if(!banner.firstElementChild)banner.innerHTML=btn('refreshActivity','newActivity','refresh','text-button')
        $('refreshActivity').onclick=()=>{
          if(!current())return
          delete history.dataset.engaged
          updateHistory(r,true).catch(()=>{if(current())invoke(ui.view)})
        }
        return
      }
    }
    banner.replaceChildren()
    if(detailed){
      const {statement}=await import('./history.js')
      if(!current()||a.height<newest.height)return
      statement(history,a,draw,delay)
    }else{
      draw(history,ui.view==='home'?a.entries.slice(0,5):a.entries)
      history.insertAdjacentHTML('beforeend','<div class="note-line">'+(ui.view==='home'?nav('wallet','more'):t('historyScope'))+' · #'+number(a.height)+'</div>')
    }
    printed={first,lag}
    showNotice()
    if(explicit&&document.activeElement===document.body){
      const next=$('hSearch')||history.querySelector('button,a')
      next?.focus({preventScroll:true})
    }
  }
  async function refresh(){
    busy=true
    checked=Date.now()
    dirty=false
    try{
      const r=await api('account',{chain:key,address:who,times:ui.view==='wallet'})
      if(!current())return
      if(r.address!==who||r.chain!==chainId()||!Number.isSafeInteger(r.height)||!Number.isSafeInteger(r.time))throw Error('wrongData')
      if(ui.account?.height>r.height)throw Error('stale')
      ui.account=r.activity?.height<newest?.height?{...r,activity:newest}:r
      if(stamp)stamp.textContent='#'+number(r.height)+' · '+formatTime(r.time)
      if($('balance'))$('balance').textContent=value(r.gnot)
      if($('holdings'))$('holdings').innerHTML=['wugnot','gns'].map(k=>'<span>'+label(k.toUpperCase())+value(r[k])+' '+k.toUpperCase()+'</span>').join('')
      if($('assetTable')){
        $('assetTable').innerHTML=['gnot','wugnot','gns'].map(k=>'<div class="assetLine">'+label(k.toUpperCase())+'<b>'+k.toUpperCase()+'</b><strong>'+value(r[k])+'</strong></div>').join('')+
          '<p class="hint">#'+number(r.height)+' · '+formatTime(r.time)+' · '+t('assetScope')+'</p>'
      }
      $('offered')?.dispatchEvent(new Event('balance-loaded'))
      await updateHistory(r)
    }catch(e){
      if(!current())return
      dirty=true
      if(stamp)stamp.textContent=t('delayed')+(ui.account?' · #'+number(ui.account.height):'')
      if(!printed){
        for(const id of ['holdings','myRows','assetTable'])if($(id))failure($(id),e,()=>invoke(ui.view))
      }
    }finally{busy=false}
  }
  ui.watchHead=receive
  if(history)history.onfocusin=()=>{history.dataset.engaged='1'}
  return refresh()
}
