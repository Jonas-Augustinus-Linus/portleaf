// The build embeds the matching Drive translations and the same ZIP reader used by the site.
import {readBackup} from '../web/backup.js'
import {isSealed,saveLocal} from '../web/lock.js'
import {unlockPanel} from '../web/lock-ui.js'

const languages=['en','ko','de','fr','es']
const labels={
  mode:['Offline · Drive','오프라인 · 드라이브','Offline · Drive','Hors ligne · Drive','Sin conexión · Drive'],
  clear:['Clear','초기화','Zurücksetzen','Effacer','Borrar'],
  reference:['Separate ZIP hash (optional)','따로 보관한 ZIP 해시 (선택)','Separater ZIP-Hash (optional)','Empreinte du ZIP obtenue séparément (facultatif)','Huella del ZIP guardada por separado (opcional)'],
  same:['ZIP hash matches.','ZIP 해시가 일치합니다.','Der ZIP-Hash stimmt überein.','L’empreinte du ZIP correspond.','La huella del ZIP coincide.'],
  different:['ZIP hash differs or is incomplete.','ZIP 해시가 다르거나 불완전합니다.','Der ZIP-Hash weicht ab oder ist unvollständig.','L’empreinte du ZIP diffère ou est incomplète.','La huella del ZIP es diferente o incompleta.'],
  limits:[
    'Files stay on this device. An internal check cannot identify the sender. Compare the ZIP hash with a trusted copy. This tool cannot restore wallets, payments or lost keys.',
    '파일은 기기에 남습니다. ZIP 내부 검사만으로 보낸 사람을 확인할 수 없습니다. 신뢰하는 별도 경로로 받은 ZIP 해시도 대조하세요. 지갑, 결제 내역과 분실한 키는 복원할 수 없습니다.',
    'Dateien bleiben auf diesem Gerät. Die interne Prüfung bestätigt keine Identität. Vergleichen Sie den ZIP-Hash mit einer vertrauenswürdigen Kopie. Wallets, Zahlungen oder verlorene Schlüssel lassen sich hier nicht wiederherstellen.',
    'Les fichiers restent sur cet appareil. Le contrôle interne ne vérifie pas l’identité de l’expéditeur. Comparez l’empreinte à une source fiable. Cet outil ne restaure ni les portefeuilles, ni les paiements, ni les clés perdues.',
    'Los archivos se quedan en el dispositivo. La verificación interna no identifica al remitente. Compara la huella del ZIP con una copia de confianza. Esta herramienta no recupera carteras, pagos ni claves perdidas.'
  ]
}
const catalogs=DRIVE_CATALOGS
const $=id=>document.getElementById(id)
let lang='en',copy=null,generation=0
const t=key=>catalogs[lang][key]??labels[key][languages.indexOf(lang)]

function announce(id,key,state=''){
  const box=$(id)
  box.dataset.key=key
  box.dataset.state=state
  box.textContent=key?t(key):''
}
function hideVersion(){
  $('decryptBox').replaceChildren()
  $('versions').hidden=true
  $('extract').onclick=null
  for(const key of ['name','type','hash'])$(key).textContent=''
}
function choose(){
  hideVersion()
  announce('compared','')
  if(!copy)return
  const expected=$('reference').value.trim().toLowerCase()
  if(expected){
    if(expected!==copy.sha256)return announce('compared','different','mismatch')
    announce('compared','same','match')
  }
  const rev=Number($('revision').value)
  const item=copy.plan.versions.find(v=>v.revision===rev)
  if(!item)return
  const file=copy.version(rev)
  const locked=isSealed(item.name)
  $('name').textContent=locked?t('encrypted'):item.name
  $('type').textContent=item.mime+' · '+file.size.toLocaleString(lang)+' B'
  $('hash').textContent=item.digest
  $('extract').onclick=()=>saveLocal(new File([file],locked?item.name:item.path,{type:'application/octet-stream'}))
  if(locked)unlockPanel($('decryptBox'),file,lang)
  $('versions').hidden=false
}
function localize(code){
  lang=languages.includes(code)?code:'en'
  document.documentElement.lang=lang
  document.title='Portleaf · '+t('backupOpen')
  $('language').value=lang
  $('language').setAttribute('aria-label',t('lang'))
  $('source').setAttribute('aria-label',t('backupChoose'))
  for(const el of document.querySelectorAll('[data-label]'))el.textContent=t(el.dataset.label)
  if($('checked').dataset.key)$('checked').textContent=t($('checked').dataset.key)
  choose()
}
function clear(){
  generation++
  copy=null
  hideVersion()
  $('source').value=''
  $('reference').value=''
  $('contents').hidden=true
  $('revision').replaceChildren()
  for(const box of document.querySelectorAll('details'))box.open=false
  for(const id of ['fileName','fileId','owner','zipHash'])$(id).textContent=''
  for(const id of ['checked','compared'])announce(id,'')
}
$('browse').onclick=()=>$('source').click()
$('source').onchange=async e=>{
  const file=e.target.files[0]
  clear()
  if(!file)return
  const stamp=generation
  $('fileName').textContent=file.name
  announce('checked','loading')
  try{
    const loaded=await readBackup(file)
    if(generation!==stamp)return
    copy=loaded
    $('fileId').textContent=copy.plan.id
    $('owner').textContent=copy.plan.owner
    $('zipHash').textContent=copy.sha256
    for(const v of [...copy.plan.versions].reverse()){
      const option=document.createElement('option')
      option.value=v.revision
      const utc=new Date(v.created*1000).toISOString().slice(0,16).replace('T',' ')
      option.textContent='v'+v.revision+' · '+utc+' UTC'
      $('revision').append(option)
    }
    announce('checked','backupChecked','match')
    $('contents').hidden=false
    choose()
  }catch{
    if(generation===stamp){
      clear()
      announce('checked','backupInvalid','mismatch')
    }
  }
}
$('clear').onclick=()=>{clear();$('browse').focus()}
$('revision').onchange=choose
$('reference').oninput=choose
$('language').onchange=e=>localize(e.target.value)
localize('en')
