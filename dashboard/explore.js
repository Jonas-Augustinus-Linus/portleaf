import {featureCSS,$,t,esc,on,icon,btn,sheet,line,msg,number,formatTime,value,appName} from './widgets.js'
import {renderRows} from './wallet.js'

// The chart loads this sheet only after a user selects a range or an app.
export function show(d,{key,app,slot,page,failed,again,step,stat}){
  featureCSS('details')
  const options=(app<0?d.apps:d.actions)
  const named=d.app?esc(d.app):''
  const times=d.count?line('aSpan',formatTime(d.first)+' – '+formatTime(d.last)):''
  sheet(d.app?appName(d.app):t('aExplore'),
    '<div class="aInterval">'+(slot>0?btn('aEarlier','aEarlier','','text-button'):'')+
    '<span>#'+number(d.start)+' – #'+number(d.end)+'</span>'+
    (slot>=0&&slot<23?btn('aLater','aLater','','text-button'):'')+'</div>'+
    (d.app?'<div class="aPath"><code>'+named+'</code>'+btn('aAllApps','aAllApps','','text-button')+'</div>':'')+
    '<div class="segment tab-switch"><button id="aAllTx" aria-pressed="'+!failed+'">'+t('aAll')+' · '+number(d.size)+'</button>'+
    '<button id="aFailed" aria-pressed="'+failed+'">'+t('aFailed')+' · '+number(d.failed)+'</button></div>'+
    (d.count?'<div class="stats aStats">'+stat('transactions',number(d.count))+stat('addresses',number(d.wallets))+
    stat('aGas',number(BigInt(d.gas)))+stat('aSend',value(d.bankSent))+'</div>'+line('totalGas',value(d.fees)+' GNOT')+times+
    '<h3>'+t(d.app?'aActions':'aApps')+'</h3><div class="aLeaders">'+options.map(a=>{
      const content='<span class="truncate">'+esc(app<0?appName(a.name):a.name)+'</span><b>'+number(a.count)+'</b>'
      return app<0?'<button data-filter="'+a.key+'">'+content+icon('more',14)+'</button>':'<div>'+content+'</div>'
    }).join('')+'</div><div id="detailRows"></div>'+
    '<div class="nRow">'+(page?btn('aNewer','nNewer','','text-button'):'')+(d.more?btn('aOlder','nOlder','','text-button'):'')+'</div>'+
    msg('aDirect'):msg('quiet')))
  on('aEarlier',()=>step({slot:slot-1}))
  on('aLater',()=>step({slot:slot+1}))
  on('aAllApps',()=>step({app:-1}))
  on('aAllTx',()=>step({failed:false}))
  on('aFailed',()=>step({failed:true}))
  on('aOlder',()=>step({page:page+1}))
  on('aNewer',()=>step({page:page-1}))
  for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>step({app:Number(b.dataset.filter)})
  if(d.count)renderRows($('detailRows'),d.entries,key,again)
}
