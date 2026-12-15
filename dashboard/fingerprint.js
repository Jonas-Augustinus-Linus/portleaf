// The original file and its name never enter an API payload. A digest is not encryption.
import {ui,t,esc,line,number,btn,sheet,on,msg,warn,icon} from './widgets.js'
import {marker} from './reference.js'
const format='portleaf.sha256.v1'
const chunk=1024*1024
const hex=data=>Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,'0')).join('')
const sha=async data=>hex(await crypto.subtle.digest('SHA-256',data))
const encode=s=>new TextEncoder().encode(s)
const validSize=s=>Number.isSafeInteger(s)&&s>0

export function parseMarker(text){
  if(text.length>220)return null
  try{
    const r=JSON.parse(text)
    return r.format===format&&validSize(r.bytes)&&typeof r.sha256==='string'&&
      /^[0-9a-f]{64}$/.test(r.sha256)&&marker(r.bytes,r.sha256)===text?r:null
  }catch{return null}
}

export async function digest(file,display,active){
  if(!validSize(file?.size))throw Error()
  if(file.size<=chunk)return await sha(await file.arrayBuffer())
  const {sha256}=await import('./sha256.js')
  const h=sha256.create()
  let last=-1
  try{
    for(let i=0;i<file.size;i+=chunk){
      if(!active())return null
      const part=new Uint8Array(await file.slice(i,i+chunk).arrayBuffer())
      if(!active())return null
      if(part.length!==Math.min(chunk,file.size-i))throw Error()
      h.update(part)
      const done=Math.floor((i+part.length)*100/file.size)
      if(last!==done)display.textContent='SHA-256 · '+done+'%'
      last=done
    }
    return hex(h.digest())
  }finally{h.destroy()}
}

export function newFingerprint(next){
  const id=sheet(t('fpTitle'),msg('fpExplain')+warn('fpPrivacy')+
    '<label for="largeOriginal" class="input-label">'+t('fpLocal')+'</label>'+
    '<input type="file" id="largeOriginal" class="entry">'+
    '<div role="status" id="fpPreview"></div>'+btn('confirmMarker','fpStore','save','main wide'))
  const picker=document.getElementById('largeOriginal'),out=document.getElementById('fpPreview')
  const button=document.getElementById('confirmMarker')
  let ready=null,version=0
  button.disabled=true
  on('largeOriginal',async()=>{
    ready=null
    button.disabled=true
    out.replaceChildren()
    const file=picker.files[0],now=++version
    if(!file)return
    const active=()=>out.isConnected&&ui.sheet===id&&version===now
    try{
      const d=await digest(file,out,active)
      if(!active()||!d)return
      const data=marker(file.size,d)
      const fingerprint=await sha(encode(data))
      if(!active())return
      out.innerHTML=line('fpBytes',number(file.size)+' B')+'<small>SHA-256</small><code>'+esc(d)+'</code>'+msg('fpKeep')
      ready={file:new File([data],'SHA256-'+d.slice(0,12)+'.txt',{type:'text/plain'}),digest:fingerprint}
      button.disabled=false
    }catch{if(active())out.innerHTML=warn('fpError')}
  },'change')
  on('confirmMarker',()=>{
    if(!ready||id!==ui.sheet)return
    button.disabled=true
    next(ready)
  })
}

// A pinned invoice hash may bind to actual file bytes, or to a canonical SHA-256 marker.
// Neither candidate requires an upload or a second call to the ledger.
export function compareFile(box,expected,descriptor=null){
  const label=document.createElement('label')
  label.className='input-label'
  label.textContent=t(descriptor?'fpCompare':'vCompare')
  const input=document.createElement('input')
  input.type='file'
  input.className='entry'
  input.id='compareDoc'
  const result=document.createElement('div')
  result.id='compareResult'
  result.setAttribute('role','status')
  label.appendChild(input)
  box.append(label,result)
  let version=0
  input.onchange=async()=>{
    const file=input.files[0],id=++version
    result.textContent=''
    delete result.dataset.result
    if(!file)return
    const active=()=>box.isConnected&&version===id
    try{
      result.dataset.result='checking'
      const different=descriptor&&descriptor.bytes!==file.size
      const d=different?null:await digest(file,result,active)
      if(!active())return
      const rawMatch=!descriptor&&file.size<=262144&&d===expected
      const viaMarker=!!d&&!rawMatch&&await sha(encode(marker(file.size,d)))===expected
      if(!active())return
      const ok=viaMarker||rawMatch
      result.dataset.result=ok?'match':'mismatch'
      result.innerHTML=ok?'<p class="success">'+icon('check')+t(viaMarker?'fpEqual':'nOK')+'</p>':warn('vDocMismatch')
    }catch{
      if(active()){
        result.dataset.result='error'
        result.innerHTML=warn('fpError')
      }
    }
  }
}
