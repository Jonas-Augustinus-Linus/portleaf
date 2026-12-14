import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {planBackup,makeBackup,readBackup,historyLimit} from '../web/backup.js'
import {seal,unseal} from '../web/lock.js'
import {zip} from '../web/zip.js'

const sha=b=>createHash('sha256').update(b).digest('hex')
const data=async file=>Buffer.from(await file.arrayBuffer())
const id='ae'.repeat(16),owner='g1'+'q'.repeat(38)
const record=(revision,b,overrides={})=>({id,owner,revision,name:'초안 '+revision+'.txt',size:b.length,
  mime:'text/plain',digest:sha(b),created:1700000000+revision,...overrides})
const first=Buffer.from('River café'),last=Buffer.from('Over the bridge')
const one=record(1,first),two=record(2,last)
const plan=()=>planBackup(two,1,async()=>one)
const pack=async()=>makeBackup(await plan(),item=>new Blob([item.revision===1?first:last]))

test('Drive ZIP is readable by a standard extractor and preserves the two versions',async()=>{
  const {file,sha256}=await pack()
  const raw=await data(file)
  const script='import sys,io,json,zipfile,hashlib\n'+
    'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))\n'+
    'assert z.testzip() is None and all(i.compress_type==0 for i in z.infolist())\n'+
    'print(json.dumps({p:hashlib.sha256(z.read(p)).hexdigest() for p in z.namelist()}))'
  const hashes=JSON.parse(execFileSync('python3',['-I','-c',script],{input:raw}))
  assert.deepEqual(Object.keys(hashes),['manifest.json','v1.txt','v2.txt'])
  assert.equal(hashes['v1.txt'],sha(first))
  assert.equal(hashes['v2.txt'],sha(last))
  assert.equal(sha256,sha(raw))
  const copy=await readBackup(file)
  assert.equal(copy.sha256,sha256)
  assert.deepEqual(copy.plan,await plan())
  assert.equal(copy.version(1).name,one.name)
  assert.deepEqual(await data(copy.version(2)),last)
  assert.throws(()=>copy.version(3))
  assert.deepEqual(await data((await pack()).file),raw)
})

test('ZIP verification rejects damage to any version, directory, checksum or footer',async()=>{
  const raw=await data((await pack()).file)
  for(const position of [0,8,14,22,30,raw.indexOf(first),raw.indexOf(last),raw.length-31,raw.length-1]){
    const changed=Buffer.from(raw)
    changed[position]^=1
    await assert.rejects(readBackup(new Blob([changed])))
  }
  await assert.rejects(readBackup(new Blob([raw,'x'])))
  await assert.rejects(readBackup(new Blob([raw.subarray(0,-20)])))
  await assert.rejects(readBackup(new Blob([new Uint8Array(6*1024*1024)])))
})

test('only a bounded, contiguous history of the same file and owner can be backed up',async()=>{
  for(const overrides of [{owner:'g1'+'s'.repeat(38)},{id:'a'.repeat(32)},{revision:8},{size:0},{size:262145},
                          {name:'wrong.jwk'},{name:'../wrong.txt'},{name:'\u0000'},{mime:'application/json'}]){
    await assert.rejects(planBackup(two,1,()=>({...one,...overrides})))
  }
  await assert.rejects(planBackup(record(historyLimit+1,last),1,()=>one))
  await assert.rejects(makeBackup(await plan(),()=>new Blob([last])))
  const selected=await planBackup(two,2,()=>assert.fail('no earlier version requested'))
  assert.equal(selected.versions.length,1)
  assert.equal(selected.versions[0].revision,2)
})

test('refuses an inconsistent manifest even if the ZIP structure and CRC are valid',async()=>{
  for(const patch of [{realm:'another'},{network:'main'},{format:'other'},{unexpected:true},
      {versions:[{...(await plan()).versions[0],path:'other.txt'}]}]){
    const manifest={...await plan(),...patch}
    const header=Buffer.from(JSON.stringify(manifest,null,2)+'\n')
    const file=zip({'manifest.json':header,'v1.txt':first,'v2.txt':last},two.created)
    await assert.rejects(readBackup(file))
  }
  const header=Buffer.from(JSON.stringify(await plan(),null,2)+'\n')
  const changed=Buffer.from(first)
  changed[0]^=1
  await assert.rejects(readBackup(zip({'manifest.json':header,'v1.txt':changed,'v2.txt':last},two.created)))
})

test('checked copies preserve the JWE envelope and never contain the key or plaintext',async()=>{
  const source=new File([first],'Original-document.txt')
  const {encrypted,recovery}=await seal(source)
  const meta=record(4,await data(encrypted),{name:encrypted.name,mime:'application/octet-stream'})
  const plan=await planBackup(meta,4)
  const {file}=await makeBackup(plan,()=>encrypted)
  const raw=await data(file)
  for(const needle of [first,source.name,JSON.parse(await recovery.text()).k])assert.ok(!raw.includes(needle))
  const copy=await readBackup(file)
  assert.deepEqual(await data(copy.version(4)),await data(encrypted))
  assert.deepEqual(await data(await unseal(copy.version(4),recovery)),first)
  for(const [name,blob] of [['renamed.bin',recovery],[encrypted.name,source]]){
    const m=record(1,await data(blob),{name,mime:'application/octet-stream'})
    await assert.rejects(makeBackup(await planBackup(m,1),()=>blob))
  }
})

test('maximum Drive window of 20 full-sized revisions survives a round trip',async()=>{
  const bytes=new Uint8Array(262144).fill(7)
  const item=n=>record(n,bytes,{name:'A'.repeat(128),mime:'application/octet-stream'})
  const records=await planBackup(item(42),23,(_,n)=>item(n))
  const {file}=await makeBackup(records,()=>new Blob([bytes]))
  const checked=await readBackup(file)
  assert.equal(checked.plan.versions.length,historyLimit)
  assert.equal(checked.version(23).size,262144)
  assert.equal(checked.version(42).name,'A'.repeat(128))
})
