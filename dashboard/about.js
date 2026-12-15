import {$,ui,t,icon,ext,nav,featureCSS,on} from './widgets.js'

const guide={
  start:{routes:['prices','dex','news','forum'],parts:['explore','try','live'],links:[['Gno.land','https://gno.land/'],['Gno Docs','https://docs.gno.land/']]},
  wallet:{routes:['wallet','transfer','native'],parts:['watch','send','practice','bills'],links:[['Adena','https://www.adena.app/'],['Circle · USDC','https://developers.circle.com/stablecoins/usdc-contract-addresses'],['Tether','https://tether.to/en/supported-protocols/']]},
  trade:{routes:['swap','lab','leaf','dex'],parts:['pair','minimum','review','leaf'],links:[['GnoSwap','https://gnoswap.io/']]},
  prices:{routes:['prices','dex','chain','bridgeView','news'],parts:['price','dex','blocks','nodes','bridge','updates'],links:[['CoinGecko','https://www.coingecko.com/en/coins/gno-land'],['GnoSwap · TWAP','https://docs.gnoswap.io/references/twap'],['Gno RPC','https://docs.gno.land/resources/gnoland-networks/'],['Gno · Solana','https://github.com/gnolang/bridges']]},
  records:{routes:['record','drive'],parts:['bytes','links','save','cost','proof'],links:[['Gno · Storage','https://docs.gno.land/resources/storage-deposit/'],['YouTube','https://support.google.com/youtube/answer/55770']]},
  forum:{routes:['forum','forum/help','forum/following'],parts:['community','postCost','follow','permanent','hide']},
  safety:{routes:['record','transfer'],parts:['separate','access','privacy','keys']},
  disclaimer:{routes:[],parts:['independent','value','rights','availability','third']}
}
const keys=Object.keys(guide)
const link=k=>'#about/'+k
const text=(k,part='')=>t('g'+part+'_'+k)
function topics(k){
  return keys.map((item,i)=>'<a href="'+link(item)+'" '+(k===item?'aria-current="page"':'')+'><span>'+String(i+1).padStart(2,'0')+'</span>'+text(item)+'</a>').join('')
}
function contents(k){
  const r=guide[k]
  const pages=i=>keys[i]?'<a href="'+link(keys[i])+'"><small>'+t(i<keys.indexOf(k)?'gPrev':'gNext')+'</small>'+text(keys[i])+'</a>':'<span></span>'
  const idx=keys.indexOf(k)
  return '<div class="crumb"><a href="#about">Portleaf</a>'+icon('more',14)+text(k)+'</div>'+
    '<h2 id="chapterTitle">'+(k==='start'?'Portleaf':text(k))+'</h2><p class="lead">'+text(k,'Lead')+'</p>'+
    (k==='start'?'<div class="guideStart">'+[['prices','prices'],['dex','dex'],['record','record'],['forum','forum']].map(([route,pict])=>
      '<a href="#'+route+'">'+icon(pict,22)+'<div><b>'+t(route)+'</b><small>'+text(route,'Try')+'</small></div>'+icon('more',14)+'</a>').join('')+'</div>':'')+
    (['wallet','trade','start'].includes(k)?'<div class="guideInfo">'+icon('info')+'<p>'+t(ui.preview?'gPublic':'gPrivate')+'</p></div>':'')+
    r.parts.map(p=>'<section><h3>'+text(p,'Part')+'</h3><p>'+text(p,'Body')+'</p></section>').join('')+
    (r.routes.length&&k!=='start'?'<div class="guideLinks">'+r.routes.map(h=>nav(h,h==='forum/help'?'gHelp':h==='forum/following'?'gFollowing':h)).join('')+'</div>':'')+
    (r.links?'<div class="guideRefs"><span>'+t('gReferences')+'</span>'+r.links.map(([label,url])=>ext(url,label)).join('')+'</div>':'')+
    (k!=='disclaimer'?'<div class="guideWarning">'+icon('info')+nav('about/disclaimer','disclaimer')+'</div>':'')+
    '<div class="guideNext">'+pages(idx-1)+pages(idx+1)+'</div>'
}
export function mount(){
  featureCSS('about')
  const asked=location.hash.split('/')[1]
  const k=keys.includes(asked)?asked:'start'
  document.title=text(k)+' · Portleaf'
  $('page').innerHTML='<div class="guideGrid"><aside class="guideMenu">'+
    '<div class="guideTop">'+icon('about',20)+'<b>Portleaf</b><span>'+t('gBook')+'</span></div>'+
    '<label class="guideFind">'+icon('search')+'<input id="guideSearch" type="search" placeholder="'+t('gSearch')+'" aria-label="'+t('gSearch')+'"></label>'+
    '<div id="chapters" role="navigation" aria-label="'+t('gBook')+'">'+topics(k)+'</div><p id="noGuideResult" class="hint" hidden>'+t('gNone')+'</p>'+
    '</aside><article class="guideBody" aria-labelledby="chapterTitle">'+contents(k)+'</article></div>'
  const menu=$('chapters'),active=menu.querySelector('[aria-current]')
  menu.scrollLeft=active.offsetLeft
  on('guideSearch',e=>{
    const q=e.target.value.trim().toLocaleLowerCase(ui.lang)
    let total=0
    for(const [i,a] of [...menu.querySelectorAll('a')].entries()){
      const name=keys[i]
      const source=[text(name),text(name,'Lead'),...guide[name].parts.flatMap(p=>[text(p,'Part'),text(p,'Body')])]
      a.hidden=!source.join(' ').toLocaleLowerCase(ui.lang).includes(q)
      total+=Number(!a.hidden)
    }
    $('noGuideResult').hidden=!!total
    menu.scrollLeft=0
  },'input')
  on('guideSearch',e=>{
    if(e.key==='Enter')menu.querySelector('a:not([hidden])')?.click()
  },'keydown')
}
