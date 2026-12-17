// Shared by the dashboard and the single-file, read-only market.
export const wug='gno.land/r/gnoland/wugnot.wugnot'
export const gns='gno.land/r/gnoswap/gns.GNS'
export const bubble='gno.land/r/g1leu8d2vsplhehcfkjg50mwgdpxdkt8tztu95wr/wbubble.BUBBLE'
const anchors=[wug,gns,bubble]
const token=/^gno\.land\/r\/[A-Za-z0-9_][A-Za-z0-9_-]{0,62}(?:\/[A-Za-z0-9_][A-Za-z0-9_-]{0,62}){1,8}\.[a-zA-Z0-9_]{1,24}$/
const max=9223372036854775807n
export const requireThat=(ok,reason='wrongData')=>{if(!ok)throw Error(reason)}
export const validScale=n=>Number.isInteger(n)&&n>=0&&n<=18
export const integer=s=>typeof s==='string'&&/^[1-9][0-9]{0,18}$/.test(s)&&BigInt(s)<=max
export const symbol=path=>path===wug?'WUGNOT':path.slice(path.lastIndexOf('.')+1)
export const priority=path=>anchors.includes(path)?anchors.indexOf(path):anchors.length
export function toUnits(raw,d){
  requireThat(validScale(d)&&typeof raw==='string'&&raw.length<=38&&/^(0|[1-9][0-9]{0,18})(\.[0-9]+)?$/.test(raw),'badAmount')
  const [left,right='']=raw.split('.')
  requireThat(right.length<=d,'badAmount')
  const units=String(BigInt(left+right.padEnd(d,'0')))
  requireThat(integer(units),'badAmount')
  return units
}


export function canonical(path){
  if(typeof path!=='string')return null
  const [a,b,fee,...extra]=path.split(':')
  if(extra.length||!['100','500','3000','10000'].includes(fee)||a>=b||
    ![a,b].every(k=>k&&k.length<=220&&token.test(k)))return null
  return {a,b,fee:Number(fee),inverse:priority(a)<priority(b)}
}

export async function poolId(path){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(path))
  return Array.from(new Uint8Array(digest,0,8),n=>n.toString(16).padStart(2,'0')).join('')
}
