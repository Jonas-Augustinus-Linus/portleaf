import {test} from 'node:test'
import {createDecipheriv,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {seal,unseal,verifyRecovery,isSealed,isRecoveryKey,inputLimit} from '../web/lock.js'

function binary(data,name='자료 A.txt'){
  return new File([data],name,{type:'application/octet-stream'})
}
test('compact JWE dir/A256GCM · decode separately using the Node OpenSSL implementation',async()=>{
  for(const size of [1,16384+3,inputLimit]){
    const input=randomBytes(size)
    const original=binary(input)
    const {encrypted,recovery}=await seal(original)
    assert.ok(isSealed(encrypted.name))
    assert.ok(encrypted.size<=262144)
    const json=JSON.parse(await recovery.text())
    assert.equal(json.kty,'oct')
    assert.equal(json.alg,'A256GCM')
    const wire=await encrypted.text()
    const [header,wrapped,nonce,ciphertext,tag]=wire.split('.')
    assert.equal(wrapped,'')
    assert.deepEqual(JSON.parse(Buffer.from(header,'base64url')),{
      alg:'dir',enc:'A256GCM',kid:json.kid})
    assert.ok(!wire.includes(json.k))
    assert.ok(!wire.includes(original.name))
    const key=Buffer.from(json.k,'base64url')
    assert.equal(key.length,32)
    const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(nonce,'base64url'))
    decipher.setAAD(Buffer.from(header,'ascii'))
    decipher.setAuthTag(Buffer.from(tag,'base64url'))
    const bytes=Buffer.concat([decipher.update(Buffer.from(ciphertext,'base64url')),decipher.final()])
    assert.deepEqual(input,bytes)
    await verifyRecovery(original,encrypted,recovery)
    assert.equal((await unseal(encrypted,recovery)).name,original.name)
    assert.ok(isRecoveryKey('renamed.txt',await recovery.arrayBuffer()))
  }
})
test('per-file secrets and tampering fail closed',async()=>{
  const original=binary('two identical copies')
  const a=await seal(original),b=await seal(original)
  assert.notEqual(a.encrypted.name,b.encrypted.name)
  assert.notEqual(await a.encrypted.text(),await b.encrypted.text())
  assert.notEqual(JSON.parse(await a.recovery.text()).k,JSON.parse(await b.recovery.text()).k)
  await assert.rejects(unseal(a.encrypted,b.recovery))
  const parts=(await a.encrypted.text()).split('.')
  for(const slot of [0,1,2,3,4]){
    const altered=[...parts]
    altered[slot]=(parts[slot][0]==='A'?'B':'A')+parts[slot].slice(1)
    await assert.rejects(unseal(binary(altered.join('.')),a.recovery))
  }
  await assert.rejects(verifyRecovery(binary('two identical copiez'),a.encrypted,a.recovery))
  const secret=JSON.parse(await a.recovery.text())
  for(const edit of [{pl_name:'../test.txt'},{k:'xxx'},{alg:'none'},{kid:'notvalid'},{k:JSON.parse(await b.recovery.text()).k}]){
    await assert.rejects(unseal(a.encrypted,binary(JSON.stringify({...secret,...edit},null,2))))
  }
  await assert.rejects(unseal(a.encrypted,binary(' '.repeat(2049))))
})
test('reject empty, oversized and recovery material; unsafe extensions download as binary',async()=>{
  for(const file of [binary(''),binary(new Uint8Array(inputLimit+1)),binary('test','any.JWK'),binary('x','abc/secret')]){
    await assert.rejects(seal(file))
  }
  const {encrypted,recovery}=await seal(binary('html data','notes.html'))
  assert.match((await unseal(encrypted,recovery)).name,/\.bin$/)
  await assert.rejects(seal(binary(await recovery.text(),'doc.txt')))
})

