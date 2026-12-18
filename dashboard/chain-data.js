// Validation and integer conversions shared by read-only screens and wallet actions.
export const chains=/* @__PURE__ */ Object.freeze({main:'gnoland-1',onyx:'onyx-1'})
export const origins=/* @__PURE__ */ Object.freeze({main:'https://rpc.gno.land',onyx:'https://rpc.onyx.testnets.gno.land'})
export const tokens=/* @__PURE__ */ Object.freeze({WUGNOT:'gno.land/r/gnoland/wugnot.wugnot',GNS:'gno.land/r/gnoswap/gns.GNS'})
export const router='gno.land/r/gnoswap/router'
// Derived by chain.PackageAddress(router), independently of the quote server.
export const spender='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const charset='qpzry9x8gf2tvdw0s3jn54khce6mua7l'
const generators=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3]
export const demand=(value,why='wrongData')=>{if(!value)throw Error(why)}
export const now=()=>Math.floor(Date.now()/1000)

export function address(value){
  if(typeof value!=='string'||value.length!==40||!value.startsWith('g1'))return false
  let sum=1
  for(const word of [3,0,7,...Array.from(value.slice(2),c=>charset.indexOf(c))]){
    if(word<0)return false
    const high=sum>>>25
    sum=((sum&0x1ffffff)<<5)^word
    for(let i=0;i<5;i++)if((high>>>i)&1)sum^=generators[i]
  }
  return sum===1
}

export function unpackHash(s){
  demand(typeof s==='string','badHash')
  if(/^[0-9a-fA-F]{64}$/.test(s))return btoa(s.match(/../g).map(b=>String.fromCharCode(parseInt(b,16))).join(''))
  demand(/^[a-zA-Z0-9+/]{43}=$/.test(s)&&btoa(atob(s))===s,'badHash')
  return s
}

export function units(raw){
  demand(typeof raw==='string'&&/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(raw),'badAmount')
  const [whole,part='']=raw.split('.')
  const n=BigInt(whole)*1000000n+BigInt(part.padEnd(6,'0'))
  demand(n>0n&&n<=9223372036854775807n,'badAmount')
  return n
}

export function checkQuote(q,key,asset,amount,when=now()){
  demand(Object.hasOwn(chains,key)&&q.chain===chains[key]&&Object.hasOwn(tokens,asset),'wrongChain')
  const out=asset==='WUGNOT'?'GNS':'WUGNOT'
  demand(q.asset===asset&&q.method==='DrySwapRoute'&&q.router===router&&
    q.path===tokens[asset]+':'+tokens[out]+':3000','wrongData')
  demand(Number.isSafeInteger(q.time)&&when>=q.time-10&&when<=q.time+45&&
    Number.isSafeInteger(q.height)&&q.height>0,'expired')
  demand(q.in===String(units(amount))&&typeof q.out==='string'&&/^[1-9][0-9]{0,18}$/.test(q.out)&&
    BigInt(q.out)<=9223372036854775807n&&q.minimum===String((BigInt(q.out)*995n+999n)/1000n),'wrongData')
  return true
}

export function networkInfo(key){
  demand(Object.hasOwn(chains,key),'wrongChain')
  return {chainId:chains[key],rpcUrl:origins[key]}
}

export function minimum(out,bps=50){
  demand([10,50,100].includes(bps),'wrongData')
  return String((BigInt(out)*BigInt(10000-bps)+9999n)/10000n)
}
