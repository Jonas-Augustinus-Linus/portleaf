import {$,ui,t,query,languages,icon,btn,sheet,closeSheet,warn,msg,panel,title,nav,ext,on,waiting,failure,networkName,chainId,invoke,bootAddress,setAddress} from './widgets.js'
import {identity,walletPanel,historyPanel,loadWallet,openIdentity,lookup,showReceipt} from './wallet.js'
import {pulseCard,ranksCard,loadPulse,pulseStatus,swapPanel,loadSwap,feedsPanel,loadFeeds,bridgePanel,loadBridge,conversion,loadConversion} from './market.js'

const routes=['home','wallet','drive','swap','chain','signals']
const views=[...routes,'alerts','lab','activity','native']
let first=true
function view(){
  const h=location.hash.slice(1)
  if(/^tx\/[a-f0-9]{64}$/.test(h))return 'wallet'
  if(views.includes(h))return h
  if(query.has('file')||h==='files')return 'drive'
  return 'home'
}
function about(){
  sheet(t('sources'),'<p>'+t('accountScope')+'</p>'+
    ext('https://docs.gno.land/resources/gnoland-networks/','Gno · RPC & Indexer')+
    '<p>'+t('classify')+'</p>'+ext('https://docs.gnoswap.io/contracts/router/router_dry.gno','GnoSwap · DrySwapRoute')+
    '<p>'+t('oracleNote')+'</p>'+ext('https://docs.chain.link/data-feeds/api-reference','Chainlink Data Feeds')+
    '<p>'+t('bSource')+'</p>'+ext('https://github.com/gnolang/bridges','Gno ↔ Solana')+
    '<p>'+t('noGnoBridge')+'</p>'+ext('https://docs.chain.link/ccip/directory/mainnet','CCIP')+
    '<p>'+t('driveScope')+'</p><code>gno.land/r/demo/portleaf</code>')
}
function frame(){
  document.documentElement.lang=ui.lang
  $('skip').textContent=t('skip')
  document.documentElement.dataset.saver=ui.saver?'on':'off'
  connectivity()
  $('saver').setAttribute('aria-pressed',String(ui.saver))
  $('saver').innerHTML=icon('refresh',15)+t(ui.saver?'saverActive':'saver')
  $('saver').title=t('saverHint')
  $('saver').onclick=()=>{
    ui.saver=!ui.saver
    const url=new URL(location.href)
    if(url.searchParams.has('lite'))url.searchParams.set('lite',ui.saver?'1':'0')
    history.replaceState(null,'',url)
    try{localStorage.setItem('leaf.lite',ui.saver?'1':'0')}catch{}
    render()
  }
  document.title='Portleaf · '+t(ui.view)
  $('nav').innerHTML=routes.map(k=>'<a href="#'+k+'" '+(ui.view===k?'class="active" aria-current="page"':'')+'>'+icon(k,16)+'<span>'+t(k)+'</span></a>').join('')
  $('lang').value=ui.lang
  $('lang').setAttribute('aria-label',t('language'))
  $('bell').innerHTML=icon('alerts',21)
  $('bell').title=t('alerts')
  $('bell').setAttribute('aria-label',t('alerts'))
  $('bell').classList.toggle('current',ui.view==='alerts')
  identity()
  const demo=['drive','lab','native'].includes(ui.view)
  $('identity').hidden=ui.view==='native'
  if(ui.view==='native')$('identity').disabled=true
  $('context').innerHTML='<div class="heading"><h1>'+t(ui.view==='home'?'dash':ui.view)+'</h1>'+
    (demo?'<span class="labLabel">Gno · dev</span>':'<select id="chainSelect" aria-label="'+t('networkLabel')+'"><option value="main">'+t('mainnet')+'</option><option value="onyx">'+t('testnet')+'</option></select>')+'</div>'+
    '<div class="page-tools">'+(demo?(ui.view==='native'?nav('drive'):nav(ui.view==='drive'?'native':'swap')):('<div id="headStatus"><b>'+chainId()+'</b></div>'+
    '<button class="refreshHub" id="sync" aria-label="'+t('refresh')+'" title="'+t('refresh')+'">'+icon('refresh')+'</button>'))+'</div>'
  if(!demo){
    $('chainSelect').value=ui.key
    on('chainSelect',e=>{
      ui.key=e.target.value
      const url=new URL(location.href)
      url.searchParams.set('chain',ui.key)
      history.replaceState(null,'',url)
      bootAddress()
      ui.pulse=null
      render()
    },'change')
    if(ui.pulse)pulseStatus(ui.pulse)
    on('sync',render)
  }
  $('foot').textContent=t(ui.view==='native'?'nScope':demo?'driveScope':'foot')
  $('sources').innerHTML=icon('info',15)+t('sources')
  $('sources').onclick=about
}
function two(a,b,cls=''){
  return '<div class="module-split '+cls+'"><div class="stack">'+a+'</div><div class="stack">'+b+'</div></div>'
}
function assetPanel(){
  return panel('assets',title('assets',nav('swap'))+'<div id="assetTable">'+(ui.address?waiting():msg('trackTokens'))+'</div>')
}
function nativePanel(){
  return panel('nativeIntro',title('native',nav('native','more'),'file')+msg('nHelp')+'<small class="nTestLabel">'+t('nTest')+'</small>')
}
function sourcesPanel(){
  return panel('hubLinks',title('shortcuts')+'<div class="launch">'+['drive','alerts','chain','signals'].map(k=>'<a href="#'+k+'">'+icon(k,19)+'<span>'+t(k)+'</span>'+icon('more')+'</a>').join('')+'</div>')
}
function attachInvoice(doc){
  if(ui.view!=='drive'||ui.busy||!(doc?.file instanceof File)||doc.file.size>262144||
     !/^[0-9a-f]{64}$/.test(doc.digest)||!Number.isSafeInteger(doc.revision))return
  const url=new URL(location.href)
  for(const k of ['bill','ref','doc','rev','compose','file','v'])url.searchParams.delete(k)
  history.replaceState(null,'',url)
  ui.incomingDoc=doc
  invoke('native')
}
async function render(){
  if(ui.busy)return
  if($('sheet').open)closeSheet()
  if($('modal').open)$('modal').close()
  const version=++ui.version
  ui.view=view()
  frame()
  const page=$('page')
  page.className='view-'+ui.view
  page.setAttribute('aria-busy','false')
  $('error').textContent=''
  switch(ui.view){
    case 'home':
      page.innerHTML='<div class="home-grid">'+walletPanel()+pulseCard()+ranksCard()+swapPanel()+'<div class="stack nIntroWrap">'+historyPanel()+nativePanel()+'</div>'+feedsPanel()+'</div>'
      loadPulse()
      loadWallet()
      if(ui.saver){
        $('feedRows').innerHTML=msg('saverHint')+btn('saverLoad','saverLoad','refresh','secondary wide')
        on('saverLoad',()=>{$('feedRows').innerHTML=waiting();loadFeeds()})
      }else loadFeeds()
      loadSwap(!ui.saver)
      break
    case 'wallet':
      page.innerHTML=two(walletPanel()+assetPanel()+nativePanel()+sourcesPanel(),historyPanel(),'wallet-layout')
      loadWallet()
      if(/^#tx\/[a-f0-9]{64}$/.test(location.hash)){
        const tx=location.hash.slice(4)
        const url=new URL(location.href)
        url.hash='wallet'
        history.replaceState(null,'',url)
        showReceipt(btoa(tx.match(/../g).map(h=>String.fromCharCode(parseInt(h,16))).join('')))
      }
      break
    case 'chain':
      page.innerHTML=two(pulseCard()+ranksCard(),panel('metrics',title('summary')+'<div id="chainTotals">'+waiting()+'</div>')+
        panel('chainRecent',title('latest',btn('searchRecent','lookup','search','text-button'))+'<div id="latestRows">'+waiting()+'</div>'),'chain-layout')
      on('searchRecent',lookup)
      loadPulse()
      break
    case 'swap':
      page.innerHTML=two(swapPanel()+conversion()+panel('tradingNote',title('aboutTrade')+msg('exactPool')+
        '<div class="note-line">'+ext('https://gnoswap.io/','GnoSwap')+nav('lab','practice')+'</div>'),
        walletPanel()+assetPanel()+historyPanel(),'swap-layout')
      loadSwap()
      loadConversion()
      loadWallet()
      break
    case 'signals':
      page.innerHTML=two(panel('solana',waiting())+feedsPanel(),bridgePanel()+panel('signalInfo',title('feedHelp')+msg('oracleNote')+'<div class="note-line">'+nav('alerts','setAlert')+
        ext('https://data.chain.link/','Chainlink')+'</div>'))
      loadFeeds()
      loadBridge()
      import('./solana.js').then(s=>{if(ui.version===version)s.loadSolana()}).catch(e=>{if(ui.version===version)failure($('solana'),e,render)})
      break
    case 'alerts':{
      page.innerHTML=waiting()
      const module=await import('./notices.js')
      if(version!==ui.version)return
      page.innerHTML='<div class="module-split settings">'+module.panelAlerts()+'</div>'
      module.loadAlerts()
      break
    }
    case 'activity':
      page.innerHTML=historyPanel()
      loadWallet()
      break
    case 'native':{
      page.innerHTML=waiting()
      try{
        const native=await import('./native.js')
        if(version===ui.version)await native.mountNative()
      }catch(e){failure(page,e,render)}
      break
    }
    case 'drive':
    case 'lab':{
      page.innerHTML='<div id="workspace">'+waiting()+'</div>'
      const target=$('workspace')
      try{
        const drive=await import('/app.js')
        if(version!==ui.version)return
        const file=ui.importFile
        ui.importFile=null
        await drive.mountDrive(target,ui.view==='lab'?'swap':'files',ui.lang,file,first,attachInvoice)
      }catch(e){failure(target,e,render)}
      break
    }
  }
  first=false
}
async function localize(lang){
  const dict=await fetch('/hub-'+lang+'.json')
  if(!dict.ok)throw Error()
  ui.dictionary=await dict.json()
  ui.lang=lang
  await render()
}
on('lang',async e=>{
  const lang=e.target.value
  if(!languages.includes(lang))return
  $('lang').disabled=true
  try{
    const url=new URL(location.href)
    url.searchParams.set('lang',lang)
    history.replaceState(null,'',url)
    await localize(lang)
  }catch{$('error').textContent=t('unavailable')}
  finally{$('lang').disabled=false}
},'change')
on('skip',e=>{e.preventDefault();document.querySelector('main').focus()})
window.addEventListener('address',render)
window.addEventListener('hashchange',()=>{
  if(view()!=='native'){
    const url=new URL(location.href)
    for(const k of ['bill','ref','doc','rev','compose'])url.searchParams.delete(k)
    ui.incomingDoc=null
    history.replaceState(null,'',url)
  }
  if(query.has('file')&&view()!=='drive'){
    const url=new URL(location.href)
    url.searchParams.delete('file')
    url.searchParams.delete('v')
    history.replaceState(null,'',url)
  }
  window.scrollTo(0,0)
  render()
})
function invalidate(){
  if(!ui.connected)return
  if(ui.busy){ui.connected=false;ui.address='';ui.account=null;return}
  setAddress('')
  $('error').textContent=t('walletChanged')
}
function detect(){
  if(typeof window.adena?.On!=='function'||ui.bound)return
  ui.bound=true
  try{
    window.adena.On('changedAccount',invalidate)
    window.adena.On('changedNetwork',invalidate)
  }catch{}
}
window.addEventListener('address',detect)
window.addEventListener('after-trade',()=>{
  if(ui.address&&ui.connected){
    loadWallet()
    loadSwap()
  }
})
function connectivity(){
  $('connectivity').hidden=navigator.onLine!==false
  $('connectivity').textContent=navigator.onLine===false?t('noNetwork'):''
}
window.addEventListener('offline',connectivity)
window.addEventListener('online',connectivity)
function refreshVisible(){
  if(ui.pulse)pulseStatus(ui.pulse)
  if(navigator.onLine===false||ui.saver||document.hidden||ui.busy||$('sheet').open||$('modal').open)return
  if(ui.view==='chain'||ui.view==='home')loadPulse()
  if(ui.view==='home'||ui.view==='signals')loadFeeds()
}
bootAddress()
detect()
localize(ui.lang).catch(()=>{$('page').textContent='Portleaf · Unable to load. Reload to retry.'})
setInterval(refreshVisible,90000)
document.addEventListener('visibilitychange',refreshVisible)
