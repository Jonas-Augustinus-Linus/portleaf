import {featureCSS,strings,scaled,$,ui,t,esc,on,icon,btn,sheet,closeSheet,line,nav,warn,msg,waiting,chainId,api,err,number,formatTime,value,appName,copy,saveBlob,invoke,printButton,storageLines} from './widgets.js'
import {unpackHash,chains,receiptVersion} from './connect.js'

export function lookup(){
  featureCSS('details')
  sheet(t('lookup'),msg('hashHint')+'<label class="input-label">'+chainId()+'<input id="hashBox" class="entry mono" maxlength="70" spellcheck="false" autocomplete="off"></label><div id="hashIssue"></div>'+btn('findTx','lookup','search','main wide')+
    '<hr><label for="receiptFile" class="input-label">'+t('vSelect')+'</label>'+msg('vHint')+'<input type="file" id="receiptFile" class="entry" accept=".txt,.json,application/json,text/plain"><div id="receiptFileResult" role="status"></div>'+
    '<a class="go" id="offlineTool" href="/Portleaf-offline.html" download="Portleaf-offline.html">'+icon('save',16)+t('vOffline')+'</a>')
  on('receiptFile',async e=>{
    const file=e.currentTarget.files[0],result=$('receiptFileResult')
    result.replaceChildren()
    if(!file)return
    const out=document.createElement('div')
    result.appendChild(out)
    try{
      const verify=await import('./verify.js')
      if(out.isConnected)await verify.inspect(file,out,showReceipt)
    }catch{out.innerHTML=warn('vBad')}
  },'change')
  $('hashBox').focus()
  on('findTx',()=>{
    try{showReceipt(unpackHash($('hashBox').value.trim()))}
    catch{$('hashIssue').innerHTML=warn('badHash')}
  })
  on('hashBox',e=>{if(e.key==='Enter')$('findTx').click()},'keydown')
}

// Optional DEX presentation. Saved proofs always keep their original bytes.
function routeSummary(route){
  const {paid,received,fee,legs}=route
  const amount=(a,n=a.amount)=>a.decimals==null?
    scaled(n,0)+' '+esc(a.label)+' · '+t('oAtomic'):scaled(n,a.decimals)+' '+esc(a.label)
  return '<div class="filledSwap" id="settledRoute"><small>'+t('fill')+'</small>'+
    line('payOut',amount(paid))+line('paidIn',amount(received))+
    (fee?line('oFeePaid',amount(received,fee)):'')+line('oLegs',number(legs))+
    '<details class="notes"'+(paid.decimals==null||received.decimals==null?' open':'')+'><summary>'+t('oPaths')+
    '</summary><pre>'+esc(paid.path)+'\n→ '+esc(received.path)+'</pre></details>'+msg('oTxScope')+'</div>'
}

export async function showReceipt(hash,key=ui.key,back=null){
  featureCSS('details')
  const v=sheet(t('receipt'),waiting('verifying'))
  try{
    const dex=ui.view==='dex'
    const result=await api('record',dex?{chain:key,hash,view:'pool'}:{chain:key,hash})
    const row=dex&&result.record?result.record:result
    let extra=''
    if(dex&&row.ok&&result.record&&result.route&&v===ui.sheet){
      try{await strings('orders');extra=routeSummary(result.route)}catch{}
    }
    if(v!==ui.sheet)return
    if(row.hash!==hash||row.chain!==chains[key])throw Error('mismatch')
    receiptVersion(row,'portleaf.gno.v3')
    const swap=row.checks.swap
    const fill=extra||(swap?'<div class="filledSwap"><small>'+t('fill')+'</small>'+line('payOut',value(swap.in)+' '+esc(swap.from))+
      line('paidIn',value(swap.out)+' '+esc(swap.to))+'</div>':'')
    const data=JSON.stringify(row,null,2),name='Gno-'+row.chain+'-'+row.height+'-'+row.index+'.txt'
    sheet(t('receipt'),(back?btn('toDetail','aBack','','text-button'):'')+'<div class="verified">'+icon('check')+t('included')+'</div>'+
      '<div class="receiptID"><code>'+esc(hash)+'</code><button id="copyHash" aria-label="'+t('copy')+'">'+icon('copy')+'</button></div>'+
      line('networkLabel',row.chain)+line('blockNumber','#'+number(row.height)+' · '+formatTime(Date.parse(row.blockTime)/1000,true))+
      line('outcome','<span class="'+(row.ok?'ok':'bad')+'">'+t(row.ok?'confirmed':'failed')+'</span>')+
      line('application',esc(appName(row.app)))+line('action',esc(row.action))+
      fill+line('aGas',number(row.gas))+line('gasFee',value(row.fee)+' GNOT')+
      storageLines(row.checks.storage).map(([k,v])=>line(k,esc(v))).join('')+line('messages',number(row.messages))+
      (row.signer?line('sender','<code class="rAddress">'+esc(row.signer)+'</code>'):'')+
      (row.to?line('recipient','<code class="rAddress">'+esc(row.to)+'</code>'):'')+
      (row.coins?line('attached',/^[0-9]+ugnot$/.test(row.coins)?value(row.coins.slice(0,-5))+' GNOT':esc(row.coins)):'')+
      '<details class="notes"><summary>'+t('details')+'</summary><pre>'+esc(data)+'</pre></details>'+
      msg('hashScope')+(row.checks.storage&&(row.checks.storage.locked!=='0'||row.checks.storage.unlocked!=='0')?msg('sScope'):'')+'<div class="group">'+btn('downloadReceipt','download','save','secondary')+btn('printReceipt','paper','receipt','secondary')+(ui.preview?'':btn('sendReceipt','telegram','send','secondary'))+
      btn('rLink','rLink','link','secondary')+btn('keepReceipt','saveDrive','drive')+'</div><div id="receiptStatus" role="status"></div>')
    if(back)on('toDetail',back)
    copy('copyHash',hash)
    const hex=Array.from(atob(hash),ch=>ch.charCodeAt(0).toString(16).padStart(2,'0')).join('')
    copy('rLink',location.origin+'/?lang='+ui.lang+'&chain='+key+'#tx/'+hex)
    printButton('printReceipt',row)
    on('downloadReceipt',()=>saveBlob(name,data))
    on('keepReceipt',()=>{
      closeSheet()
      ui.importFile=new File([data],name,{type:'text/plain'})
      invoke('drive')
    })
    on('sendReceipt',async e=>{
      const button=e.currentTarget,out=$('receiptStatus')
      button.disabled=true
      try{
        const status=await api('alerts/status',{})
        if(!button.isConnected)return
        if(!status.linked||!status.ready){
          out.innerHTML=msg('linkFirst')+nav('alerts')
          return
        }
        out.innerHTML=msg('shareNotice')+btn('deliver','sendNow','send','secondary')
        on('deliver',async()=>{
          out.innerHTML=waiting()
          try{
            await api('alerts/send',{chain:key,hash})
            out.innerHTML='<p class="success">'+icon('check')+t('sent')+'</p>'
          }catch(e){out.innerHTML=warn(err(e))}
        })
      }catch(e){out.innerHTML=warn(err(e))}
    })
  }catch(e){
    if(v===ui.sheet){
      sheet(t('receipt'),warn(err(e))+'<code>'+esc(hash)+'</code><div class="group">'+btn('again','retry','refresh','secondary')+'</div>')
      on('again',()=>showReceipt(hash,key))
    }
  }
}
