// Read-only personal activity, one bounded indexer page at a time.
import {featureCSS,ui,t,btn,on,waiting,icon,esc,cut,api,number,value,msg,saveBlob,chainId,appName,networkName,storageLines,line} from './widgets.js'
import {unpackHash,receiptVersion} from './connect.js'

const filters=['hAll','hIn','hOut','swap','failed']
const labels={
  en:{search:'Filter by hash, app, action or #block',reset:'Reset filters',page:'Page',combined:'Combined pages',filtered:'Filtered selection'},
  ko:{search:'거래 해시, 앱, 동작 또는 #블록 번호로 검색',reset:'필터 초기화',page:'페이지',combined:'합친 페이지',filtered:'필터 적용'},
  fr:{search:'Empreinte, application, action ou n° de bloc (#)',reset:'Réinitialiser les filtres',page:'Page',combined:'Pages regroupées',filtered:'Sélection filtrée'},
  de:{search:'Nach Hash, App, Aktion oder #Block suchen',reset:'Filter zurücksetzen',page:'Seite',combined:'Zusammengefasste Seiten',filtered:'Gefilterte Auswahl'},
  es:{search:'Filtrar por hash, aplicación, acción o n.º de bloque (#)',reset:'Restablecer filtros',page:'Página',combined:'Páginas combinadas',filtered:'Selección filtrada'}
}
// Full Base64 hashes are case-sensitive. A 0x prefix narrows even short fragments
// to hex only. Avoid matching ordinary short action names like Add in every hash.
function matches(query){
  if(!query)return ()=>true
  if(/^[a-zA-Z0-9+/]{43}=$/.test(query))return row=>row.hash===query
  if(/^[a-zA-Z0-9+/]{6}…[a-zA-Z0-9+/]{3}=$/.test(query))return row=>cut(row.hash,6,4)===query
  if(query.startsWith('#')){
    const block=query.slice(1).trim()
    return row=>String(row.height)===block||number(row.height)===block
  }
  const q=query.toLowerCase()
  if(/^0x[0-9a-f]{1,64}$/.test(q))return row=>hex(row.hash).includes(q.slice(2))
  if(/^[0-9a-f]{64}$/.test(q))return row=>hex(row.hash)===q
  const fragment=/^[0-9a-f]{6,63}$/.test(q)
  return row=>row.action.toLowerCase().includes(q)||row.app.toLowerCase().includes(q)||
    appName(row.app).toLowerCase().includes(q)||fragment&&hex(row.hash).includes(q)
}
function fits(entry,mode){
  if(mode==='hAll')return true
  if(mode==='failed')return !entry.ok
  if(mode==='swap')return entry.swap
  return entry.ok&&BigInt(entry.direct[mode==='hIn'?'incoming':'outgoing'])>0n
}
const sum=(entries,k)=>entries.reduce((a,b)=>a+(b.ok?BigInt(b.direct[k]):0n),0n).toString()
const utc=e=>e.blockTimeUtc?new Date(e.blockTimeUtc*1000).toISOString().slice(0,19).replace('T',' '):''
const hex=h=>Array.from(atob(unpackHash(h)),b=>b.charCodeAt(0).toString(16).padStart(2,'0')).join('')
function validate(page){
  if(!Number.isSafeInteger(page?.height)||!Number.isSafeInteger(page.start)||page.start<1||page.start>page.height||!Array.isArray(page.entries)||page.entries.length>20)throw Error()
  let pos
  const ids=new Set()
  for(const e of page.entries){
    if(!e||e.height>page.height||e.height<page.start||!Number.isSafeInteger(e.index)||!Number.isSafeInteger(e.height)||
       e.index<0||(e.blockTimeUtc!=null&&(!Number.isSafeInteger(e.blockTimeUtc)||e.blockTimeUtc<=0||e.blockTimeUtc>=1e11))||
       typeof e.app!=='string'||typeof e.action!=='string'||!Number.isSafeInteger(e.messages)||e.messages<0||
       typeof e.fee!=='string'||!/^[0-9]{1,24}$/.test(e.fee)||unpackHash(e.hash)!==e.hash||
       typeof e.ok!=='boolean'||typeof e.swap!=='boolean'||ids.has(e.hash)||(pos&&(pos[0]<e.height||pos[0]===e.height&&pos[1]<=e.index)))throw Error()
    for(const k of ['incoming','outgoing'])if(typeof e.direct?.[k]!=='string'||!/^[0-9]{1,24}$/.test(e.direct[k]))throw Error()
    pos=[e.height,e.index]
    ids.add(unpackHash(e.hash))
  }
  const cursor=page.before
  if(cursor!=null&&(!Array.isArray(cursor)||cursor.length!==2||!cursor.every(Number.isSafeInteger)||
     cursor[0]<page.start||cursor[0]>page.height||cursor[1]<0||
     (pos&&(cursor[0]>pos[0]||cursor[0]===pos[0]&&cursor[1]>pos[1]))))throw Error()
  return page
}
// Quote every cell and escape formula prefixes in untrusted app / method names.
function csvCell(item){
  const plain=String(item??'').replace(/[\x00-\x1f\x7f]/g,' ')
  return '"'+(/^[\s\uFEFF]*[=+\-@]/.test(plain)?"'":'')+plain.replaceAll('"','""')+'"'
}
// Storage is optional. Only an explicit click starts a bounded batch of public receipt lookups.
// Reuse successful results for this connected view, never sum a partly checked selection.
const storageFields=['locked','unlocked','withheld','addedBytes','removedBytes']
function totalStorage(rows){
  if(!rows.length||!rows.every(r=>r.storage))return null
  return Object.fromEntries(storageFields.map(k=>[k,rows.reduce((n,r)=>n+BigInt(r.storage[k]),0n).toString()]))
}

function prepareStorage(holder,selected,known,key,chain,active){
  const rows=()=>selected.map(row=>({...row,storage:known.get(row.hash)}))
  let running=false
  const current=()=>holder.isConnected&&active()
  const checked=()=>selected.filter(row=>known.has(row.hash)).length
  function update(failed=false){
    const count=checked()
    const total=totalStorage(rows())
    if(total){
      holder.innerHTML='<div id="storageTotals" role="status">'+storageLines(total).map(([k,v])=>line(k,esc(v))).join('')+msg('sScope')+'</div>'
      return
    }
    if(!selected.length)return
    holder.innerHTML='<div class="hCaption">'+btn('checkStorage',running?'sStop':'sCheck',running?'close':'check','text-button')+
      '<small id="checkCount" role="status">'+number(count)+' / '+number(selected.length)+'</small></div>'+
      (failed?'<p class="warning" role="alert">'+t('sRetry')+'</p>':'')+msg('sOffer')
    const button=holder.querySelector('button')
    button.onclick=async()=>{
      if(running){running=false;update();return}
      running=true
      update()
      const stop=holder.querySelector('button')
      stop.focus({preventScroll:true})
      const live=()=>running&&stop.isConnected&&current()
      const batch=selected.filter(row=>!known.has(row.hash)).slice(0,20)
      try{
        for(const row of batch){
          if(!live())return
          const tx=await api('record',{chain:key,hash:row.hash})
          if(!live())return
          receiptVersion(tx,'portleaf.gno.v3')
          const stamp=Math.floor(Date.parse(tx.blockTime)/1000)
          if(!tx.checks.storage||tx.chain!==chain||!Number.isSafeInteger(stamp)||
             row.blockTimeUtc&&row.blockTimeUtc!==stamp||
             ['height','hash','index','app','action','fee','gas','ok','messages','signer'].some(k=>tx[k]!==row[k]))throw Error('mismatch')
          known.set(row.hash,tx.checks.storage)
          row.blockTimeUtc=stamp
          holder.querySelector('#checkCount').textContent=number(checked())+' / '+number(selected.length)
        }
        if(live()){running=false;update()}
      }catch{
        if(live()){running=false;update(true)}
      }
    }
  }
  update()
  return rows
}

function download(rows,who,chain){
  const header=['chain','account','height','tx_index','tx_hash_hex','status','primary_application','primary_action','gnot_in_ugnot','gnot_out_ugnot','transaction_fee_ugnot','messages','block_time_utc','storage_locked_ugnot','storage_unlocked_ugnot','storage_withheld_ugnot','storage_bytes_added','storage_bytes_removed']
  const lines=rows.map(e=>[chain,who,e.height,e.index,'0x'+hex(e.hash),e.ok?'ok':'failed',e.app,e.action,e.direct.incoming,e.direct.outgoing,e.fee,e.messages,utc(e),...storageFields.map(k=>e.storage?.[k])])
  const data=[header,...lines].map(values=>values.map(csvCell).join(',')).join('\r\n')+'\r\n'
  saveBlob('Portleaf-'+chain+'-'+rows[0].height+'.csv',data,'text/csv;charset=utf-8')
}
function direct(kind,amount){
  return '<div><small>'+icon(kind==='hIn'?'in':'send',16)+t(kind)+'</small><b>'+value(amount)+' GNOT</b></div>'
}


// A portable, script-free snapshot of just the current selection. No external assets.
// The only links are explicit lookups on the same trusted dashboard origin.
const fees=rows=>rows.reduce((n,e)=>n+BigInt(e.fee),0n).toString()
const amount=x=>value(x)+' GNOT'
function exportStatement(rows,who,chain,key,selection,range,delay){
  const style=`
    *{box-sizing:border-box}html{background:#eff4f8;color:#102d47;font:16px/1.5 Ubuntu,system-ui,sans-serif;font-variant-numeric:tabular-nums}
    body{word-break:keep-all;max-width:865px;margin:22px auto;padding:0 18px;overflow-wrap:anywhere}
    header,main,footer{background:white;padding:24px 28px}header{border-top:5px solid #087664;border-bottom:1px solid #ccdce6}
    .top,article>div{display:flex;flex-wrap:wrap;gap:.25rem .8rem;justify-content:space-between;align-items:baseline}
    .brand{font-size:1.2rem;color:#00685d;font-weight:750}h1{font-size:1.85rem;line-height:1.23;margin:.8rem 0 .4rem;letter-spacing:-.035em}
    code{display:block;font: .86rem/1.55 ui-monospace,monospace}small,footer,dt{font-size:.88rem;color:#415b71}
    p{margin:.6rem 0 0}main{padding-top:0}dl{margin:0 0 1.2rem;display:flex;flex-wrap:wrap;gap:.5rem;padding-top:1.25rem}
    dl div{flex:1 1 150px;background:#f0f5f8;border-radius:6px;padding:.65rem .8rem}dl div:first-child{background:#e6f8f2;color:#00665b}
    dd{margin:.15rem 0 0;font-size:1.13rem;font-weight:650}h2{font-size:1.05rem;margin:0 0 .65rem}
    .cost{margin:-.45rem 0 1rem;padding:.6rem 0;border-bottom:1px solid #ccdce6;color:#006459}
    article{break-inside:avoid;padding:1rem 0;border-top:1px solid #cddce7}article small{display:block}
    article>div>*{min-width:0}article b{color:#006457}article.fail b{color:#982b20}
    a{color:#154fa7;text-underline-offset:.17em;text-decoration-thickness:1px}a:focus-visible{outline:2px solid #1351ae;outline-offset:.2rem}
    a code{margin-top:.2rem}footer{padding-top:0}footer p{margin:0;padding:.25rem 0}bdi{unicode-bidi:isolate}
    @media(max-width:520px){body{padding:0;margin:0}header,main,footer{padding-left:16px;padding-right:16px}h1{font-size:1.45rem}dl div{flex-basis:118px}dd{font-size:1rem}}
    @page{size:A4;margin:15mm}
    @media print{html{background:white;font-size:12px}body,header,main,footer{max-width:none;margin:0;padding:0}header{border-top:0;padding-bottom:10px}dl div{border:1px solid #bacddb}a{color:inherit;text-decoration:none}article{padding:9px 0}footer{break-inside:avoid}}
  `
  const saved=new Date().toISOString().slice(0,19).replace('T',' ')+' UTC'
  const name=t('hTitle')+' · '+chain+' · '+rows[0].height
  const metric=(label,raw)=>'<div><dt>'+t(label)+'</dt><dd>'+amount(raw)+'</dd></div>'
  const deposits=totalStorage(rows)
  const detail=state=>storageLines(state).map(([k,v])=>t(k)+' '+esc(v)).join(' · ')
  const entry=e=>{
    const id=hex(e.hash)
    const href=location.origin+'/?lang='+ui.lang+'&chain='+key+'&lite=1#tx/'+id
    const flow=['incoming','outgoing'].map((k,i)=>e.ok&&BigInt(e.direct[k])>0n?
       ' · '+t(i?'hOut':'hIn')+' '+amount(e.direct[k]):'').join('')
    return '<article class="'+(e.ok?'ok':'fail')+'"><div><strong><bdi>'+esc(e.action)+'</bdi> · #'+number(e.height)+(e.index?' ['+e.index+']':'')+'</strong><b>'+t(e.ok?'confirmed':'failed')+'</b></div>'+
       (utc(e)?'<small>'+utc(e)+' UTC</small>':'')+'<small><bdi>'+esc(e.app)+'</bdi></small><small>'+t('gasFee')+' '+amount(e.fee)+flow+'</small>'+
       (deposits?'<small>'+detail(e.storage)+'</small>':'')+
       '<a href="'+esc(href)+'" rel="noreferrer noopener" target="_blank"><code>'+id+'</code></a></article>'
  }
  const body='<!doctype html><html lang="'+ui.lang+'"><head><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>Portleaf · '+esc(name)+'</title><style>'+style+'</style></head><body>'+
    '<header><div class="top"><span class="brand">Portleaf</span><strong>'+networkName()+' · '+chain+'</strong></div>'+
    '<h1>'+t('hTitle')+'</h1><code>'+esc(who)+'</code><p><small>'+range+' · '+t('hSaved')+' '+saved+'</small></p>'+(delay?'<p><strong>'+esc(delay)+'</strong></p>':'')+'</header>'+
    '<main><dl>'+metric('hIn',sum(rows,'incoming'))+metric('hOut',sum(rows,'outgoing'))+metric('totalGas',fees(rows))+'</dl>'+
    (deposits?'<p class="cost"><strong>'+detail(deposits)+'</strong></p>':'')+
    '<h2>'+t('transactions')+' · '+number(rows.length)+' / '+esc(selection)+'</h2>'+rows.map(entry).join('')+
    '</main><footer><p>'+t(deposits?'sScope':'sMissing')+'</p><p>'+t('hNote')+'</p><p>'+t('hSnapshot')+'</p></footer></body></html>'
  saveBlob('Portleaf-'+chain+'-'+rows[0].height+'-'+rows.length+'.html',body,'text/html;charset=utf-8')
}

export function statement(target,initial,draw,delay=''){
  featureCSS('details')
  const who=ui.address,chain=chainId(),key=ui.key
  const pages=[validate(initial)],known=new Map()
  const text=labels[ui.lang]||labels.en
  let idx=0,mode='hAll',app=null,combined=false,query='',pending=false
  // Keep the input, live summary and paging controls mounted through edits.
  // A query belongs to this view only, never a request, URL, download or saved setting.
  target.innerHTML='<label class="input-label" for="hSearch">'+text.search+'</label>'+
    '<input class="entry" id="hSearch" type="search" maxlength="128" autocomplete="off" autocapitalize="off" spellcheck="false" aria-controls="hTransactions" aria-describedby="hRange">'+
    '<div class="hCaption"><div id="hRange"><small id="hCount" role="status" aria-atomic="true"></small><br><small id="hBlocks"></small></div>'+
    btn('hReset',text.reset,'','text-button')+'</div>'+
    (delay?'<p class="warning" id="hLag" role="status">'+esc(delay)+'</p>':'')+
    '<div id="hResults"></div><div id="hError" role="status"></div><div class="hPage">'+
    btn('hNew','hNew','','secondary')+'<small id="hNumber"></small>'+btn('hOlder','hOlder','','secondary')+'</div>'
  const find=id=>target.querySelector('#'+id)
  const input=find('hSearch'),summary=find('hCount'),blocks=find('hBlocks'),reset=find('hReset')
  const newer=find('hNew'),older=find('hOlder'),status=find('hError')
  const active=()=>input.isConnected&&ui.address===who&&ui.key===key
  function search(e){
    if(e.isComposing||query===input.value)return
    query=input.value
    render()
  }
  input.oninput=search
  input.addEventListener('compositionend',search)
  input.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing&&input.value){e.preventDefault();input.value='';search(e)}
  }
  reset.onclick=()=>{
    input.value=query=''
    app=null
    mode='hAll'
    input.focus({preventScroll:true})
    render()
  }
  function render(){
    if(!active())return
    const page=pages[idx]
    const scope=combined?pages:[page],last=scope.at(-1)
    const all=scope.flatMap(p=>p.entries)
    const term=query.trim(),match=matches(term)
    const counts=new Map()
    const found=all.filter(row=>{
      const keep=match(row)
      counts.set(row.app,(counts.get(row.app)||0)+Number(keep))
      return keep
    })
    const apps=Array.from(counts.keys()).sort((a,b)=>counts.get(b)-counts.get(a))
    const byApp=app===null?found:found.filter(e=>e.app===app)
    const rows=byApp.filter(e=>fits(e,mode))
    const floor=last.entries.length===20?last.entries.at(-1).height:last.start
    const range='#'+number(floor)+' – #'+number(scope[0].height)
    const where=combined?text.combined:ui.lang==='ko'?number(idx+1)+text.page:text.page+' '+number(idx+1)
    const count=where+' · '+t('transactions')+' '+number(rows.length)+' / '+number(all.length)
    if(summary.textContent!==count)summary.textContent=count
    if(blocks.textContent!==range)blocks.textContent=range
    reset.disabled=!query&&mode==='hAll'&&app===null
    const source=apps.length>1?'<label class="input-label" for="hApp">'+t('application')+'</label>'+
      '<select id="hApp" class="entry"><option value="">'+t('hApps')+' · '+number(found.length)+'</option>'+
      apps.map((a,i)=>'<option value="'+i+'"'+(a===app?' selected':'')+'>'+esc(appName(a))+' · '+number(counts.get(a))+'</option>').join('')+'</select>'+
      (app!==null?'<code class="hPath">'+esc(app)+'</code>':''):''
    // Put matches near the search field on narrow screens, above the export notes.
    const list='<div id="hTransactions"></div>'
    find('hResults').innerHTML=
       (pages.length>1?'<label class="choice"><input type="checkbox" id="hJoin"'+(combined?' checked':'')+'>'+t('hJoin')+' · '+number(pages.length)+'</label>':'')+source+
       '<div class="segment hFilter">'+filters.map(k=>'<button data-activity="'+k+'" aria-pressed="'+(mode===k)+'">'+t(k)+' · '+number(byApp.filter(e=>fits(e,k)).length)+'</button>').join('')+'</div>'+
       (term?list:'')+
       '<div class="hFlow">'+direct('hIn',sum(rows,'incoming'))+direct('hOut',sum(rows,'outgoing'))+'</div>'+
       '<div class="kv"><span>'+t('totalGas')+'</span><b id="hFees">'+amount(fees(rows))+'</b></div>'+
       '<div id="checkDeposits"></div>'+
       '<div class="hCaption">'+btn('exportStatement','hSave','receipt','text-button')+btn('exportPage','hCSV','save','text-button')+'</div>'+
       msg('hNote')+(term?'':list)
    find('hNumber').textContent='#'+(combined?'1 – '+number(pages.length):number(idx+1))
    newer.disabled=pending||combined||idx===0
    older.disabled=pending||!last.before
    if(find('hJoin'))find('hJoin').disabled=pending
    for(const id of ['exportPage','exportStatement'])find(id).disabled=!rows.length
    on('hApp',e=>{
      const id=e.currentTarget.value
      app=id===''?null:apps[Number(id)]
      mode='hAll'
      render()
      target.querySelector('#hApp')?.focus({preventScroll:true})
    },'change')
    on('hJoin',e=>{
      combined=e.currentTarget.checked
      app=null
      mode='hAll'
      render()
      target.querySelector('#hJoin')?.focus({preventScroll:true})
    },'change')
    target.querySelectorAll('[data-activity]').forEach(el=>el.onclick=()=>{
      mode=el.dataset.activity
      render()
      target.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true})
    })
    const snapshots=prepareStorage(find('checkDeposits'),rows,known,key,chain,active)
    const selection=term||app!==null?text.filtered+(mode==='hAll'?'':' · '+t(mode)):t(mode)
    on('exportPage',()=>{if(rows.length&&active())download(snapshots(),who,chain)})
    on('exportStatement',()=>{if(rows.length&&active())exportStatement(snapshots(),who,chain,key,selection,range,delay)})
    draw(find('hTransactions'),rows,key)
    function visit(i){
      idx=i
      app=null
      mode='hAll'
      status.replaceChildren()
      render()
      if(document.activeElement!==input)target.closest('section')?.scrollIntoView({block:'start'})
    }
    newer.onclick=()=>{if(!pending&&!combined&&idx>0)visit(idx-1)}
    older.onclick=async()=>{
      if(pending||!last.before)return
      const nextPage=combined?pages.length:idx+1
      if(pages[nextPage])return visit(nextPage)
      pending=true
      older.disabled=newer.disabled=true
      if(find('hJoin'))find('hJoin').disabled=true
      status.innerHTML=waiting()
      try{
        const next=validate(await api('history',{chain:key,address:who,before:last.before,times:true}))
        if(!active())return
        const seen=new Set(pages.flatMap(p=>p.entries.map(e=>e.hash)))
        if(next.height!==last.before[0]-(last.before[1]?0:1)||next.entries.some(e=>seen.has(e.hash)||e.height===last.before[0]&&e.index>=last.before[1]))throw Error()
        pages.push(next)
        pending=false
        visit(nextPage)
      }catch{
        if(!active())return
        pending=false
        status.innerHTML='<p class="warning">'+esc(t('unavailable'))+'</p>'
        older.disabled=false
        newer.disabled=combined||idx===0
        if(find('hJoin'))find('hJoin').disabled=false
      }
    }
  }
  render()
}
