import {$,ui,t,esc,on,btn,line,msg,title,waiting,warn,ext,nav,icon,networkName,api,err,formatTime,copy,invoke,failure,currencies,displayCurrency} from './widgets.js'
import {address} from './chain-data.js'

export function panelAlerts(){
  return '<section class="panel">'+title('telegram',icon('alerts',21))+'<div id="botView">'+waiting()+'</div></section>'+
    '<section class="panel">'+title('commands')+
    [['/last','cmd0'],['/balance','cmd1'],['/chain','cmd2'],['/price','cmd3'],['/bridge','bCmd'],['/stop','cmd4']]
      .map(([command,key])=>line(key,'<code>'+command+'</code>')).join('')+
    msg('botPrivacy')+nav('signals','signals')+'</section>'
}
export async function loadAlerts(){
  const box=$('botView')
  if(!box)return
  const current=ui.key
  try{
    const status=await api('alerts/status',{})
    if(!box.isConnected)return
    if(!status.ready){
      box.innerHTML='<p class="warning">'+t('bot_offline')+'</p>'+msg('botOfflineHelp')+
        (status.linked?btn('unlink','unlink','close','secondary'):'')
      on('unlink',unlink)
      return
    }
    if(status.linked){
      options(box,status)
      return
    }
    const heading='<div class="statusTag">'+icon('send')+'@'+esc(status.bot)+'</div>'
    box.innerHTML=heading+msg('howBot')+btn('pair','startPair','link','main wide')+'<div id="pairStep"></div>'
    const step=$('pairStep')
    const enterPin=until=>{
      step.innerHTML='<label class="input-label">'+t('pinLabel')+'<input id="confirmPin" class="entry" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••"></label>'+
        msg('expiresAt').replace('</p>',' '+formatTime(until)+'</p>')+'<div id="pinError"></div>'+btn('confirmTelegram','confirm','check','main wide')
      on('confirmTelegram',async()=>{
        const b=$('confirmTelegram'),out=$('pinError')
        try{
          b.disabled=true
          const pin=$('confirmPin').value.trim()
          if(!/^[0-9]{6}$/.test(pin))throw Error('pin')
          await api('alerts/confirm',{pin})
          if(box.isConnected)invoke('alerts')
        }catch(e){out.innerHTML=warn(err(e));b.disabled=false}
      })
    }
    if(status.pending)enterPin(status.expires)
    on('pair',async()=>{
      const b=$('pair')
      b.disabled=true
      try{
        const link=await api('alerts/pair',{lang:ui.lang})
        if(!step.isConnected||current!==ui.key)return
        if(!/^[a-zA-Z0-9_]{5,32}$/.test(link.bot)||!/^[a-zA-Z0-9_-]{32}$/.test(link.code))throw Error()
        const url='https://t.me/'+link.bot+'?start='+link.code
        enterPin(link.expires)
        step.insertAdjacentHTML('afterbegin','<p><a id="openTelegram" class="main wide" href="'+url+'" target="_blank" rel="noopener noreferrer">'+icon('send')+t('openTelegram')+'</a></p>'+
          msg('startTelegram')+'<div class="receiptID"><code>/start '+link.code+'</code><button id="copyCommand" aria-label="'+t('copy')+'">'+icon('copy')+'</button></div>')
        copy('copyCommand','/start '+link.code)
        b.textContent=t('newCode')
      }catch(e){failure(step,e)}
      finally{b.disabled=false}
    })
  }catch(e){failure(box,e,loadAlerts)}
}
async function unlink(){
  const button=$('unlink')
  button.disabled=true
  try{
    await api('alerts/unlink',{})
    if(button.isConnected)invoke('alerts')
  }catch(e){button.disabled=false;button.textContent=t('retry')}
}

function billsView(bills){
  const pending=(bills||[]).filter(b=>Number.isSafeInteger(b.id)&&b.id>0&&/^[0-9a-f]{64}$/.test(b.reference))
  if(!pending.length)return ''
  return '<hr><h2>'+t('nAlert')+'</h2>'+msg('nAlertList')+'<div id="pendingAlerts">'+pending.map(b=>
    '<div class="nRow"><a class="go" href="/?lang='+ui.lang+'&amp;bill='+b.id+'&amp;ref='+b.reference+'#native">dev · #'+b.id+icon('more',15)+'</a>'+
    '<button class="text-button" data-unfollow="'+b.id+'" data-ref="'+b.reference+'">'+t('nAlertStop')+'</button></div>'
  ).join('')+'</div><div id="billStatus" role="status"></div>'
}
function options(box,status){
  const s=status.settings||{}
  box.innerHTML='<div class="row"><span class="statusTag">'+icon('check')+'@'+esc(status.bot)+'</span>'+btn('unlink','unlink','','text-button')+'</div>'+
    msg('linked')+'<hr><label class="choice"><input type="checkbox" id="watchTx" '+(s.watch?'checked':'')+'>'+t('txNotice')+'</label>'+
    '<div id="alertWallet"><label class="input-label">'+t('networkLabel')+'<select id="noticeChain" class="entry"><option value="main">'+t('mainnet')+'</option><option value="onyx">'+t('testnet')+'</option></select></label>'+
    '<label class="input-label">'+t('watchAddress')+'<input id="watchWho" value="'+esc(s.address||ui.address||'')+'" class="entry mono" maxlength="40" placeholder="g1…"></label>'+
    (ui.address?btn('useMe','useMe','wallet','text-button'):'')+msg('txScope')+msg('aWindow')+'</div><hr>'+
    '<label class="choice"><input id="watchPrice" type="checkbox" '+(s.price==='GNOT'?'checked':'')+'>'+t('priceNotice')+'</label>'+
    '<div id="priceControls"><div class="routeSelect"><label>'+t('asset')+'<select id="alertAsset">'+currencies.map(k=>'<option value="'+k+'">GNOT / '+k.toUpperCase()+'</option>').join('')+'</select></label><span></span>'+
    '<label>'+t('direction')+'<select id="direction"><option value="above">'+t('above')+'</option><option value="below">'+t('below')+'</option></select></label></div>'+
    '<label class="input-label">'+t('threshold')+' · <span id="thresholdUnit"></span><input id="threshold" class="entry" inputmode="decimal" maxlength="19" type="text" value="'+esc(s.threshold||'')+'"></label>'+msg('crossNote')+'</div>'+
    '<hr><label class="choice"><input id="watchBridge" type="checkbox" '+(s.bridge?'checked':'')+'>'+t('bWatch')+'</label>'+msg('bWatchHelp')+
    '<div id="optionMsg" role="status"></div>'+btn('storeSettings','storeSettings','check','main wide')+billsView(status.bills)
  for(const el of box.querySelectorAll('[data-unfollow]'))el.onclick=async()=>{
    el.disabled=true
    try{
      await api('alerts/bill',{id:Number(el.dataset.unfollow),reference:el.dataset.ref,enabled:false})
      el.closest('.nRow').remove()
      if(box.isConnected)$('billStatus').textContent=t('nAlertOff')
    }catch{if(box.isConnected){$('billStatus').textContent=t('unavailable');el.disabled=false}}
  }
  on('unlink',unlink)
  $('noticeChain').value=s.watch?s.chain:ui.key
  $('direction').value=s.direction||'above'
  // Saved alert thresholds keep their unit even if the display currency changes.
  const initial=s.currency||(s.price?'usd':displayCurrency())
  $('alertAsset').value=initial
  $('thresholdUnit').textContent=initial.toUpperCase()
  on('alertAsset',()=>{
    $('thresholdUnit').textContent=$('alertAsset').value.toUpperCase()
    $('threshold').value=''
    $('optionMsg').textContent=''
  },'change')
  on('useMe',()=>{$('watchWho').value=ui.address;$('noticeChain').value=ui.key})
  function sync(){
    $('priceControls').hidden=!$('watchPrice').checked
    $('alertWallet').hidden=!$('watchTx').checked
    $('optionMsg').textContent=''
  }
  sync()
  on('watchTx',sync,'change')
  on('watchPrice',sync,'change')
  on('watchBridge',sync,'change')
  on('storeSettings',async()=>{
    const button=$('storeSettings'),out=$('optionMsg')
    try{
      const watch=$('watchTx').checked,price=$('watchPrice').checked?'GNOT':''
      const who=watch?$('watchWho').value.trim():''
      const threshold=price?$('threshold').value.trim().replace(',','.'):''
      if(watch&&!address(who))throw Error('badAddress')
      if(price&&(!/^[0-9]{1,10}(\.[0-9]{1,8})?$/.test(threshold)||Number(threshold)<=0))throw Error('badPrice')
      const opt={watch,bridge:$('watchBridge').checked,chain:$('noticeChain').value,address:who,price,currency:$('alertAsset').value,threshold,direction:$('direction').value,lang:ui.lang}
      button.disabled=true
      await api('alerts/options',opt)
      out.innerHTML='<p class="success">'+icon('check')+t('alertsSaved')+'</p>'
    }catch(e){out.innerHTML=warn(err(e))}
    finally{button.disabled=false}
  })
}
