import {$,ui,t,query,languages,api,formatTime,number,strings,featureCSS,icon,btn,sheet,closeSheet,warn,msg,panel,title,nav,ext,on,waiting,failure,networkName,chainId,invoke,bootAddress,setAddress} from './widgets.js'
import {identity,walletPanel,historyPanel,loadWallet,openIdentity,lookup,showReceipt,send} from './wallet.js'
let activity,pricing
const routes=['home','wallet','swap','drive','prices','dex','chain','news','forum','leaf','about']
const views=[...routes,'alerts','lab','activity','native','record','transfer','bridgeView']
let first=true,observer
function view(){
  const h=location.hash.slice(1)
  if(/^tx\/[a-f0-9]{64}$/.test(h))return 'wallet'
  if(h==='signals')return 'prices'
  if(h==='bridge')return 'bridgeView'
  if(['forum','about','record','dex','leaf'].includes(h.split('/')[0]))return h.split('/')[0]
  if(views.includes(h))return h
  if(query.has('file')||h==='files')return 'drive'
  return 'home'
}
function about(){
  sheet(t('sources'),'<p>'+t('accountScope')+'</p>'+
    ext('https://docs.gno.land/resources/gnoland-networks/','Gno · RPC & Indexer')+
    '<p>'+t('classify')+'</p>'+ext('https://docs.gnoswap.io/contracts/router/router_dry.gno','GnoSwap · DrySwapRoute')+
    '<p>'+t('oracleNote')+'</p>'+ext('https://docs.gnoswap.io/references/twap','GnoSwap')+' · '+ext('https://www.coingecko.com/en/coins/gno-land','CoinGecko')+
    '<p>'+t('bSource')+'</p>'+ext('https://github.com/gnolang/bridges','Gno ↔ Solana')+
    '<p>'+t('noGnoBridge')+'</p>'+ext('https://docs.chain.link/ccip/directory/mainnet','CCIP')+
    '<p>'+t('driveScope')+'</p><code>gno.land/r/demo/portleaf</code>')
}
// Keep the active tab in view after rotation or a change to the header width.
const strip=$('nav')
function edges(){
  const x=strip.scrollLeft
  strip.classList.toggle('leftEdge',x>1)
  strip.classList.toggle('rightEdge',x+strip.clientWidth+1<strip.scrollWidth)
}
function alignTabs(){
  const item=strip.querySelector('.active')
  strip.scrollLeft=item?item.offsetLeft-(strip.clientWidth-item.offsetWidth)/2:0
  edges()
}
strip.addEventListener('scroll',edges,{passive:true})
if(window.ResizeObserver)new ResizeObserver(alignTabs).observe(strip)
else window.addEventListener('resize',alignTabs)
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
  $('visit').hidden=!ui.preview
  $('visitLabel').textContent=t('visitLabel')
  $('visitInfo').textContent=t('visitInfo')
  if(ui.preview){
    const watch={en:'Watch demo',ko:'시연 영상',fr:'Voir la démo',de:'Demo ansehen',es:'Ver demo'}
    const onyx={en:'Onyx testnet',ko:'Onyx 테스트넷',fr:'Réseau de test Onyx',de:'Onyx-Testnetz',es:'Red de pruebas Onyx'}
    $('visitInfo').insertAdjacentHTML('beforeend',' · '+ext('https://portleaf.pages.dev/demo',watch[ui.lang]||watch.en)+' · '+
      ext('https://onyx.testnets.gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1',onyx[ui.lang]||onyx.en)+' · '+
      ext('https://github.com/Jonas-Augustinus-Linus/portleaf','GitHub'))
  }
  $('terms').textContent=t('disclaimer')
  $('tools').innerHTML=icon('home',19)
  $('tools').setAttribute('aria-label',t('allTools'))
  $('tools').onclick=moreMenu
  $('nav').innerHTML=routes.map(k=>'<a href="#'+k+'" '+(ui.view===k?'class="active" aria-current="page"':'')+'>'+icon(k,16)+'<span>'+t(k)+'</span></a>').join('')
  $('lang').value=ui.lang
  $('lang').lastElementChild.textContent=t('browserLanguage')+' · '+document.documentElement.dataset.browser.toUpperCase()
  $('lang').setAttribute('aria-label',t('language'))
  $('bell').hidden=ui.preview
  $('bell').innerHTML=icon('alerts',21)
  $('bell').title=t('alerts')
  $('bell').setAttribute('aria-label',t('alerts'))
  $('bell').classList.toggle('current',ui.view==='alerts')
  identity()
  alignTabs()
  const demo=['drive','lab','native','record','forum','transfer','leaf'].includes(ui.view)
  const general=['news','about'].includes(ui.view)
  const links={lab:'swap',native:'drive',drive:'record',record:'drive',transfer:'wallet',forum:'news',leaf:'swap'}
  $('identity').hidden=['native','forum','record','transfer','leaf'].includes(ui.view)
  if(ui.view==='native')$('identity').disabled=true
  $('context').innerHTML='<div class="heading"><h1>'+t(ui.view==='home'?'dash':ui.view)+'</h1>'+
    (general?'':demo?'<a class="labLabel" href="#about/safety">Gno · dev</a>':'<select id="chainSelect" aria-label="'+t('networkLabel')+'"><option value="main">'+t('mainnet')+'</option><option value="onyx">'+t('testnet')+'</option></select>')+'</div>'+
    '<div class="page-tools">'+(general?(ui.view==='news'?nav('forum','joinForum'):''):demo?nav(links[ui.view]):('<div id="headStatus"><b>'+t('liveWait')+'</b></div>'+
    '<button class="refreshHub" id="sync" aria-label="'+t('refresh')+'" title="'+t('refresh')+'">'+icon('refresh')+'</button>'))+'</div>'
  $('networkDelay').hidden=true
  $('networkDelay').innerHTML='<span id="sourcesAt">'+t('lagNotice')+'</span> '+nav('news')+(ui.key==='main'?' '+ext('https://status.gno.land/','Gno.land'):'')
  if(!demo&&!general){
    $('chainSelect').value=ui.key
    on('chainSelect',e=>{
      ui.key=e.target.value
      const url=new URL(location.href)
      url.searchParams.set('chain',ui.key)
      history.replaceState(null,'',url)
      bootAddress()
      ui.live=null
      ui.pulse=null
      render()
    },'change')
    if(ui.live)liveStatus(ui.live)
    else if(ui.pulse)activity?.pulseStatus(ui.pulse)
    on('sync',render)
  }
  $('foot').textContent=t(ui.view==='native'?'nTest':demo?'driveScope':'foot')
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
  return panel('hubLinks',title('shortcuts')+'<div class="launch">'+['drive','record','native','chain','prices','bridgeView',...(ui.preview?[]:['alerts'])].map(k=>'<a href="#'+k+'">'+icon(k,19)+'<span>'+t(k)+'</span>'+icon('more')+'</a>').join('')+'</div>')
}
function moreMenu(){
  sheet(t('allTools'),'<div class="launch allLinks">'+[...routes,'record','transfer','native','bridgeView','lab',...(ui.preview?[]:['alerts'])].map(k=>'<a href="#'+k+'">'+icon(k,19)+'<span>'+t(k)+'</span>'+icon('more')+'</a>').join('')+'</div>')
}
function shortcuts(){
  return '<div class="launch quick" aria-label="'+t('directTools')+'">'+[["send","send",""],["swap","swap","swap"],["saveShort","record","record"],["requestPay","file","native"]].map(([k,i,to])=>{
    const body='<span>'+icon(i,22)+'</span>'+t(k)
    return to?'<a href="#'+to+'">'+body+'</a>':'<button id="quickSend">'+body+'</button>'
  }).join('')+'</div>'
}
function chooseSend(){
  sheet(t('chooseSend'),(ui.preview?msg('previewRead'):btn('sendNative','send','send','main wide')+'<p class="hint">GNOT · '+networkName()+'</p>')+
    '<a href="#transfer" class="secondary wide">'+icon('send')+t('usdTest')+'</a>'+msg('noStable')+nav('native','tryWallet'))
  on('sendNative',()=>ui.connected?send():openIdentity())
}
function shortNews(){
  return panel('headlines',title('updateList',nav('news','more'),'news')+'<div id="topNews">'+waiting()+'</div>')
}
function startNews(){
  const version=ui.version
  import('./news.js').then(s=>{if(ui.version===version)s.news(ui.view==='home')}).catch(e=>{if(version===ui.version)failure($('topNews')||$('page'),e,render)})
}
function bookIntro(){
  return '<div class="bookIntro"><a href="#record">'+icon('record',21)+t('newRecord')+icon('more',15)+'</a><a href="#transfer">'+icon('send',18)+t('usdTest')+icon('more',15)+'</a></div>'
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
  observer?.disconnect()
  observer=null
  const version=++ui.version
  ui.watchHead=null
  ui.view=view()
  frame()
  const page=$('page')
  page.className='view-'+ui.view
  page.setAttribute('aria-busy','false')
  $('error').textContent=''
  previousNews=Date.now()
  previousPrice=Date.now()
  if($('headStatus'))refreshVisible()
  let routesModule,priceDetails
  const cards=['home','chain','swap'].includes(ui.view)
  const prices=['home','prices'].includes(ui.view)
  const extras=['native','alerts','swap','bridgeView'].includes(ui.view)
  if(cards||prices||extras){
    page.innerHTML=waiting()
    try{
      // A direct visit to the forum, guide or a file does not load a market.
      const [market,feed,module,detail]=await Promise.all([
        cards?import('./market.js'):null,
        prices?import('./prices.js'):null,
        ['swap','bridgeView'].includes(ui.view)?import('./routes.js'):null,
        ui.view==='prices'?import('./price-details.js'):null,
        extras?strings('extras'):null
      ])
      if(version!==ui.version)return
      if(market)activity=market
      if(feed)pricing=feed
      routesModule=module
      priceDetails=detail?.details
      if(ui.view==='native'){
        featureCSS('bills')
        if(ui.preview){
          ui.dictionary.nSaved=t('visitInfo')+' '+t('previewSession')
          ui.dictionary.nScope=ui.dictionary.nShare=t('visitInfo')
        }
      }
    }catch(e){if(version===ui.version)failure(page,e,render);return}
  }
  switch(ui.view){
    case 'home':
      page.innerHTML='<div class="home-grid">'+pricing.pricesPanel()+'<div class="stack homeUser">'+walletPanel()+shortcuts()+'</div>'+
        '<div class="stack homeData">'+activity.pulseCard()+activity.ranksCard()+historyPanel()+'</div><div class="stack homeActions">'+activity.swapPanel()+shortNews()+nativePanel()+'</div></div>'
      on('quickSend',chooseSend)
      activity?.loadPulse()
      loadWallet()
      pricing?.loadPrices()
      if(ui.saver&&'IntersectionObserver' in window){
        observer=new IntersectionObserver(entries=>{
          if(entries.some(e=>e.isIntersecting)&&ui.version===version){
            observer?.disconnect()
            observer=null
            startNews()
          }
        },{rootMargin:'180px'})
        observer.observe($('headlines'))
      }else startNews()
      activity?.loadSwap(!ui.saver)
      break
    case 'wallet':
      page.innerHTML=two(walletPanel()+shortcuts()+assetPanel()+nativePanel()+sourcesPanel(),historyPanel(),'wallet-layout')
      loadWallet()
      on('quickSend',chooseSend)
      if(/^#tx\/[a-f0-9]{64}$/.test(location.hash)){
        const tx=location.hash.slice(4)
        const url=new URL(location.href)
        url.hash='wallet'
        history.replaceState(null,'',url)
        showReceipt(btoa(tx.match(/../g).map(h=>String.fromCharCode(parseInt(h,16))).join('')))
      }
      break
    case 'chain':
      page.innerHTML=two(activity.pulseCard()+activity.ranksCard(),panel('metrics',title('summary',ui.key==='main'?btn('compareNodes','nodeCheck','cube','text-button'):'')+'<div id="chainTotals">'+waiting()+'</div>')+
        panel('chainRecent',title('latest',btn('searchRecent','lookup','search','text-button'))+'<div id="latestRows">'+waiting()+'</div>'),'chain-layout')
      on('searchRecent',lookup)
      on('compareNodes',async()=>{
        const ticket=sheet(t('nodeCheck'),'<div id="nodeReport">'+waiting()+'</div>')
        try{
          const module=await import('./nodes.js')
          if(ticket===ui.sheet)await module.compare(ticket)
        }catch(e){if(ticket===ui.sheet)failure($('nodeReport'),e)}
      })
      activity?.loadPulse()
      break
    case 'swap':
      page.innerHTML=two(activity.swapPanel()+routesModule.conversion()+panel('tradingNote',title('aboutTrade')+msg('exactPool')+
        '<div class="note-line">'+ext('https://gnoswap.io/','GnoSwap')+nav('lab','practice')+'</div>'),
        walletPanel()+assetPanel()+historyPanel(),'swap-layout')
      activity?.loadSwap()
      routesModule.loadConversion()
      loadWallet()
      break
    case 'prices':
      page.innerHTML=two(pricing.pricesPanel(priceDetails)+panel('signalInfo',title('feedHelp')+msg('oracleNote')+nav('about/prices','about')),
        panel('poolRates',waiting())+panel('priceLinks',title('shortcuts')+'<div class="launch">'+[...['dex','swap','bridgeView'],...(ui.preview?[]:['alerts'])].map(k=>nav(k)).join('')+'</div>'),'prices-layout')
      pricing?.loadPrices()
      break
    case 'bridgeView':
      page.innerHTML=two(panel('solana',waiting()),routesModule.bridgePanel())
      routesModule.loadBridge()
      import('./solana.js').then(s=>{if(ui.version===version)s.loadSolana()}).catch(e=>{if(ui.version===version)failure($('solana'),e,render)})
      break
    case 'news':
      page.innerHTML=waiting()
      startNews()
      break
    case 'dex':
    case 'about':
    case 'leaf':
    case 'forum':
    case 'record':
    case 'transfer':{
      page.innerHTML=waiting()
      try{
        const [component]=await Promise.all(ui.view==='dex'?[import('./dex.js'),strings('exchange')]:
          ui.view==='about'?[import('./about.js'),strings('guide')]:
          ui.view==='leaf'&&location.hash==='#leaf/compare'?[import('./compare.js'),strings('compare')]:
          ui.view==='leaf'&&/^#leaf\/(?:v1|[0-9]+)$/.test(location.hash)?[import('./leaf.js'),strings('leaf')]:
          ui.view==='leaf'?[import('./rewards.js'),strings('rewards'),strings('leaf')]:
          ui.view==='forum'?[import('./forum.js'),strings('book')]:[import('./journal.js'),strings('book')])
        if(version!==ui.version)return
        if(['forum','record','transfer'].includes(ui.view))$('foot').textContent=t('jNetwork')
        await component.mount()
      }catch(e){if(version===ui.version)failure(page,e,render)}
      break
    }
    case 'alerts':{
      if(ui.preview){page.innerHTML=panel('readOnly',msg('previewRead')+nav('home'));break}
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
      page.innerHTML=(ui.view==='drive'?bookIntro():'<div class="bookIntro">'+nav('leaf','tryLeaf')+'</div>')+'<div id="workspace">'+waiting()+'</div>'
      if(!$('fileStyles')){
        const link=document.createElement('link')
        link.id='fileStyles'
        link.rel='stylesheet'
        link.href='/style.css'
        $('hubStyles').before(link)
      }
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
  const path='/hub-'+lang+'.json',boot=$('bootDict')
  if(boot?.dataset.source===path)ui.dictionary=JSON.parse(boot.textContent)
  else{
    const dict=await fetch(path)
    if(!dict.ok)throw Error()
    ui.dictionary=await dict.json()
  }
  ui.lang=lang
  if(ui.preview){
    const d=ui.dictionary
    d.foot=d.previewRead
  }
  await render()
}
on('lang',async e=>{
  const auto=e.target.value==='auto'
  const lang=auto?document.documentElement.dataset.browser:e.target.value
  if(!languages.includes(lang))return
  $('lang').disabled=true
  try{
    const url=new URL(location.href)
    if(ui.lang!==lang)await localize(lang)
    if(auto)url.searchParams.delete('lang')
    else url.searchParams.set('lang',lang)
    history.replaceState(null,'',url)
    try{document.cookie='leaf_lang='+lang+'; Max-Age='+(auto?0:31536000)+'; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}catch{}
  }catch{$('error').textContent=t('unavailable')}
  finally{$('lang').value=ui.lang;$('lang').disabled=false}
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
  if(ui.preview||typeof window.adena?.On!=='function'||ui.bound)return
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
    activity?.loadSwap()
  }
})
function connectivity(){
  $('connectivity').hidden=navigator.onLine!==false
  $('connectivity').textContent=navigator.onLine===false?t('noNetwork'):''
}
window.addEventListener('offline',connectivity)
window.addEventListener('online',connectivity)
function liveStatus(head){
  const box=$('headStatus')
  if(!box)return
  if(!head||navigator.onLine===false){
    $('networkDelay').hidden=navigator.onLine===false
    box.className='late'
    box.textContent=t('offline')
    return
  }
  const stale=head.rpcUnavailable||head.delayed||head.cachedStale||Math.abs(Date.now()/1000-head.time)>20||head.lag==null||head.lag>3
  $('networkDelay').hidden=!stale
  $('sourcesAt').textContent=head.indexOnly?(head.rpcUnavailable?t('rpcMissing'):'RPC #'+number(head.height)+' · '+formatTime(head.time))+
    ' / '+t('indexName')+' #'+number(head.indexHeight)+' · '+formatTime(head.indexTime)+' · '+t('indexUse'):t('lagNotice')
  box.className=stale?'late':'synced'
  if(head.rpcUnavailable){box.textContent=box.title=t('rpcMissing');return}
  box.innerHTML='<i></i><b><span class="liveLabel">'+t(stale?'delayed':'liveNow')+' · </span>#'+number(head.height)+'</b>'+
    '<span>'+formatTime(head.time)+(head.lag>0?' · '+t('indexLag')+' '+number(head.lag):'')+'</span>'
  box.title=chainId()+' · '+formatTime(head.time,true)
}
let previousNews=0,previousPrice=0
async function refreshVisible(){
  const version=ui.version, key=ui.key
  if(ui.live)liveStatus(ui.live)
  if(!document.hidden&&['home','prices'].includes(ui.view))pricing?.priceClock()
  if(ui.view==='dex'&&!document.hidden)window.dispatchEvent(new Event('dex-clock'))
  if(!document.hidden&&$('sheet').open)$('nodeReport')?.dispatchEvent(new Event('node-tick'))
  if(ui.refresh===version||navigator.onLine===false||document.hidden||ui.busy||$('sheet').open||$('modal').open)return
  if(ui.view==='forum'){
    window.dispatchEvent(new Event('forum-tick'))
    return
  }
  if(!observer&&['home','news'].includes(ui.view)&&Date.now()-previousNews>180000){previousNews=Date.now();startNews()}
  if(!$('headStatus'))return
  ui.refresh=version
  try{
    const p=await api('head?chain='+key,undefined,10000)
    if(version!==ui.version||key!==ui.key)return
    const valid=n=>Number.isSafeInteger(n)&&n>0
    if(p.chain!==chainId()||(p.rpcUnavailable?
      !p.indexOnly||!valid(p.indexHeight)||!valid(p.indexTime)||p.height!==null||p.time!==null||p.indexed!==null:
      !valid(p.height)||!valid(p.time)))throw Error()
    const before=ui.live
    ui.live=p
    liveStatus(p)
    const changed=p.indexed&&p.indexed!==before?.indexed
    if($('headStatus')?.classList.contains('synced'))$('getQuote')?.dispatchEvent(new Event('market-resumed'))
    if(['home','prices'].includes(ui.view)&&Date.now()-previousPrice>(changed?2600:25000)){
      previousPrice=Date.now()
      pricing?.loadPrices(true)
    }
    if(changed)ui.watchHead?.(p)
    if(changed||p.indexOnly&&p.indexHeight!==before?.indexHeight){
      if(['home','chain'].includes(ui.view)&&ui.pulse?.height!==(p.indexHeight||p.indexed))activity?.loadPulse(true)
      if(ui.view==='dex')window.dispatchEvent(new Event('dex-tick'))
    }
  }catch{
    if(version===ui.version){
      ui.live=ui.live?{...ui.live,cachedStale:true}:null
      liveStatus(ui.live)
    }
  }finally{if(ui.refresh===version)ui.refresh=null}
}
bootAddress()
detect()
localize(ui.lang).catch(()=>{$('page').textContent='Portleaf · Unable to load. Reload to retry.'})
setInterval(refreshVisible,3500)
document.addEventListener('visibilitychange',refreshVisible)
window.addEventListener('online',refreshVisible)
window.addEventListener('offline',()=>liveStatus(ui.live))
