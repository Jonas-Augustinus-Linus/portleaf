import {$,ui,t,esc,on,icon,btn,sheet,line,nav,title,warn,msg,waiting,ext,chainId,networkName,api,err,number,formatTime,value,failure,invoke} from './widgets.js'
import {openIdentity,walletSubmit} from './wallet.js'
import {units,wrapPlan} from './connect.js'

export function bridgePanel(){
  return '<section class="panel" id="bridge">'+title('bridge',ext('https://docs.chain.link/ccip/directory/mainnet','CCIP'),'bridge')+
    msg('noGnoBridge')+'<div id="laneOptions">'+waiting()+'</div><div id="laneStatus"></div><hr>'+
    '<label class="input-label" for="messageID">'+t('messageID')+'</label>'+
    '<input id="messageID" type="text" class="entry mono" placeholder="0x…" spellcheck="false" autocomplete="off" maxlength="66">'+
    btn('track','track','search','secondary wide')+'<div id="ccipResult" role="status"></div><div class="note-line">'+
    ext('https://ccip.chain.link/','CCIP Explorer')+ext('https://www.transporter.io/','Transporter')+'</div></section>'
}
export async function loadBridge(){
  const box=$('laneOptions'),target=$('ccipResult')
  if(!box)return
  on('track',async()=>{
    const id=$('messageID').value.trim()
    if(!/^0x[0-9a-fA-F]{64}$/.test(id)){target.innerHTML=warn('invalidCCIP');return}
    const b=$('track')
    b.disabled=true
    target.innerHTML=waiting()
    try{
      const result=await api('message',{id})
      target.innerHTML=line('outcome',esc(result.status))+line('networkLabel',esc(result.network))+
        line('lane',esc(result.source)+' → '+esc(result.destination))+
        line('sentTime',formatTime(result.sent,true))+line('receivedTime',result.received?formatTime(result.received,true):'—')+
        ext('https://ccip.chain.link/msg/'+result.id,'CCIP Explorer')
    }catch(e){failure(target,e)}
    finally{b.disabled=false}
  })
  try{
    const data=await api('chains')
    if(!box.isConnected)return
    if(data.chains.length<2)throw Error()
    const options=data.chains.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.name)+'</option>').join('')
    box.innerHTML='<div class="routeSelect"><label>'+t('from')+'<select id="laneFrom">'+options+'</select></label>'+icon('right')+
      '<label>'+t('to')+'<select id="laneTo">'+options+'</select></label></div>'
    $('laneTo').selectedIndex=1
    let id=0
    const load=async()=>{
      const seq=++id,out=$('laneStatus'),from=$('laneFrom').value,to=$('laneTo').value
      if(from===to){out.innerHTML=msg('sameChain');return}
      out.innerHTML=waiting()
      try{
        const result=await api('lane?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to))
        if(seq!==id)return
        out.innerHTML=line('estimate',number(Math.ceil(result.milliseconds/60000))+' '+t('minutes'))+
          '<p class="hint">'+t(result.cachedStale?'lagNotice':'latencyNote')+' · '+formatTime(result.asOf)+'</p>'
      }catch(e){if(seq===id)failure(out,e,load)}
    }
    on('laneFrom',load,'change')
    on('laneTo',load,'change')
    load()
  }catch(e){failure(box,e,()=>invoke('bridgeView'))}
}

export function conversion(){
  if(ui.preview)return '<section class="panel" id="converter">'+title('wrap')+msg('wrapHelp')+msg('previewRead')+nav('lab','practice')+'</section>'
  return '<section class="panel" id="converter">'+title('wrap','<span class="statusTag">1 ∶ 1</span>','flip')+
    msg('wrapHelp')+'<div id="wrapMode" class="segment tab-switch">'+
    '<button data-wrap="GNOT" aria-pressed="true">GNOT → WUGNOT</button>'+
    '<button data-wrap="WUGNOT" aria-pressed="false">WUGNOT → GNOT</button></div>'+
    '<label class="input-label" for="wrapAmount">'+t('wrapAmount')+' · <span id="wrapIn">GNOT</span></label>'+
    '<input id="wrapAmount" inputmode="decimal" maxlength="19" placeholder="1" autocomplete="off" class="entry">'+
    '<div id="wrapError" role="status"></div>'+btn('wrapReview','wrapReview','wallet','secondary wide')+msg('wrapStep')+'</section>'
}
export function loadConversion(){
  const key=ui.key,box=$('converter')
  if(!box||ui.preview)return
  const input=$('wrapAmount'),error=$('wrapError'),button=$('wrapReview')
  let asset='GNOT',seq=0
  function reset(){seq++;button.disabled=false;error.textContent=''}
  for(const mode of box.querySelectorAll('[data-wrap]')){
    mode.onclick=()=>{
      asset=mode.dataset.wrap
      for(const item of box.querySelectorAll('[data-wrap]'))item.setAttribute('aria-pressed',item===mode?'true':'false')
      $('wrapIn').textContent=asset
      reset()
    }
  }
  input.oninput=reset
  button.onclick=async()=>{
    const raw=input.value.trim().replace(',','.')
    const turn=++seq,who=ui.address
    try{
      const size=units(raw)
      if(asset==='GNOT'&&size<1000n)throw Error('minimumDeposit')
      if(!ui.connected||!who)return openIdentity()
      const balance=ui.account?.[asset.toLowerCase()]
      if(balance==null||BigInt(balance)<size||!ui.account?.gnot||BigInt(ui.account.gnot)<=(asset==='GNOT'?size:0n))
        throw Error('shortBalance')
      button.disabled=true
      error.innerHTML=waiting('verifying')
      const snapshot=await api('wrapper',{chain:key})
      if(turn!==seq||!box.isConnected||who!==ui.address||!ui.connected||ui.key!==key||$('sheet').open)return
      const request=wrapPlan(snapshot,who,key,asset,raw)
      const target=asset==='GNOT'?'WUGNOT':'GNOT'
      const token=asset
      error.textContent=''
      sheet(t('wrapReview'),line('networkLabel',networkName()+' · '+chainId())+
        line('pay',value(size)+' '+asset)+line('receive',value(size)+' '+target)+
        line('blockNumber','#'+number(snapshot.height))+
        '<div class="verified">'+icon('check')+t('wrapSource')+'</div>'+
        '<details class="notes"><summary>'+t('messages')+' · 1</summary><pre>'+esc(JSON.stringify(request.messages,null,2))+'</pre></details>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('submitWrap','walletReview','wallet','main wide'))
      on('submitWrap',()=>walletSubmit(()=>wrapPlan(snapshot,who,key,token,raw),()=>window.dispatchEvent(new Event('after-trade'))))
    }catch(e){if(turn===seq&&box.isConnected)error.innerHTML=warn(e.message==='minimumDeposit'?'minimumDeposit':err(e))}
    finally{if(turn===seq){button.disabled=false;if(error.querySelector('.wait'))error.textContent=''}}
  }
}
