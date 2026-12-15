import {$,ui,t,esc,btn,nav,label,chainId,api,number,formatTime,value,failure,invoke} from './widgets.js'

// Poll a watched account only while its own page is in use. Balances may advance
// while the user is filtering or exporting an earlier, internally consistent page.
export function track(draw){
  const who=ui.address,key=ui.key,version=ui.version
  const history=$('myRows'),stamp=$('accountTime'),banner=$('newActivity')
  let busy=false,checked=0,printed=null,dirty=false,previous=0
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
  async function updateHistory(r){
    if(!history||!current())return
    const a=r.activity
    if(!a){
      if(!printed)failure(history,null,()=>invoke(ui.view))
      else banner.textContent=t('hLag')
      return
    }
    const lag=r.height-a.height
    const delay=Number.isSafeInteger(lag)&&lag>0?t('hLag')+' '+t('lag')+' '+number(lag)+' · '+t('latestHeight')+' #'+number(r.height):''
    const first=a.entries[0]?.hash||''
    const detailed=ui.view==='wallet'&&a.start!=null
    // Keep exports and older cursors stable. The new page is opt-in once
    // someone interacts with a filter, statement, transaction or earlier page.
    if(printed&&(detailed||history.contains(document.activeElement))){
      if(first===printed.first&&(!printed.lag||lag>0)){
        if(!banner.firstElementChild)banner.textContent=delay
        return
      }
      if(history.dataset.engaged||history.contains(document.activeElement)||!ready()){
        if(!banner.firstElementChild)banner.innerHTML=btn('refreshActivity','newActivity','refresh','text-button')
        $('refreshActivity').onclick=()=>{delete history.dataset.engaged;printed=null;updateHistory(r).catch(()=>invoke(ui.view))}
        return
      }
    }
    banner.replaceChildren()
    if(detailed){
      const {statement}=await import('./history.js')
      if(!current())return
      statement(history,a,draw,delay)
    }else{
      draw(history,ui.view==='home'?a.entries.slice(0,5):a.entries)
      if(delay)history.insertAdjacentHTML('afterbegin','<p class="warning">'+esc(delay)+'</p>')
      history.insertAdjacentHTML('beforeend','<div class="note-line">'+(ui.view==='home'?nav('wallet','more'):t('historyScope'))+' · #'+number(a.height)+'</div>')
    }
    printed={first,lag}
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
      ui.account=r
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
