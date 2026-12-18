// The saved list stays local. Searching it never requests an account or
// changes identity. Only explicit Watch actions can select an address.
import {$,ui,t,esc,on,icon,networkName,featureCSS} from './widgets.js'
import {address} from './chain-data.js'

const copy={
  en:{
    remember:'Save in this browser',label:'Local label (optional)',saved:'Saved addresses',current:'Current',cancel:'Cancel',
    privacy:'The list and labels stay in this browser, visible to anyone using this profile. Your selected address reopens on your next visit.',
    resume:'The address is on your list. Your selection may not be restored on your next visit.',
    adena:'Watching an address ends your Adena connection in Portleaf.',
    view:'Watch',stop:'Stop watching',edit:'Edit label',remove:'Remove',
    updated:'Label saved.',removed:'Address removed from the list.',
    full:'Your list is full. Remove an address to add another.',
    unavailable:'Saved addresses are unavailable. You can still watch a public address.',
    failed:'Could not save the address. Uncheck the box to watch without saving.',
    unsaved:'Could not save this change in your browser.',
    notRemoved:'The address may still be stored in this browser.'
  },
  ko:{
    remember:'이 브라우저에 주소 저장',label:'주소 별명 (선택)',saved:'저장한 주소',current:'현재 주소',cancel:'취소',
    privacy:'목록과 별명은 이 브라우저에만 저장되며 같은 프로필을 쓰는 사람이 볼 수 있습니다. 다음 방문 시 선택한 주소가 다시 열립니다.',
    resume:'주소를 목록에 저장했습니다. 다음 방문 시 현재 선택이 유지되지 않을 수 있습니다.',
    adena:'주소를 조회하면 Portleaf에서 Adena 연결이 해제됩니다.',
    view:'조회',stop:'조회 종료',edit:'별명 수정',remove:'목록에서 삭제',
    updated:'별명을 저장했습니다.',removed:'목록에서 주소를 삭제했습니다.',
    full:'주소를 더 저장하려면 목록에서 기존 주소를 삭제하세요.',
    unavailable:'저장한 주소를 불러올 수 없습니다. 공개 주소를 직접 입력해 조회할 수 있습니다.',
    failed:'주소를 저장할 수 없습니다. 저장하지 않고 조회하려면 체크를 해제하세요.',
    unsaved:'이 브라우저에 변경 사항을 저장하지 못했습니다.',
    notRemoved:'이 브라우저에 주소가 남아 있을 수 있습니다.'
  },
  fr:{
    remember:'Mémoriser dans ce navigateur',label:'Libellé local (facultatif)',saved:'Adresses mémorisées',current:'Adresse actuelle',cancel:'Annuler',
    privacy:'La liste et les libellés restent dans ce navigateur, visibles par toute personne utilisant ce profil. L’adresse choisie se rouvrira à votre prochaine visite.',
    resume:'L’adresse figure dans votre liste. Elle risque de ne pas se rouvrir à votre prochaine visite.',
    adena:'Le suivi d’une adresse déconnecte Adena de Portleaf.',
    view:'Suivre',stop:'Arrêter le suivi',edit:'Modifier le libellé',remove:'Retirer',
    updated:'Libellé enregistré.',removed:'Adresse retirée de la liste.',
    full:'Liste complète. Retirez une adresse pour en ajouter une autre.',
    unavailable:'Adresses mémorisées indisponibles. Vous pouvez toujours consulter une adresse publique.',
    failed:'Impossible de mémoriser cette adresse. Décochez la case pour la consulter sans l’enregistrer.',
    unsaved:'Impossible d’enregistrer la modification dans ce navigateur.',
    notRemoved:'L’adresse est peut-être encore enregistrée dans ce navigateur.'
  },
  de:{
    remember:'Adresse in diesem Browser speichern',label:'Lokaler Name (optional)',saved:'Gespeicherte Adressen',current:'Aktuelle Adresse',cancel:'Abbrechen',
    privacy:'Die Liste und die Namen bleiben in diesem Browser. Alle, die dieses Profil nutzen, können sie sehen. Beim nächsten Besuch öffnet sich die ausgewählte Adresse erneut.',
    resume:'Die Adresse ist in deiner Liste. Beim nächsten Besuch wird die Auswahl möglicherweise nicht wiederhergestellt.',
    adena:'Beim Ansehen einer Adresse wird die Verbindung zu Adena in Portleaf getrennt.',
    view:'Ansehen',stop:'Ansicht beenden',edit:'Name ändern',remove:'Entfernen',
    updated:'Name gespeichert.',removed:'Adresse aus der Liste entfernt.',
    full:'Die Liste ist voll. Zuerst eine Adresse entfernen.',
    unavailable:'Gespeicherte Adressen sind nicht verfügbar. Öffentliche Adressen lassen sich weiterhin ansehen.',
    failed:'Speichern fehlgeschlagen. Entferne das Häkchen, um die Adresse ohne Speichern anzusehen.',
    unsaved:'Die Änderung konnte in diesem Browser nicht gespeichert werden.',
    notRemoved:'Die Adresse ist möglicherweise noch in diesem Browser gespeichert.'
  },
  es:{
    remember:'Guardar en este navegador',label:'Etiqueta local (opcional)',saved:'Direcciones guardadas',current:'Dirección actual',cancel:'Cancelar',
    privacy:'La lista y las etiquetas se quedan en este navegador. Quien use este perfil podrá verlas. La dirección elegida se abrirá en tu próxima visita.',
    resume:'La dirección está en tu lista. Es posible que no se abra en tu próxima visita.',
    adena:'Al consultar la dirección, Adena se desconectará de Portleaf.',
    view:'Consultar',stop:'Dejar de seguir',edit:'Editar etiqueta',remove:'Quitar',
    updated:'Etiqueta guardada.',removed:'Dirección eliminada de la lista.',
    full:'La lista está llena. Quita una dirección para guardar otra.',
    unavailable:'No se puede acceder a la lista. Puedes consultar una dirección pública sin guardarla.',
    failed:'No se pudo guardar la dirección. Desmarca la casilla para consultarla sin guardarla.',
    unsaved:'No se pudo guardar el cambio en este navegador.',
    notRemoved:'Es posible que la dirección siga guardada en este navegador.'
  }
}
const limit=12
const clean=value=>value.normalize('NFC').slice(0,32).replace(/[\s\p{Cc}]+/gu,' ').replace(/[\p{Bidi_Control}\p{Cs}]/gu,'').trim()

// Reject unreadable records without overwriting them with an empty list.
function read(key){
  const raw=localStorage.getItem(key)
  if(raw===null)return []
  if(raw.length>8192)throw Error()
  const list=JSON.parse(raw),seen=new Set()
  if(!Array.isArray(list)||list.length>limit)throw Error()
  return list.map(item=>{
    if(!address(item?.address)||seen.has(item.address)||typeof item.label!=='string'||item.label.length>32)throw Error()
    seen.add(item.address)
    return {address:item.address,label:clean(item.label)}
  })
}

// Fold only labels. Recompose Hangul after removing Latin accents so that
// substrings never match half a syllable, even during keyboard composition.
function searchName(s,expand=false){
  if(expand)s=s.replace(/[äöü]/g,c=>({ä:'ae',ö:'oe',ü:'ue'})[c])
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC')
    .replace(/ß/g,'ss').replace(/œ/g,'oe').replace(/\p{Default_Ignorable_Code_Point}/gu,'')
    .replace(/[\s\p{P}\p{Cc}]+/gu,' ').trim()
}

// Read a fresh snapshot of explicit saves, never the current account or
// restore pointer. A short "g1" query remains the Watch tool shortcut.
export function findWatches(term,key){
  if(key!==ui.key||(key!=='main'&&key!=='onyx')||typeof term!=='string'||term.length>160)return []
  const raw=term.trim(),text=raw.normalize('NFC').toLowerCase(),name=searchName(text)
  if(!name||text==='g1'||(/^g1/i.test(raw)&&raw.length>=40&&!address(raw)))return []
  const fragment=text.length>=3&&/^[a-z0-9]+$/.test(text)
  const expanded=searchName(text,true),words=name.split(' '),variants=expanded.split(' '),matches=[]
  let list
  try{list=read('leaf.watch.v1.'+key)}catch{return []}
  for(const row of list){
    const label=row.label.toLowerCase(),target=searchName(label)
    const alternate=searchName(label,true),joined=target.replace(/ /g,'')
    const literal=fragment&&row.address.includes(text)
    if(!literal&&!words.every((w,i)=>target.includes(w)||alternate.includes(variants[i])||
      (/[가-힣]/.test(w)&&joined.includes(w))))continue
    const exact=target===name||alternate===expanded
    const rank=literal&&row.address.startsWith(text)?0:label===text?1:exact?2:3
    matches.push({row,rank})
  }
  return matches.sort((a,b)=>a.rank-b.rank).map(m=>m.row)
}

function write(key,list){
  if(list.length)localStorage.setItem(key,JSON.stringify(list))
  else localStorage.removeItem(key)
}

export function mount(current,select){
  featureCSS('wallet-watch')
  const d=copy[ui.lang]||copy.en,key='leaf.watch.v1.'+ui.key,active='leaf.address.'+ui.key
  const root=$('watchSaved'),options=$('watchOptions'),input=$('address')
  const field=id=>'<label class="input-label">'+d.label+
    '<input class="entry" id="'+id+'" maxlength="32" dir="auto" autocomplete="off" spellcheck="false"></label>'
  const problem=value=>'<p class="warning">'+value+'</p>'
  let list=[]
  function stop(remove){
    const who=ui.address
    let failed=false
    if(remove){
      try{
        const rows=read(key),next=rows.filter(item=>item.address!==who)
        if(next.length!==rows.length)write(key,next)
      }catch{failed=true}
    }
    select('')
    // The legacy active address is stored separately. setAddress supports
    // in-memory use, so verify persistence independently before reporting it.
    try{failed||=sessionStorage.getItem(active)===who||localStorage.getItem(active)===who}catch{failed=true}
    if(failed)$('error').textContent=d.notRemoved
  }
  const forget=()=>stop(true)
  function watch(who){
    select(who,false,true)
    try{
      if(localStorage.getItem(active)!==who||sessionStorage.getItem(active))$('error').textContent=d.resume
    }catch{$('error').textContent=d.resume}
  }

  if(ui.connected)root.innerHTML=problem(d.adena)
  try{list=read(key)}catch{
    options.setAttribute('role','alert')
    options.innerHTML=problem(d.unavailable)
    return {forget}
  }
  root.insertAdjacentHTML('beforeend','<details id="watchBook"><summary>'+icon('bookmark')+d.saved+
    ' <span id="watchCount"></span>'+icon('down')+'</summary><small>'+networkName()+' · '+t('readOnly')+'</small>'+
    '<ul class="watch-list" id="watchList"></ul></details><div id="watchStatus" role="status" aria-atomic="true"></div>')
  options.innerHTML='<div id="watchFields" hidden>'+field('watchLabel')+'<p class="hint">'+d.privacy+'</p></div>'
  const check=$('remember'),label=$('watchLabel'),rows=$('watchList'),status=$('watchStatus')
  check.nextElementSibling.textContent=d.remember
  check.setAttribute('aria-controls','watchFields')
  check.disabled=false
  let previous='',edited=false
  label.oninput=()=>{edited=true}
  function prefill(){
    edited=false
    previous=input.value.trim()
    label.value=list.find(item=>item.address===previous)?.label||''
  }
  check.onchange=()=>{
    $('watchFields').hidden=!check.checked
    if(!input.hasAttribute('aria-invalid'))$('identityMsg').replaceChildren()
    prefill()
  }
  input.addEventListener('input',()=>{
    if(!check.checked||input.value.trim()===previous)return
    if(address(previous)||!label.value)prefill()
    else previous=input.value.trim()
  })
  label.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('watch').click()}}
  function save(who){
    if(!current())return
    try{
      const latest=read(key),item=latest.find(v=>v.address===who)
      // An untouched prefill can be older than a label edited in another tab.
      if(!item){
        if(latest.length>=limit){$('identityMsg').innerHTML=problem(d.full);return}
        latest.unshift({address:who,label:clean(label.value)})
        write(key,latest)
      }else if(edited){
        item.label=clean(label.value)
        write(key,latest)
      }
    }catch{$('identityMsg').innerHTML=problem(d.failed);return}
    watch(who)
  }
  function render(){
    if(ui.address){
      const name=list.find(item=>item.address===ui.address)?.label
      const mode=$('watchMode')
      mode.innerHTML=(name?'<bdi dir="auto">'+esc(name)+'</bdi> · ':'')+t(ui.connected?'usingAdena':'readOnly')
    }
    $('watchBook').hidden=!list.length
    $('watchCount').textContent=list.length+' / '+limit
    rows.innerHTML=list.map(({address:who,label:name},i)=>{
      const selected=who===ui.address
      const action=(type,text,cls='text-button')=>{
        const id='watch-'+type+i
        return '<button class="'+cls+'" id="'+id+'" data-'+type+'="'+who+'" aria-labelledby="'+id+' watchRow'+i+'">'+text+'</button>'
      }
      return '<li'+(selected?' aria-current="true"':'')+'><div id="watchRow'+i+'">'+
        (name?'<bdi dir="auto">'+esc(name)+'</bdi> ':'')+(selected?'<small>'+d.current+'</small>':'')+
        '<code dir="ltr">'+who+'</code></div><div class="watch-actions">'+
        (selected&&!ui.connected?action('stop',d.stop,'secondary'):action('switch',d.view,'secondary'))+
        action('edit',d.edit)+action('remove',d.remove)+'</div></li>'
    }).join('')
  }
  render()
  function edit(row,item,i){
    const actions=row.lastElementChild
    actions.innerHTML=field('watchEdit')+'<button class="secondary" id="watchConfirm">'+t('confirm')+
      '</button><button class="text-button" id="watchCancel">'+d.cancel+'</button>'
    const editor=$('watchEdit')
    editor.value=item.label
    editor.setAttribute('aria-describedby','watchRow'+i)
    editor.focus()
    editor.select()
    editor.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('watchConfirm').click()}}
    const close=()=>{render();rows.children[i]?.querySelector('[data-edit]').focus()}
    on('watchCancel',close)
    on('watchConfirm',()=>{
      if(!current())return
      try{
        const latest=read(key),match=latest.find(v=>v.address===item.address)
        if(!match)throw Error()
        const next=clean(editor.value)
        if(next!==item.label){
          match.label=next
          write(key,latest)
        }
        item.label=match.label
        if(input.value.trim()===item.address)prefill()
      }catch{status.innerHTML=problem(d.unsaved);return}
      close()
      status.textContent=d.updated
    })
  }
  rows.onclick=e=>{
    const button=e.target.closest('button[data-switch],button[data-edit],button[data-remove],button[data-stop]')
    if(!button||!current())return
    const row=button.closest('li'),i=Array.from(rows.children).indexOf(row)
    const item=list[i],who=item.address
    status.replaceChildren()
    if(button.dataset.stop)return stop(false)
    if(button.dataset.edit){
      render()
      return edit(rows.children[i],item,i)
    }
    if(button.dataset.remove&&who===ui.address&&!ui.connected)return forget()
    let latest
    try{latest=read(key)}catch{status.innerHTML=problem(d.unavailable);return}
    if(button.dataset.switch&&latest.some(v=>v.address===who))return watch(who)
    if(button.dataset.remove){
      try{
        if(who!==ui.address&&localStorage.getItem(active)===who)localStorage.removeItem(active)
        latest=latest.filter(v=>v.address!==who)
        write(key,latest)
      }catch{status.innerHTML=problem(d.notRemoved);return}
    }
    // A missing switch target may already have been removed in another tab.
    status.textContent=d.removed
    if(!input.hasAttribute('aria-invalid'))$('identityMsg').replaceChildren()
    list=latest
    render()
    if(input.value.trim()===who)prefill()
    const next=rows.children[Math.min(i,list.length-1)]?.querySelector('button')||input
    next.focus()
  }
  return {forget,save}
}
