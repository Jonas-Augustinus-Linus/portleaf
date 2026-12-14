const encode=text=>new TextEncoder().encode(text)
const ensure=flag=>{if(!flag)throw Error('zip')}

// ZIP 2.0 STORE, one bounded set of fixed ASCII paths. No compression or browser plug-in.
function crc32(bytes){
  let c=-1
  for(const b of bytes){
    c^=b
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)
  }
  return (c^-1)>>>0
}
export function zip(files,epoch){
  const local=[],directory=[],stamp=new Date(epoch*1000)
  const time=stamp.getUTCHours()<<11|stamp.getUTCMinutes()<<5|stamp.getUTCSeconds()>>1
  const date=(stamp.getUTCFullYear()-1980)<<9|(stamp.getUTCMonth()+1)<<5|stamp.getUTCDate()
  let offset=0,length=0
  const entries=Object.entries(files)
  ensure(entries.length>0&&entries.length<=21)
  for(const [name,data]of entries){
    ensure(/^[a-zA-Z0-9_-]{1,45}\.[a-z0-9]{2,4}$/.test(name)&&data instanceof Uint8Array&&data.length>0&&data.length<=262144)
    const path=encode(name)
    const header=new Uint8Array(30),h=new DataView(header.buffer)
    h.setUint32(0,0x04034b50,true)
    h.setUint16(4,20,true)
    h.setUint16(10,time,true)
    h.setUint16(12,date,true)
    h.setUint32(14,crc32(data),true)
    h.setUint32(18,data.length,true)
    h.setUint32(22,data.length,true)
    h.setUint16(26,path.length,true)
    const record=new Uint8Array(46),d=new DataView(record.buffer)
    d.setUint32(0,0x02014b50,true)
    d.setUint16(4,20,true)
    record.set(header.subarray(4),6)
    d.setUint32(42,offset,true)
    local.push(header,path,data)
    directory.push(record,path)
    offset+=header.length+path.length+data.length
    length+=record.length+path.length
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer)
  e.setUint32(0,0x06054b50,true)
  e.setUint16(8,entries.length,true)
  e.setUint16(10,entries.length,true)
  e.setUint32(12,length,true)
  e.setUint32(16,offset,true)
  return new Blob([...local,...directory,end],{type:'application/zip'})
}
