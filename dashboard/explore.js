import {featureCSS,$,ui,t,esc,on,icon,btn,sheet,line,msg,number,formatTime,value,appName,copy,cut} from './widgets.js'
import {showReceipt} from './wallet.js'
import {unpackHash} from './chain-data.js'

// Each transaction has one primary action. The server ranks at most six groups
// across all matching transactions, even when only one page of rows is shown.
function leaders(d,app){
  const groups=app<0?d.apps:d.actions
  const remaining=d.count-groups.reduce((sum,row)=>sum+row.count,0)
  const share=n=>number(n)+' · '+number(n/d.count,{style:'percent',maximumFractionDigits:2})
  const rest={en:'Remaining transactions',ko:'나머지 거래',fr:'Autres transactions',de:'Weitere Transaktionen',es:'Otras transacciones'}
  return '<div class="aLeaders">'+groups.map(a=>{
    const name=esc(app<0?appName(a.name):a.name)
    const meter='<meter aria-hidden="true" min="0" max="'+esc(d.count)+'" value="'+esc(a.count)+'"></meter>'
    const content='<span class="truncate">'+name+meter+'</span><b>'+share(a.count)+'</b>'
    return app<0?'<button data-filter="'+esc(a.key)+'">'+content+icon('more',14)+'</button>':'<div>'+content+'</div>'
  }).join('')+(remaining>0?'<div><span>'+rest[ui.lang]+'</span><b>'+share(remaining)+'</b></div>':'')+'</div>'
}

// Equal transfers can share a block and even an abbreviated hash. The index
// identifies the row within the block. Both actions use the complete hash.
function transaction(row,i){
  const block='#'+number(row.height),index=number(row.index)
  const position=esc(t('blockNumber')+' '+block+' · '+t('txShort')+' '+index)
  const hash=unpackHash(row.hash)
  const coins=/^[0-9]+ugnot$/.test(row.coins||'')?value(row.coins.slice(0,-5))+' GNOT':''
  const short=cut(hash,4,3)
  const label=esc(t('copy')+' · '+t('paperHash'))+' · '+position
  return '<div class="aEntry"><button class="ledger" data-i="'+i+'">'+
    '<span><b class="truncate">'+esc(appName(row.app))+'</b><small class="truncate">'+esc(row.action)+'</small>'+
    '<small title="'+position+'"><span class="sr-only">'+position+'</span><span aria-hidden="true">'+block+':'+index+'</span></small></span>'+
    '<span>'+(coins?'<b>'+coins+'</b>':'')+'<small class="'+(row.ok?'ok':'bad')+'">'+t(row.ok?'confirmed':'failed')+'</small>'+
    '<small>'+formatTime(row.time)+'</small></span>'+icon('more',14)+'</button>'+
    '<button class="aCopy" id="aCopy'+i+'" aria-live="polite" aria-label="'+short+' · '+label+'" title="'+label+' · '+hash+'">'+
    icon('copy',16)+'<small>'+short+'</small></button></div>'
}

// The chart loads this sheet only after a user selects a range or an app.
export function show(d,options,restore){
  const {key,app,slot,page,failed,step,stat}=options
  const version=ui.version
  featureCSS('details')
  const named=d.app?esc(d.app):''
  const times=d.count?line('aSpan',formatTime(d.first,true)+' – '+formatTime(d.last,true)):''
  const start=page*8 // Activity.PAGE in hub/activity.py
  const range=d.count&&d.entries.length?line('transactions',number(start+1)+'–'+number(start+d.entries.length)+' / '+number(d.count)):''
  sheet(d.app?appName(d.app):t('aExplore'),
    '<div class="aInterval">'+(slot>0?btn('aEarlier','aEarlier','','text-button'):'')+
    '<span>#'+number(d.start)+' – #'+number(d.end)+'</span>'+
    (slot>=0&&slot<23?btn('aLater','aLater','','text-button'):'')+'</div>'+
    (d.app?'<div class="aPath"><code>'+named+'</code>'+btn('aAllApps','aAllApps','','text-button')+'</div>':'')+
    '<div class="segment tab-switch"><button id="aAllTx" aria-pressed="'+!failed+'">'+t('aAll')+' · '+number(d.size)+'</button>'+
    '<button id="aFailed" aria-pressed="'+failed+'">'+t('aFailed')+' · '+number(d.failed)+'</button></div>'+
    (d.count?'<div class="stats aStats">'+stat('transactions',number(d.count))+stat('addresses',number(d.wallets))+
    stat('aGas',number(BigInt(d.gas)))+stat('aSend',value(d.bankSent))+'</div>'+line('totalGas',value(d.fees)+' GNOT')+times+
    '<h3>'+t(d.app?'aActions':'aApps')+'</h3>'+leaders(d,app)+range+
    '<div id="detailRows">'+(d.entries.map(transaction).join('')||msg('noMatches'))+'</div>'+
    '<div class="aPages">'+(page?btn('aNewer','nNewer','','text-button'):'')+(d.more?btn('aOlder','nOlder','','text-button'):'')+'</div>'+
    msg('aDirect'):msg('quiet')))
  on('aEarlier',()=>step({slot:slot-1}))
  on('aLater',()=>step({slot:slot+1}))
  on('aAllApps',()=>step({app:-1}))
  on('aAllTx',()=>step({failed:false}))
  on('aFailed',()=>step({failed:true}))
  on('aOlder',()=>step({page:page+1}))
  on('aNewer',()=>step({page:page-1}))
  for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>step({app:Number(b.dataset.filter)})
  const modal=$('sheet')
  let focus=$('sheetTitle')
  focus.tabIndex=-1
  for(const button of modal.querySelectorAll('#detailRows [data-i]')){
    const i=Number(button.dataset.i),hash=d.entries[i].hash
    copy('aCopy'+i,hash)
    button.onclick=()=>{
      const top=modal.scrollTop
      // The server may have evicted this snapshot while the receipt was open.
      // Return locally. A deliberate filter or page change still uses step().
      showReceipt(hash,key,()=>{
        if(ui.key===key&&ui.version===version)show(d,options,{hash,top})
      })
    }
    if(restore?.hash===hash)focus=button
  }
  if(restore)modal.scrollTop=restore.top
  focus.focus({preventScroll:true})
  if(restore)focus.scrollIntoView({block:'nearest',behavior:'instant'})
}
