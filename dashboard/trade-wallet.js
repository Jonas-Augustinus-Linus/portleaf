// Dedicated public swap entry point. Never delegates to the demo signer or
// accepts a transaction from a message, caller, URL or server.
import {address,demand} from './chain-data.js'
import {buildPlan,hashHex,main,review} from './trade-core.js'
import {getFunds,verifyCode,recheckQuote} from './trade-rpc.js'

export const publicOrigin='https://portleaf.pages.dev'
export function requireWallet(ext){
  demand(globalThis.location?.origin===publicOrigin&&globalThis.top===globalThis.self,'usePublic')
  demand(typeof ext?.AddEstablish==='function'&&typeof ext.GetAccount==='function'&&
    typeof ext.DoContract==='function','install')
}
export async function account(ext){
  requireWallet(ext)
  let result
  try{result=await ext.GetAccount()}catch{throw Error('notConnected')}
  demand(result?.status==='success'&&address(result.data?.address),'notConnected')
  demand(result.data.chainId===main,'wrongChain')
  return result.data.address
}
export async function connect(ext){
  requireWallet(ext)
  let result
  try{result=await ext.AddEstablish('Portleaf',[main])}catch{throw Error('notConnected')}
  if(result?.type==='UNADDED_NETWORK')throw Error('wrongChain')
  demand(result?.status==='success','notConnected')
  return account(ext)
}

export async function prepareReview(ext,order,q,who,signal){
  review(order,q)
  demand(await account(ext)===who,'walletChanged')
  const funds=await getFunds(who,order.from,signal)
  const plan=buildPlan(order,q,funds,who)
  await verifyCode(order,funds,signal)
  const {min,impact}=review(order,q)
  return Object.freeze({order,q,address:who,planJSON:JSON.stringify(plan),funds,min,impact})
}

// A new quote, changed account, different allowance or changed form needs
// another review. Never replay a rejected, failed or ambiguous wallet call.
export async function requestSwap(ext,checked,current,signal){
  const {order,q,address:who,planJSON}=checked
  const guard=()=>{
    demand(current()&&!signal?.aborted&&window.adena===ext,'walletChanged')
    demand(navigator.onLine!==false,'offline')
    review(order,q)
  }
  guard()
  const funds=await getFunds(who,order.from,signal)
  guard()
  await recheckQuote(checked,funds,signal)
  guard()
  demand(await account(ext)===who,'walletChanged')
  guard()
  if(!order.conversion)demand(funds.allowance===checked.funds.allowance,'reviewAgain')
  const plan=buildPlan(order,q,funds,who)
  demand(JSON.stringify(plan)===planJSON,'reviewAgain')
  let reply
  try{reply=await ext.DoContract(plan)}catch{throw Error('unknown')}
  // A tx hash alone is not proof of inclusion or a successful fill.
  if(reply?.data?.hash){
    let hash
    try{hash=hashHex(reply.data.hash)}catch{throw Error('unknown')}
    return {hash,order,address:who,messages:plan.messages.length,min:checked.min,
      failed:reply.status==='failure'||!!reply.data.deliverTx?.error||!!reply.data.checkTx?.error}
  }
  if(['TRANSACTION_REJECTED','USER_REJECTED','ACTION_REJECTED'].includes(reply?.type))throw Error('rejected')
  throw Error('unknown')
}
