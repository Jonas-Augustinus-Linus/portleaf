// Portable Drive copies. Rebuild the entire ZIP on import so that only the exact,
// bounded STORE format we generate can pass. No extraction, filenames or URLs from disk.
import {checkEnvelope,isRecoveryKey,isSealed} from './lock.js'
import {zip} from './zip.js'

export const historyLimit=20
const fileLimit=262144,manifestLimit=16384
const utf8=new TextEncoder()
const text=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
const check=flag=>{if(!flag)throw Error('backup')}
const dataOf=async blob=>new Uint8Array(await blob.arrayBuffer())
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
const hex=(s,length)=>typeof s==='string'&&s.length===length&&/^[a-f0-9]+$/.test(s)
const formats={
  'text/plain':'txt','application/pdf':'bin','application/octet-stream':'bin',
  'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp',
  'video/mp4':'mp4','video/webm':'webm'
}
function info({revision,name,mime,size,digest,created}){
  check(Number.isInteger(revision)&&revision>=1&&revision<=999999999)
  check(typeof name==='string'&&name.trim()&&name!=='.'&&name!=='..'&&!/[/\\"\p{C}]/u.test(name))
  check(utf8.encode(name).length<=128&&!/\.jwk(?:\.json)?$/i.test(name))
  check(typeof mime==='string'&&Object.hasOwn(formats,mime))
  check(Number.isInteger(size)&&size>0&&size<=fileLimit&&hex(digest,64))
  check(Number.isInteger(created)&&created>=315532800&&created<4354819200)
  const sealed=isSealed(name)
  if(sealed)check(mime==='application/octet-stream')
  const path='v'+revision+'.'+(sealed?'jwe':formats[mime])
  return {revision,name,mime,size,digest,created,path}
}
function manifest(id,owner,versions){
  check(hex(id,32)&&typeof owner==='string'&&/^g1[a-z0-9]{38}$/.test(owner))
  check(Array.isArray(versions)&&versions.length>=1&&versions.length<=historyLimit)
  const list=versions.map(info)
  check(list.every((v,i)=>v.revision===list[0].revision+i))
  return {format:'portleaf-drive-v1',network:'dev',realm:'gno.land/r/demo/portleaf',id,owner,versions:list}
}

// The review is pinned to the revision the user actually opened, even after another edit.
export async function planBackup(selected,first,readManifest){
  const {id,owner,revision}=selected
  const last=info(selected)
  check(Number.isInteger(first)&&first>=1&&first<=revision&&revision-first<historyLimit)
  const versions=[]
  for(let rev=first;rev<revision;rev++){
    const item=await readManifest(id,rev)
    check(item.id===id&&item.owner===owner&&item.revision===rev)
    versions.push(info(item))
  }
  versions.push(last)
  return manifest(id,owner,versions)
}

async function checkBytes(item,bytes){
  check(bytes instanceof Uint8Array&&bytes.length===item.size)
  check(!isRecoveryKey(item.name,bytes)&&await digest(bytes)===item.digest)
  if(isSealed(item.name))checkEnvelope(item.name,bytes)
  const head=String.fromCharCode(...bytes.subarray(0,12))
  switch(item.mime){
    case 'text/plain': check(!text(bytes).includes('\0'));break
    case 'image/png': check(head.startsWith('\x89PNG\r\n\x1a\n'));break
    case 'image/jpeg': check(head.startsWith('\xff\xd8\xff'));break
    case 'image/gif': check(/^GIF8[79]a/.test(head));break
    case 'image/webp': check(head.startsWith('RIFF')&&head.slice(8)==='WEBP');break
    case 'application/pdf': check(head.startsWith('%PDF-'));break
    case 'video/webm': check(head.startsWith('\x1aE\xdf\xa3'));break
    case 'video/mp4': check(head.slice(4,8)==='ftyp');break
  }
}
async function build(plan,readBytes){
  const canonical=manifest(plan.id,plan.owner,plan.versions)
  const header=JSON.stringify(canonical,null,2)+'\n'
  check(JSON.stringify(canonical)===JSON.stringify(plan))
  const files={'manifest.json':utf8.encode(header)}
  check(files['manifest.json'].length<=manifestLimit)
  for(const item of canonical.versions){
    const bytes=await readBytes(item)
    await checkBytes(item,bytes)
    files[item.path]=bytes
  }
  const blob=zip(files,canonical.versions.at(-1).created)
  return {files,blob}
}
export async function makeBackup(plan,readVersion){
  const {blob}=await build(plan,async item=>dataOf(await readVersion({...item,id:plan.id,owner:plan.owner})))
  const first=plan.versions[0].revision,last=plan.versions.at(-1).revision
  const name='Portleaf-drive-'+plan.id.slice(0,8)+'-v'+first+(last===first?'':'-v'+last)+'.zip'
  const file=new File([blob],name,{type:'application/zip'})
  return {file,sha256:await digest(await dataOf(file))}
}

export async function readBackup(file){
  check(file.size>0&&file.size<=historyLimit*fileLimit+manifestLimit+4096)
  const raw=await dataOf(file)
  check(raw.length===file.size)
  const view=new DataView(raw.buffer,raw.byteOffset,raw.length)
  let pos=0
  function take(path,max){
    check(pos+30<=raw.length&&view.getUint32(pos,true)===0x04034b50)
    check(view.getUint16(pos+8,true)===0&&view.getUint16(pos+28,true)===0)
    const n=view.getUint32(pos+18,true)
    check(n>0&&n<=max&&n===view.getUint32(pos+22,true))
    check(view.getUint16(pos+26,true)===path.length)
    pos+=30
    check(text(raw.subarray(pos,pos+path.length))===path)
    pos+=path.length
    check(pos+n<=raw.length)
    pos+=n
    return raw.subarray(pos-n,pos)
  }
  const plan=JSON.parse(text(take('manifest.json',manifestLimit)))
  const {blob,files}=await build(plan,item=>take(item.path,item.size))
  check(blob.size===raw.length&&(await dataOf(blob)).every((b,i)=>b===raw[i]))
  // Expose a fresh local file only after every version and the directory pass.
  return {plan,sha256:await digest(raw),version(revision){
    const v=plan.versions.find(x=>x.revision===revision)
    check(v)
    return new File([files[v.path]],v.name,{type:v.mime})
  }}
}
