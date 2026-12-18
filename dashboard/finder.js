import {$,ui,t,esc,on,icon,sheet,closeSheet,featureCSS,formatTime,btn,msg,waiting,api,ext,number,value,chainId,networkName,failure} from './widgets.js'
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
  dex:'GnoSwap pools markets volume chart liquidity Vergleich 비교 유동성 거래량',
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
export function openTools(routes,initial=''){
  featureCSS('finder')
  const [label,note,balance,empty,,,,results]=copy[ui.lang]
  const ticket=sheet(t('allTools'),'<div class="finder">'+
    '<label class="input-label" for="findInput">'+label+'</label>'+
    '<div class="findField">'+icon('search',20)+'<input type="search" id="findInput" aria-describedby="findNote" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="160"></div>'+
    '<p id="findNote" class="hint">'+note+'</p><div id="findStatus" role="status"></div><div id="findResults"></div></div>')
  const input=$('findInput'),box=$('findResults'),status=$('findStatus')
  const key=ui.key
  const items=[['findReceipt',t('lookup'),'receipt','tx hash transaction receipt 거래 영수증'],
    ['findWatch',t('watch'), 'eye','address g1 계정 주소 '+t('watchAddress')],
    ...routes.map(k=>[k,t(k),toolIcon(k),k+' '+(tags[k]||'')])]
  const again=()=>openTools(routes,input.value)
  function filter(){
    if(ticket!==ui.sheet)return
    const raw=input.value.trim(),words=normalize(raw).split(/\s+/)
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
    const found=items.filter(([k,name,i,hints])=>{
      const target=normalize(name+' '+hints)
      return words.every(w=>target.includes(w))
    })
    status.textContent=found.length?(raw?results+' · '+number(found.length):''):
      /^g1/i.test(raw)?t('badWatchAddress'):empty
    box.innerHTML='<div class="launch allLinks">'+found.map(([k,name,i])=>{
      const body=icon(i,19)+'<span>'+esc(name)+'</span>'+icon('more',14)
      return k.startsWith('find')?'<button type="button" id="'+k+'">'+body+'</button>':
        '<a href="#'+k+'">'+body+'</a>'
    }).join('')+'</div>'
    on('findWatch',()=>{openIdentity(watchHere);$('address')?.focus()})
    on('findReceipt',()=>{lookup()})
    box.querySelectorAll('a').forEach(a=>a.onclick=e=>{
      if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
      closeSheet()
    })
  }
  input.value=initial
  input.oninput=filter
  input.onkeydown=e=>{
    if(e.isComposing||e.repeat||e.defaultPrevented)return
    const first=box.querySelector('button,a')
    if(!first)return
    if(e.key==='ArrowDown'){e.preventDefault();first.focus()}
    // Never submit a pasted token over the network from the input.
    if(e.key==='Enter'&&input.value.trim()){
      e.preventDefault()
      if(first.id==='openFind')first.focus()
      else first.click()
    }
  }
  filter()
  input.focus({preventScroll:true})
  if(initial)input.select()
}

async function peek(who,key,back){
  const ticket=sheet(t('readOnly'),'<div class="finder">'+btn('finderBack','allTools','search','text-button')+
    '<p>'+esc(networkName())+' · '+esc(chains[key])+'</p><code>'+esc(who)+'</code>'+
    '<div id="findAccount">'+waiting()+'</div></div>')
  const target=$('findAccount')
  $('finderBack').textContent=copy[ui.lang][5]
  $('finderBack').focus({preventScroll:true})
  on('finderBack',back)
  const current=()=>ticket===ui.sheet&&key===ui.key&&target.isConnected
  try{
    const r=await api('account',{chain:key,address:who,times:true})
    if(!current())return
    if(r.address!==who||r.chain!==chains[key]||!Number.isSafeInteger(r.height)||r.height<1||!Number.isSafeInteger(r.time))throw Error('wrongData')
    const [,,,,recent,,once]=copy[ui.lang]
    const at='#'+number(r.height)+' · '+formatTime(r.time,true)
    target.innerHTML='<p class="hint">'+at+'</p>'+
      ['gnot','wugnot','gns'].map(k=>'<div class="kv"><span>'+k.toUpperCase()+'</span><b>'+value(r[k])+'</b></div>').join('')+
      msg('assetScope')+'<p class="hint">'+once+'</p>'+btn('findFollow','watch','eye','secondary wide')+
      '<h3>'+recent+'</h3><div id="findRows"></div>'
    if(Array.isArray(r.activity?.entries))renderRows($('findRows'),r.activity.entries.slice(0,5),key,()=>peek(who,key,back))
    else $('findRows').textContent=t('unavailable')
    on('findFollow',()=>{
      openIdentity(watchHere)
      const addressInput=$('address')
      addressInput.value=who
      addressInput.dispatchEvent(new Event('input',{bubbles:true}))
      addressInput.focus()
    })
  }catch(e){if(current())failure(target,e,()=>peek(who,key,back))}
}
