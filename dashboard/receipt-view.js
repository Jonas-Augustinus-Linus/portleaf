import {featureCSS,strings,scaled,$,ui,t,esc,on,icon,btn,sheet,closeSheet,line,nav,warn,msg,waiting,chainId,api,err,number,formatTime,value,appName,copy,saveBlob,invoke,printButton,storageLines} from './widgets.js'
import {address,unpackHash,chains,receiptVersion} from './connect.js'

export function lookup(){
  featureCSS('details')
  sheet(t('lookup'),'<p class="hint" id="hashHint">'+t('hashHint')+'</p><label class="input-label">'+t('paperHash')+' · '+chainId()+'<input id="hashBox" class="entry mono" maxlength="70" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="hashHint hashIssue"></label><div id="hashIssue" role="alert"></div>'+btn('findTx','lookup','search','main wide')+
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
  const input=$('hashBox')
  input.focus()
  on('findTx',()=>{
    // CSV exports prefix hex with 0x. A valid Base64 hash can start with the same characters.
    const raw=input.value.trim().replace(/^0x(?=[a-f0-9]{64}$)/i,'')
    try{showReceipt(unpackHash(raw))}
    catch{
      $('hashIssue').innerHTML=warn('badHash')
      input.setAttribute('aria-invalid','true')
      input.focus()
    }
  })
  on('hashBox',()=>{input.removeAttribute('aria-invalid');$('hashIssue').replaceChildren()},'input')
  on('hashBox',e=>{if(e.key==='Enter'&&!e.isComposing)$('findTx').click()},'keydown')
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
    '</summary><pre tabindex="0">'+esc(paid.path)+'\n→ '+esc(received.path)+'</pre></details>'+msg('oTxScope')+'</div>'
}

function receiptSheet(body){
  sheet(t('receipt'),body)
  // The previously focused input or button has been replaced in the open dialog.
  const heading=$('sheetTitle')
  heading.tabIndex=-1
  heading.focus({preventScroll:true})
}

const balanceLabels={
  en:['View balance','Back to receipt'],ko:['잔액 한 번 조회','영수증으로 돌아가기'],
  de:['Guthaben ansehen','Zurück zum Beleg'],fr:['Voir le solde','Retour au reçu'],
  es:['Ver saldo','Volver al recibo']
}
function participant(role,who,duplicate=false){
  if(!who)return ''
  const label=balanceLabels[ui.lang][0]
  const action=duplicate||!address(who)?'':
    '<button type="button" class="text-button" id="balance-'+role+'" aria-label="'+esc(label+' · '+t(role))+'">'+
      icon('eye')+label+'</button><span id="issue-'+role+'" role="alert"></span>'
  return line(role,'<code class="rAddress">'+esc(who)+'</code>'+action)
}

// Reuse the checked receipt and its handlers. Returning needs no new record read.
function bindBalance(role,who,key){
  on('balance-'+role,async event=>{
    const button=event.currentTarget,issue=$('issue-'+role),ticket=ui.sheet
    if(button.hasAttribute('aria-busy'))return
    button.setAttribute('aria-busy','true')
    issue.textContent=''
    try{
      const {peek}=await import('./finder.js')
      if(ticket!==ui.sheet||!button.isConnected)return
      const scroll=$('sheet').scrollTop
      const contents=[...$('sheetBody').childNodes]
      peek(who,key,()=>{
        sheet(t('receipt'),'')
        $('sheetBody').replaceChildren(...contents)
        $('sheet').scrollTop=scroll
        button.focus({preventScroll:true})
      },balanceLabels[ui.lang][1])
    }catch(e){issue.textContent=t(err(e))}
    finally{button.removeAttribute('aria-busy')}
  })
}

export async function showReceipt(hash,key=ui.key,back=null,backLabel='aBack'){
  featureCSS('details')
  const v=sheet(t('receipt'),waiting('verifying'))
  const returnButton=back?'<button id="toDetail" class="text-button">'+esc(t(backLabel))+'</button>':''
  try{
    const dex=ui.view==='dex'
    const result=await api('record',dex?{chain:key,hash,view:'pool'}:{chain:key,hash})
    const row=dex&&result.record?result.record:result
    let extra=''
    if(dex&&row.ok&&result.record&&result.route&&v===ui.sheet){
      try{await strings('orders');extra=routeSummary(result.route)}catch{}
    }
    if(v!==ui.sheet)return
    if(row.hash!==hash||row.chain!==chains[key]||typeof row.ok!=='boolean')throw Error('mismatch')
    receiptVersion(row,'portleaf.gno.v3')
    const swap=row.ok&&row.checks.swap
    const fill=extra||(swap?'<div class="filledSwap"><small>'+t('fill')+'</small>'+line('payOut',value(swap.in)+' '+esc(swap.from))+
      line('paidIn',value(swap.out)+' '+esc(swap.to))+'</div>':'')
    const data=JSON.stringify(row,null,2),name='Gno-'+row.chain+'-'+row.height+'-'+row.index+'.txt'
    // The node can also corroborate a failed execution. Show the actual outcome first.
    const test=row.chain===chains.onyx
    receiptSheet(returnButton+
      line('outcome','<span class="'+(row.ok?'ok':'bad')+'">'+t(row.ok?'confirmed':'failed')+'</span>')+
      line('networkLabel',t(test?'testnet':'mainnet')+' · '+esc(row.chain))+(test?msg('testMoney'):'')+
      line('application',esc(appName(row.app)))+line('action',esc(row.action))+
      fill+line('aGas',number(row.gas))+line('gasFee',value(row.fee)+' GNOT')+
      storageLines(row.checks.storage).map(([k,v])=>line(k,esc(v))).join('')+line('messages',number(row.messages))+
      participant('sender',row.signer)+participant('recipient',row.to,row.to===row.signer)+
      (row.coins?line('attached',/^[0-9]+ugnot$/.test(row.coins)?value(row.coins.slice(0,-5))+' GNOT':esc(row.coins)):'')+
      line('blockNumber','#'+number(row.height)+' · '+formatTime(Date.parse(row.blockTime)/1000,true))+
      '<div class="receiptID"><code>'+esc(hash)+'</code><button id="copyHash" aria-label="'+t('copy')+' · '+t('paperHash')+'">'+icon('copy')+'</button></div>'+
      '<div class="verified'+(row.ok?'':' receiptFailed')+'">'+icon(row.ok?'check':'info')+t('included')+'</div>'+
      (row.messages>1?msg('classify'):'')+
      '<details class="notes"><summary>'+t('details')+'</summary><pre tabindex="0">'+esc(data)+'</pre></details>'+
      msg('hashScope')+(row.checks.storage&&(row.checks.storage.locked!=='0'||row.checks.storage.unlocked!=='0')?msg('sScope'):'')+'<div class="group">'+btn('downloadReceipt','download','save','secondary')+btn('printReceipt','paper','receipt','secondary')+(ui.preview?'':btn('sendReceipt','telegram','send','secondary'))+
      btn('rLink','rLink','link','secondary')+btn('keepReceipt','saveDrive','drive')+'</div><div id="receiptStatus" role="status"></div>')
    if(back)on('toDetail',back)
    bindBalance('sender',row.signer,key)
    bindBalance('recipient',row.to,key)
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
        // A balance preview can temporarily detach the original receipt.
        if(!button.isConnected){button.disabled=false;return}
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
      receiptSheet(returnButton+warn(err(e))+line('networkLabel',esc(chains[key]))+
        '<code>'+esc(hash)+'</code><div class="group">'+btn('again','retry','refresh','secondary')+'</div>')
      if(back)on('toDetail',back)
      on('again',()=>showReceipt(hash,key,back,backLabel))
    }
  }
}
