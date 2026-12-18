// User-mediated Adena actions. Never import a key or accept a remote message body.
import {address,chains,unpackHash,units,checkQuote,networkInfo,minimum,router,spender,origins,tokens,demand,now} from './chain-data.js'
export {address,chains,unpackHash,units,checkQuote,networkInfo,minimum,router,spender}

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
