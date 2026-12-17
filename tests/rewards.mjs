import test from 'node:test'
import assert from 'node:assert/strict'
import {ceiling,seed,width,issued,projected,quote,tipFee,micros,validate} from '../dashboard/rewards-math.js'

const base={x:seed,y:seed,fees:0,credits:0,spent:0,burned:0,swaps:0,last:0,limits:0,quick:0,limitFees:0,quickFees:0,tips:0}

test('gross cap, last micro-unit and halving arithmetic on all three scales',()=>{
  for(const k of [1,21,100]){
    const end=(BigInt(ceiling-seed)*BigInt(k)).toString(2).length*width
    assert.equal(projected(0,k),seed*k)
    assert.equal(projected(width,k),505_000e6*k)
    assert.equal(projected(width*2,k),752_500e6*k)
    assert.equal(projected(end-1,k),ceiling*k-1)
    assert.equal(projected(end,k),ceiling*k)
    assert.equal(projected(Number.MAX_SAFE_INTEGER,k),ceiling*k)
    assert.equal(projected(5000,k)-projected(0,k),1250*k)
  }
  for(const v of [-1,0.1,NaN,true,2**53])assert.throws(()=>issued(v))
  for(const k of [0,2,'21'])assert.throws(()=>projected(0,k))
  const fill=quote({...base,credits:width-16,fees:width-16,spent:Math.floor((width-16)/5)},'swap','GNOT',64000)
  assert.equal(fill.reward,6)
})
test('the app fee premium and order count give no extra credit',()=>{
  for(const [i,mode] of ['swap','limit','quick'].entries()){
    const a=quote(base,mode,'GNOT',10e6)
    assert.equal(a.fee,5000*(i+1))
    assert.equal(a.reward,1250)
    assert.equal(a.liquidity,3000*(i+1))
    assert.equal(a.burn,0)
  }
  let s=base,total=0
  for(let i=1;i<=10;i++){
    s=quote(s,'swap','GNOT',1e6)
    total+=s.reward
    assert.equal(s.burn>0,i===10)
  }
  assert.equal(total,1250)
  assert.equal(s.spent,1000)
  const trade=quote(base,'swap','GNOT',100e6)
  assert.equal(trade.output,98666932)
  assert.equal(trade.reward,12500)
  assert.equal(trade.burn,9773)
  const sale=quote(trade,'limit','LEAF',trade.output+trade.reward)
  assert.equal(sale.y+sale.reward+sale.burned,issued(sale.credits))
  assert.equal(sale.x+sale.fees-Math.floor(sale.fees*3/5)-sale.spent+sale.output,base.x+trade.amount)
})
test('bad inputs and unsafe amounts never become a usable quote',()=>{
  assert.equal(micros('10,002501'),10002501)
  for(const amount of ['1e2','-1','+1','.01','0,0000004',' 10','Infinity','0xff'])assert.equal(micros(amount),0)
  for(const amount of [false,null,-1,9999,1.5,100000001,'1000000',Infinity,Number.MAX_SAFE_INTEGER]){
    assert.equal(quote(base,'swap','GNOT',amount),undefined)
  }
  assert.equal(quote(base,'quick','LEAF',1e6),undefined)
  for(const bad of ['toString',['swap'],null,1,{}])assert.equal(quote(base,bad,'GNOT',1e6),undefined)
  assert.equal(tipFee(4096),65152)
  assert.throws(()=>tipFee(4097))
  assert.throws(()=>validate({...base,chain:'onyx-1'}))
  assert.throws(()=>quote({...base,spent:1},'swap','GNOT',1e6))
})
