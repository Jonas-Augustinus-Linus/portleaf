import {$,ui,t,esc,number,value,formatTime,btn,msg,line,sheet,closeSheet,waiting,copy,saveBlob,nav,featureCSS,invoke} from './widgets.js'
import {journal,currentActor} from './journal.js'
import {address} from './connect.js'
import {validate,verify,issued,tipFee,thanks} from './rewards-math.js'

export const G='TEST GNOT',L='LEAF'
export const unit=(n,token=G)=>value(n)+' '+token
export const route=mode=>t('rw_'+mode)
export const clock=s=>Math.max(0,Math.floor((performance.now()-s.fetched)/1000))+s.now
export const link=id=>'leaf/rewards/'+id
export const read=(path,body)=>journal('rewards/'+path,body)
const reasons={balance:'lfBalance',wallet:'lfSession',stale:'lfStale',quote:'lfStale',condition:'rwMissed',
  duplicate:'rwDuplicate',mismatch:'mismatch',amount:'lfRange',rate:'rate',missing:'missing',full:'lfFull',
  rewards_upgrade:'rwOffline',rewards_off:'rwOffline',unknown:'lfUnknown'}
export const errorText=e=>t(reasons[e?.message]||'unavailable')
export async function state(actor=currentActor()){
  const s=validate(await read('state/'+actor))
  if(s.actor!==actor||!Array.isArray(s.users)||(s.address?
    s.users.length!==2||!s.users.every(address)||s.users[actor]!==s.address||s.users[0]===s.users[1]:s.users.length))throw Error('mismatch')
  s.fetched=performance.now()
  return s
}
export const terms=s=>({actor:s.actor,address:s.address,expected:s.count,gasFee:s.gasFee,depositLimit:s.depositLimit})
export const costs=(s,input=0)=>line('lfGas',unit(s.gasFee))+line('lfCap',unit(s.depositLimit))+
  line('lfMax',unit(input+s.gasFee+s.depositLimit))
const code=(k,v,id='')=>'<div class="lfCode">'+t(k)+'<code'+(id?' id="'+id+'"':'')+'>'+esc(v)+'</code></div>'
export function details(q){
  const buy=q.asset==='GNOT'
  return line('lfAction',route(q.mode))+line('lfPay',unit(q.amount,buy?G:L))+line('lfGet',unit(q.output,buy?L:G))+
    '<div class="lfBreak">'+line('rwEarn',unit(q.reward,L))+line('rwApp',unit(q.fee))+line('rwLP',unit(q.liquidity))+
    line('lfBudget',unit(q.budget))+line('lfBurned',unit(q.burn,L))+'</div>'+
    (q.expires?line('rwMin',unit(q.minimum,buy?L:G))+line('rwExpires',formatTime(q.expires,true)):'')
}
export function proofView(p,success,dismiss){
  const e=p.entry,tip=e.mode==='thanks',seed=e.mode==='seed'
  const event=tip?line('rwThanks',unit(e.amount,L))+code('rwRecipient',e.recipient)+
      line('rwSource','#'+number(e.post)+' · '+number(e.postBytes)+' B')+code('SHA-256',e.digest):
    seed?line('lfMint',unit(e.output,L))+line('lfSeed',unit(e.amount)):details(e)
  const summary='<div class="lfProof"><span class="lfMatch">'+t('lfVerified')+'</span>'+event+
    line('lfAfter',unit(issued(e.credits)-e.burned,L))+line('lfGas',unit(p.gasFee))+line('lfLocked',unit(p.locked))+
    line('lfBlock','#'+number(e.height)+' · '+formatTime(e.time,true))+code('lfSigner',e.owner)+code('lfHash',p.hash,'leafHash')+msg('lfTrust')+
    '<div class="lfPair">'+btn('lfCopy','lfCopy','link','secondary')+btn('lfSave','lfSave','save','secondary')+'</div></div>'
  sheet(t(success?(tip?'rwSentOK':'lfDone'):'lfProof'),summary,false,dismiss)
  copy('lfCopy',location.origin+'/?lang='+ui.lang+'#'+link(e.id))
  $('lfSave').onclick=()=>saveBlob('Portleaf-LEAF-v2-'+e.id+'-'+p.hash.slice(0,10)+'.json',JSON.stringify(p,null,2),'application/json')
}
export async function commit(s,path,body){
  const result=await read(path,body)
  const next=validate(result.state)
  if(next.address!==s.address||next.issuer!==s.issuer||next.pool!==s.pool||next.count!==s.count+1)throw Error('mismatch')
  const p=await verify(result.proof,next,next.count),e=p.entry
  const keys=path==='swap'?['amount','asset','mode','reward','output','fee','minimum','after','expires']:['amount','post','digest','recipient']
  if(e.owner!==s.address||keys.some(k=>e[k]!==body[k])||p.gasFee!==body.gasFee||p.depositLimit!==body.depositLimit||
    (path==='thank')!==(e.mode==='thanks'))throw Error('mismatch')
  const buy=e.asset==='GNOT',tip=e.mode==='thanks'
  if(next.leaf!==s.leaf+(buy?e.output:-e.amount)+e.reward||next.earned!==s.earned+e.reward||
    next.myFees!==s.myFees+e.fee||next.sent!==s.sent+(tip?thanks:0))throw Error('mismatch')
  // The same dev account can also pay for a forum post from a second tab.
  // Use the node's atomic balance checks for TEST GNOT, not a stale page balance.
  return {proof:p,state:{...next,actor:s.actor,users:s.users,fetched:performance.now()}}
}
export function unlock(at){
  ui.busy=false
  closeSheet()
  if(location.href!==at){invoke(location.hash.slice(1)||'home');return false}
  return true
}
export function failed(e,refresh){
  const reason=errorText(e)
  sheet(t('lfProof'),'<p class="warning" role="alert">'+esc(reason)+'</p>'+btn('rwRetry','refresh','refresh','secondary wide'),false,refresh)
  $('rwRetry').onclick=refresh
}
export async function tipDialog(s,post,info){
  featureCSS('leaf')
  const version=ui.version,here=location.href
  const refresh=()=>{closeSheet();invoke(location.hash.slice(1))}
  const ticket=sheet(t('rwThanks'),waiting())
  try{
    const wallet=await state(s.actor)
    if(ticket!==ui.sheet||version!==ui.version||here!==location.href)return
    if(wallet.address!==s.address||currentActor()!==s.actor)throw Error('wallet')
    if(info.mine||wallet.address===post.owner)throw Error('duplicate')
    const gasFee=tipFee(post.size)
    if(info.gasFee!==gasFee||!Number.isSafeInteger(info.post)||info.post<=0)throw Error('mismatch')
    const canSend=wallet.address&&wallet.leaf>=thanks&&wallet.gnot>=gasFee+wallet.depositLimit
    const body={...terms(wallet),gasFee,post:info.post,id:post.id,recipient:post.owner,digest:post.digest,amount:thanks}
    const summary=line('rwThanks',unit(thanks,L))+line('lfYou',wallet.address?unit(wallet.leaf,L):'—')+
      code('rwRecipient',post.owner)+line('rwSource','#'+number(info.post)+' · '+number(post.size)+' B')+
      '<details><summary>SHA-256</summary><code>'+esc(post.digest)+'</code></details>'+msg('rwTipNote')+
      costs({...wallet,gasFee})+msg('lfScope')
    sheet(t('rwThanks'),'<div class="lfProof">'+summary+
      (canSend?btn('rwSendTip','rwSendTip','leaf','main wide'):msg('rwNeed')+nav('leaf','rwEarnLink'))+'</div>')
    if(!canSend)return
    $('rwSendTip').onclick=async()=>{
      if(ui.busy||location.href!==here||version!==ui.version)return
      sheet(t('rwThanks'),waiting('lfWait'),true)
      try{
        const {proof}=await commit(wallet,'thank',body)
        if(unlock(here))proofView(proof,true,refresh)
      }catch(e){if(unlock(here))failed(e,refresh)}
    }
  }catch(e){if(ticket===ui.sheet&&version===ui.version)failed(e,refresh)}
}
