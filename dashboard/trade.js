import {now,spender} from './chain-data.js'
import {assets,asset,community,decimal,makeOrder,pairs,parseHandoff,review} from './trade-core.js'
import {getFunds,getQuote,checkReceipt} from './trade-rpc.js'
import {connect,prepareReview,requestSwap,publicOrigin} from './trade-wallet.js'

const $=id=>document.getElementById(id)
const put=(id,value)=>{$(id).textContent=value}
const hide=(id,yes=true)=>{$(id).hidden=yes}
const codes=['en','ko','de','es','fr']
const requested=new URL(location.href).searchParams.get('lang')
let saved
try{saved=document.cookie.match(/(?:^|;\s*)leaf_lang=([a-z]{2})(?:;|$)/)?.[1]}catch{}
const preferred=[requested,saved,...navigator.languages,navigator.language].map(x=>String(x).toLowerCase().split('-')[0])
let lang=preferred.find(k=>codes.includes(k))||'en',words
const t=(key,vars={})=>(words[key]||words.wrongData).replace(/\{(\w+)\}/g,(_,k)=>vars[k])
const number=(value,precision=2)=>new Intl.NumberFormat(lang,{maximumFractionDigits:precision}).format(value)
const cash=(size,token)=>decimal(size).replace('.',(1.1).toLocaleString(lang).charAt(1))+' '+token
const percent=n=>number(n)+'%'
const editor=$('editor'),modal=$('review'),amount=$('amount'),from=$('from'),to=$('to'),tier=$('fee')
let conversion=false,bps=50,quote,checked,tx,who='',provider,funds,sequence=0,phase='',operation,fundRead
let bound,forgetOnReturn=false
const params=()=>({from:from.value,to:to.value,amount:amount.value.trim(),id:conversion?'wrap':tier.value,bps})
const slip=()=>Array.from(document.querySelectorAll('[data-bps]'))
const share=()=>Array.from(document.querySelectorAll('[data-share]'))
const isCommunity=()=>community(from.value)||community(to.value)
const feeText=q=>t('feeLine',{pool:percent(q.fee/10000),router:percent(q.routerBps/100)})
const site=fragment=>'/?lang='+lang+fragment
const fromFunds=()=>funds&&funds.address===who&&funds.token===asset(from.value)?(from.value==='GNOT'?funds.gnot:funds.tokens):null
const entered=()=>{try{return makeOrder(params())}catch{return null}}
const sameOrder=order=>{
  const a=entered()
  return a&&a.from===order.from&&a.to===order.to&&a.size===order.size&&a.id===order.id&&a.bps===order.bps
}
function message(key,info=false){
  const box=$('feedback')
  box.dataset.info=String(info)
  box.textContent=key?t(key):''
  if(key==='install'||key==='usePublic'){
    const link=document.createElement('a')
    link.textContent=(key==='install'?'Adena':'Portleaf')+' ↗'
    link.href=key==='install'?'https://adena.app/':publicOrigin+'/trade?lang='+lang
    link.target='_blank';link.rel='noopener noreferrer'
    box.append(' ',link)
  }
}
function notify(error){
  const name=typeof error==='string'?error:error?.message
  message(Object.hasOwn(words,name)?name:'wrongData')
}
function controls(){
  const locked=!!phase
  const inactive=locked||!!tx||modal.open
  for(const button of [$('connect'),$('disconnect'),$('reloadBalance'),$('wrap'),$('swap'),$('language')])button.disabled=inactive
  for(const el of editor.querySelectorAll('input,select,button'))el.disabled=locked||modal.open
  $('next').disabled=locked||modal.open||!amount.value.trim()
  const text=!quote?'quote':!who?'connect':conversion?'reviewWrap':'review'
  put('next',t(phase==='connect'?'awaiting':locked&&!modal.open?'busy':text))
  hide('retryQuote',!quote)
  hide('connect',!!who||!!tx)
  hide('connected',!who||!!tx)
  hide('wrap',!!tx);hide('swap',!!tx)
  if(who){
    put('who',t('connected')+' · Adena · '+who.slice(0,7)+'…'+who.slice(-5))
    put('address',who)
    put('gasBalance',funds?cash(funds.gnot,'GNOT'):'—')
  }else{
    put('address','');put('who','');put('gasBalance','')
    $('connected').open=false
  }
  const balance=fromFunds()
  put('balance',balance!==null?t('balance')+' '+cash(balance,from.value):'')
  hide('shares',!balance||balance==='0')
  for(const node of share()){
    const n=BigInt(node.dataset.share)
    node.hidden=from.value==='GNOT'&&n===100n
    node.disabled=locked||modal.open||!balance||BigInt(balance)*n/100n===0n
  }
}
function clearQuote(){
  quote=undefined
  hide('terms')
  put('out','—')
  amount.removeAttribute('aria-invalid')
}
function closeReview(){
  checked=undefined
  if(modal.open)modal.close()
  $('raw').open=false
  $('accept').checked=false
  put('json','');put('summary','');put('approvalStatus','')
}
function stop(){
  sequence++
  operation?.abort()
  phase=''
  closeReview()
}
function edit(){
  if(phase==='signature'||tx)return
  stop()
  clearQuote()
  message('')
  if(amount.value.trim()){
    try{makeOrder(params())}
    catch(e){amount.setAttribute('aria-invalid','true');notify(e)}
  }
  controls()
}
function choices(field,values,selected){
  field.replaceChildren(...values.map(v=>new Option(v,v)))
  field.value=values.includes(selected)?selected:values[0]
}
function paintPair(pay,receive,id){
  const tokens=Object.keys(assets)
  choices(from,conversion?['GNOT','WUGNOT']:['GNOT',...tokens],pay)
  // Only offer direct pools. GNS and BUBBLE each trade against WUGNOT,
  // but have no approved direct pool against each other.
  choices(to,conversion?['GNOT','WUGNOT'].filter(k=>k!==from.value):tokens.filter(k=>pairs(from.value,k).length),receive)
  const routes=pairs(from.value,to.value)
  tier.replaceChildren(...routes.map(p=>new Option(percent(p.fee/10000),p.id)))
  if(routes.some(p=>p.id===id))tier.value=id
  hide('tiers',routes.length<2||conversion)
  hide('slippage',conversion)
  for(const [key,value] of [['swap',!conversion],['wrap',conversion]])$(key).setAttribute('aria-pressed',String(value))
  for(const [key,value] of [['payIcon',from.value],['getIcon',to.value]]){
    $(key).dataset.token=value;put(key,({WUGNOT:'W',GNS:'S',GNOMIC:'N'})[value]||value[0])
  }
  const steps=[from.value]
  if(!conversion&&from.value==='GNOT')steps.push('WUGNOT')
  put('route',steps.concat(to.value).join(' → '))
  hide('pool',conversion)
  if(!conversion){
    $('pool').href=site('#dex/'+tier.value)
    put('pool','GnoSwap '+tier.selectedOptions[0].textContent+' ↗')
  }
  put('hint',conversion?t('parity'):from.value==='GNOT'?t('autoWrap'):to.value==='WUGNOT'?t('receiveWrapped'):'')
  if(who&&funds?.token!==asset(from.value))funds=undefined
  edit()
  if(who&&!funds)loadFunds()
}
function changeMode(next){
  if(conversion===next)return
  conversion=next
  amount.value=''
  paintPair('GNOT',next?'WUGNOT':'GNS')
}

function balanceUpdate(data){
  funds=data;controls()
}
async function loadFunds(){
  fundRead?.abort()
  const ctrl=new AbortController(),user=who,token=from.value
  fundRead=ctrl
  balanceUpdate(undefined)
  try{
    const f=await getFunds(user,token,ctrl.signal)
    if(!ctrl.signal.aborted&&who===user&&asset(from.value)===f.token)balanceUpdate(f)
  }catch(e){if(!ctrl.signal.aborted&&who===user&&!phase&&!tx)notify(e)}
}
function disconnect(){
  fundRead?.abort()
  who='';provider=undefined;funds=undefined
  controls()
}
function accountChanged(){
  if(!who)return
  if(phase==='signature'){
    // If the provider has already opened its prompt, preserve any returned
    // hash, but never update the old connection or submit again.
    forgetOnReturn=true
    operation?.abort()
    return
  }
  disconnect()
  if(!tx){edit();message('walletChanged')}
}
function bind(ext){
  if(bound===ext||typeof ext.On!=='function')return
  bound=ext
  const changed=()=>{if(ext===provider)accountChanged()}
  try{for(const event of ['changedAccount','changedNetwork','disconnect'])ext.On(event,changed)}catch{}
}

async function run(name,action){
  if(phase)return
  const run=++sequence
  operation=new AbortController()
  const signal=operation.signal
  const current=()=>sequence===run&&!signal.aborted
  phase=name
  controls()
  message(name==='connect'?'awaiting':'busy',true)
  try{await action(current,signal)}
  catch(e){
    if(current()){
      if(['walletChanged','wrongChain','notConnected','install'].includes(e.message))disconnect()
      if(['changed','expired','wrongData'].includes(e.message))clearQuote()
      closeReview();notify(e)
    }
  }finally{if(sequence===run){phase='';controls()}}
}
function link(){
  return run('connect',async current=>{
    const ext=window.adena
    const user=await connect(ext)
    if(!current())return
    if(ext!==window.adena)throw Error('walletChanged')
    who=user;provider=ext
    bind(ext)
    message('')
    await loadFunds()
    if(current())message(funds?'connected':'offline',!!funds)
  })
}
function showQuote(order,q){
  const {min,impact}=review(order,q)
  quote=q
  put('out',cash(q.out,order.to).slice(0,-order.to.length-1))
  put('minimum',cash(min,order.to))
  put('impact',percent(impact))
  $('impactLine').dataset.risk=String(impact>=3)
  hide('impactLine',conversion);hide('high',impact<3)
  put('feeLine',conversion?'':feeText(q))
  put('block','gnoland-1 · #'+q.height)
  hide('terms',false)
  message('')
  tick()
}
function fetchQuote(){
  let order
  try{order=makeOrder(params())}catch(e){notify(e);amount.focus();return}
  clearQuote()
  return run('quote',async(current,signal)=>{
    const value=await getQuote(order,signal)
    if(current()&&sameOrder(order))showQuote(order,value)
  })
}
function line(parent,label,value){
  const row=document.createElement('div'),title=document.createElement('span'),v=document.createElement('b')
  row.className='line';title.textContent=label;v.textContent=value
  row.append(title,v);parent.append(row)
}
function paragraph(root,text,tag='p'){
  const p=document.createElement(tag)
  p.textContent=text;root.append(p)
}
function presentReview(value){
  checked=value
  const {order:o,q,impact,min}=value
  const summary=$('summary')
  summary.replaceChildren()
  put('reviewTitle',t(o.conversion?'reviewWrap':'review'))
  line(summary,t('pay'),cash(o.size,o.from))
  line(summary,t('receive'),cash(q.out,o.to))
  line(summary,t('minimum'),cash(min,o.to))
  if(!o.conversion){
    line(summary,t('impact'),percent(impact))
    line(summary,t('slip'),percent(o.bps/100))
    line(summary,t('deadline'),new Date((q.time+120)*1000).toLocaleTimeString(lang))
    paragraph(summary,feeText(q))
  }
  paragraph(summary,t('gasFunds')+' · '+cash(value.funds.gnot,'GNOT'))
  const request=JSON.parse(value.planJSON)
  if($('hint').textContent)paragraph(summary,$('hint').textContent)
  if(!o.conversion){
    const grant=request.messages.some(m=>m.value.func==='Approve')
    paragraph(summary,t(grant?'approval':'useExisting',{amount:cash(o.size,asset(o.from))}))
    paragraph(summary,spender+' · GnoSwap','code')
  }
  paragraph(summary,t('wallet')+' · gnoland-1')
  paragraph(summary,value.address,'code')
  if(isCommunity()){
    paragraph(summary,t('community'))
    paragraph(summary,o.src+'\n→ '+o.dst,'code')
  }
  if(impact>=3)paragraph(summary,t('high')+' '+percent(impact))
  put('json',JSON.stringify(request,null,2))
  hide('extra',impact<3&&!isCommunity())
  $('accept').checked=false
  $('approve').disabled=!$('extra').hidden
  put('approvalStatus','')
  put('approve',t('open'))
  message('')
  modal.showModal()
  modal.scrollTop=0
  tick()
}
function reviewNow(){
  return run('review',async(current,signal)=>{
    const order=makeOrder(params()),q=quote
    fundRead?.abort()
    const value=await prepareReview(provider,order,q,who,signal)
    if(!current())return
    if(provider!==window.adena||!sameOrder(order)||q!==quote)throw Error('reviewAgain')
    balanceUpdate(value.funds)
    presentReview(value)
  })
}
function dismiss(){
  if(phase==='signature')return
  closeReview()
  controls()
  $('next').focus({preventScroll:true})
}
function tick(){
  if(!quote||tx||phase==='signature')return
  const remaining=quote.time+45-now()
  if(remaining<=0||remaining>55){
    const restore=modal.open
    edit()
    message('expired')
    if(restore)$('next').focus()
    return
  }
  put('valid',t('expires',{n:remaining}))
  if(modal.open)put('countdown',$('valid').textContent)
}
function result(outcome){
  closeReview()
  clearQuote()
  tx=outcome
  hide('editor');hide('result',false)
  const known=!!tx.hash
  hide('hash',!known);hide('receipt',!known);hide('recheck',!known)
  put('hash',tx.hash||'')
  $('receipt').href=site('&chain=main#tx/'+(tx.hash||''))
  $('outcome').dataset.ok='false'
  put('outcome',t(!known?'unknown':tx.failed?'failed':'submitted'))
  put('resultInfo',known?t('pending'):'')
  controls()
  $('result').focus()
}
async function sign(){
  const snapshot=checked
  if(!snapshot||phase||tx||!modal.open||(!$('extra').hidden&&!$('accept').checked))return
  const run=++sequence
  operation=new AbortController()
  phase='signature'
  forgetOnReturn=false
  $('approve').disabled=true;$('close').disabled=true;$('accept').disabled=true
  put('approve',t('busy'));put('approvalStatus',t('awaiting'))
  const current=()=>run===sequence&&!forgetOnReturn&&modal.open&&snapshot===checked&&
    quote===snapshot.q&&who===snapshot.address&&sameOrder(snapshot.order)&&($('extra').hidden||$('accept').checked)
  try{
    const outcome=await requestSwap(provider,snapshot,current,operation.signal)
    if(sequence===run)result(outcome)
  }catch(e){
    if(sequence!==run)return
    closeReview()
    clearQuote()
    if(e.message==='unknown')result({})
    else{
      if(['wrongChain','notConnected','walletChanged','install'].includes(e.message))disconnect()
      notify(forgetOnReturn?'walletChanged':e)
    }
  }finally{
    if(sequence===run){
      phase=''
      $('close').disabled=false;$('accept').disabled=false
      if(tx||forgetOnReturn)disconnect()
      controls()
      if(!tx)$('next').focus()
    }
  }
}
async function receipt(){
  if(!tx?.hash||phase)return
  const saved=tx
  phase='check'
  $('recheck').disabled=true
  put('resultInfo',t('busy'))
  try{
    const verified=await checkReceipt(saved)
    if(saved!==tx)return
    put('outcome',t(verified.ok?'confirmed':'failed'))
    $('outcome').dataset.ok=String(verified.ok)
    put('resultInfo','gnoland-1 · #'+verified.height+(verified.received?' · '+t('received')+' '+cash(verified.received,tx.order.to):''))
    hide('recheck')
  }catch(e){
    if(saved===tx)put('resultInfo',t(e.message==='noMatch'?'noMatch':'pending'))
  }finally{
    if(tx===saved){phase='';$('recheck').disabled=false}
  }
}
async function setLanguage(code){
  const file=await fetch('/trade-'+code+'.json',{credentials:'omit',redirect:'error'})
  if(!file.ok)throw Error('offline')
  words=await file.json()
  document.documentElement.lang=lang=code
  document.title='Portleaf · '+t('title')
  $('language').value=code
  $('home').href=site('#home');$('markets').href=site('#dex')
  $('back').href=site('#swap');$('termsLink').href=site('#about/disclaimer')
  for(const node of document.querySelectorAll('[data-t]'))node.textContent=t(node.dataset.t)
  for(const [id,key] of Object.entries({flip:'reverse',language:'language',from:'payAsset',to:'getAsset',mode:'mode',close:'close'})){
    $(id).setAttribute('aria-label',t(key))
  }
  for(const el of slip())el.textContent=percent(Number(el.dataset.bps)/100)
}

async function start(){
  let draft,invalid=false
  try{draft=parseHandoff(location.hash)}catch{invalid=true}
  // Keep order sizes, token choices and addresses out of navigable links.
  history.replaceState(null,'','/trade?lang='+lang)
  await setLanguage(lang)
  hide('loading')
  hide('app',false)
  bps=draft?.bps??50
  for(const node of slip())node.setAttribute('aria-pressed',String(Number(node.dataset.bps)===bps))
  amount.value=draft?.amount||''
  paintPair(draft?.from||'GNOT',draft?.to||'GNS',draft?.id)
  if(invalid)message('badLink')
  amount.oninput=edit
  amount.onkeydown=e=>{if(e.key==='Enter'&&!quote&&!phase)fetchQuote()}
  from.onchange=()=>paintPair(from.value,to.value,tier.value)
  to.onchange=()=>paintPair(from.value,to.value,tier.value)
  tier.onchange=()=>paintPair(from.value,to.value,tier.value)
  $('flip').onclick=()=>{
    const receive=conversion?from.value:asset(from.value)
    amount.value=''
    paintPair(to.value,receive,tier.value)
  }
  $('swap').onclick=()=>changeMode(false)
  $('wrap').onclick=()=>changeMode(true)
  $('connect').onclick=link
  $('disconnect').onclick=()=>{disconnect();edit()}
  $('reloadBalance').onclick=()=>{edit();loadFunds()}
  for(const item of slip())item.onclick=()=>{
    bps=Number(item.dataset.bps)
    for(const node of slip())node.setAttribute('aria-pressed',String(node===item))
    if(quote){
      try{showQuote(makeOrder(params()),quote)}catch{edit();message('expired')}
    }
  }
  for(const item of share())item.onclick=()=>{
    const n=fromFunds()
    if(!n)return
    amount.value=decimal(String(BigInt(n)*BigInt(item.dataset.share)/100n))
    edit()
  }
  $('next').onclick=()=>{if(!phase&&!tx){if(!quote)fetchQuote();else if(!who)link();else reviewNow()}}
  $('retryQuote').onclick=fetchQuote
  $('accept').onchange=()=>{$('approve').disabled=!$('accept').checked||!!phase}
  $('close').onclick=dismiss
  modal.oncancel=e=>{e.preventDefault();dismiss()}
  $('approve').onclick=sign
  $('recheck').onclick=receipt
  $('reset').onclick=()=>location.replace('/trade?lang='+lang)
  $('language').onchange=async e=>{
    if(tx||phase)return
    const code=e.target.value
    if(!codes.includes(code))return
    const id=tier.value
    await run('language',async current=>{
      await setLanguage(code)
      if(current()){
        try{document.cookie='leaf_lang='+code+'; Max-Age=31536000; Path=/; SameSite=Lax; Secure'}catch{}
        history.replaceState(null,'','/trade?lang='+lang)
        paintPair(from.value,to.value,id)
      }
    })
  }
  setInterval(tick,1000)
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('pagehide',()=>{
    if(!tx&&phase!=='signature'){stop();disconnect();amount.value='';edit()}
  })
}
start().catch(()=>{
  put('loading','Could not load Portleaf. ')
  const retry=document.createElement('a')
  retry.href='/trade?lang='+lang;retry.textContent='Retry'
  $('loading').append(retry)
})
