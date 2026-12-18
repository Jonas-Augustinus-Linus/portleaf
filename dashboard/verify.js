// Local parsing and byte comparison. Only an explicit check sends a validated public lookup key.
import {t,ui,esc,btn,icon,line,msg,warn,waiting,api,value,number} from './widgets.js'
import {unpackHash,chains,receiptVersion} from './connect.js'
import {compareFile} from './fingerprint.js'
import {checkLocalReceipt} from './reference.js'

const isId=x=>Number.isSafeInteger(x)&&x>0&&x<1e12
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const canonical=obj=>JSON.stringify(obj,null,2)
const native='gno.land/r/demo/portleaf/v1'
const lab='gno.land/r/demo/portleaf'

function identity(r){
  if(['portleaf.gno.v1','portleaf.gno.v2','portleaf.gno.v3'].includes(r?.format)){
    const chain=r.chain==='gnoland-1'?'main':r.chain==='onyx-1'?'onyx':null
    if(chain&&unpackHash(r.hash)===r.hash)return {kind:'public',caption:chains[chain],lookup:r.hash,chain}
  }
  if(r?.network==='dev'&&r.realm===native&&isId(r.invoice?.id)&&r.invoice.status==='paid'&&hex(r.invoice.reference)){
    return {kind:'invoice',caption:'dev · Portleaf',lookup:r.invoice.id}
  }
  if(r?.format==='portleaf.swap.v1'&&r.chain==='dev'&&r.realm===lab&&isId(r.id)){
    return {kind:'swap',caption:'dev · PORT / TIDE',lookup:r.id}
  }
  throw Error()
}

async function reference(key,format){
  if(key.kind==='public'){
    const row=await api('record',{chain:key.chain,hash:key.lookup})
    if(row.hash!==key.lookup||row.chain!==chains[key.chain]||typeof row.ok!=='boolean')throw Error()
    return receiptVersion(row,format)
  }
  const path=key.kind==='invoice'?'/native/proof/':'/api/record/'
  const source=await fetch(path+key.lookup,{cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(20000)})
  if(!source.ok)throw Error()
  const row=await source.json()
  if(key.kind==='invoice'){
    if(row.network!=='dev'||row.realm!==native||row.invoice?.id!==key.lookup||row.invoice.status!=='paid'||
       row.invoice.height!==row.height||!hex(row.hex)||unpackHash(row.hex)!==row.hash)throw Error()
    return row
  }
  if(row?.id!==key.lookup)throw Error()
  return {format:'portleaf.swap.v1',chain:'dev',realm:lab,id:row.id,owner:row.owner,asset:row.asset,amount:row.amount,out:row.out}
}

export async function inspect(file,out,open){
  if(!file||file.size>65536||!file.size)throw Error()
  const data=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())
  const obj=JSON.parse(data)
  // Require the app export format to avoid silent duplicate keys and numerical coercion.
  if(canonical(obj)!==data)throw Error()
  const key=identity(obj)
  if(!out.isConnected)return
  out.innerHTML=line('networkLabel',key.caption)+'<code>'+esc(key.lookup)+'</code>'+msg('vSend')+
      btn('compareReceipt','vCheck','check','secondary wide')+'<div id="compareState" role="status"></div>'
  const button=out.querySelector('button'),result=out.querySelector('#compareState')
  button.onclick=async()=>{
    button.disabled=true
    result.dataset.result='loading'
    result.innerHTML=waiting('verifying')
    try{
      const ref=await reference(key,obj.format)
      if(key.kind==='invoice')await checkLocalReceipt(ref)
      if(!out.isConnected)return
      if(canonical(ref)!==data){
        result.dataset.result='mismatch'
        result.innerHTML=warn('vMismatch')
        return
      }
      result.dataset.result='match'
      // An exact file match can describe a failed transaction.
      const failed=key.kind==='public'&&!ref.ok
      const outcome=key.kind==='public'?line('outcome','<span class="'+(failed?'bad':'ok')+'">'+t(failed?'failed':'confirmed')+'</span>'):''
      result.innerHTML=outcome+'<div class="verified'+(failed?' receiptFailed':'')+'">'+icon(failed?'info':'check')+t('vMatch')+'</div>'
      if(key.kind==='public'){
        result.insertAdjacentHTML('beforeend',line('blockNumber','#'+number(ref.height))+btn('readVerified','details','receipt','text-button'))
        result.querySelector('#readVerified').onclick=()=>open(key.lookup,key.chain)
      }else if(key.kind==='invoice'){
        const row=ref.invoice
        result.insertAdjacentHTML('beforeend',line('nAmount',value(row.ugnot)+' GNOT')+line('blockNumber','dev · #'+number(ref.height))+
           '<a class="go" href="/?lang='+ui.lang+'&amp;bill='+key.lookup+'&amp;ref='+row.reference+'#native">'+t('details')+icon('more')+'</a>')
        if(row.file&&hex(row.sha256))compareFile(result,row.sha256)
      }else{
        result.insertAdjacentHTML('beforeend',line('payOut',number(ref.amount)+' '+esc(ref.asset))+line('paidIn',number(ref.out)+' '+(ref.asset==='PORT'?'TIDE':'PORT')))
      }
    }catch{
      result.dataset.result='unverified'
      result.innerHTML=warn('vUnavailable')
      button.disabled=false
    }
  }
}
