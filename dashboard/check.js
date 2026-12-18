// Public examples only. This page needs no wallet, session, account or node.
import {checkLocalReceipt,marker,textDigest,toHex} from './reference.js'
import {langs,words,data} from './check-data.js'

const $=id=>document.getElementById(id)
const embedded=$('embedded')
const encoder=new TextEncoder()
const requested=new URL(location.href).searchParams.get('lang')
const preferences=[requested,...(navigator.languages||[]),navigator.language]
let language=preferences.map(s=>String(s).split('-')[0].toLowerCase()).find(s=>langs.includes(s))||'en'
let media=false,choice=-1,version=0
const t=key=>words[key][langs.indexOf(language)]
const put=(id,text)=>{$(id).textContent=text}
const format=n=>new Intl.NumberFormat(language).format(n)
const hash=async bytes=>toHex(await crypto.subtle.digest('SHA-256',bytes))
const mark=async bytes=>textDigest(marker(bytes.length,await hash(bytes)))

// The download embeds the MP4. Online, share just one read across rapid
// selection changes. Neither variant sends document contents for comparison.
let movie,controller
async function readMovie(signal){
  if(embedded)return Uint8Array.from(atob(embedded.textContent),c=>c.charCodeAt(0))
  const response=await fetch('/Orbit.mp4',{credentials:'omit',signal,redirect:'error'})
  if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!=='video/mp4')throw Error('retry')
  return new Uint8Array(await response.arrayBuffer())
}
function sample(){
  if(!movie){
    controller=new AbortController()
    const current=controller
    const timer=setTimeout(()=>current.abort(),18000)
    movie=readMovie(current.signal).then(async bytes=>{
      if(bytes.length!==data.media.size||await mark(bytes)!==data.media.receipt.invoice.sha256)throw Error('mismatch')
      return bytes
    }).catch(error=>{
      if(controller===current)movie=null
      throw error
    }).finally(()=>{
      clearTimeout(timer)
      if(controller===current)controller=null
    })
  }
  return movie
}

const clip=$('clip'),play=$('play')
function playback(){put('play',t(clip.paused?'play':'pause'))}
function unavailable(){clip.hidden=play.hidden=true}
clip.onplay=clip.onpause=clip.onended=playback
clip.onerror=unavailable
play.onclick=async()=>{
  if(!clip.paused){clip.pause();return}
  try{await clip.play()}catch{unavailable()}
}
function offerMovie(bytes){
  if(clip.hasAttribute('src')||!clip.canPlayType('video/mp4'))return
  clip.src=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}))
  clip.hidden=play.hidden=false
  playback()
}

function show(){
  document.documentElement.lang=language
  document.title='Portleaf · '+t('app')
  $('language').value=language
  $('language').setAttribute('aria-label',t('lang'))
  $('pick').setAttribute('aria-label',t('sample'))
  if(!embedded){
    $('home').href=$('back').href='/start?lang='+language
    $('create').href='/?lang='+language+'#native'
    put('back',t('back'))
    put('create',t('create'))
  }
  const labels={
    badge:embedded?'badge':'example',orders:'documents',videoMode:'media',
    title:media?'vtitle':'intro',lead:media?'vlead':'lead',
    firstTitle:media?'original':'prior',secondTitle:media?'edit':'later',
    paid:'paid',compare:'compare',saved:'stored',calc:'calc',ref:'receipt',
    note:embedded?'note':'liveNote',reset:'clear',
  }
  for(const [id,key] of Object.entries(labels))put(id,t(key))
  put('name',media?'Orbit.mp4':'Order-018.txt')
  const unit=(language==='ko'?'':' ')+t('qty')
  put('firstText',media?format(data.media.size)+' B':'v1 · 6'+unit)
  put('secondText',media?format(data.media.size)+' B':'v2 · 8'+unit)
  $('player').hidden=!media
  if(media){
    playback()
    const size=encoder.encode(marker(data.media.size,'0'.repeat(64))).length
    put('length',t('docBytes')+' · '+format(size)+' B')
  }
  for(const id of ['orders','videoMode'])$(id).setAttribute('aria-pressed',String((id==='videoMode')===media))
  compare()
}

async function compare(){
  const turn=++version,index=choice,video=media
  const source=video?data.media:data.docs
  $('first').setAttribute('aria-pressed',String(index===0))
  $('second').setAttribute('aria-pressed',String(index===1))
  const result=$('result')
  result.dataset.state='loading'
  for(const id of ['amount','height','reference','receiptHash','computed'])put(id,'—')
  put('match',t(video?'loading':'working'))
  put('detail','')
  try{
    const p=await checkLocalReceipt(source.receipt)
    if(turn!==version)return
    const amount=new Intl.NumberFormat(language,{minimumFractionDigits:2,maximumFractionDigits:6})
    put('height',t('block')+' #'+format(source.receipt.height))
    put('amount',amount.format(Number(p.ugnot)/1e6)+' GNOT')
    put('reference',p.reference)
    put('receiptHash',p.sha256)
    let bytes
    if(video){
      bytes=await sample()
      if(turn!==version)return
      offerMovie(bytes)
    }
    if(index<0){
      result.dataset.state='empty'
      put('match',t('press'))
      return
    }
    if(!video)bytes=encoder.encode(index===0?source.first:source.latest)
    else if(index===1){
      bytes=bytes.slice()
      bytes[bytes.length-1]^=1
    }
    const found=video?await mark(bytes):await hash(bytes)
    if(turn!==version)return
    const ok=found===p.sha256
    put('computed',found)
    result.dataset.state=ok?'ok':'no'
    put('match',(ok?'✓ ':'≠ ')+t(ok?'match':'fail'))
    put('detail',t((video?'v':'')+(ok?'yes':'no')))
  }catch(error){
    if(turn!==version)return
    result.dataset.state='error'
    put('match',t(error.message==='mismatch'?'mismatch':video&&!embedded?'retry':'err'))
  }
}
function switchTo(value){
  media=value
  choice=-1
  if(!media){
    clip.pause()
    if(controller){
      controller.abort()
      controller=movie=null
    }
  }
  document.querySelector('details').open=false
  show()
}
$('orders').onclick=()=>switchTo(false)
$('videoMode').onclick=()=>switchTo(true)
$('language').onchange=e=>{language=e.target.value;show()}
$('reset').onclick=()=>switchTo(false)
$('first').onclick=()=>{choice=0;compare()}
$('second').onclick=()=>{choice=1;compare()}
show()
