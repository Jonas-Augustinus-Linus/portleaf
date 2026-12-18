import {$,ui,t,languages,api,formatTime,number,strings,featureCSS,icon,btn,sheet,closeSheet,warn,msg,panel,title,nav,ext,on,waiting,failure,networkName,chainId,invoke,bootAddress,setAddress} from './widgets.js'
import {identity,walletPanel,historyPanel,loadWallet,openIdentity,send} from './wallet.js'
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
  if(new URLSearchParams(location.search).has('file')||h==='files')return 'drive'
  return 'home'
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
  $('start').textContent=t('startHere')
  $('start').href='/start?lang='+ui.lang
  $('visitInfo').textContent=t('visitInfo')
  if(ui.preview){
    const watch={en:'Watch demo',ko:'시연 영상',fr:'Voir la démo',de:'Demo ansehen',es:'Ver demo'}
    $('visitInfo').insertAdjacentHTML('beforeend',' '+ext('https://portleaf.pages.dev/demo',watch[ui.lang]||watch.en)+' · '+
      ext('https://onyx.testnets.gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1',t('testnet'))+' · '+
      ext('https://github.com/Jonas-Augustinus-Linus/portleaf','GitHub'))
  }
  $('terms').textContent=t('disclaimer')
  $('tools').innerHTML=icon('search',19)+'<span>'+t('toolSearch')+'</span>'
  $('tools').title=t('findHub')+' (Ctrl K)'
  $('tools').setAttribute('aria-label',t('toolSearch')+' · '+t('findHub'))
  $('tools').onclick=()=>finder()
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
  $('identity').hidden=demo
  if(ui.view==='native')$('identity').disabled=true
  $('context').innerHTML='<div class="heading"><h1>'+t(ui.view==='home'?'dash':ui.view)+'</h1>'+
    (general?'':demo?'<a class="labLabel" href="#about/safety">Gno · dev</a>':'<select id="chainSelect" aria-label="'+t('networkLabel')+'"><option value="main">'+t('mainnet')+'</option><option value="onyx">'+t('testnet')+'</option></select>')+'</div>'+
    '<div class="page-tools">'+(general?(ui.view==='news'?nav('forum','joinForum'):''):demo?nav(links[ui.view]):('<div id="headStatus"><b>'+t('liveWait')+'</b></div>'+
    '<button class="refreshHub" id="sync" aria-label="'+t('refresh')+'" title="'+t('refresh')+'">'+icon('refresh')+'</button>'))+'</div>'
  if(ui.view==='home'){
    $('context').firstElementChild.insertAdjacentHTML('afterend','<button id="homeFind" aria-haspopup="dialog">'+icon('search')+t('findHub')+'<kbd aria-hidden="true">'+(/Mac/.test(navigator.platform)?'⌘':'Ctrl')+' K</kbd></button>')
    on('homeFind',()=>finder())
  }
  $('networkDelay').hidden=true
  $('networkDelay').innerHTML='<span id="sourcesAt">'+t('lagNotice')+'</span> '+nav('news')+(ui.key==='main'?' '+ext('https://status.gno.land/','Gno.land'):'')
  if(!demo&&!general){
    $('chainSelect').value=ui.key
    on('chainSelect',e=>{
      const url=new URL(location.href)
      url.searchParams.set('chain',e.target.value)
      history.replaceState(null,'',url)
      render()
    },'change')
    if(ui.live)liveStatus(ui.live)
    else if(ui.pulse)activity?.pulseStatus(ui.pulse)
    on('sync',render)
  }
  $('foot').textContent=t(ui.view==='native'?'nTest':demo?'driveScope':'foot')
  $('sources').innerHTML=icon('info',15)+t('sources')
  $('sources').onclick=()=>finder(true)
}
function nativePanel(){
  return panel('nativeIntro',title('native',nav('native','more'),'file')+msg('nHelp')+'<small class="nTestLabel">'+t('nTest')+'</small>')
}
async function finder(sources=false){
  if(ui.busy||document.querySelector('dialog[open]'))return
  const ticket=sheet(t(sources?'sources':'allTools'),waiting())
  try{
    const module=await import('./finder.js')
    if(ticket!==ui.sheet)return
    if(sources)module.about()
    else module.openTools([...routes,'record','transfer','native','bridgeView','lab',...(ui.preview?[]:['alerts'])])
  }catch(e){
    if(ticket===ui.sheet)failure($('sheetBody').lastElementChild,e,()=>{closeSheet();finder(sources)})
  }
}
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||e.isComposing||!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||e.key.toLowerCase()!=='k')return
  if(e.target.isContentEditable||e.target.closest?.('input,select,textarea,dialog')||ui.busy||document.querySelector('dialog[open]'))return
  e.preventDefault()
  finder()
})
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
  import('./news.js').then(s=>{if(ui.version===version)s.news(ui.view==='home')}).catch(e=>{if(version===ui.version)failure($('topNews')||$('page'),e,startNews)})
}
function selectedNetwork(){
  return new URLSearchParams(location.search).get('chain')==='onyx'?'onyx':'main'
}
async function render(){
  if(ui.busy){ui.deferredView=true;return}
  ui.deferredView=false
  const network=selectedNetwork()
  if(network!==ui.key){
    ui.key=network
    bootAddress()
    ui.live=null
    ui.pulse=null
  }
  if($('sheet').open)closeSheet()
  if($('modal').open)$('modal').close()
  observer?.disconnect()
  observer=null
  const version=++ui.version
  ui.watchHead=null
  ui.view=view()
  if(ui.view!=='swap')delete ui.quoteIntent
  frame()
  const page=$('page')
  page.className='view-'+ui.view
  page.setAttribute('aria-busy','false')
  $('error').textContent=''
  previousNews=Date.now()
  previousPrice=Date.now()
  if($('headStatus'))refreshVisible()
  let routesModule,priceDetails,screens
  const cards=['home','chain','swap'].includes(ui.view)
  const prices=['home','prices'].includes(ui.view)
  const extras=['native','alerts','swap','bridgeView'].includes(ui.view)
  {
    page.innerHTML=waiting()
    try{
      // A direct visit to the forum, guide or a file does not load a market.
      const [market,feed,module,detail,other]=await Promise.all([
        cards?import('./market.js'):null,
        prices?import('./prices.js'):null,
        ['swap','bridgeView'].includes(ui.view)?import('./routes.js'):null,
        ui.view==='prices'?import('./price-details.js'):null,
        ui.view==='home'?null:import('./screens.js'),
        extras?strings('extras'):null
      ])
      if(version!==ui.version)return
      if(market)activity=market
      if(feed)pricing=feed
      routesModule=module
      priceDetails=detail?.details
      screens=other
      if(ui.view==='native'){
        featureCSS('bills')
        if(ui.preview){
          ui.dictionary.nSaved=t('visitInfo')+' '+t('previewSession')
          ui.dictionary.nScope=ui.dictionary.nShare=t('visitInfo')
        }
      }
    }catch(e){if(version===ui.version){delete ui.quoteIntent;failure(page,e,render)}return}
  }
  switch(ui.view){
    case 'home':
      page.innerHTML='<div class="home-grid">'+pricing.pricesPanel()+'<div class="stack homeUser">'+walletPanel()+shortcuts()+'</div>'+
        '<div class="stack homeData">'+activity.pulseCard()+activity.ranksCard()+historyPanel()+'</div><div class="stack homeActions">'+activity.swapPanel()+shortNews()+nativePanel()+'</div></div>'
      on('quickSend',chooseSend)
      activity?.loadPulse()
      loadWallet()
      pricing?.loadPrices()
      if('IntersectionObserver' in window){
        observer=new IntersectionObserver(entries=>{
          if(entries.some(e=>e.isIntersecting)&&ui.version===version){
            observer?.disconnect()
            observer=null
            previousNews=Date.now()
            startNews()
          }
        },{rootMargin:'180px'})
        observer.observe($('headlines'))
      }else startNews()
      activity?.loadSwap(!ui.saver)
      break
    default:
      try{
        await screens.mount(page,version,{activity,pricing,routesModule,priceDetails,first,shortcuts,chooseSend,nativePanel,startNews,render})
      }catch(e){if(version===ui.version){delete ui.quoteIntent;failure(page,e,render)}}
  }
  first=false
}
const dictionaries=new Map()
let localeRequest=0
async function localize(lang){
  const request=++localeRequest
  const path='/hub-'+lang+'.json',boot=$('bootDict')
  let labels=dictionaries.get(lang)
  if(!labels){
    if(boot?.dataset.source===path)labels=JSON.parse(boot.textContent)
    else{
      const dict=await fetch(path)
      if(!dict.ok)throw Error()
      labels=await dict.json()
    }
    dictionaries.set(lang,labels)
  }
  if(request!==localeRequest)return
  ui.dictionary={...labels}
  ui.lang=lang
  if(ui.preview)ui.dictionary.foot=ui.dictionary.previewRead
  await render()
}
on('lang',async e=>{
  const auto=e.target.value==='auto'
  const lang=auto?document.documentElement.dataset.browser:e.target.value
  if(!languages.includes(lang))return
  $('lang').disabled=true
  try{
    if(ui.lang!==lang)await localize(lang)
    if(ui.lang!==lang)return
    const url=new URL(location.href)
    if(auto)url.searchParams.delete('lang')
    else url.searchParams.set('lang',lang)
    history.replaceState(null,'',url)
    try{document.cookie='leaf_lang='+lang+'; Max-Age='+(auto?0:31536000)+'; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}catch{}
  }catch{$('error').textContent=t('unavailable')}
  finally{$('lang').value=ui.lang;$('lang').disabled=false}
},'change')
on('skip',e=>{e.preventDefault();document.querySelector('main').focus()})
window.addEventListener('address',render)
$('sheet').addEventListener('close',()=>{
  if(ui.busy)return
  if(ui.pendingAddressReset)setAddress('')
  else if(ui.deferredView)render()
})
// A history traversal that also changes the query can omit hashchange.
// Coalesce the matching native event, but keep explicit refreshes from invoke().
let lastPop
function navigate(event){
  if(event.type==='hashchange'&&event.newURL&&event.newURL===lastPop){
    lastPop=null
    return
  }
  lastPop=event.type==='popstate'?location.href:null
  const url=new URL(location.href),screen=view()
  if(screen!=='native'){
    for(const k of ['bill','ref','doc','rev','compose'])url.searchParams.delete(k)
    ui.incomingDoc=null
    ui.nativeForm=null
  }
  if(screen!=='drive'){
    url.searchParams.delete('file')
    url.searchParams.delete('v')
  }
  if(url.href!==location.href)history.replaceState(null,'',url)
  window.scrollTo(0,0)
  const lang=url.searchParams.get('lang')
  if(!ui.busy&&!$('lang').disabled&&lang!==ui.lang&&dictionaries.has(lang)){
    localize(lang).catch(()=>{$('error').textContent=t('unavailable')})
  }else render()
}
window.addEventListener('popstate',navigate)
window.addEventListener('hashchange',navigate)
function invalidate(){
  if(!ui.connected)return
  if(ui.busy){ui.pendingAddressReset=ui.address;ui.connected=false;ui.address='';ui.account=null;return}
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
    activity?.loadSwap(!ui.saver||ui.view==='swap')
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
  const source=head.indexOnly?(head.rpcUnavailable?t('rpcMissing'):'RPC #'+number(head.height)+' · '+formatTime(head.time))+
    ' / '+t('indexName')+' #'+number(head.indexHeight)+' · '+formatTime(head.indexTime)+' · '+t('indexUse'):t('lagNotice')
  if($('sourcesAt').textContent!==source)$('sourcesAt').textContent=source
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
  if(!observer&&['home','news'].includes(ui.view)&&Date.now()-previousNews>180000&&
    !document.activeElement?.closest('#newsCards,#topNews')){previousNews=Date.now();startNews()}
  if(!$('headStatus'))return
  ui.refresh=version
  const prices=changed=>{
    if(['home','prices'].includes(ui.view)&&Date.now()-previousPrice>(changed?2600:25000)){
      previousPrice=Date.now()
      pricing?.loadPrices(true)
    }
  }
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
    prices(changed)
    if(changed)ui.watchHead?.(p)
    if(changed||p.indexOnly&&p.indexHeight!==before?.indexHeight){
      if(['home','chain'].includes(ui.view)&&ui.pulse?.height!==(p.indexHeight||p.indexed))activity?.loadPulse(true)
      if(ui.view==='dex')window.dispatchEvent(new Event('dex-tick'))
    }
  }catch{
    if(version===ui.version){
      prices(false)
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
