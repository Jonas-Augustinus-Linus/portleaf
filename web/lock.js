// RFC 7516 compact JWE, RFC 7518 direct AES-256-GCM. A fresh local key per file.
const utf8=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const octets=raw=>new Uint8Array(raw)
const requireValue=value=>{if(!value)throw Error('lock')}
const plainName=name=>typeof name==='string'&&name.trim()&&name!=='.'&&name!=='..'&&
    !/[/\\":\p{C}]/u.test(name)&&utf8.encode(name).length<=128
export const inputLimit=191*1024
export const isSealed=name=>/^Portleaf-[A-Za-z0-9_-]{22}\.jwe$/.test(name)
export function isRecoveryKey(name,bytes){
  if(/\.jwk(?:\.json)?$/i.test(name))return true
  const prefix=new TextDecoder().decode(octets(bytes).subarray(0,4096))
  return /"kty"\s*:\s*"oct"/.test(prefix)&&/"k"\s*:\s*"/.test(prefix)
}
function encode(raw){
  const b=octets(raw)
  let string=''
  for(let i=0;i<b.length;i+=8192)string+=String.fromCharCode(...b.subarray(i,i+8192))
  return btoa(string).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function decode(str){
  requireValue(typeof str==='string'&&str.length<=262144&&/^[A-Za-z0-9_-]+$/.test(str))
  const data=Uint8Array.from(atob(str.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
  requireValue(encode(data)===str)
  return data
}
const header=kid=>encode(utf8.encode(JSON.stringify({alg:'dir',enc:'A256GCM',kid})))
const algo=(iv,head)=>({name:'AES-GCM',iv,additionalData:utf8.encode(head),tagLength:128})
const compact=secret=>JSON.stringify(secret,null,2)
function record(kid,k,name){
  return {kty:'oct',alg:'A256GCM',key_ops:['decrypt'],ext:false,kid,k,pl_name:name}
}

export async function seal(file){
  requireValue(file?.size>=1&&file.size<=inputLimit&&plainName(file.name))
  const bytes=await file.arrayBuffer()
  requireValue(file.size===bytes.byteLength&&!isRecoveryKey(file.name,bytes))
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt'])
  const {k}=await crypto.subtle.exportKey('jwk',key)
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const kid=encode(crypto.getRandomValues(new Uint8Array(16)))
  const head=header(kid)
  const result=octets(await crypto.subtle.encrypt(algo(iv,head),key,bytes))
  const wire=[head,'',encode(iv),encode(result.subarray(0,-16)),encode(result.subarray(-16))].join('.')
  requireValue(wire.length<=262144)
  const base='Portleaf-'+kid
  const encrypted=new File([wire],base+'.jwe',{type:'application/octet-stream'})
  const recovery=new File([compact(record(kid,k,file.name))],base+'.jwk',{type:'application/jwk+json'})
  return {encrypted,recovery}
}

function readEnvelope(kid,bytes){
  const parts=decoder.decode(bytes).split('.')
  requireValue(parts.length===5&&parts[0]===header(kid)&&parts[1]==='')
  const iv=decode(parts[2]),cipher=decode(parts[3]),tag=decode(parts[4])
  requireValue(iv.length===12&&cipher.length>0&&cipher.length<=inputLimit&&tag.length===16)
  return {iv,cipher,tag,head:parts[0]}
}

// Structure only. Only unseal() can authenticate the ciphertext with its separate key.
export function checkEnvelope(name,bytes){
  requireValue(isSealed(name))
  const kid=name.slice(9,-4)
  requireValue(decode(kid).length===16)
  readEnvelope(kid,bytes)
}

export async function unseal(encrypted,recovery){
  requireValue(encrypted?.size>=1&&encrypted.size<=262144&&recovery?.size>0&&recovery.size<=2048)
  const raw=decoder.decode(await recovery.arrayBuffer())
  const secret=JSON.parse(raw)
  const {kid,k,pl_name:name}=secret
  requireValue(raw===compact(record(kid,k,name))&&plainName(name)&&decode(kid).length===16&&decode(k).length===32)
  const {iv,cipher,tag,head}=readEnvelope(kid,await encrypted.arrayBuffer())
  const key=await crypto.subtle.importKey('jwk',{kty:'oct',alg:'A256GCM',k,ext:false,key_ops:['decrypt']},
      {name:'AES-GCM'},false,['decrypt'])
  const joined=new Uint8Array(cipher.length+16)
  joined.set(cipher)
  joined.set(tag,cipher.length)
  const rawFile=await crypto.subtle.decrypt(algo(iv,head),key,joined)
  // Treat key-supplied names as untrusted. Never render decrypted content.
  const safe=/\.(txt|png|jpe?g|webp|gif|mp4|webm|pdf|bin)$/i.test(name)?name:'Portleaf-'+kid+'.bin'
  return new File([rawFile],safe,{type:'application/octet-stream'})
}

export async function verifyRecovery(file,encrypted,keyFile){
  const other=await unseal(encrypted,keyFile)
  requireValue(file.size===other.size)
  const a=octets(await file.arrayBuffer()),b=octets(await other.arrayBuffer())
  requireValue(a.length===file.size&&a.every((x,i)=>x===b[i]))
}

export function saveLocal(file){
  const anchor=document.createElement('a')
  const url=URL.createObjectURL(file)
  anchor.href=url
  anchor.download=file.name
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),4000)
}
