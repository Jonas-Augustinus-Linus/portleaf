// Decode browser downloads using an independent ZIP implementation, without extracting paths.
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const digest=value=>createHash('sha256').update(value).digest('hex')
const inspect=String.raw`
from io import BytesIO
from zipfile import ZipFile,ZIP_STORED
import sys,json,hashlib
with ZipFile(BytesIO(sys.stdin.buffer.read())) as z:
 assert len(z.namelist())==len(set(z.namelist())) and len(z.namelist()) in [3,4]
 assert all(i.file_size<=262144 and i.compress_type==ZIP_STORED for i in z.infolist())
 assert z.testzip() is None
 assert 'Portleaf-offline.html' in z.read('README.txt').decode()
 print(json.dumps({k:hashlib.sha256(z.read(k)).hexdigest() for k in z.namelist()}))
`
module.exports=async function checkArchive(page,proof,filename=null,body=null,negative=false){
  const paths=[]
  const track=r=>paths.push([r.method(),new URL(r.url()).pathname])
  page.on('request',track)
  if(negative){
    for(const pattern of ['**/native/content/**','**/Portleaf-offline.html']){
      await page.route(pattern,r=>r.fulfill({status:200,body:'changed'}),{times:1})
      await page.click('#proofArchive')
      await page.waitForSelector('#nZipAgain')
      assert.equal(await page.locator('#nZipSave').count(),0)
      await page.click('#dismiss')
    }
  }
  await page.click('#proofArchive')
  await page.waitForSelector('#nZipSave')
  assert.ok(await page.locator('#sheet').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  const fields=await page.locator('.zip-list li').allTextContents()
  const [d]=await Promise.all([page.waitForEvent('download'),page.click('#nZipSave')])
  assert.match(d.suggestedFilename(),/^Portleaf-dev-[0-9]+-[a-f0-9]{8}\.zip$/)
  const zip=fs.readFileSync(await d.path())
  const entries=JSON.parse(execFileSync('python3',['-I','-c',inspect],{input:zip,encoding:'utf8'}))
  const names=['Portleaf-offline.html','README.txt','receipt.json']
  if(filename)names.push(filename)
  assert.deepEqual(Object.keys(entries).sort(),names.sort())
  assert.deepEqual(fields.sort(),names)
  assert.equal(entries['Portleaf-offline.html'],digest(fs.readFileSync('dashboard/Portleaf-offline.html')))
  if(proof)assert.equal(entries['receipt.json'],digest(proof))
  if(filename)assert.equal(entries[filename],digest(body))
  assert.ok(zip.length<410000&&zip.length>30000)
  await page.click('#dismiss')
  page.off('request',track)
  assert.ok(paths.every(([m,p])=>m==='GET'&&(['/archive.js','/zip.js','/Portleaf-offline.html'].includes(p)||/^\/native\/(content|manifest)\//.test(p))),JSON.stringify(paths))
  console.log('PASS offline ZIP',filename||'no attachment',zip.length)
  return zip
}
