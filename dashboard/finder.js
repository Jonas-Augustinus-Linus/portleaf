import {$,ui,t,esc,on,icon,sheet,closeSheet,featureCSS,formatTime,btn,msg,waiting,api,ext,number,value,chainId,networkName,failure,followPool} from './widgets.js'
import {address,unpackHash,chains} from './chain-data.js'
import {openIdentity,showReceipt,lookup,renderRows} from './wallet.js'

export function about(){
  sheet(t('sources'),'<p>'+t('accountScope')+'</p>'+
    ext('https://docs.gno.land/resources/gnoland-networks/','Gno · RPC & Indexer')+
    '<p>'+t('classify')+'</p>'+ext('https://docs.gnoswap.io/contracts/router/router_dry.gno','GnoSwap · DrySwapRoute')+
    '<p>'+t('oracleNote')+'</p>'+ext('https://docs.gnoswap.io/references/twap','GnoSwap')+' · '+ext('https://www.coingecko.com/en/coins/gno-land','CoinGecko')+
    '<p>'+t('bSource')+'</p>'+ext('https://github.com/gnolang/bridges','Gno ↔ Solana')+
    '<p>'+t('noGnoBridge')+'</p>'+ext('https://docs.chain.link/ccip/directory/mainnet','CCIP')+
    '<p>'+t('driveScope')+'</p><code>gno.land/r/demo/portleaf</code>')
}

// Tools are filtered on this device. A network read needs a separate, explicit action.
// Neither a one-off address lookup nor a receipt lookup changes the watched wallet.
const copy={
  en:['Tool, public address or transaction ID','Search on this device. Use public data only. Never enter a private key.','View balances','No match. Try a tool name or a public Gno address.','Recent transactions','Back to search','One-time lookup. Your watched wallet stays the same.','Results'],
  de:['Werkzeug, öffentliche Adresse oder Transaktions-ID','Lokale Suche. Nur öffentliche Daten eingeben. Niemals private Schlüssel eingeben.','Guthaben ansehen','Kein Treffer. Suche nach einem Werkzeug oder einer öffentlichen Gno-Adresse.','Letzte Transaktionen','Zurück zur Suche','Einmalige Abfrage. Die beobachtete Wallet bleibt unverändert.','Treffer'],
  es:['Herramienta, dirección pública o ID de transacción','La búsqueda es local. Usa solo datos públicos. Nunca escribas una clave privada.','Ver saldos','Sin resultados. Prueba con una herramienta o una dirección pública de Gno.','Transacciones recientes','Volver a buscar','Consulta puntual. La cartera que sigues no cambia.','Resultados'],
  fr:['Outil, adresse publique ou identifiant de transaction','Recherche locale. Utilisez uniquement des données publiques. Ne saisissez jamais de clé privée.','Voir les soldes','Aucun résultat. Essayez un outil ou une adresse publique Gno.','Transactions récentes','Retour à la recherche','Consultation ponctuelle. Le portefeuille suivi reste le même.','Résultats'],
  ko:['도구 이름, 공개 주소 또는 거래 ID','기기 안에서 검색합니다. 공개 정보만 입력하세요. 개인 키는 절대 입력하지 마세요.','잔액 한 번 조회','결과가 없습니다. 도구 이름이나 Gno 공개 주소를 입력하세요.','최근 거래','다시 검색','이번에만 조회합니다. 기존에 보던 지갑은 바뀌지 않습니다.','검색 결과']
}
const tags={
  wallet:'GNOT balance saldo portefeuille Guthaben 잔액 주소',
  prices:'GNOT USD EUR JPY KRW convert conversion 환산 환율 시세 가격',
  dex:'GnoSwap pools markets volume chart liquidity WUGNOT GNS Vergleich Märkte Liquidität marchés paire mercados pares piscinas 풀 거래쌍 비교 유동성 거래량',
  swap:'GNS WUGNOT GnoSwap exchange trade quote 교환 견적',
  chain:'network blocks activity transaction RPC 트랜잭션 블록 혼잡',
  native:'invoice receipt payment request 영수증 청구 결제',
  forum:'topics board replies discussion 게시판 댓글 글',
  transfer:'USD test transfer 송금',
  drive:'files storage data backup fichiers archivos Dateien 저장 파일 백업',
  record:'journal photo hash SHA-256 link 사진 기록 링크',
  bridgeView:'Solana SOL bridge 브릿지',
  about:'help docs guide Hilfe ayuda aide 도움말 가이드',
  leaf:'LEAF rewards burn supply token 발행 보상 소각',
  news:'Gno updates status 공지 뉴스'
}
const normalize=s=>s.normalize('NFC').toLocaleLowerCase(ui.lang).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
const toolIcon=k=>({native:'file',bridgeView:'bridge',lab:'swap'}[k]||k)

// An explicit selection should always land on a view that shows the chosen account.
// Keep session-only lookups and the source screen untouched until that choice.
function watchHere(){
  if(['home','wallet','activity','swap'].includes(ui.view))return
  const next=new URL(location.href)
  for(const k of ['file','v','bill','ref','doc','rev','compose'])next.searchParams.delete(k)
  next.hash='wallet'
  history.pushState(null,'',next)
  window.scrollTo(0,0)
}
const labels={
  en:['Search Portleaf','Tools & wallets','DEX pools','Tool, label, Gno address or transaction ID','Token, pair, pool ID or path','Saved on this device','This address will be sent to Portleaf for a one-time lookup.','Use up to 512 characters.','View balance','Activity','Pay & record','Explore'],
  ko:['Portleaf 검색','도구와 지갑','DEX 거래쌍','도구, 별명, Gno 주소 또는 거래 ID','토큰, 거래쌍, 풀 ID 또는 경로','기기에 저장한 주소','누른 주소만 Portleaf로 보내 한 번 조회합니다.','512자 이내로 입력하세요.','잔액 조회','내 활동','결제와 기록','둘러보기'],
  de:['Portleaf durchsuchen','Tools & Wallets','DEX-Pools','Tool, Name, Gno-Adresse oder Transaktions-ID','Token, Paar, Pool-ID oder Pfad','Auf diesem Gerät gespeichert','Zur einmaligen Abfrage wird die ausgewählte Adresse an Portleaf gesendet.','Höchstens 512 Zeichen eingeben.','Guthaben ansehen','Aktivität','Zahlen & speichern','Entdecken'],
  es:['Buscar en Portleaf','Herramientas y carteras','Pools DEX','Herramienta, alias, dirección Gno o ID de transacción','Token, par, ID o ruta del pool','Guardado en este dispositivo','Solo se enviará a Portleaf la dirección que elijas para consultarla una vez.','Usa hasta 512 caracteres.','Ver saldo','Actividad','Pagos y registros','Explorar'],
  fr:['Rechercher dans Portleaf','Outils et portefeuilles','Pools DEX','Outil, libellé, adresse Gno ou ID de transaction','Jeton, paire, ID ou chemin du pool','Enregistré sur cet appareil','Seule l’adresse choisie sera envoyée à Portleaf pour cette consultation.','Limitez la saisie à 512 caractères.','Voir le solde','Activité','Paiements et archives','Explorer']
}
const groups=[
  ['wallet','findWatch','findReceipt','drive'],
  ['swap','native','record','transfer','lab'],
  ['home','prices','dex','chain','news','forum','leaf','bridgeView','about','alerts']
]
function optInLink(e){
  return !e.defaultPrevented&&!e.button&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey
}
export function openTools(routes,initial=''){
  featureCSS('finder')
  const [,note,balance,empty,,,,results]=copy[ui.lang],d=labels[ui.lang]
  const key=ui.key,version=ui.version
  const ticket=sheet(d[0],'<div class="finder finderSearch">'+
    '<div class="findModes"><button type="button" id="findTools" aria-pressed="true">'+d[1]+'</button>'+
    '<button type="button" id="findPools" aria-pressed="false">'+d[2]+'</button></div>'+
    '<label class="findField" for="findInput">'+icon('search',19)+'<span class="sr-only" id="findLabel"></span>'+
    '<input type="search" id="findInput" aria-describedby="findNote" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>'+
    '<p id="findNote" class="hint">'+note+'</p>'+
    '<div class="findBody" id="findBody"><div id="findStatus" role="status"></div><div id="findResults"></div></div></div>')
  const input=$('findInput'),box=$('findResults'),status=$('findStatus'),body=$('findBody')
  const items=[['findReceipt',t('lookup'),'receipt','tx hash transaction receipt 거래 영수증'],
    ['findWatch',t('watch'), 'eye','address g1 계정 주소 '+t('watchAddress')],
    ...routes.map(k=>[k,t(k),toolIcon(k),k+' '+(tags[k]||'')])]
  const again=()=>openTools(routes,input.value)
  const current=()=>ticket===ui.sheet&&version===ui.version&&key===ui.key&&box.isConnected
  let pools=false,revision=0
  function tools(rows){
    return '<div class="launch allLinks">'+rows.map(([k,name,i])=>{
      const text=icon(i,18)+'<span>'+esc(name)+'</span>'
      return k.startsWith('find')?'<button type="button" id="'+k+'">'+text+'</button>':
        '<a href="#'+k+'">'+text+'</a>'
    }).join('')+'</div>'
  }
  function display(found,all){
    box.innerHTML=all?groups.map((group,i)=>{
      const rows=group.map(k=>found.find(x=>x[0]===k)).filter(Boolean)
      return rows.length?'<h3>'+d[i+9]+'</h3>'+tools(rows):''
    }).join(''):tools(found)
    on('findWatch',()=>{openIdentity(watchHere);$('address')?.focus()})
    on('findReceipt',()=>lookup())
    box.querySelectorAll('a').forEach(a=>a.onclick=e=>{if(optInLink(e))closeSheet()})
  }
  async function searchMarket(raw,id){
    const area=document.createElement('div')
    area.id='findMarket'
    box.replaceChildren(area)
    status.textContent=''
    area.innerHTML=waiting()
    const active=()=>current()&&area.isConnected&&revision===id
    try{
      const {findPools}=await import('./find-pools.js')
      if(active())await findPools(area,raw,key,closeSheet)
    }catch(e){if(active())failure(area,e,()=>{input.focus();filter()})}
  }
  function available(){
    try{return !!localStorage.getItem('leaf.watch.v1.'+key)}catch{return false}
  }
  async function saved(raw,id,count){
    // An address book is optional. Do not request or expose any network data while typing.
    if(!available())return
    let find
    try{find=(await import('./wallet-watch.js')).findWatches}catch{return}
    if(!current()||revision!==id||!find)return
    const entries=find(raw,key)
    if(!entries.length)return
    status.textContent=results+' · '+number(count+entries.length)
    const list=document.createElement('section')
    list.id='findSaved'
    list.innerHTML='<h3>'+d[5]+' · '+esc(chainId())+'</h3><p class="hint" id="savedScope">'+d[6]+'</p>'
    entries.forEach(({address:who,label})=>{
      const button=document.createElement('button')
      button.type='button'
      button.setAttribute('aria-describedby','savedScope')
      button.innerHTML=icon('eye',17)+'<span><bdi>'+esc(label||d[8])+'</bdi><span dir="ltr">'+esc(who)+'</span></span>'+icon('more',15)
      button.onclick=()=>{
        if(!current()||revision!==id)return
        if(!find(raw,key).some(x=>x.address===who&&x.label===label)){input.focus();filter();return}
        peek(who,key,again)
      }
      list.append(button)
    })
    box.prepend(list)
  }
  function filter(){
    if(!current())return
    const id=++revision,raw=input.value.trim()
    body.scrollTop=0
    if(raw.length>512){status.textContent=d[7];box.replaceChildren();return}
    if(pools){searchMarket(raw,id);return}
    const isAddress=address(raw)
    let hash=null
    if(!isAddress&&raw)try{hash=unpackHash(raw.replace(/^0x(?=[a-f\d]{64}$)/i,''))}catch{}
    if(isAddress||hash){
      status.textContent=networkName()+' · '+chainId()
      box.innerHTML='<code>'+esc(raw)+'</code><p class="hint" id="findScope">'+esc(t('accountScope'))+'</p>'+
        '<button id="openFind" aria-describedby="findStatus findScope" class="main wide">'+icon(isAddress?'eye':'receipt')+(isAddress?balance:t('lookup'))+'</button>'
      on('openFind',()=>isAddress?peek(raw,key,again):showReceipt(hash,key,again,copy[ui.lang][5]))
      return
    }
    const term=normalize(raw).trim(),words=term.split(/\s+/)
    const found=raw&&!term?[]:items.filter(([k,name,,hints])=>{
      const target=normalize(name+' '+hints)
      return words.every(w=>target.includes(w))
    })
    const exactPool=/^[a-f0-9]{16}$/i.test(raw)
    status.textContent=found.length?(raw?results+' · '+number(found.length):''):
      exactPool?networkName()+' · '+chainId():/^g1/i.test(raw)?t('badWatchAddress'):empty
    display(found,!raw)
    if(exactPool){
      const a=document.createElement('a')
      a.href='#dex/'+raw.toLowerCase()
      a.className='secondary wide'
      a.textContent=d[2]+' · '+raw
      a.onclick=e=>followPool(e,raw.toLowerCase(),key,closeSheet)
      box.prepend(a)
    }
    if(term)saved(raw,id,found.length+Number(exactPool))
  }
  function mode(market){
    pools=market
    $('findTools').setAttribute('aria-pressed',String(!pools))
    $('findPools').setAttribute('aria-pressed',String(pools))
    input.placeholder=$('findLabel').textContent=d[pools?4:3]
    // Preserve what the user typed. A pool lookup only fetches a chain directory.
    input.focus({preventScroll:true})
    filter()
  }
  on('findPools',()=>mode(true))
  on('findTools',()=>mode(false))
  input.value=initial
  input.oninput=e=>{if(!e.isComposing)filter()}
  input.oncompositionend=filter
  body.parentElement.onkeydown=e=>{
    if(e.isComposing||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
    if(e.key==='Enter'&&e.repeat){e.preventDefault();return}
    if(e.target!==input&&!box.contains(e.target))return
    if(!['Enter','ArrowUp','ArrowDown'].includes(e.key))return
    const list=[...box.querySelectorAll('button:enabled,a[href]')].filter(el=>el.getClientRects().length)
    const first=list[0]
    if(e.key==='Enter'){
      if(e.target!==input||!input.value.trim())return
      e.preventDefault()
      if(!first){if(!pools&&input.value.trim().length<=512)$('findPools').focus();return}
      // Enter in text cannot send the query or opt in to an account or trade.
      if(pools||first.id==='openFind'||first.closest('#findSaved'))first.focus()
      else first.click()
      return
    }
    if(!first)return
    e.preventDefault()
    const i=list.indexOf(e.target)
    if(e.key==='ArrowUp')(i<0?list.at(-1):list[i-1]||input).focus()
    else (list[i+1]||input).focus()
  }
  mode(false)
  if(initial)input.select()
}

export async function peek(who,key,back,backLabel,cached){
  if(!Object.hasOwn(chains,key)||!address(who)||(!backLabel&&key!==ui.key))return
  featureCSS('finder')
  const label=key==='main'?t('mainnet'):t('testnet')
  const ticket=sheet(t(backLabel?'balance':'readOnly'),'<div class="finder">'+btn('finderBack','allTools','search','text-button')+
    '<p>'+esc(label)+' · '+esc(chains[key])+'</p><code>'+esc(who)+'</code>'+
    '<div id="findAccount">'+waiting()+'</div></div>')
  const target=$('findAccount')
  $('finderBack').textContent=backLabel||copy[ui.lang][5]
  $('finderBack').focus({preventScroll:true})
  on('finderBack',back)
  const current=()=>ticket===ui.sheet&&(backLabel||key===ui.key)&&target.isConnected
  try{
    const r=cached?.response||await api('account',{chain:key,address:who,times:!backLabel})
    if(!current())return
    if(r.address!==who||r.chain!==chains[key]||!Number.isSafeInteger(r.height)||r.height<1||!Number.isSafeInteger(r.time))throw Error('wrongData')
    const [,,,,recent,,once]=copy[ui.lang]
    const at='#'+number(r.height)+' · '+formatTime(r.time,true)
    target.innerHTML='<p class="hint">'+at+'</p>'+
      ['gnot','wugnot','gns'].map(k=>'<div class="kv"><span>'+k.toUpperCase()+'</span><b>'+value(r[k])+'</b></div>').join('')+
      msg('assetScope')+'<p class="hint">'+once+'</p>'
    if(backLabel)return
    const same=ui.address===who
    target.insertAdjacentHTML('beforeend',(same?'<a href="#wallet" id="findWallet" class="secondary wide">'+icon('wallet')+t('wallet')+'</a>':btn('findFollow','watch','eye','secondary wide'))+
      '<div class="title"><h3>'+recent+'</h3>'+btn('findRefresh','refresh','refresh','text-button')+'</div><div id="findRows"></div>')
    on('findWallet',e=>{if(optInLink(e))closeSheet()})
    on('findRefresh',()=>peek(who,key,back))
    if(Array.isArray(r.activity?.entries)){
      const rows=$('findRows'),state={response:r,row:-1}
      rows.addEventListener('click',e=>{state.row=Number(e.target.closest('[data-i]')?.dataset.i??-1)},true)
      renderRows(rows,r.activity.entries.slice(0,5),key,()=>peek(who,key,back,undefined,state))
      if(cached?.row>=0)rows.querySelector('[data-i="'+cached.row+'"]')?.focus()
    }else $('findRows').textContent=t('unavailable')
    on('findFollow',()=>{
      openIdentity(watchHere)
      const addressInput=$('address')
      addressInput.value=who
      addressInput.dispatchEvent(new Event('input',{bubbles:true}))
      addressInput.focus()
    })
  }catch(e){if(current())failure(target,e,()=>peek(who,key,back,backLabel))}
}
