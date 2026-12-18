import {address,chains} from './chain-data.js'

export const $=id=>document.getElementById(id)
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const cut=(s,n=7,m=5)=>s&&s.length>n+m+1?s.slice(0,n)+'…'+s.slice(-m):s
export const languages=['en','ko','fr','de','es']
// Language controls number formatting. Only an explicit choice changes the unit.
export const currencies='usd eur jpy gbp krw cny chf cad aud hkd sgd inr brl twd mxn'.split(' ')
let currency='usd'
try{
  const saved=localStorage.getItem('leaf.currency')
  if(currencies.includes(saved))currency=saved
}catch{}
export const displayCurrency=()=>currency
export function chooseCurrency(iso){
  if(currencies.includes(iso)){
    currency=iso
    try{localStorage.setItem('leaf.currency',iso)}catch{}
  }
  return currency
}
export const currencySelect=()=>'<select id="currency" aria-label="'+t('currency')+'">'+currencies.map(k=>
  '<option value="'+k+'"'+(k===currency?' selected':'')+'>'+k.toUpperCase()+'</option>').join('')+'</select>'
export const query=new URLSearchParams(location.search)
function saveData(){
  const requested=query.get('lite')
  if(['0','1'].includes(requested))return requested==='1'
  try{
    const setting=localStorage.getItem('leaf.lite')
    if(['0','1'].includes(setting))return setting==='1'
  }catch{}
  return Boolean(navigator.connection?.saveData||/^(slow-2g|2g|3g)$/.test(navigator.connection?.effectiveType))
}
export const ui={
  preview:document.documentElement.dataset.mode==='preview',
  legacyPool:document.documentElement.dataset.pool==='v1',
  saver:saveData(),
  key:query.get('chain')==='onyx'?'onyx':'main', lang:languages.includes(document.documentElement.lang)?document.documentElement.lang:'en',
  dictionary:{}, view:'home', address:'',connected:false,account:null, busy:false, version:0, sheet:0, blocks:1440, clock:0
}
export const t=k=>ui.dictionary[k]??k
export const number=(v,opts={})=>v==null?'—':new Intl.NumberFormat(ui.lang,opts).format(v)
export const formatTime=(s,full=false)=>new Date(s*1000).toLocaleString(ui.lang,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',...(full?{month:'short',day:'numeric'}:{})})
export const value=(raw,digits=6)=>scaled(raw,6,digits)
export function scaled(raw,scale,digits=scale){
  if(raw==null||!/^[0-9]+$/.test(String(raw))||!Number.isInteger(scale)||scale<0||scale>18)return '—'
  if(!scale)return number(BigInt(raw))
  const d=String(raw).padStart(scale+1,'0'),int=BigInt(d.slice(0,-scale))
  const part=d.slice(-scale).slice(0,digits).replace(/0+$/,'')
  const sep=Intl.NumberFormat(ui.lang).formatToParts(1.5).find(p=>p.type==='decimal').value
  return number(int)+(part?sep+part:'')
}
// These are transaction-wide amounts. Withheld storage is part of the unlocked value.
export function storageLines(state){
  if(!state)return [['sMissing','—']]
  const pairs=[['sLocked',state.locked,state.addedBytes]]
  if(state.unlocked!=='0'||state.removedBytes!=='0')pairs.push(['sUnlocked',state.unlocked,state.removedBytes])
  if(state.withheld!=='0')pairs.push(['sRetained',state.withheld])
  return pairs.map(([k,n,b])=>[k,value(n)+' GNOT'+(b&&b!=='0'?' · '+number(BigInt(b))+' B':'')])
}
export const networkName=()=>ui.key==='main'?t('mainnet'):t('testnet')
export const chainId=()=>chains[ui.key]
export function appName(path){
  const k=({'bank.send':'bank','vm.publish':'publish','vm.run':'run','vm.review':'review','other':'other'})[path]
  if(k)return t(k)
  const label=String(path).replace(/^gno\.land\/[pr]\//,'').replace(/^g1([a-z0-9]{3})[a-z0-9]{31}([a-z0-9]{4})\//,'g1$1…$2/')
  return label.startsWith('gnoswap/')?'GnoSwap · '+label.slice(8):label
}
const paths={
 forum:'M3 4h13v10H7l-4 4zM9 17h7l5 4V9h-2M6 8h7M6 11h4',transfer:'M4 7h16l-4-4M20 17H4l4 4',bridgeView:'M3 8v12m18-12v12M1 15h22M3 8q9 11 18 0M8 12v3m8-3v3',
 news:'M4 4h13v16H4zM17 8h4v10a2 2 0 0 1-2 2h-2M7 8h7M7 12h7M7 16h4',
 leaf:'M5 19C-1 8 14 6 21 3c1 13-5 21-16 16ZM3 22 16 9M9 16l6-.5M12 13l.5-4',
 about:'M2 4q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1zm10 1v15',
 prices:'M3 4v16h18M6 15l5-6 4 3 6-8',
 dex:'M6 3v4m-2 0h4v8H4zM6 15v5m6-16v7m-2 0h4v6h-4zm2 6v4m6-19v4m-2 0h4v7h-4zm2 7v6',
 record:'M3 6h18v14H3zM6 6l2-3h8l2 3M12 10v6m-3-3h6',
 home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 bookmark:'M6 3h12v18l-6-4-6 4z',
 wallet:'M20 8V5H5a2 2 0 000 4h16v11H5a2 2 0 01-2-2V7m18 5h-5v4h5',
 drive:'M2 6a2 2 0 012-2h5l3 3h8a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2z',
 swap:'M4 7h16l-4-4M20 17H4l4 4',flip:'M7 4v16l-4-4M17 20V4l4 4',
 chain:'M3 12h4l3-8 4 16 3-8h4',signals:'M4 20V9m5 11V4m6 16v-7m5 7V6',
 alerts:'M18 10a6 6 0 00-12 0c0 6-2 6-2 7h16c0-1-2-1-2-7M10 20q2 3 4 0',
 receipt:'M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8m-8 4h7',
 check:'M5 12l4 4 10-10',right:'M5 12h14m-6-6 6 6-6 6',more:'M9 6l6 6-6 6',
 arrow:'M6 18 18 6M7 6h11v11',send:'M4 12L21 4l-7 17-3-8-7-1zm7 1L21 4',
 in:'M18 6 6 18m0-11v11h11',refresh:'M20 10a8 8 0 10-1 7M20 4v6h-6',
 eye:'M2 12Q12-3 22 12 12 27 2 12zm7 0a3 3 0 106 0 3 3 0 10-6 0',
 copy:'M8 8h12v13H8zM4 17V4h12', close:'M6 6l12 12M6 18L18 6',
 search:'M18 10a7 7 0 11-14 0 7 7 0 0114 0zm-2 6 5 5',down:'M6 9l6 6 6-6',
 file:'M5 3h10l4 4v14H5zM9 11h6m-6 4h6',
 save:'M12 3v13M7 11l5 5 5-5M4 17v4h16v-4',
 cube:'M12 2l9 5v10l-9 5-9-5V7zm0 20V12L3 7m18 0-9 5',
 link:'M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-2 2M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l2-2',
 time:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 7v5l3 2',
 info:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 11v5M12 8h.01',
 user:'M16 8a4 4 0 11-8 0 4 4 0 018 0M4 21v-2a8 5 0 0116 0v2',
 bridge:'M3 8v12m18-12v12M1 15h22M3 8q9 11 18 0M8 12v3m8-3v3'
}
export const icon=(key,size=17)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[key]||paths.cube)+'"/></svg>'
export const btn=(id,k,symbol='',cls='main')=>'<button id="'+id+'" class="'+cls+'">'+(symbol?icon(symbol):'')+t(k)+'</button>'
export const ext=(url,label)=>'<a class="ext" href="'+esc(url)+'" target="_blank" rel="noreferrer noopener">'+esc(label)+icon('arrow',14)+'</a>'
export const nav=(key,label=key)=>'<a class="go" href="#'+key+'">'+t(label)+icon('more',16)+'</a>'
export const title=(k,extra='',symbol='')=>'<div class="p-title"><h2>'+(symbol?icon(symbol,21):'')+t(k)+'</h2>'+extra+'</div>'
export const line=(k,v)=>'<div class="kv"><span>'+t(k)+'</span><b>'+v+'</b></div>'
export const panel=(id,body='',cls='')=>'<section class="panel '+cls+'" id="'+id+'">'+body+'</section>'
export const waiting=(label='loading')=>'<div class="wait" role="status"><i></i>'+t(label)+'</div>'
export const warn=k=>'<p class="warning">'+t(k)+'</p>'
export const msg=k=>'<p class="hint">'+t(k)+'</p>'
export const on=(id,fn,event='click')=>{const el=$(id);if(el)el.addEventListener(event,fn)}
export const label=(asset)=>'<span class="unit '+asset.toLowerCase()+'" aria-hidden="true">'+({GNOT:'G',WUGNOT:'W',GNS:'S',BTC:'₿',ETH:'Ξ',LINK:'⬡',USDC:'$'})[asset]+'</span>'
export function err(err){
  const key=err?.message
  return ['wrongData','wrongChain','expired','noWallet','walletChanged','badAddress','badAmount','getAdena','notConfirmed','badHash','pin','rate','slow','invalid','mismatch','missing','bot_offline','quote','stale','shortBalance','badPrice','saveFailed','ambiguous'].includes(key)?key:'unavailable'
}
export function failure(box,ex,again){
  if(!box?.isConnected)return
  box.innerHTML='<div class="load-error">'+icon('info')+'<span>'+t(err(ex))+'</span>'+(again?'<button>'+t('retry')+'</button>':'')+'</div>'
  if(again)box.querySelector('button').onclick=again
}
export async function api(path,data,timeout=25000){
  const options={cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(timeout)}
  if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Portleaf':'dashboard'},body:JSON.stringify(data)})
  const response=await fetch('/live/'+path,options)
  const value=await response.json()
  if(!response.ok){
    const error=Error(value.error),delay=Number(response.headers.get('Retry-After'))
    if(Number.isInteger(delay)&&delay>=1&&delay<=86400)error.retryAfter=delay
    throw error
  }
  return value
}
export function invoke(view){
  if(location.hash==='#'+view)window.dispatchEvent(new Event('hashchange'))
  else location.hash=view
}
export function featureCSS(file){
  if(!document.getElementById('style-'+file)){
    const link=document.createElement('link')
    link.id='style-'+file
    link.rel='stylesheet'
    link.href='/'+file+'.css'
    link.onerror=()=>link.remove()
    document.head.append(link)
  }
}
const catalogs={}
export async function strings(feature){
  const lang=ui.lang,k=feature+'-'+lang
  if(!catalogs[k]){
    const response=await fetch('/'+k+'.json')
    if(!response.ok)throw Error('unavailable')
    catalogs[k]=await response.json()
  }
  if(ui.lang===lang)Object.assign(ui.dictionary,catalogs[k])
}
export function closeSheet(){
  if(ui.busy)return
  ui.sheet++
  $('sheet').close()
  $('sheetBody').replaceChildren()
}
export function sheet(title,body,lock=false,dismiss=closeSheet){
  const modal=$('sheet')
  const seq=++ui.sheet
  ui.busy=lock
  $('sheetBody').innerHTML='<div class="title"><h2 id="sheetTitle">'+esc(title)+'</h2>'+(lock?'':'<button id="dismiss" class="icon" aria-label="'+t('close')+'">'+icon('close')+'</button>')+'</div>'+body
  on('dismiss',dismiss)
  modal.oncancel=e=>{e.preventDefault();dismiss()}
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
  return seq
}
// Preserve native modified clicks. An existing pool may have an unfinished order.
export function followPool(event,id,key,close){
  if(event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return
  if(key!==ui.key){event.preventDefault();return}
  close?.()
  if(location.hash==='#dex/'+id){
    event.preventDefault()
    const target=$('missingPool')?.hidden?$('pairName'):$('missingPool')
    target?.focus()
  }else ui.poolJump={id,key,turn:ui.version+1}
}
export function copy(id,text){
  // Keep the visible confirmation in the accessible name. Capture the
  // original label once so repeat copies retain the row identity.
  const label=$(id)?.getAttribute('aria-label')
  on(id,async e=>{
    const el=e.currentTarget
    try{
      await navigator.clipboard.writeText(text)
      const done=t('copied')
      el.textContent=done
      if(label)el.setAttribute('aria-label',done+' · '+label)
    }
    catch{window.prompt(t('copy'),text)}
  })
}
export function bootAddress(){
  try{
    const key='leaf.address.'+ui.key
    const stored=sessionStorage.getItem(key)??localStorage.getItem(key)
    ui.address=address(stored)?stored:''
  }catch{ui.address=''}
  ui.connected=false
  ui.account=null
}
export function setAddress(who,connected=false,remember=false){
  if(who&&!address(who))throw Error('badAddress')
  const previous=ui.pendingAddressReset||ui.address,k='leaf.address.'+ui.key
  ui.pendingAddressReset=''
  ui.address=who
  ui.connected=!!who&&connected
  ui.account=null
  // A newer selection in another tab owns its own restore pointer. If this
  // tab stops, an empty session value suppresses that fallback on reload.
  let other=false
  try{
    const saved=localStorage.getItem(k)
    if(who&&remember)localStorage.setItem(k,who)
    else if(saved===previous)localStorage.removeItem(k)
    else other=!!saved
  }catch{}
  try{
    if(who&&!remember)sessionStorage.setItem(k,who)
    else if(!who&&other)sessionStorage.setItem(k,'')
    else sessionStorage.removeItem(k)
  }catch{}
  window.dispatchEvent(new Event('address'))
}
export function saveBlob(name,raw,type='text/plain'){
  const url=URL.createObjectURL(new Blob([raw],{type}))
  const element=document.createElement('a')
  element.href=url
  element.download=name
  element.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}

// Load the print preview only after an explicit selection on a checked receipt.
export function printButton(id,item){
  on(id,async event=>{
    const origin=event.currentTarget
    origin.disabled=true
    try{
      const {preview}=await import('./paper.js')
      await preview(item,origin)
    }catch{
      if(origin.isConnected)window.alert(t('unavailable'))
    }finally{origin.disabled=false}
  })
}
