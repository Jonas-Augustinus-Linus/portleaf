// Read-only mainnet status, separate from CCIP, wallet state and signing.
import {$,ui,t,esc,icon,line,title,btn,msg,warn,waiting,sheet,ext,api,failure,value,number,formatTime} from './widgets.js'

const contracts='gno.land/r/g1zdaz6sypk5tdsjc2fzsqrrn4ttn8qzmnl4waqp/'
const tokens=['GNOT','BUBBLE']
const mints=['8wNfCVebn4rB5WDLQNnzpnSiY9v9FrG14rLXzETMAxn3','CDrJ7eYvB5tsd82vxE3J6YnMyS3WoEtkQHeVXZyvw6a2']
const stages={sends:'bSend',credits:'bCredit',payouts:'bPayout'}
const labels={
  en:{balance:'Gno route balance',gap:'Gno balance is {n} below the locked amount.'},
  fr:{balance:'Solde de la route Gno',gap:'Le solde sur Gno est inférieur au montant bloqué de {n}.'},
  de:{balance:'Guthaben der Gno-Route',gap:'Das Gno-Guthaben liegt um {n} unter dem gesperrten Betrag.'},
  es:{balance:'Saldo de la ruta en Gno',gap:'El saldo en Gno es inferior al importe bloqueado en {n}.'},
  ko:{balance:'Gno 경로 잔액',gap:'Gno 잔액이 잠금액보다 {n} 부족합니다.'}
}
const pos=n=>Number.isSafeInteger(n)&&n>0
const quantity=n=>typeof n==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(n)&&BigInt(n)<2n**64n
const demand=ok=>{if(!ok)throw Error('wrongData')}
const age=time=>Math.floor(Date.now()/1000)-time
const stale=data=>data.cachedStale||age(data.time)>120||age(data.time)<-15||
    (data.solana&&(age(data.solana.time)>120||age(data.solana.time)<-15))

function validate(data){
  demand(data.chain==='gnoland-1'&&pos(data.height)&&pos(data.time)&&typeof data.cachedStale==='boolean')
  demand(Array.isArray(data.routes)&&data.routes.length===2)
  demand(data.solana===null||(pos(data.solana?.slot)&&pos(data.solana?.time)&&Math.abs(data.solana.time-data.time)<=90))
  for(const [i,r] of data.routes.entries()){
    demand(r.token===tokens[i]&&r.mint===mints[i]&&r.route===contracts+'hl'+tokens[i].toLowerCase())
    demand(Object.keys(stages).every(k=>typeof r.paused[k]==='boolean'))
    for(const k of ['locked','balance','owed','fee','minimum','maximum','cap','sent','paid','lost','voided','expected'])demand(quantity(r[k]))
    demand(BigInt(r.sent)-BigInt(r.paid)===BigInt(r.locked))
    demand(BigInt(r.locked)-BigInt(r.owed)-BigInt(r.voided)+BigInt(r.lost)===BigInt(r.expected))
    demand(data.solana?quantity(r.supply):r.supply===null)
  }
}

function stamps(d){
  return '<div class="sbStamp"><span>Gno #'+number(d.height)+' · '+formatTime(d.time,true)+'</span>'+
    (d.solana?'<span>Solana #'+number(d.solana.slot)+' · '+formatTime(d.solana.time,true)+'</span>':'')+'</div>'
}

function flags(row){
  return '<div class="sbFlags">'+Object.entries(stages).map(([key,label])=>{
    const stop=row.paused[key]
    return '<div data-stage="'+key+'"><span>'+t(label)+'</span><b class="'+(stop?'sbStop':'sbNeutral')+'">'+
      icon(stop?'info':'check',15)+t(stop?'bStopped':'bNoFlag')+'</b></div>'
  }).join('')+'</div>'
}

function caution(row,d){
  if(stale(d))return warn('bOutdated')
  const messages=[]
  if(!d.solana)messages.push(t('bUnavailable'))
  else if(row.expected!==row.supply)messages.push(t('bGap'))
  // Both Gno amounts come from the same height, even without a Solana reading.
  const gap=BigInt(row.locked)-BigInt(row.balance)
  if(gap>0n)messages.push((labels[ui.lang]||labels.en).gap.replace('{n}',value(gap)+' '+row.token))
  return messages.length?'<p class="warning">'+messages.map(esc).join('<br>')+'</p>':''
}

function details(d,row){
  const amount=k=>value(row[k])+' '+row.token
  sheet(row.token+' · '+t('bAmounts'),stamps(d)+'<div id="sbDetailWarning" role="status">'+caution(row,d)+'</div>'+flags(row)+
    line((labels[ui.lang]||labels.en).balance,amount('balance'))+line('bLocked',amount('locked'))+
    line('bOwed',amount('owed'))+line('bVoid',amount('voided'))+line('bLost',amount('lost'))+
    line('bEquation',amount('expected'))+line('bIssued',row.supply===null?'—':amount('supply'))+msg('bMath')+
    '<hr>'+line('bFee',amount('fee'))+line('bLimits',value(row.minimum)+' – '+amount('maximum'))+line('bCap',amount('cap'))+
    '<div class="note-line">'+ext('https://'+row.route,'Gno · '+row.token)+ext('https://explorer.solana.com/address/'+row.mint,t('bMint'))+'</div>'+
    '<code>'+esc(row.route)+'</code><code>'+esc(row.mint)+'</code>'+
    '<div class="note-line">'+ext('https://github.com/gnolang/bridges','gnolang/bridges')+ext('https://bridge.gno.world/status',t('bStatus'))+'</div>')
  return $('sbDetailWarning')
}

export async function loadSolana(){
  const box=$('solana')
  if(!box?.isConnected)return
  if(!$('sbStyles')){
    const css=document.createElement('link')
    css.id='sbStyles'
    css.rel='stylesheet'
    css.href='/solana.css'
    document.head.append(css)
  }
  const top=title('bRoute','','bridge')
  if(ui.key!=='main'){
    box.innerHTML=top+msg('bOnyx')
    return
  }
  box.innerHTML=top+waiting()
  try{
    const data=await api('solana')
    if(!box.isConnected)return
    validate(data)
    box.innerHTML=top+'<div class="sbLabel">'+t('bLaunch')+'</div><div class="sbSwitch">'+
       tokens.map((symbol,i)=>'<button type="button" aria-controls="sbReport" aria-pressed="'+(i===0)+'" data-token="'+i+'">'+symbol+'</button>').join('')+
       '</div><div id="sbReport" aria-live="polite"></div>'+msg('bSource')+
       '<div class="note-line">'+btn('sbDetail','bAmounts','info','text-button')+
       ext('https://bridge.gno.world/status',t('bStatus'))+'</div>'
    const report=$('sbReport'),buttons=box.querySelectorAll('.sbSwitch button')
    let detailWarning
    const show=i=>{
      const row=data.routes[i]
      buttons.forEach((button,n)=>button.setAttribute('aria-pressed',String(i===n)))
      report.dataset.asset=row.token
      report.innerHTML=flags(row)+'<div class="sbValues">'+
        [['locked','bLocked'],['supply','bIssued'],['owed','bOwed']].map(([k,key])=>'<div><span>'+t(key)+'</span><b>'+value(row[k])+'</b></div>').join('')+
        '</div>'+stamps(data)+'<div class="sbCaution">'+caution(row,data)+'</div>'
      $('sbDetail').onclick=()=>{detailWarning=details(data,row)}
    }
    buttons.forEach((button,n)=>button.onclick=()=>show(n))
    show(0)
    const expires=121000-1000*Math.max(age(data.time),data.solana?age(data.solana.time):0)
    if(!stale(data))setTimeout(()=>{
      if(report.isConnected)report.querySelector('.sbCaution').innerHTML=warn('bOutdated')
      if(detailWarning?.isConnected)detailWarning.innerHTML=warn('bOutdated')
    },Math.max(0,Math.min(137000,expires)))
  }catch(error){
    if(box.isConnected){box.innerHTML=top+'<div id="sbIssue"></div>';failure($('sbIssue'),error,loadSolana)}
  }
}
