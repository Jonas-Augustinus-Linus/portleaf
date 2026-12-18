// Loaded only for an explicit private transfer. The public preview never opens this form.
import {$,ui,t,on,sheet,line,networkName,chainId,msg,btn,warn,err,value} from './widgets.js'
import {sendPlan,units} from './connect.js'
import {walletSubmit,loadWallet,openIdentity} from './wallet.js'

export function send(){
  const who=ui.address,key=ui.key
  if(!ui.connected||ui.preview||!who)return openIdentity()
  sheet(t('send'),msg('sendOnly')+'<label class="input-label">'+t('recipient')+'<input id="recipient" class="entry mono" spellcheck="false" autocomplete="off" placeholder="g1…" maxlength="50"></label>'+
    '<label class="input-label">'+t('sendAmount')+' · GNOT<input id="sendAmount" class="entry" type="text" inputmode="decimal" placeholder="0.00" maxlength="20"></label>'+
    line('balance',value(ui.account?.gnot)+' GNOT')+'<div id="sendError" role="alert"></div>'+btn('reviewSend','reviewTransfer','send','main wide'))
  on('reviewSend',()=>{
    const addr=$('recipient').value.trim(),amount=$('sendAmount').value.trim().replace(',','.')
    try{
      sendPlan(who,addr,amount,key)
      if(ui.account?.gnot==null||BigInt(ui.account.gnot)<=units(amount))throw Error('shortBalance')
      sheet(t('reviewTransfer'),line('networkLabel',networkName()+' · '+chainId())+line('sendAmount',value(units(amount))+' GNOT')+
        '<small>'+t('sender')+'</small><pre>'+who+'</pre><small>'+t('recipient')+'</small><pre>'+addr+'</pre>'+
        warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('signTransfer','walletReview','wallet','main wide'))
      on('signTransfer',()=>walletSubmit(()=>sendPlan(who,addr,amount,key),()=>loadWallet()))
    }catch(e){$('sendError').innerHTML=warn(err(e))}
  })
}
