import {checkLocalReceipt,toHex,textDigest,marker} from '../dashboard/reference.js'
import {sha256} from '../dashboard/sha256.js'
import {unlockPanel} from '../web/lock-ui.js'

const $=id=>document.getElementById(id)
const languages=['en','ko','de','es','fr']
const word={
 recover:['Open an encrypted file','암호화한 파일 열기','Verschlüsselte Datei öffnen','Abrir un archivo cifrado','Ouvrir un fichier chiffré'],
 recoverInfo:['Use the downloaded .jwe and the separate .jwk key. For receipt checks above, compare the .jwe file.','내려받은 .jwe와 별도로 보관한 .jwk 키를 사용합니다. 위 영수증 검사에는 .jwe 파일을 넣으세요.','Die .jwe-Datei und den separat gespeicherten .jwk-Schlüssel verwenden. Oben den Beleg mit der .jwe-Datei vergleichen.','Usa el archivo .jwe y la clave .jwk guardada aparte. Para el recibo de arriba, compara el archivo .jwe.','Utilisez le fichier .jwe et sa clé .jwk. Pour le reçu ci-dessus, comparez le fichier .jwe.'],
 chooseJwe:['Encrypted copy · .jwe','암호화한 사본 · .jwe','Verschlüsselte Kopie · .jwe','Copia cifrada · .jwe','Copie chiffrée · .jwe'],
 digest:['Request SHA-256','요청 SHA-256','Anfrage SHA-256','SHA-256 de la solicitud','SHA-256 de la demande'],
 title:['Check a saved request','저장한 요청 확인','Gespeicherte Anfrage prüfen','Verificar una solicitud','Vérifier une demande'],
 badge:['Offline · Gno dev','오프라인 · Gno 개발 체인','Offline · Gno dev','Sin conexión · Gno dev','Hors ligne · Gno dev'],
 body:['Read a Portleaf payment receipt locally. No file or address is sent.','Portleaf 개발 체인의 결제 영수증을 기기에서 확인합니다. 파일과 주소는 전송하지 않습니다.','Portleaf-Beleg lokal lesen. Dateien und Adressen bleiben auf diesem Gerät.','Lee un recibo de Portleaf en tu dispositivo. No se envían archivos ni direcciones.','Lisez un reçu Portleaf sur cet appareil. Aucun fichier ni adresse ne sera envoyé.'],
 proof:['Payment receipt · JSON','결제 영수증 · JSON','Zahlungsbeleg · JSON','Recibo de pago · JSON','Reçu de paiement · JSON'],
 known:['Original request link or reference','원래 받은 요청 링크 또는 참조값','Ursprünglicher Link oder Referenz','Enlace o referencia original','Lien ou référence d’origine'],
 paste:['Optional · paste a reference from a separate source','선택 · 따로 보관한 링크나 참조값을 붙여넣으세요','Optional · aus unabhängiger Quelle einfügen','Opcional · pega un valor guardado por separado','Facultatif · collez une valeur conservée séparément'],
 original:['Compare the original file','원본 파일 대조','Originaldatei vergleichen','Comparar el original','Comparer le fichier original'],
 limit:['This page checks internal consistency and file equality only. It cannot confirm payment, payer identity or block inclusion. Confirm the receipt on the running development chain.','이 도구는 영수증 안의 요청 정보와 파일 일치 여부만 확인합니다. 실제 결제, 결제자 신원, 블록 포함 여부는 확인할 수 없습니다. 결제는 실행 중인 개발 체인에서 확인하세요.','Nur Konsistenz und Datei werden geprüft. Zahlung, Zahler und Blockaufnahme müssen auf der laufenden Testkette geprüft werden.','Solo se comprueban la coherencia y el archivo. Confirma el pago, el pagador y la inclusión en un bloque en la cadena de prueba activa.','Seules la cohérence et la correspondance du fichier sont vérifiées. Confirmez le paiement, le payeur et le bloc sur la chaîne de test en fonctionnement.'],
 ready:['Request fields match the reference in the file.','요청 정보가 파일 안의 참조값과 일치합니다.','Anfrage und Referenz in der Datei stimmen überein.','La solicitud coincide con la referencia del archivo.','La demande correspond à la référence du fichier.'],
 bad:['Invalid or inconsistent development receipt.','개발 체인 영수증 형식이 잘못됐거나 요청 정보가 다릅니다.','Ungültiger oder inkonsistenter Testbeleg.','Recibo de prueba no válido o incoherente.','Reçu de test invalide ou incohérent.'],
 ok:['The separate reference matches.','별도로 받은 참조값과 일치합니다.','Separate Referenz stimmt überein.','La referencia externa coincide.','La référence externe correspond.'],
 conflict:['Different or invalid reference.','참조값이 다르거나 올바르지 않습니다.','Referenz abweichend oder ungültig.','La referencia es distinta o no válida.','Référence différente ou invalide.'],
 fileOk:['The original matches the attached bytes.','첨부된 파일과 원본이 일치합니다.','Die Datei stimmt mit dem Anhang überein.','El original coincide con el adjunto.','L’original correspond au fichier joint.'],
 fpOk:['The original size and SHA-256 match the saved fingerprint.','원본 크기와 SHA-256이 저장한 지문과 일치합니다.','Größe und SHA-256 stimmen mit dem Fingerabdruck überein.','El tamaño y el SHA-256 coinciden con la huella.','La taille et le SHA-256 correspondent à l’empreinte.'],
 mismatch:['File differs or could not be read.','파일이 다르거나 읽을 수 없습니다.','Datei weicht ab oder ist nicht lesbar.','El archivo difiere o no se puede leer.','Le fichier diffère ou est illisible.'],
 amount:['Requested · test GNOT','요청액 · 테스트 GNOT','Betrag · Test-GNOT','Importe · GNOT de prueba','Montant · GNOT de test'],
 owner:['Recipient','수령 주소','Empfänger','Destinatario','Destinataire'],
 reset:['Clear','초기화','Zurücksetzen','Borrar','Effacer'],
 lang:['Language','언어','Sprache','Idioma','Langue']
}
let lang=0,invoice=null,readId=0,fileId=0
const t=k=>word[k][lang]
function status(id,key,ok){
  const target=$(id)
  target.textContent=key?t(key):''
  target.dataset.state=key?(ok?'match':'mismatch'):''
  target.dataset.message=key||''
}
function select(code){
  lang=Math.max(0,languages.indexOf(code))
  document.documentElement.lang=languages[lang]
  document.title='Portleaf · '+t('title')
  $('language').value=languages[lang]
  unlockCurrent()
  $('language').setAttribute('aria-label',t('lang'))
  $('expected').placeholder=t('paste')
  for(const item of document.querySelectorAll('[data-t]'))item.textContent=t(item.dataset.t)
  for(const item of document.querySelectorAll('[data-message]'))if(item.dataset.message)item.textContent=t(item.dataset.message)
}
function clear(){
  ++readId
  ++fileId
  invoice=null
  $('details').hidden=true
  $('doc').value=''
  for(const id of ['validation','compare','fileState'])status(id,null)
  for(const id of ['amount','owner','hash'])$(id).textContent=''
}
function compare(){
  if(!invoice)return
  let ref=$('expected').value.trim()
  if(!ref)return status('compare',null)
  try{
    if(!/^[0-9a-f]{64}$/i.test(ref)){
      const url=new URL(ref)
      if(!['http:','https:'].includes(url.protocol)||url.searchParams.getAll('bill').length!==1||
         url.searchParams.get('bill')!==String(invoice.id)||url.searchParams.getAll('ref').length!==1)throw Error()
      ref=url.searchParams.get('ref')
    }
    if(ref.toLowerCase()!==invoice.reference)throw Error()
    status('compare','ok',true)
  }catch{status('compare','conflict',false)}
}
function unlockCurrent(){
  const box=$('decryptBox')
  box.replaceChildren()
  const encrypted=$('sealedLocal').files[0]
  if(encrypted)unlockPanel(box,encrypted,languages[lang])
}
$('sealedLocal').onchange=unlockCurrent
$('proof').onchange=async e=>{
  clear()
  const file=e.target.files[0],id=readId
  if(!file)return
  try{
    if(file.size>65536)throw Error()
    const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())
    const record=JSON.parse(raw)
    if(raw!==JSON.stringify(record,null,2))throw Error()
    const row=await checkLocalReceipt(record)
    if(id!==readId)return
    invoice=row
    $('details').hidden=false
    $('attachment').hidden=!row.file
    const amount=row.ugnot.padStart(7,'0')
    $('amount').textContent=amount.slice(0,-6)+'.'+amount.slice(-6)
    $('owner').textContent=row.recipient
    $('hash').textContent=row.reference
    status('validation','ready',true)
    compare()
  }catch{if(id===readId)status('validation','bad',false)}
}
$('doc').onchange=async e=>{
  const file=e.target.files[0],id=++fileId
  status('fileState',null)
  if(!invoice?.file||!file)return
  const h=sha256.create()
  try{
    if(file.size<1)throw Error()
    const step=1024*1024
    for(let i=0;i<file.size;i+=step){
      const data=new Uint8Array(await file.slice(i,i+step).arrayBuffer())
      if(id!==fileId)return
      if(data.length!==Math.min(step,file.size-i))throw Error()
      h.update(data)
      $('fileState').textContent='SHA-256 · '+Math.floor(100*(i+data.length)/file.size)+'%'
    }
    const digest=toHex(h.digest())
    const encoded=await textDigest(marker(file.size,digest))
    if(id!==fileId)return
    if(digest===invoice.sha256&&file.size<=262144)status('fileState','fileOk',true)
    else if(encoded===invoice.sha256)status('fileState','fpOk',true)
    else status('fileState','mismatch',false)
  }catch{if(id===fileId)status('fileState','mismatch',false)}
  finally{h.destroy()}
}
$('expected').oninput=compare
$('language').onchange=e=>select(e.target.value)
$('reset').onclick=()=>{
  clear()
  $('expected').value=''
  $('proof').value=''
  $('sealedLocal').value=''
  unlockCurrent()
  $('proof').focus()
}
select('en')
