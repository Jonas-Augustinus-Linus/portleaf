// The first view loads market and wallet data without fetching the other screens.
import {$,ui,t,featureCSS,strings,nav,btn,title,panel,waiting,msg,ext,on,failure,icon,invoke,sheet} from './widgets.js'
import {walletPanel,historyPanel,loadWallet,lookup,showReceipt} from './wallet.js'

function two(a,b,cls=''){
  return '<div class="module-split '+cls+'"><div class="stack">'+a+'</div><div class="stack">'+b+'</div></div>'
}
function assetPanel(){
  return panel('assets',title('assets',nav('swap'))+'<div id="assetTable">'+(ui.address?waiting():msg('trackTokens'))+'</div>')
}
function sourcesPanel(){
  return panel('hubLinks',title('shortcuts')+'<div class="launch">'+['drive','record','native','chain','prices','bridgeView',...(ui.preview?[]:['alerts'])].map(k=>'<a href="#'+k+'">'+icon(k,19)+'<span>'+t(k)+'</span>'+icon('more')+'</a>').join('')+'</div>')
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

export async function mount(page,version,{activity,pricing,routesModule,priceDetails,first,shortcuts,chooseSend,nativePanel,startNews,render}){
  // A forum, guide or file visit must not fetch trading UI.
  let entry=''
  if(ui.preview&&ui.key==='main'&&['swap','wallet'].includes(ui.view)){
    const {tradeLink}=await import('./trade-link.js')
    if(version!==ui.version)return
    entry=tradeLink('',ui.view==='swap'?'main':'secondary')
  }
  switch(ui.view){
    case 'wallet':
      page.innerHTML=two(walletPanel()+entry+shortcuts()+assetPanel()+nativePanel()+sourcesPanel(),historyPanel(),'wallet-layout')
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
      page.innerHTML=two(entry+activity.swapPanel()+routesModule.conversion()+panel('tradingNote',title('aboutTrade')+msg('exactPool')+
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
        if(ui.view==='leaf'&&ui.legacyPool&&location.hash.startsWith('#leaf/rewards/')){
          page.innerHTML=panel('rwMissing',title('unavailable')+nav('leaf'))
          break
        }
        const [component]=await Promise.all(ui.view==='dex'?[import('./dex.js'),strings('exchange')]:
          ui.view==='about'?[import('./about.js'),strings('guide')]:
          ui.view==='leaf'&&location.hash==='#leaf/compare'?[import('./compare.js'),strings('compare')]:
          ui.view==='leaf'&&((ui.legacyPool&&location.hash==='#leaf')||/^#leaf\/(?:v1|[0-9]+)$/.test(location.hash))?[import('./leaf.js'),strings('leaf')]:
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
      }catch(e){if(version===ui.version)failure(page,e,render)}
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
        link.onerror=()=>link.remove()
        $('hubStyles').before(link)
      }
      const target=$('workspace')
      try{
        const drive=await import('/app.js')
        if(version!==ui.version)return
        const file=ui.importFile
        ui.importFile=null
        await drive.mountDrive(target,ui.view==='lab'?'swap':'files',ui.lang,file,first,attachInvoice)
      }catch(e){if(version===ui.version)failure(target,e,render)}
      break
    }
  }
}
