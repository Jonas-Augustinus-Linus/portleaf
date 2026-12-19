// The pair picker and explicit shortcut review are not needed to read a price.
import {$,ui,t,esc,on,icon,btn,sheet,closeSheet,nav,label,warn,msg,chainId,number} from './widgets.js'
import {openIdentity,walletSubmit} from './wallet.js'
import {checkQuote,plan,units} from './connect.js'
import {tradeLink} from './trade-link.js'

export function chooseToken(asset,buy,current,reverse){
  const pane=sheet(t('chooseToken'),[asset,buy].map(k=>'<button class="pairPick" data-pick="'+k+'">'+label(k)+'<span>'+k+'<small>'+t(k==='GNS'?'gnsToken':'wrappedToken')+'</small></span>'+(current===k?icon('check'):'')+'</button>').join('')+
    msg('pairScope')+nav('dex','allPools')+(ui.view==='swap'&&!ui.preview?btn('showWrap','wrap','flip','secondary wide'):''))
  for(const b of document.querySelectorAll('[data-pick]'))b.onclick=()=>{
    if(pane!==ui.sheet)return
    closeSheet()
    if(b.dataset.pick!==current)reverse()
  }
  on('showWrap',()=>{closeSheet();$('wrapAmount')?.focus()})
}

const now=()=>Math.floor(Date.now()/1000)
export function reviewSwap({q,key,asset,amount,bps,who,current,expire,body,practice}){
  checkQuote(q,key,asset,amount)
  if(!ui.connected||ui.preview){
    const live=tradeLink('#f4c29cb54a5328d7-'+asset+'-'+amount+'-'+bps)
    const pane=sheet(t('reviewSwap'),body+(ui.preview?'':btn('connectTrade','adena','wallet','main wide'))+
      live+'<a class="'+(ui.preview&&!live?'main':'secondary')+' wide" href="#lab">'+practice+icon('right')+'</a>')
    on('connectTrade',openIdentity)
    return pane
  }
  const builder=()=>{
    if(!current()||ui.preview)throw Error('expired')
    if(!ui.connected||ui.address!==who)throw Error('walletChanged')
    return plan(q,who,key,asset,amount,now(),bps)
  }
  const request=builder(),funds=ui.account?.[asset.toLowerCase()]
  if(funds==null||BigInt(funds)<BigInt(q.in)||!ui.account?.gnot||BigInt(ui.account.gnot)===0n)throw Error('shortBalance')
  const pane=sheet(t('reviewSwap'),body+msg('approval')+'<details class="notes"><summary>'+t('messages')+' · 2</summary><pre>'+esc(JSON.stringify(request.messages,null,2))+'</pre></details>'+
    warn(key==='main'?'realMoney':'testMoney')+msg('feeReview')+btn('submitSwap','walletReview','wallet','main wide'))
  on('submitSwap',()=>{
    if(pane!==ui.sheet||ui.busy)return
    if(!current()||now()>q.time+45||ui.preview)return expire()
    if(!ui.connected||ui.address!==who)return sheet(t('reviewSwap'),warn('walletChanged'))
    walletSubmit(builder,()=>window.dispatchEvent(new Event('after-trade')))
  })
  return pane
}

// Both shortcut assets have six decimals. A partial unit is never spendable,
// and native GNOT for network fees is a different balance.
export function balanceButtons(input,asset,change){
  function amount(share){
    const account=ui.account,balance=account?.[asset.toLowerCase()]
    if(!input.isConnected||!ui.address||account?.address!==ui.address||account.chain!==chainId()||
      typeof balance!=='string'||!/^[1-9]\d{0,18}$/.test(balance)||BigInt(balance)>9223372036854775807n)return ''
    const size=BigInt(balance)*BigInt(share)/100n
    const digits=String(size).padStart(7,'0')
    const raw=digits.slice(0,-6)+'.'+digits.slice(-6)
    try{units(raw);return raw}catch{return ''}
  }
  let group=$('sellShares')
  if(!group){
    group=document.createElement('div')
    group.id='sellShares'
    group.setAttribute('role','group')
    group.setAttribute('aria-label',t('balance')+' · '+asset)
    for(const share of [25,50,75,100]){
      const button=document.createElement('button')
      button.dataset.share=share
      if(share===100)button.id='sellMax'
      button.textContent=share===100?t('maximum'):number(share/100,{style:'percent'})
      button.onclick=()=>{
        const raw=amount(share)
        if(!raw)return
        input.value=raw
        change()
      }
      group.append(button)
    }
    input.closest('.trade-field').append(group)
  }
  // Preserve keyboard focus when the account refreshes.
  for(const button of group.children)button.disabled=!amount(button.dataset.share)
}
