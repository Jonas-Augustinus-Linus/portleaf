// Loaded only after the visitor chooses to read a GnoSwap directory.
// Only public identities live in memory. Neither the query nor a wallet is sent.
import {$,ui,t,esc,api,chainId,networkName,featureCSS,number,formatTime,err,followPool} from './widgets.js'
import {chains} from './chain-data.js'
import {canonical,poolId,symbol,requireThat,wug} from './pool-amounts.js'

const copy={
  en:['Matching pools','No matching pools in this list.','Unreviewed','Limited list','Show more pools','Try a shorter search.','Directory','Market','WUGNOT is wrapped GNOT. Check the token path before choosing a pool.'],
  ko:['검색된 풀','이 목록에 일치하는 풀이 없습니다.','미검토','일부 풀만 표시','풀 더 보기','검색어를 줄여 주세요.','풀 목록','시장','WUGNOT은 GNOT을 래핑한 별도 토큰입니다. 풀을 고르기 전에 토큰 경로를 확인하세요.'],
  fr:['Pools correspondants','Aucun pool correspondant dans cette liste.','Non vérifié','Liste partielle','Voir plus de pools','Raccourcissez votre recherche.','Répertoire','Marché','WUGNOT est la version enveloppée de GNOT. Vérifiez le chemin du jeton avant de choisir un pool.'],
  de:['Passende Pools','Keine passenden Pools in dieser Liste.','Ungeprüft','Unvollständige Liste','Weitere Pools anzeigen','Bitte die Suchanfrage kürzen.','Verzeichnis','Markt','WUGNOT ist die verpackte Form von GNOT. Prüfe vor der Poolauswahl den Token-Pfad.'],
  es:['Pools coincidentes','No hay pools que coincidan en esta lista.','Sin revisar','Lista parcial','Ver más pools','Acorta la búsqueda.','Directorio','Mercado','WUGNOT es la versión envuelta de GNOT. Verifica la ruta del token antes de elegir un pool.']
}

async function identity({path,id,base,quote,inverse,fee,unlisted}){
  const pair=canonical(path)
  requireThat(pair&&pair.inverse===inverse&&pair.fee===fee&&
    symbol(inverse?pair.b:pair.a)===base&&symbol(inverse?pair.a:pair.b)===quote&&id===await poolId(path))
  return {path,id,base,quote,fee,unlisted:unlisted!==false,wrapped:pair.a===wug||pair.b===wug}
}

async function read(key){
  const d=await api('dex?chain='+key+'&layout=open')
  requireThat(d.chain===chains[key]&&Array.isArray(d.pairs))
  const catalog=d.directory&&d.directoryTime!=null
  const time=catalog?d.directoryTime:d.time
  requireThat(Number.isSafeInteger(time)&&time>0)
  const pairs=await Promise.all(d.pairs.map(identity))
  requireThat(new Set(pairs.map(p=>p.id)).size===pairs.length)
  return {pairs,time,catalog,limited:d.bounded||!catalog,late:d.delayed||d.cachedStale||d.indexOnly}
}

// Share one in-flight read across edits. Keep the same snapshot while typing,
// even after expiry. A new sheet or an explicit retry can refresh the list.
const directories=new Map()
const delayed=d=>d.late||Math.abs(Date.now()/1000-d.time)>25
function directory(key,retry){
  const prior=directories.get(key)
  if(prior&&!retry&&(!prior.done||prior.ticket===ui.sheet||prior.value&&!delayed(prior.value))){
    prior.ticket=ui.sheet
    return prior.promise
  }
  const entry={ticket:ui.sheet}
  entry.promise=read(key).then(d=>entry.value=d).finally(()=>{entry.done=true})
  directories.set(key,entry)
  return entry.promise
}

function matches(term){
  if(!term)return ()=>true
  const id=/^(?:#dex\/)?([a-f\d]{16})$/i.exec(term)
  if(id)return p=>p.id===id[1].toLowerCase()
  // Exact names are case sensitive. A :100 path must never match :10000.
  if(term.includes(':'))return p=>p.path===term
  if(term.startsWith('gno.land/'))return p=>p.path.split(':').slice(0,2).includes(term)
  if(/^g1[a-z\d]{38}$/.test(term))return p=>p.path.split(':').some(k=>k.startsWith('gno.land/r/'+term+'/'))
  const tokens=term.toUpperCase().split(/[\s/·]+/)
  const last=tokens.at(-1),pct=/^(\d)(?:[.,](\d{1,4}))?%$/.exec(last)
  let fee
  if(pct||tokens.length===3&&/^(100|500|3000|10000)$/.test(last)){
    tokens.pop()
    fee=pct?Number(pct[1]+(pct[2]||'').padEnd(4,'0')):Number(last)
  }
  return p=>{
    if(fee!==undefined&&fee!==p.fee)return false
    const a=p.base.toUpperCase(),b=p.quote.toUpperCase()
    // Discover wrapped GNOT only through the canonical WUGNOT path.
    const is=(name,t)=>name===t||t==='GNOT'&&p.wrapped&&name==='WUGNOT'
    if(tokens.length===2)return is(a,tokens[0])&&is(b,tokens[1])||is(b,tokens[0])&&is(a,tokens[1])
    if(tokens[0]==='GNOT')return tokens.length===1&&(is(a,'GNOT')||is(b,'GNOT'))
    return !tokens.length||tokens.length===1&&(a.startsWith(tokens[0])||b.startsWith(tokens[0]))
  }
}

export async function findPools(box,term,key,onClose,retry=false){
  if(!box.isConnected||key!==ui.key)return
  featureCSS('find-pools')
  const ticket=ui.sheet,[title,none,unknown,limited,more,shorter,catalog,market,wrapped]=copy[ui.lang]
  const status=document.createElement('div')
  status.setAttribute('role','status')
  box.replaceChildren(status)
  const current=()=>ticket===ui.sheet&&key===ui.key&&status.isConnected&&status.parentNode===box
  const chain=networkName()+' · '+chainId()+' · '
  const raw=term.trim()
  if(raw.length>512){status.textContent=shorter;return}
  status.textContent=chain+t('loading')
  function button(label,fn){
    const b=document.createElement('button')
    b.type='button'
    b.className='text-button'
    b.textContent=label
    b.onclick=fn
    box.append(b)
    return b
  }
  const reload=()=>{
    if(!current())return
    $('findInput')?.focus({preventScroll:true})
    findPools(box,term,key,onClose,true)
  }
  try{
    const d=await directory(key,retry)
    if(!current())return
    const rows=d.pairs.filter(matches(raw)),late=delayed(d)
    status.textContent=chain+(late?t('delayed')+' · ':'')+(d.catalog?catalog:market)+' '+formatTime(d.time,true)+
      (d.limited?' · '+limited:'')+' · '+(rows.length?title+' · '+number(rows.length):none)
    if(raw.toUpperCase().split(/[\s/·]+/).includes('GNOT')&&rows.some(p=>p.wrapped)){
      const note=document.createElement('strong')
      note.textContent=wrapped
      status.append(note)
    }
    const links=document.createElement('div')
    links.className='poolLinks'
    box.append(links)
    const next=button(more,()=>append(true))
    let count=0
    function append(focus){
      const start=count
      for(const p of rows.slice(start,start+6)){
        const a=document.createElement('a')
        a.href='#dex/'+p.id
        a.innerHTML='<strong>'+esc(p.base)+' / '+esc(p.quote)+' · '+number(p.fee/10000)+'%</strong>'+
          '<span>'+esc(chainId())+' · ID '+p.id+(p.unlisted?' · <b>'+unknown+'</b>':'')+'</span>'+
          '<small>'+esc(p.path)+'</small>'
        a.onclick=e=>{
          if(!current()){e.preventDefault();return}
          followPool(e,p.id,key,onClose)
        }
        links.append(a)
        count++
      }
      if(focus)links.children[start]?.focus()
      next.hidden=count===rows.length
    }
    append(false)
    if(late||d.limited)button(t('retry'),reload)
  }catch(e){
    if(!current())return
    status.textContent=chain+t(err(e))
    button(t('retry'),reload)
  }
}
