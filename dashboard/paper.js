// Print only an already checked record. Never requery the wallet, attachment or ledger.
import {t,ui,number,value,icon,storageLines} from './widgets.js'
import {unpackHash,chains} from './chain-data.js'

let loaded
function layout(){
  if(!loaded)loaded=new Promise((ok,no)=>{
    const link=document.createElement('link')
    link.rel='stylesheet'
    link.href='/paper.css'
    link.onload=ok
    link.onerror=()=>{link.remove();loaded=null;no(Error())}
    document.head.append(link)
  })
  return loaded
}
const node=(tag,cls='',label='')=>{
  const el=document.createElement(tag)
  if(cls)el.className=cls
  el.textContent=label
  return el
}
const utc=time=>new Date(time).toISOString().slice(0,19).replace('T',' ')+' UTC'
function row(list,k,text,mono=false){
  const group=node('div','p-line')
  group.append(node('dt','',t(k)),node('dd',mono?'p-mono':'',text))
  list.append(group)
}
function stamp(page,k,text){
  const block=node('div','p-hash')
  block.append(node('div','',t(k)),node('div','p-mono',text))
  page.append(block)
}
function paper(heading,network,summary,status,ok){
  const page=node('article','p-record')
  const top=node('div','p-top')
  const name=node('div','p-name','Portleaf')
  const mark=document.createElementNS('http://www.w3.org/2000/svg','svg')
  mark.setAttribute('viewBox','0 0 36 36')
  mark.setAttribute('aria-hidden','true')
  for(const [d,color]of [['M2 25 19 2v23Z','#087563'],['M22 8 34 25H22Z','#2262b4'],['M2 28h32l-5 5H7Z','#112e47']]){
    const shape=document.createElementNS(mark.namespaceURI,'path')
    shape.setAttribute('fill',color)
    shape.setAttribute('d',d)
    mark.append(shape)
  }
  name.prepend(mark)
  top.append(name,node('div','p-net',network))
  const head=node('div','p-intro')
  head.append(node('h2','',heading),node('strong',ok?'p-success':'p-failed',status))
  const fields=node('dl','p-fields')
  page.append(top,head,node('div','p-amount',summary),fields)
  return {page,fields}
}

async function nativeRecord(r){
  const {checkLocalReceipt}=await import('./reference.js')
  const p=await checkLocalReceipt(r)
  if(Math.floor(Date.parse(r.time)/1000)!==p.paid)throw Error()
  const {page,fields}=paper(t('paperTest')+' #'+p.id,t('nTest'),value(p.ugnot)+' GNOT',t('nPaid'),true)
  row(fields,'nDate',utc(p.paid*1000))
  row(fields,'blockNumber','dev · #'+number(r.height))
  row(fields,'application',r.realm,true)
  row(fields,'sender',p.payer,true)
  row(fields,'recipient',p.recipient,true)
  row(fields,'nDoc',p.file?'v'+p.revision+' · '+p.file:t('nNone'),!!p.file)
  if(p.file)stamp(page,'SHA-256',p.sha256)
  stamp(page,'nRef',p.reference)
  stamp(page,'paperHash',r.hex)
  page.append(node('p','p-source',t('nCheck')),node('p','p-limit',t('paperLimit')))
  return page
}

function publicRecord(r){
  if(r.format!=='portleaf.gno.v3'||![chains.main,chains.onyx].includes(r.chain)||unpackHash(r.hash)!==r.hash||
    r.checks?.txHashMatch!==true||r.checks.executionMatch!==true||r.checks.gasMatch!==true||typeof r.ok!=='boolean')throw Error()
  const hash=Array.from(atob(r.hash),v=>v.charCodeAt(0).toString(16).padStart(2,'0')).join('')
  const s=r.ok&&r.checks.swap
  const attached=/^[0-9]+ugnot$/.test(r.coins||'')?value(r.coins.slice(0,-5))+' GNOT':r.coins
  const summary=s?value(s.in)+' '+s.from+' → '+value(s.out)+' '+s.to:
    r.ok&&r.app==='bank.send'&&attached?attached:t('receipt')
  const network=t(r.chain===chains.main?'mainnet':'testnet')+' · '+r.chain
  const {page,fields}=paper(t('paperPublic'),network,summary,t(r.ok?'confirmed':'failed'),r.ok)
  row(fields,'rWhen',utc(r.blockTime))
  row(fields,'blockNumber','#'+number(r.height))
  row(fields,'application',r.app,true)
  row(fields,'action',r.action,true)
  if(r.signer)row(fields,'sender',r.signer,true)
  if(r.to)row(fields,'recipient',r.to,true)
  if(attached)row(fields,'attached',attached)
  if(s)row(fields,'fill',s.event+' · '+s.source,true)
  row(fields,'gasFee',value(r.fee)+' GNOT')
  for(const [k,text] of storageLines(r.checks.storage))row(fields,k,text)
  row(fields,'aGas',number(r.gas))
  row(fields,'messages',number(r.messages))
  stamp(page,'paperHash',hash)
  page.append(node('p','p-source',t('hashScope')+(r.checks.storage?.unlocked!=='0'?' '+t('sScope'):'')),node('p','p-limit',t('paperNote')))
  return page
}

export async function preview(item,origin){
  const version=ui.version,lang=ui.lang
  const [record]=await Promise.all([item.network==='dev'?nativeRecord(item):publicRecord(item),layout()])
  if(!origin.isConnected||ui.version!==version||ui.lang!==lang||document.getElementById('paperPreview'))return
  const modal=node('dialog')
  modal.id='paperPreview'
  modal.setAttribute('aria-label',t('paper'))
  const controls=node('div','p-controls')
  const print=node('button','main',t('paperSave')),close=node('button','icon')
  print.id='paperPrint'
  close.id='paperClose'
  close.setAttribute('aria-label',t('close'))
  close.innerHTML=icon('close')
  controls.append(print,close)
  modal.append(controls,node('p','p-guide',t('paperHint')),record)
  // Keep the same semantic record for screen readers and tagged PDF output.
  record.id='paperOutput'
  const previousTitle=document.title
  const printTitle='Portleaf · '+record.querySelector('h2').textContent+' · '+(item.chain||'dev')+'-'+item.height
  const dismiss=()=>modal.close()
  const clear=()=>{
    window.removeEventListener('hashchange',dismiss)
    window.removeEventListener('pagehide',dismiss)
    document.body.classList.remove('show-paper')
    if(document.title===printTitle)document.title=previousTitle
    modal.remove()
    if(origin.isConnected)origin.focus({preventScroll:true})
  }
  print.onclick=()=>window.print()
  close.onclick=dismiss
  modal.onclose=clear
  window.addEventListener('hashchange',dismiss)
  window.addEventListener('pagehide',dismiss)
  document.title=printTitle
  document.body.append(modal)
  document.body.classList.add('show-paper')
  try{modal.showModal()}catch(e){clear();throw e}
}
