import {historyLimit,planBackup,makeBackup,readBackup} from './backup.js'
import {isSealed,saveLocal} from './lock.js'

export function backupPanel(box,meta,{valid,t,size,button,icon,esc,request,read,review,lang,unlockPanel}){
  const find=id=>box.querySelector('#'+id)
  const label=v=>'<span class="backup-name">'+(isSealed(v.name)?icon('locked',16):'')+esc(v.name)+'</span>'
  const fingerprint=sha=>'<div class="receipt">ZIP · SHA-256<code>'+sha+'</code></div>'
  const error=key=>'<p class="warning" role="alert">'+t(key)+'</p>'
  const loading=()=>'<p role="status">'+t('loading')+'</p>'
  let job=0
  const current=n=>n===job&&valid()

  if(meta){
    const first=Math.max(1,meta.revision-historyLimit+1)
    box.innerHTML='<p class="hint">'+t('backupHelp')+'</p>'+
      (meta.revision===1?'':'<label class="backup-range"><input id="zipRange" type="checkbox"><span>'+
        t('backupEarlier')+' <bdi>v'+first+' – v'+meta.revision+'</bdi></span></label>')+
      '<div id="zipList"></div>'
    const list=find('zipList')
    async function showPlan(){
      const n=++job
      const start=find('zipRange')?.checked?first:meta.revision
      list.innerHTML=loading()
      try{
        const plan=await planBackup(meta,start,(id,rev)=>{
          if(!current(n))throw Error()
          return request('manifest/'+id+'/'+rev)
        })
        if(!current(n))return
        const sum=plan.versions.reduce((a,v)=>a+v.size,0)
        list.innerHTML='<ul class="backup-rows">'+plan.versions.map(v=>'<li><b>v'+v.revision+'</b>'+label(v)+'<span>'+size(v.size)+'</span></li>').join('')+'</ul>'+
          '<p class="warning">'+t('backupWarning')+'</p><div id="zipStatus" role="status"></div>'+
          button('zipMake',t('backupMake')+' · '+size(sum),'main wide','download')
        find('zipMake').onclick=async()=>{
          const status=find('zipStatus'),build=find('zipMake')
          build.disabled=true
          if(find('zipRange'))find('zipRange').disabled=true
          try{
            let count=0
            const {file,sha256}=await makeBackup(plan,async item=>{
              if(!current(n))throw Error()
              status.textContent=t('loading')+' '+(++count)+' / '+plan.versions.length
              return (await read(item)).blob
            })
            if(!current(n))return
            status.innerHTML=fingerprint(sha256)
            build.id='zipSave'
            build.innerHTML=icon('download')+t('backupSave')+' · '+size(file.size)
            build.onclick=()=>saveLocal(file)
            build.disabled=false
            build.focus()
          }catch{
            if(current(n)){
              status.innerHTML=error('backupFailed')
              build.disabled=false
            }
          }finally{if(current(n)&&find('zipRange'))find('zipRange').disabled=false}
        }
      }catch{if(current(n))list.innerHTML=error('backupFailed')}
    }
    if(find('zipRange'))find('zipRange').onchange=showPlan
    showPlan()
    return
  }

  box.innerHTML='<p class="hint">'+t('restoreHelp')+'</p>'+
    '<input type="file" accept=".zip,application/zip" id="zipPicker" hidden aria-label="'+t('backupChoose')+'">'+
    button('zipBrowse',t('backupChoose'),'soft wide','files')+'<small id="zipName"></small>'+
    '<div id="zipStatus" role="status"></div><div id="zipCheck"></div>'
  const status=find('zipStatus'),result=find('zipCheck')
  find('zipBrowse').onclick=()=>find('zipPicker').click()
  find('zipPicker').onchange=async e=>{
    const n=++job
    const file=e.target.files[0]
    find('zipName').textContent=file?.name||''
    e.target.value=''
    status.textContent=''
    result.replaceChildren()
    if(!file)return
    status.textContent=t('loading')
    try{
      const copy=await readBackup(file)
      if(!current(n))return
      const {versions,owner,id}=copy.plan
      status.innerHTML='<p class="success">'+icon('check')+t('backupChecked')+'</p>'
      result.innerHTML='<div class="version"><label for="zipVersion">'+t('versions')+'</label><select id="zipVersion">'+
        [...versions].reverse().map(v=>'<option value="'+v.revision+'">v'+v.revision+' · '+size(v.size)+'</option>').join('')+
        '</select></div><div id="zipSelection"></div>'
      function show(){
        const rev=Number(find('zipVersion').value),item=versions.find(v=>v.revision===rev)
        const sealed=isSealed(item.name)
        find('zipSelection').innerHTML='<div class="backup-file">'+label(item)+'<small>'+esc(item.mime)+'</small></div>'+
          (sealed?'<p class="hint">'+t('backupKey')+'</p><div id="decryptBox"></div>':'')+
          '<details><summary>'+t('details')+'</summary>'+
          '<div class="receipt">'+t('owner')+'<code>'+esc(owner)+'</code></div>'+
          '<div class="receipt">ID<code>'+id+'</code></div>'+
          '<div class="receipt">v'+rev+' · SHA-256<code>'+item.digest+'</code></div>'+fingerprint(copy.sha256)+'</details>'+
          '<p class="hint">'+t('restoreCopy')+'</p>'+
          '<div class="group">'+button('zipExtract',t(sealed?'driveCipherDownload':'download'),'secondary','download')+button('zipReview',t('restoreReview'),'main','upload')+'</div>'
        // Local decryption is separate from extraction and upload. Neither
        // action below receives the original file or its key.
        if(sealed){
          if(unlockPanel)unlockPanel(find('decryptBox'),copy.version(rev),lang)
          else find('decryptBox').textContent=t('lockMissing')
        }
        find('zipExtract').onclick=()=>{
          const part=copy.version(rev)
          saveLocal(new File([part],sealed?part.name:item.path,{type:'application/octet-stream'}))
        }
        find('zipReview').onclick=()=>{if(current(n))review(copy.version(rev),rev)}
      }
      find('zipVersion').onchange=show
      show()
    }catch{
      if(current(n)){
        status.textContent=''
        result.innerHTML=error('backupInvalid')
      }
    }
  }
}
