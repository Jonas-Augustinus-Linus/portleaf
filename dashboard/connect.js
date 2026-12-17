// User-mediated Adena actions. Never import a key or accept a remote message body.
export const chains=Object.freeze({main:'gnoland-1',onyx:'onyx-1'})
const origins={main:'https://rpc.gno.land',onyx:'https://rpc.onyx.testnets.gno.land'}
const tokens={WUGNOT:'gno.land/r/gnoland/wugnot.wugnot',GNS:'gno.land/r/gnoswap/gns.GNS'}
export const router='gno.land/r/gnoswap/router'
// Derived by chain.PackageAddress(router), independently of the quote server.
export const spender='g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp'
const charset='qpzry9x8gf2tvdw0s3jn54khce6mua7l'
const generators=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3]
const demand=(value,why='wrongData')=>{if(!value)throw Error(why)}
const now=()=>Math.floor(Date.now()/1000)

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
export function plan(q,who,key,asset,amount,when=now(),bps=50){
  demand(address(who),'badAddress')
  checkQuote(q,key,asset,amount,when)
  const input=tokens[asset],output=tokens[asset==='WUGNOT'?'GNS':'WUGNOT']
  const call=(pkg_path,func,args)=>({type:'/vm.m_call',value:{caller:who,send:'',pkg_path,func,args}})
  return {networkInfo:networkInfo(key),messages:[
    call(input.split('.').slice(0,-1).join('.'),'Approve',[spender,q.in]),
    call(router,'ExactInSwapRoute',[input,output,q.in,q.path,'100',minimum(q.out,bps),String(q.time+120),''])
  ]}
}

export function sendPlan(who,to,amount,key){
  demand(address(who)&&address(to)&&who!==to,'badAddress')
  return {networkInfo:networkInfo(key),messages:[{type:'/bank.MsgSend',
      value:{from_address:who,to_address:to,amount:units(amount)+'ugnot'}}]}
}

export async function readAccount(ext,key){
  demand(ext&&typeof ext.GetAccount==='function','getAdena')
  const result=await ext.GetAccount()
  demand(result?.status==='success'&&address(result.data?.address),'noWallet')
  demand(Object.hasOwn(chains,key)&&result.data.chainId===chains[key],'wrongChain')
  return result.data.address
}

export async function connect(ext,key){
  const {establish}=await import('./signer.js')
  demand(Object.hasOwn(chains,key),'wrongChain')
  const reply=await establish(ext,chains[key])
  demand(reply?.status==='success','noWallet')
  return readAccount(ext,key)
}

export async function submit(ext,key,who,build){
  const {sign}=await import('./signer.js')
  demand(await readAccount(ext,key)===who,'walletChanged')
  demand(globalThis.navigator?.onLine!==false,'notConfirmed')
  const req=build()
  demand(req?.networkInfo?.chainId===chains[key]&&req.networkInfo.rpcUrl===origins[key],'wrongChain')
  demand(req.messages.every(m=>(m.value.caller||m.value.from_address)===who),'walletChanged')
  const result=await sign(ext,req)
  demand(result?.status==='success'&&result.data?.hash,'notConfirmed')
  return {hash:unpackHash(result.data.hash),chain:chains[key]}
}

const wrapper='gno.land/r/gnoland/wugnot'
const wrapperSource='c8c23da9f01b7bb7c5daf2766e7cb726143df03eac0e532b628c05135fd125ec'

export function wrapPlan(snapshot,who,key,input,amount,when=now()){
  demand(address(who),'badAddress')
  demand(Object.hasOwn(chains,key)&&snapshot?.chain===chains[key],'wrongChain')
  demand(snapshot.realm===wrapper&&snapshot.source===wrapperSource,'mismatch')
  demand(Number.isInteger(snapshot.height)&&snapshot.height>0&&Number.isInteger(snapshot.time)&&
    when>=snapshot.time-10&&when<=snapshot.time+45,'expired')
  demand(input==='GNOT'||input==='WUGNOT','wrongData')
  const size=units(amount)
  const deposit=input==='GNOT'
  demand(!deposit||size>=1000n,'minimumDeposit')
  return {networkInfo:networkInfo(key),messages:[{type:'/vm.m_call',value:{
    caller:who,pkg_path:wrapper,func:deposit?'Deposit':'Withdraw',
    args:deposit?[]:[String(size)],send:deposit?String(size)+'ugnot':''
  }}]}
}

// Compare older downloads against exactly the fields available when they were created.
// Never grant a missing or edited v3 storage record a v2 result.
export function receiptVersion(row,format){
  demand(row?.format==='portleaf.gno.v3'&&['portleaf.gno.v1','portleaf.gno.v2','portleaf.gno.v3'].includes(format))
  demand(row.checks?.txHashMatch===true&&row.checks.executionMatch===true&&row.checks.gasMatch===true)
  const storage=row.checks.storage
  demand(storage===null||['locked','unlocked','withheld','addedBytes','removedBytes'].every(k=>
    typeof storage?.[k]==='string'&&/^(?:0|[1-9][0-9]{0,18})$/.test(storage[k]))&&BigInt(storage.withheld)<=BigInt(storage.unlocked))
  if(format===row.format)return row
  const legacy={...row,format}
  if(format==='portleaf.gno.v1')delete legacy.checks
  else{
    legacy.checks={...row.checks}
    delete legacy.checks.storage
  }
  return legacy
}
