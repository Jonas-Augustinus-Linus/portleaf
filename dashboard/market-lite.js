// A standalone client. Only fixed RPC GETs, one evaluation per fee comparison.
const $=id=>document.getElementById(id)
const params=new URLSearchParams(location.search)
const langs=[params.get('lang'),...(navigator.languages||[]),navigator.language,'en']
let lang=langs.map(s=>s?.split('-')[0].toLowerCase()).find(k=>Object.hasOwn(cfg.labels,k))
let key=params.get('chain')==='onyx'?'onyx':'main'
let epoch=0,pending=false,lastAttempt=0,snapshot=null,selected='',side='buy',stars=new Set(),firstSeen=new Set()
let sort='held',asc=false,onlyStars=false,quote=null,run=0,failed=false,networkDelay=0
const t=k=>cfg.labels[lang][k]
const nowSec=()=>Math.floor(Date.now()/1000)
const fmt=(v,d=6)=>new Intl.NumberFormat(lang,{maximumSignificantDigits:d}).format(v)
const stamp=s=>new Date(1000*s).toLocaleString(lang,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
const pct=n=>fmt(n)+'%'
const asset=(s,d)=>{
  if(!validScale(d)||s==null)return '—'
  const a=String(s).padStart(d+1,'0')
  const n=BigInt(d?a.slice(0,-d):a)
  const part=d?a.slice(-d).replace(/0+$/,''):''
  const sep=new Intl.NumberFormat(lang).formatToParts(1.5).find(p=>p.type==='decimal')?.value
  return new Intl.NumberFormat(lang).format(n)+(part?sep+part:'')
}
const unitsLabel=(s,tok)=>asset(s,tok.d)+' '+tok.name
function node(tag,text,cls){
  const el=document.createElement(tag)
  if(text!==undefined)el.textContent=text
  if(cls)el.className=cls
  return el
}
function kv(name,v){
  const el=node('div',undefined,'kv')
  el.append(node('span',t(name)),node('b',v))
  return el
}
const localKey=k=>'portleaf.markets.1.'+key+'.'+k
function read(k){
  try{return JSON.parse(localStorage.getItem(localKey(k)))}catch{return null}
}
function store(k,v){
  try{localStorage.setItem(localKey(k),JSON.stringify(v))}catch{}
}

async function rpc(origin,path){
  requireThat(cfg.networks[key].rpc.includes(origin))
  const resp=await fetch(origin+path,{method:'GET',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
    redirect:'error',signal:AbortSignal.timeout(9000)})
  if(resp.status===429||resp.status===503){
    networkDelay=nowSec()+Math.min(900,Math.max(30,Number(resp.headers.get('Retry-After'))||45))
    throw Error('delayed')
  }
  requireThat(resp.ok)
  const raw=await resp.text()
  requireThat(raw.length<256000)
  const {result,error}=JSON.parse(raw)
  requireThat(result&&!error)
  return result
}
async function latest(k){
  const network=cfg.networks[k]
  for(const origin of network.rpc){
    try{
      const r=await rpc(origin,'/status')
      const height=Number(r.sync_info.latest_block_height)
      const time=Math.floor(Date.parse(r.sync_info.latest_block_time)/1000)
      requireThat(r.node_info.network===network.id&&r.sync_info.catching_up===false&&
        Number.isSafeInteger(height)&&height>0&&Number.isSafeInteger(time)&&time>0&&time<=nowSec()+10)
      return {origin,height,time,chain:network.id}
    }catch(e){if(networkDelay>nowSec()||key!==k)throw e}
  }
  throw Error('offline')
}
async function evaluate(head,expr){
  requireThat(expr.length<1850&&head.chain===cfg.networks[key].id)
  const data=Array.from(new TextEncoder().encode(expr),n=>n.toString(16).padStart(2,'0')).join('')
  const row=(await rpc(head.origin,'/abci_query?path=%22vm%2Fqeval%22&data=0x'+data+'&height='+head.height)).response
  requireThat(row&&[0,head.height].includes(Number(row.Height||0))&&row.ResponseBase?.Error===null&&typeof row.ResponseBase.Data==='string')
  return atob(row.ResponseBase.Data).trim()
}
function parsePools(raw,thin){
  const m=(thin?/^\(([0-9]+) int\)\s+\("([^"\\]*)" string\)$/:
    /^\(([0-9]+) int\)\s+\("([^"\\]*)" string\)\s+\(slice\[(.*)\] \[\]int64\)$/).exec(raw)
  requireThat(m)
  const total=Number(m[1]),length=Math.min(total,cfg.limit),n=thin?0:Math.min(length,cfg.depth)
  const items=m[2].split('|'),vals=m[3]?m[3].split(','):[]
  requireThat(Number.isSafeInteger(total)&&items.pop()===''&&items.length===length+n)
  const parsed=[],seen=new Set()
  let pos=0
  for(let i=0;i<length;i++){
    const path=items[i<n?i*2:i+n]
    requireThat(!seen.has(path))
    seen.add(path)
    const part=canonical(path)
    const sqrt=i<n?items[i*2+1]:null
    let a,b
    if(sqrt){
      requireThat(/^[0-9]{1,49}$/.test(sqrt)&&BigInt(sqrt)<(1n<<160n))
      ;[a,b]=[vals[pos++],vals[pos++]].map(v=>{
        const x=/^\(([0-9]{1,19}) int64\)$/.exec(v)?.[1]
        requireThat(x&&BigInt(x)<=max)
        return x
      })
    }
    if(part)parsed.push({path,...part,sqrt,x:a,y:b})
  }
  requireThat(pos===vals.length)
  return {total,parsed}
}
async function getScales(head,parsed,network){
  const unknown=[...new Set(parsed.flatMap(p=>[p.a,p.b]).filter(k=>!Object.hasOwn(cfg.tokens[network],k)))]
  const found={},cache=network===key?snapshot?.scales:null
  for(const k of unknown)if(validScale(cache?.[k])&&!snapshot?.saved)found[k]=cache[k]
  const fresh=unknown.filter(k=>!Object.hasOwn(found,k)).slice(0,6)
  if(fresh.length)try{
    const raw=await evaluate(head,cfg.registry.replace('@tokens',fresh.map(k=>JSON.stringify(k)).join(',')))
    const matches=/^\(slice\[(.+)\] \[\]int\)$/.exec(raw)?.[1].split(',')
    requireThat(matches?.length===fresh.length)
    matches.forEach((s,i)=>{
      const d=Number(/^\(([0-9]{1,2}) int\)$/.exec(s)?.[1])
      if(validScale(d))found[fresh[i]]=d
    })
  }catch{}
  return found
}
async function assemble(head,directory,thin,scales,saved=false){
  const network=key
  requireThat(cfg.networks[network].rpc.includes(head.origin)&&head.chain===cfg.networks[network].id&&
    Number.isSafeInteger(head.height)&&head.height>0&&Number.isSafeInteger(head.time)&&head.time>0&&head.time<nowSec()+11)
  const {total,parsed}=parsePools(directory,thin)
  if(!saved)scales=await getScales(head,parsed,network)
  const tokenOf=(path,units)=>{
    const ref=cfg.tokens[network][path]
    const d=ref?.[1]??scales?.[path]
    return {path,name:ref?.[0]||symbol(path),units,d:validScale(d)?d:null,known:!!ref}
  }
  const pools=await Promise.all(parsed.map(async part=>{
    const {path,a,b,inverse,fee,sqrt,x,y}=part
    const [base,counter]=inverse?[tokenOf(b,y),tokenOf(a,x)]:[tokenOf(a,x),tokenOf(b,y)]
    const ready=validScale(base.d)&&validScale(counter.d)
    const ratio=(Number(sqrt)/2**96)**2
    const price=ready&&ratio>0?(inverse?1/ratio:ratio)*10**(base.d-counter.d):null
    return {path,id:await poolId(path),fee,base,counter,ready,price,known:base.known&&counter.known}
  }))
  requireThat(new Set(pools.map(p=>p.id)).size===pools.length)
  return {head,pools,total,directory,thin,scales,saved}
}

const selectedPool=()=>snapshot?.pools.find(p=>p.id===selected)
const title=p=>p.base.name+' / '+p.counter.name
const held=p=>p.counter.units!=null&&validScale(p.counter.d)?Number(p.counter.units)/10**p.counter.d:null
function localize(){
  document.documentElement.lang=lang
  $('language').value=lang
  $('net').value=key
  $('chain').textContent='· '+cfg.networks[key].id
  $('node').textContent=cfg.networks[key].rpc.map(k=>new URL(k).hostname).join(' · ')
  for(const el of document.querySelectorAll('[data-t]'))el.textContent=t(el.dataset.t)
  for(const [id,k] of [['search','dSearch'],['filter','dAny'],['net','networkLabel'],['language','language']])$(id).setAttribute('aria-label',t(k))
  $('search').placeholder=t('dSearch')
}
function list(){
  const q=$('search').value.trim().toUpperCase(),filter=$('filter').value
  const all=snapshot?.pools||[]
  const names=[...new Set(all.map(p=>p.counter.name))]
  $('filter').replaceChildren(new Option(t('dAny'),''),...names.map(k=>new Option(k,k)))
  if(names.includes(filter))$('filter').value=filter
  const rows=all.filter(p=>(!onlyStars||stars.has(p.id))&&(!$('filter').value||$('filter').value===p.counter.name)&&
    (title(p)+' '+p.path+' '+p.id).toUpperCase().includes(q))
  const factor=asc?1:-1
  rows.sort((a,b)=>{
    if(sort==='pair')return factor*title(a).localeCompare(title(b))
    const tokenOrder=priority(a.counter.path)-priority(b.counter.path)||a.counter.path.localeCompare(b.counter.path)
    if(tokenOrder)return tokenOrder
    const get=sort==='price'?p=>p.price:held,x=get(a),y=get(b)
    return x==null||y==null?Number(x==null)-Number(y==null):factor*(x-y)
  })
  for(const b of document.querySelectorAll('[data-sort]'))b.parentNode.setAttribute('aria-sort',b.dataset.sort===sort?(asc?'ascending':'descending'):'none')
  $('stars').setAttribute('aria-pressed',String(onlyStars))
  $('count').textContent=rows.length
  $('pools').replaceChildren()
  for(const p of rows){
    const row=node('tr',undefined,p.id===selected?'chosen':'')
    const star=node('button',stars.has(p.id)?'★':'☆')
    star.dataset.star=p.id
    star.setAttribute('aria-pressed',String(stars.has(p.id)))
    star.setAttribute('aria-label',t('dWatch')+' '+title(p)+' '+pct(p.fee/10000))
    star.onclick=e=>{
      e.stopPropagation()
      if(stars.has(p.id))stars.delete(p.id)
      else stars.add(p.id)
      store('stars',[...stars].slice(-128))
      list()
      ;(document.querySelector('[data-star="'+p.id+'"]')||$('stars')).focus({preventScroll:true})
    }
    const th=node('th'),td=node('td'),open=node('button',title(p))
    th.scope='row'
    open.dataset.pool=p.id
    open.setAttribute('aria-pressed',String(p.id===selected))
    open.title=p.path
    open.append(node('small',[firstSeen.has(p.id)?t('dNew'):'',pct(p.fee/10000),p.known?'':t('dUnknown')].filter(Boolean).join(' · ')))
    th.append(open)
    td.append(star)
    const balance=node('td',held(p)===null?'—':fmt(held(p),5))
    balance.append(node('small',p.counter.name))
    balance.title=unitsLabel(p.counter.units,p.counter)
    const price=node('td',p.price?fmt(p.price):'—')
    row.append(td,th,price,balance)
    row.onclick=()=>select(p.id)
    $('pools').append(row)
  }
  $('empty').hidden=!!rows.length
  $('empty').textContent=t(snapshot?'dNoPairs':failed?'offline':'loading')
  $('limit').hidden=!snapshot||(!snapshot.thin&&snapshot.pools.length===snapshot.total&&snapshot.total<=cfg.depth)
}
function select(id,keep=false){
  selected=id
  if(!keep){side='buy';$('amount').value=''}
  $('contracts').open=!selectedPool()?.known
  clearQuote()
  list()
  details()
  if(matchMedia('(max-width:870px)').matches)$('details').scrollIntoView({block:'start'})
  else document.querySelector('[data-pool="'+id+'"]')?.focus({preventScroll:true})
}
function details(){
  const p=selectedPool()
  $('identity').hidden=!p
  $('terms').hidden=!p?.ready
  $('summary').replaceChildren()
  $('poolName').textContent=p?title(p):t('liteSelect')
  if(!p)return
  $('summary').append(node('strong',p.price?fmt(p.price,8)+' '+p.counter.name:'—'),t('oPool')+' '+pct(p.fee/10000))
  if(p.ready)$('summary').append(node('span',t('dInventory')+' · '+unitsLabel(p.base.units,p.base)+' / '+unitsLabel(p.counter.units,p.counter)))
  else $('summary').append(node('span',t('dPrecision')))
  $('path').textContent=p.path
  $('poolId').textContent=p.id
  $('risk').hidden=p.known
  for(const k of ['buy','sell']){
    $(k).textContent=t(k==='buy'?'dBuy':'dSell')+' '+p.base.name
    $(k).setAttribute('aria-pressed',String(side===k))
  }
  const [src,dst]=tokensFor(p)
  $('src').textContent=src.name
  $('dst').textContent=dst.name
  status()
}
function status(){
  const head=snapshot?.head
  const available=head&&!failed&&!snapshot.saved&&navigator.onLine!==false&&Math.abs(nowSec()-head.time)<=45
  const label=!navigator.onLine?'offline':snapshot?.saved?'liteCached':failed?'delayed':!head?'loading':available?'liteLive':'delayed'
  const text=t(label)+(head?' · '+t('oHead')+' #'+new Intl.NumberFormat(lang).format(head.height)+' · '+stamp(head.time):'')
  if($('observed').textContent!==text)$('observed').textContent=text
  $('observed').className=available?'live':head||failed?'late':''
  $('reload').disabled=pending||!navigator.onLine||networkDelay>nowSec()
  $('quote').disabled=!available||!selectedPool()?.ready||!input()||busy||networkDelay>nowSec()
  if(quote&&(!available||nowSec()>quote.head.time+45))clearQuote(t('expired'))
}
function render(){
  status()
  list()
  details()
}
async function refresh(){
  if(pending||document.hidden||!navigator.onLine||nowSec()<networkDelay){status();return}
  const token=epoch,network=key
  pending=true
  lastAttempt=nowSec()
  status()
  try{
    const head=await latest(network)
    if(token!==epoch)return
    if(!snapshot?.saved&&snapshot?.head.height===head.height&&!snapshot.thin&&snapshot.pools.every(p=>p.ready)){
      failed=false
      return
    }
    let directory,thin=false
    try{directory=await evaluate(head,cfg.directory)}
    catch(err){
      if(token!==epoch||nowSec()<networkDelay)throw err
      thin=true
      directory=await evaluate(head,cfg.thin)
    }
    if(token!==epoch)return
    const next=await assemble(head,directory,thin)
    if(token!==epoch)return
    const old=selectedPool()
    if(snapshot&&head.height>=snapshot.head.height&&snapshot.total===snapshot.pools.length){
      const previous=new Set(snapshot.pools.map(p=>p.id))
      for(const p of next.pools)if(!previous.has(p.id))firstSeen.add(p.id)
    }
    snapshot=next
    failed=false
    store('poolData',{head,directory,thin,scales:next.scales})
    if(!selectedPool()){
      selected=next.pools.find(p=>p.base.path===gns&&p.counter.path===wug&&p.fee===3000)?.id||next.pools[0]?.id||''
      $('amount').value=''
    }
    const p=selectedPool()
    if(p?.path!==old?.path||p?.base.d!==old?.base.d||p?.counter.d!==old?.counter.d||head.height<quote?.head.height)clearQuote()
    render()
  }catch{
    if(token===epoch){failed=true;clearQuote();render()}
  }finally{
    if(token===epoch){pending=false;status()}
  }
}

let busy=false
const input=()=>$('amount').value.trim().replace(',','.')
const tokensFor=p=>side==='buy'?[p.counter,p.base]:[p.base,p.counter]
function clearQuote(message=''){
  quote=null
  run++
  busy=false
  $('out').textContent='—'
  $('quote').textContent=t('quoteNow')
  $('quoteInfo').replaceChildren()
  $('alternatives').replaceChildren()
  $('notice').textContent=message
  status()
}
function showQuote(){
  if(!quote)return
  const {head,rate,p,output,other,dst,difference}=quote
  const bps=Number($('bps').value)
  requireThat([10,50,100].includes(bps))
  const minimum=String((BigInt(output)*BigInt(10000-bps)+9999n)/10000n)
  $('out').textContent=asset(output,dst.d)
  $('quoteInfo').replaceChildren(kv('minOut',unitsLabel(minimum,dst)),kv('oPool',pct(p.fee/10000)),kv('oRouter',pct(rate/100)),kv('oApp','0%'),
    node('small',t('oHead')+' #'+new Intl.NumberFormat(lang).format(head.height)+' · '+t('oExpires')+' '+stamp(head.time+45)))
  if(difference!=null){
    $('quoteInfo').append(kv('poolDiff',pct(Number(difference.toFixed(2)))))
    if(difference < -3)$('quoteInfo').append(node('p',t('wideDifference'),'caution'))
  }
  $('alternatives').replaceChildren()
  if(other){
    const better=BigInt(other.out)>BigInt(output)
    const option=node('button',undefined,better?'prefer':'')
    option.append(node('span',pct(other.p.fee/10000)),node('b',unitsLabel(other.out,dst)),node('span',t(better?'oBetter':'oSelect')+' →'))
    option.onclick=()=>{select(other.p.id,true);request()}
    $('alternatives').append(node('p',t('oOther')),option)
  }
}
async function simulate(head,src,dst,amount,group){
  requireThat(integer(amount)&&group.length>0&&group.length<=2&&group.every(p=>canonical(p.path)))
  const fees=group.map(p=>JSON.stringify(String(p.fee))).join(',')
  const expr=cfg.dry.replace('@src',src.path).replace('@dst',dst.path).replace('@amount',amount).replace('@fees',fees)
  const raw=await evaluate(head,expr)
  const m=/^\("([0-9,|]+)" string\)\s+\(([0-9]{1,5}) uint64\)\s+\("([^"]+)" string\)$/.exec(raw)
  requireThat(m&&m[3]===cfg.implementation&&Number(m[2])<=10000)
  const values=m[1].split('|')
  requireThat(values.pop()===''&&values.length===group.length)
  const rows=values.map((v,i)=>{
    const [used,out,...extra]=v.split(',')
    return used===amount&&integer(out)&&!extra.length?{p:group[i],out}:null
  })
  return {rate:Number(m[2]),output:rows[0]?.out,other:rows[1]}
}
async function request(){
  const p=selectedPool()
  status()
  if($('quote').disabled||!p?.ready||snapshot?.saved||networkDelay>nowSec())return
  clearQuote()
  const [src,dst]=tokensFor(p),raw=input()
  let amount
  try{amount=toUnits(raw,src.d)}catch{clearQuote(t('oAmount')+' '+src.d);return}
  const order=++run,network=key
  const group=[p,...snapshot.pools.filter(i=>i.id!==p.id&&i.base.path===p.base.path&&i.counter.path===p.counter.path&&i.ready)
    .sort((a,b)=>(held(b)||0)-(held(a)||0)).slice(0,1)]
  busy=true
  $('quote').disabled=true
  $('quote').textContent=t('pricing')
  $('notice').textContent=''
  try{
    const observation=snapshot.head.time
    const head=await latest(network)
    if(order!==run)return
    requireThat(head.time>=nowSec()-45)
    let result
    try{result=await simulate(head,src,dst,amount,group)}
    catch(err){
      if(order!==run||group.length<2||nowSec()<networkDelay)throw err
      result=await simulate(head,src,dst,amount,[p])
    }
    if(order!==run||p.id!==selected||raw!==input())return
    if(!result.output)return clearQuote(t('oNoQuote'))
    if(head.time<nowSec()-45)return clearQuote(t('expired'))
    const reference=side==='buy'?1/p.price:p.price
    const net=Number(result.output)/Number(amount)*10**(src.d-dst.d)
    const difference=p.price&&Math.abs(head.time-observation)<=25?100*(net/reference-1):null
    quote={...result,head,p,dst,difference}
    showQuote()
  }catch{
    if(order===run)clearQuote(t('oNoQuote'))
  }finally{
    if(order===run){busy=false;$('quote').textContent=t('refreshPrice');status()}
  }
}
async function start(){
  const seq=++epoch
  pending=false
  failed=false
  snapshot=null
  selected=''
  side='buy'
  networkDelay=0
  onlyStars=false
  $('search').value=''
  $('filter').replaceChildren()
  $('amount').value=''
  $('contracts').open=false
  const saved=read('poolData'),likes=read('stars')
  firstSeen=new Set()
  stars=new Set(Array.isArray(likes)?likes.filter(x=>/^[0-9a-f]{16}$/.test(x)).slice(-128):[])
  localize()
  clearQuote()
  render()
  if(saved)try{
    const stale=await assemble(saved.head,saved.directory,saved.thin,saved.scales,true)
    if(seq!==epoch)return
    snapshot=stale
    selected=stale.pools.find(p=>p.base.path===gns&&p.fee===3000&&p.counter.path===wug)?.id||stale.pools[0]?.id||''
    render()
  }catch{}
  if(seq===epoch)refresh()
}
$('language').onchange=()=>{lang=$('language').value;localize();clearQuote();render()}
$('net').onchange=()=>{key=$('net').value;start()}
$('reload').onclick=refresh
$('stars').onclick=()=>{onlyStars=!onlyStars;list()}
$('search').oninput=list
$('filter').onchange=list
$('return').onclick=()=>{$('board').scrollIntoView({block:'start'});$('search').focus({preventScroll:true})}
$('amount').oninput=()=>clearQuote()
$('amount').onkeydown=e=>{if(e.key==='Enter')request()}
$('quote').onclick=request
$('bps').onchange=showQuote
for(const k of ['buy','sell'])$(k).onclick=()=>{
  if(k===side)return
  side=k
  $('amount').value=''
  clearQuote()
  details()
  $('amount').focus({preventScroll:true})
}
for(const b of document.querySelectorAll('[data-sort]'))b.onclick=()=>{
  const field=b.dataset.sort
  asc=field===sort?!asc:field==='pair'
  sort=field
  list()
}
$('auto').checked=!navigator.connection?.saveData&&!['slow-2g','2g','3g'].includes(navigator.connection?.effectiveType)&&params.get('lite')!=='1'
function tick(){
  if(document.hidden)return
  status()
  if($('auto').checked&&navigator.onLine&&nowSec()-lastAttempt>=(failed?45:15))refresh()
}
$('auto').onchange=tick
window.addEventListener('offline',()=>clearQuote(t('offline')))
window.addEventListener('online',refresh)
document.addEventListener('visibilitychange',tick)
setInterval(tick,1000)
start()
