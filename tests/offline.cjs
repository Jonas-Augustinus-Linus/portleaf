// Standalone verifier, completely disconnected. All identifiers are synthetic test data.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright')
const hex=b=>createHash('sha256').update(b).digest('hex')
const original=Buffer.from('Contents · 테스트')
const large=Buffer.alloc(3*1024*1024+7,0x8a)
const data=(name,buffer)=>({name,buffer,mimeType:'application/octet-stream'})
const receipt=(digest=hex(original))=>{
  const realm='gno.land/r/demo/portleaf/v1'
  const row={id:12,status:'paid',recipient:'g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct',ugnot:'1900567',
    created:1797094011,expires:1797094311,file:digest?'2'.repeat(32):'',revision:digest?3:0,sha256:digest,
    payer:'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5',paid:1797094022,height:123,cancelled:0}
  row.reference=hex(['portleaf/request/v1','dev',realm,row.id,row.recipient,row.ugnot,row.created,
    row.expires,row.file,row.revision,row.sha256].join('|'))
  return {invoice:row,network:'dev',realm,height:123,hash:Buffer.alloc(32,0x24).toString('base64'),
    hex:'24'.repeat(32),time:'2026-12-12T16:47:02Z'}
}
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:320,height:720},offline:true})
  page.setDefaultTimeout(6000)
  const issues=[]
  page.on('request',req=>{if(!req.url().startsWith('file:'))issues.push('network request')})
  page.on('pageerror',err=>issues.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')issues.push('console error')})
  await page.goto(pathToFileURL('dashboard/Portleaf-offline.html').href)
  const state=async(id,s='match')=>page.waitForSelector('#'+id+'[data-state="'+s+'"]')
  const load=async rec=>page.setInputFiles('#proof',data('sample.json',Buffer.from(typeof rec==='string'?rec:JSON.stringify(rec,null,2))))
  const doc=async b=>page.setInputFiles('#doc',data('sample.dat',b))
  const ref=receipt().invoice.reference
  await load(receipt())
  await state('validation')
  assert.equal(await page.locator('#amount').innerText(),'1.900567')
  for(const bad of ['a'.repeat(64),'https://example.org/?bill=13&ref='+ref,'https://example.org/?bill=12&bill=12&ref='+ref,'https://example.org/?bill=12&ref='+ref+'&ref='+ref,'data:,hello']){
    await page.fill('#expected',bad)
    await state('compare','mismatch')
  }
  for(const good of [ref,'https://example.org/?bill=12&ref='+ref+'#native']){
    await page.fill('#expected',good)
    await state('compare')
  }
  await doc(original)
  await state('fileState')
  assert.equal(await page.getAttribute('#fileState','data-message'),'fileOk')
  const titles=new Set()
  for(const lang of ['en','ko','de','fr','es']){
    await page.selectOption('#language',lang)
    assert.equal(await page.getAttribute('html','lang'),lang)
    const translations={
      en:['Open an encrypted file','Use the downloaded','Encrypted copy'],
      ko:['암호화한 파일 열기','내려받은','암호화한 사본'],
      de:['Verschlüsselte Datei öffnen','Die .jwe-Datei','Verschlüsselte Kopie'],
      fr:['Ouvrir un fichier chiffré','Utilisez le fichier','Copie chiffrée'],
      es:['Abrir un archivo cifrado','Usa el archivo','Copia cifrada']
    }
    for(const [i,key] of ['recover','recoverInfo','chooseJwe'].entries()){
      const label=await page.innerText('[data-t="'+key+'"]')
      assert.ok(label.startsWith(translations[lang][i]),lang+' '+key)
    }
    titles.add(await page.title())
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  }
  assert.equal(titles.size,5)
  await doc(Buffer.from('wrong'))
  await state('fileState','mismatch')
  await load(receipt(hex(JSON.stringify({format:'portleaf.sha256.v1',bytes:large.length,sha256:hex(large)},null,2))))
  await state('validation')
  await state('compare','mismatch')
  await doc(large)
  await state('fileState')
  assert.equal(await page.getAttribute('#fileState','data-message'),'fpOk')
  const changed=Buffer.from(large)
  changed[changed.length-1]^=1
  await doc(changed)
  await state('fileState','mismatch')
  await load(receipt(''))
  await state('validation')
  assert.equal(await page.isVisible('#doc'),false)
  for(const change of [{ugnot:'1900568'},{recipient:'g1bad'},{paid:1797094311},{status:'open'},{revision:1},{height:222}]){
    const r=receipt()
    Object.assign(r.invoice,change)
    await load(r)
    await state('validation','mismatch')
    assert.equal(await page.isVisible('#details'),false)
  }
  for(const item of [{...receipt(),network:'onyx-1'},{...receipt(),hex:'00'.repeat(32)},'{}','\ufeff'+JSON.stringify(receipt(),null,2),'x'.repeat(65537),JSON.stringify(receipt(),null,2).replace('"id":','"id": 7, "id":')]){
    await load(item)
    await state('validation','mismatch')
  }
  await page.click('#reset')
  assert.equal(await page.inputValue('#proof'),'')
  assert.equal(await page.inputValue('#expected'),'')
  assert.equal(await page.locator('#validation').textContent(),'')
  assert.deepEqual(issues,[])
  console.log('PASS offline · disconnected, five languages at 320px, independent reference, direct and fingerprint attachments, malformed and altered receipts')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
