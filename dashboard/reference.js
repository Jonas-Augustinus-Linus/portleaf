// Mirrors native/payments.gno reference(). This binds the *request*, never proof of payment.
import {address,unpackHash} from './chain-data.js'
export const realm='gno.land/r/demo/portleaf/v1'
const validHex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const positive=x=>Number.isSafeInteger(x)&&x>0
const requireField=x=>{if(!x)throw Error('mismatch')}
export const toHex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
export const textDigest=async text=>toHex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))
export const marker=(bytes,sha256)=>JSON.stringify({format:'portleaf.sha256.v1',bytes,sha256},null,2)
export async function requestHash(p){
  requireField(positive(p?.id)&&p.id<1e12&&address(p.recipient)&&typeof p.ugnot==='string'&&
    /^[1-9][0-9]{0,12}$/.test(p.ugnot)&&BigInt(p.ugnot)<=1000000000000n)
  const lifetime=p.expires-p.created
  requireField(positive(p.created)&&positive(p.expires)&&lifetime%60===0&&lifetime>=300&&lifetime<=2592000)
  requireField(p.file===''?p.revision===0&&p.sha256==='':typeof p.file==='string'&&
    /^[0-9a-f]{32}$/.test(p.file)&&positive(p.revision)&&validHex(p.sha256))
  return textDigest(['portleaf/request/v1','dev',realm,p.id,p.recipient,p.ugnot,p.created,
    p.expires,p.file,p.revision,p.sha256].join('|'))
}

export async function checkRequest(p){
  requireField(validHex(p?.reference)&&await requestHash(p)===p.reference)
  return p
}

export async function checkLocalReceipt(record){
  requireField(record?.network==='dev'&&record.realm===realm&&positive(record.height)&&validHex(record.hex))
  requireField(unpackHash(record.hex)===record.hash)
  const p=await checkRequest(record.invoice)
  requireField(p.status==='paid'&&p.height===record.height&&p.cancelled===0&&address(p.payer)&&
    p.payer!==p.recipient&&positive(p.paid)&&p.created<=p.paid&&p.paid<p.expires)
  return p
}
