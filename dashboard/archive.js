// A self-contained development receipt export. No recovery key or original filename is written.
import {checkLocalReceipt,toHex} from './reference.js'
import {isRecoveryKey} from './lock.js'

// Updated by tools/build_offline.py. Do not embed a different program in a download.
const checkerDigest='291f69db4d0d9b10dc1ea3d15c02a2917ac87d66369843303b573c595ffd026e'
const encode=text=>new TextEncoder().encode(text)
const sha=async bytes=>toHex(await crypto.subtle.digest('SHA-256',bytes))
const ensure=flag=>{if(!flag)throw Error('mismatch')}
const langs=['en','ko','de','fr','es']
const copy={
  scope:[
    'Contains public wallet addresses and test payment details. The ZIP itself is not encrypted. Keep it private.',
    '지갑 주소와 테스트 결제 내역이 들어갑니다. ZIP 자체는 암호화되지 않습니다. 개인용으로 보관하세요.',
    'Enthält öffentliche Wallet-Adressen und Angaben zur Testzahlung. Die ZIP-Datei selbst ist unverschlüsselt. Verwahren Sie sie privat.',
    'Contient les adresses publiques et les détails du paiement de test. Le ZIP lui-même est en clair. Conservez-le en lieu sûr.',
    'Incluye direcciones públicas y datos del pago de prueba. El ZIP no está cifrado. Guárdalo en privado.'
  ],
  bytes:[
    'Includes the exact attachment under a fixed name. Compare it with your original before opening it.',
    '첨부본을 정해진 이름으로 저장합니다. 열기 전에 따로 가진 원본과 대조하세요.',
    'Der Anhang wird unter einem festen Namen gespeichert. Vergleichen Sie ihn vor dem Öffnen mit dem Original.',
    'La pièce jointe est enregistrée sous un nom fixe. Comparez-la à votre original avant de l’ouvrir.',
    'Incluye el archivo adjunto con un nombre fijo. Compáralo con el original antes de abrirlo.'
  ],
  sealed:[
    'The .jwe attachment is saved as received. Keep the separate .jwk key. Only use a trusted copy of the offline tool for recovery.',
    '첨부된 .jwe를 그대로 담습니다. 별도 .jwk 키를 보관하고 신뢰하는 오프라인 도구에서만 복구하세요.',
    'Der .jwe-Anhang bleibt unverändert. Bewahren Sie die .jwk-Datei separat auf. Verwenden Sie zur Wiederherstellung nur ein vertrauenswürdiges Prüfprogramm.',
    'La pièce jointe .jwe est conservée telle quelle. Gardez la clé .jwk à part. Utilisez uniquement une copie fiable de l’outil hors ligne pour la restauration.',
    'El adjunto .jwe se guarda tal cual. Conserva la clave .jwk por separado. Usa una copia de confianza de la herramienta sin conexión para recuperarlo.'
  ],
  marker:[
    'Only a fingerprint was attached. Keep the large original separately and use that original for the file check.',
    '지문만 첨부된 요청입니다. 큰 원본 파일은 따로 보관하고 그 원본을 대조에 사용하세요.',
    'Nur der Fingerabdruck ist angehängt. Bewahren Sie die große Originaldatei getrennt auf und verwenden Sie diese zur Prüfung.',
    'Seule une empreinte est jointe. Conservez le fichier original à part et utilisez-le pour la comparaison.',
    'Solo se adjuntó una huella. Conserva el archivo original por separado y úsalo para la comparación.'
  ],
  none:['No attachment.','첨부 파일이 없습니다.','Kein Anhang.','Aucune pièce jointe.','Sin adjunto.'],
  read:[
    'Extract all files. Open Portleaf-offline.html, select receipt.json and enter the original request link or reference from a separate trusted source.',
    '모두 압축 해제한 뒤 Portleaf-offline.html을 열어 한국어를 선택하세요. receipt.json과 신뢰하는 별도 경로에서 받은 원래 요청 링크 또는 참조값을 입력하세요.',
    'Entpacken Sie alle Dateien. Öffnen Sie Portleaf-offline.html auf Deutsch, wählen Sie receipt.json und geben Sie den Anfragelink oder die Referenz aus einer unabhängigen, vertrauenswürdigen Quelle ein.',
    'Décompressez les fichiers. Ouvrez Portleaf-offline.html en français, sélectionnez receipt.json et saisissez le lien ou la référence d’origine reçus par un autre canal fiable.',
    'Descomprime los archivos. Abre Portleaf-offline.html en español, selecciona receipt.json e introduce el enlace o la referencia original obtenidos de otra fuente de confianza.'
  ],
  limit:[
    'The offline check compares the files. Verify payment on the original development ledger before it resets.',
    '오프라인 검사는 자료의 일치 여부를 확인합니다. 결제 여부는 초기화 전에 원래 개발 체인에서 확인하세요.',
    'Offline werden Dateien verglichen. Prüfen Sie die Zahlung vor dem Zurücksetzen auf der ursprünglichen Entwicklungskette.',
    'La vérification hors ligne compare les fichiers. Confirmez le paiement sur la chaîne de développement d’origine avant sa réinitialisation.',
    'La comprobación sin conexión compara los archivos. Verifica el pago en la cadena de desarrollo original antes de que se reinicie.'
  ]
}

// ZIP 2.0 STORE, one bounded set of fixed ASCII paths. No compression or browser plug-in.
function crc32(bytes){
  let c=-1
  for(const b of bytes){
    c^=b
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)
  }
  return (c^-1)>>>0
}
function zip(files,epoch){
  const local=[],directory=[],stamp=new Date(epoch*1000)
  const time=stamp.getUTCHours()<<11|stamp.getUTCMinutes()<<5|stamp.getUTCSeconds()>>1
  const date=(stamp.getUTCFullYear()-1980)<<9|(stamp.getUTCMonth()+1)<<5|stamp.getUTCDate()
  let offset=0,length=0
  const entries=Object.entries(files)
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

async function checker(){
  const res=await fetch('/Portleaf-offline.html',{cache:'no-cache',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw Error('unavailable')
  const bytes=new Uint8Array(await res.arrayBuffer())
  ensure(bytes.length<=131072&&await sha(bytes)===checkerDigest)
  return bytes
}

function fields(obj,expected){
  const keys=expected.split(' ')
  ensure(Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)))
}
function safeName(mime,buffer){
  const b=new Uint8Array(buffer,0,Math.min(12,buffer.byteLength))
  const prefix=String.fromCharCode(...b)
  if(mime==='text/plain')return 'attachment.txt'
  if(mime==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)return 'attachment.jpg'
  if(mime==='image/png'&&prefix.startsWith('\x89PNG\r\n\x1a\n'))return 'attachment.png'
  if(mime==='image/gif'&&/^GIF8[79]a/.test(prefix))return 'attachment.gif'
  if(mime==='image/webp'&&prefix.startsWith('RIFF')&&prefix.slice(8)==='WEBP')return 'attachment.webp'
  if(mime==='video/mp4'&&prefix.slice(4,8)==='ftyp')return 'attachment.mp4'
  if(mime==='video/webm'&&prefix.startsWith('\x1aE\xdf\xa3'))return 'attachment.webm'
  return 'attachment.bin'
}
export async function archive(record,lang,readAttachment){
  const p=await checkLocalReceipt(record)
  fields(record,'invoice network realm height hash hex time')
  fields(p,'id status recipient ugnot created expires file revision sha256 reference payer paid height cancelled')
  ensure(typeof record.time==='string'&&record.time.length<=40&&Math.floor(Date.parse(record.time)/1000)===p.paid)
  const [tool,doc]=await Promise.all([checker(),p.file?readAttachment({id:p.file,revision:p.revision,digest:p.sha256,owner:p.recipient}):null])
  const files={'receipt.json':encode(JSON.stringify(record,null,2))}
  let note='none'
  if(p.file){
    const {bytes,manifest,marker,protectedFile}=doc
    ensure(bytes instanceof ArrayBuffer&&bytes.byteLength>0&&bytes.byteLength<=262144&&await sha(bytes)===p.sha256)
    ensure(!isRecoveryKey(manifest.name,bytes))
    note=protectedFile?'sealed':marker?'marker':'bytes'
    const name=note==='sealed'?'attachment.jwe':note==='marker'?'fingerprint.txt':
      safeName(manifest.mime,bytes)
    files[name]=new Uint8Array(bytes)
  }
  const text=k=>copy[k][langs.indexOf(lang)]||copy[k][0]
  const notes=['scope',note,'read','limit'].map(text)
  files['Portleaf-offline.html']=tool
  files['README.txt']=encode(['Portleaf · Gno dev · #'+p.id,...notes,'Portleaf-offline.html · SHA-256\n'+checkerDigest].join('\n\n')+'\n')
  const blob=zip(files,p.paid)
  return {blob,notes,names:Object.keys(files),name:'Portleaf-dev-'+p.id+'-'+p.reference.slice(0,8)+'.zip'}
}
