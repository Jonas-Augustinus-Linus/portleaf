// Files selected here are opened in this browser only. Only the verified JWE
// file is passed to the caller after the user presses "Store encrypted file".
import {seal,verifyRecovery,unseal,saveLocal} from './lock.js'

const labels={
 unlocked:['File decrypted on this device.','이 기기에서 복호화했습니다.','Fichier déchiffré sur cet appareil.','Datei lokal entschlüsselt.','Archivo descifrado en este dispositivo.'],
 unlock:['Open with a key file','키 파일로 열기','Ouvrir avec une clé','Mit Schlüsseldatei öffnen','Abrir con archivo de clave'],
 key:['Select the matching .jwk file','짝이 맞는 .jwk 키 파일 선택','Choisissez la clé .jwk correspondante','Passende .jwk-Datei auswählen','Selecciona el archivo .jwk correspondiente'],
 missing:['The file or key could not be verified.','파일과 키가 맞는지 확인하세요.','Le fichier ou la clé ne correspond pas.','Datei oder Schlüssel konnte nicht geprüft werden.','No se pudo verificar el archivo o la clave.'],
 original:['Download original','원본 다운로드','Télécharger l’original','Original herunterladen','Descargar original'],
 local:['The key stays on this device. Only open files you trust.','키는 이 기기에 남습니다. 출처를 신뢰하는 파일만 여세요.','La clé reste sur cet appareil. Ouvrez uniquement des fichiers fiables.','Der Schlüssel bleibt lokal. Nur vertraute Dateien öffnen.','La clave queda en este dispositivo. Abre solo archivos de confianza.'],
 prepare:['Encrypting…','암호화 중…','Chiffrement…','Verschlüsselung läuft…','Cifrando…'],
 keep:['The key file contains the secret and original name. Anyone with both files can read the contents. Keep the key separate. Portleaf cannot replace it.','키 파일에 복구 키와 원래 이름이 들어 있습니다. 두 파일을 모두 가진 사람은 내용을 읽을 수 있습니다. 키는 따로 보관하세요. 잃어버리면 Portleaf에서 복구할 수 없습니다.','Le fichier clé contient le secret et le nom original. Les deux fichiers suffisent pour lire le contenu. Gardez la clé à part. Portleaf ne peut pas la remplacer.','Die Schlüsseldatei enthält Schlüssel und Originalnamen. Mit beiden Dateien lässt sich der Inhalt lesen. Schlüssel getrennt aufbewahren. Portleaf kann ihn nicht ersetzen.','El archivo de clave contiene la clave y el nombre original. Con ambos archivos se puede leer el contenido. Guarda la clave aparte. Portleaf no puede recuperarla.'],
 visibility:['This revision hides the original name and contents. Size, sender and history remain visible. Earlier versions stay as they were. Use test files only.','이 버전의 원래 이름과 내용을 암호화합니다. 크기와 보낸 주소, 활동 기록은 공개됩니다. 이전 버전은 그대로 남습니다. 테스트 자료만 사용하세요.','Cette version masque le nom et le contenu. La taille, l’adresse et l’historique restent visibles. Les anciennes versions restent intactes. Fichiers de test uniquement.','Diese Version verbirgt Inhalt und Namen. Größe, Adresse und Verlauf bleiben sichtbar. Frühere Versionen bleiben unverändert. Nur Testdateien verwenden.','Esta versión oculta el nombre y el contenido. El tamaño, la dirección y el historial siguen visibles. Las versiones anteriores no cambian. Usa solo archivos de prueba.'],
 download:['1. Save key file','1. 키 파일 저장','1. Enregistrer la clé','1. Schlüsseldatei speichern','1. Guardar la clave'],
 verify:['2. Select that key file to test recovery','2. 방금 저장한 키 파일로 복구 테스트','2. Sélectionner la clé pour tester la récupération','2. Wiederherstellung mit dieser Datei testen','2. Seleccionar la clave para probar la recuperación'],
 match:['Recovery successful. All original bytes match.','복구 테스트를 통과했습니다. 모든 바이트가 원본과 일치합니다.','Récupération réussie. Tous les octets sont identiques.','Wiederherstellung erfolgreich. Alle Bytes stimmen überein.','Recuperación correcta. Todos los bytes coinciden.'],
 store:['3. Store encrypted file','3. 암호화한 파일만 저장','3. Stocker le fichier chiffré','3. Verschlüsselte Datei speichern','3. Guardar archivo cifrado'],
 failed:['Choose a test file up to 191 KiB. Do not upload a recovery key.','191KiB 이하 테스트 파일을 선택하세요. 복구 키는 올릴 수 없습니다.','Choisissez un fichier de test de 191 Kio maximum. N’envoyez pas de clé de secours.','Testdatei bis 191 KiB wählen. Keine Schlüsseldateien hochladen.','Elige un archivo de prueba de hasta 191 KiB. No subas una clave.'],
 wipe:['Clear local copy','기기에서 열린 내용 지우기','Effacer la copie ouverte','Lokale Ansicht leeren','Borrar copia abierta']
}
const t=(lang,key)=>labels[key][Math.max(0,['en','ko','fr','de','es'].indexOf(lang))]
const el=(kind,content,cls='')=>{
  const node=document.createElement(kind)
  node.textContent=content
  if(cls)node.className=cls
  if(kind==='button')node.type='button'
  return node
}
function message(box,text,ok){
  box.replaceChildren(el('p',text,ok?'success':'warning'))
}
function picker(parent,caption,id){
  const prefix=el('label',caption,'key-label')
  prefix.htmlFor=id
  const field=el('input','','key-field')
  field.type='file'
  field.accept='.jwk,application/jwk+json'
  field.id=id
  parent.append(prefix,field)
  return field
}

export function unlockPanel(box,encrypted,language){
  const word=key=>t(language,key)
  box.replaceChildren()
  const hint=el('p',word('local'),'hint')
  const panel=el('details','')
  panel.append(el('summary',word('unlock')),hint)
  const input=picker(panel,word('key'),'unlockKey')
  const out=el('div','')
  out.id='unlockResult'
  out.setAttribute('role','status')
  panel.append(out)
  box.append(panel)
  let serial=0
  const clear=()=>{
    ++serial
    input.value=''
    input.hidden=false
    input.previousElementSibling.hidden=false
    out.replaceChildren()
  }
  panel.ontoggle=()=>{if(!panel.open)clear()}
  input.onchange=async()=>{
    const recovery=input.files[0],seq=++serial
    input.value=''
    out.replaceChildren()
    if(!recovery)return
    try{
      const file=await unseal(encrypted,recovery)
      if(seq!==serial||!out.isConnected||!panel.open)return
      input.hidden=true
      input.previousElementSibling.hidden=true
      message(out,word('unlocked'),true)
      const save=el('button',word('original'),'secondary wide')
      save.id='unlockSave'
      save.onclick=()=>saveLocal(file)
      const reset=el('button',word('wipe'),'text-button')
      reset.id='unlockClear'
      reset.onclick=()=>{clear();input.focus()}
      out.append(el('code',file.name),save,reset)
    }catch{
      if(seq===serial&&out.isConnected)message(out,word('missing'),false)
    }
  }
}

export async function preparePanel(box,original,language,submit,review){
  const word=key=>t(language,key)
  box.replaceChildren(el('p',word('prepare')))
  try{
    const pack=await seal(original)
    if(!box.isConnected)return
    box.replaceChildren(el('p',word('keep'),'warning'),el('p',word('visibility'),'hint'))
    box.append(el('code',pack.encrypted.name+' · '+pack.encrypted.size.toLocaleString(language)+' B'))
    if(review)box.append(review(pack.encrypted))
    const download=el('button',word('download'),'secondary wide')
    download.id='saveRecovery'
    box.append(download)
    const input=picker(box,word('verify'),'testRecovery')
    input.disabled=true
    download.onclick=()=>{
      saveLocal(pack.recovery)
      input.disabled=false
    }
    const status=el('div','')
    status.id='recoveryResult'
    status.setAttribute('role','status')
    const send=el('button',word('store'),'main wide')
    send.id='storeEncrypted'
    box.append(status,send)
    send.disabled=true
    let id=0,verified=false
    input.onchange=async()=>{
      const recovery=input.files[0],current=++id
      input.value=''
      verified=false
      send.disabled=true
      status.replaceChildren()
      if(!recovery)return
      try{
        await verifyRecovery(original,pack.encrypted,recovery)
        if(current!==id||!box.isConnected)return
        verified=true
        input.hidden=true
        send.disabled=false
        message(status,word('match'),true)
      }catch{if(current===id&&box.isConnected)message(status,word('missing'),false)}
    }
    send.onclick=async()=>{
      if(!verified||!box.isConnected||send.disabled)return
      verified=false
      input.disabled=download.disabled=send.disabled=true
      try{await submit(pack.encrypted)}
      catch{if(box.isConnected)message(status,word('failed'),false)}
    }
  }catch{if(box.isConnected)message(box,word('failed'),false)}
}
