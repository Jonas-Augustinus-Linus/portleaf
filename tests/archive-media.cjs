// Self-contained test files on disposable localhost ledgers. No outside wallet or bot.
const {chromium}=require('playwright')
const {readFileSync}=require('node:fs')
const assert=require('node:assert/strict')
const archive=require('./archive.cjs')
const root='http://127.0.0.1:8188'
;(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
  try{
    const cases=[
      ['en','Studio.webp','image/webp','attachment.webp'],
      ['fr','Orbit.mp4','video/mp4','attachment.mp4'],
      ['de','boundary.bin','application/octet-stream','attachment.bin']
    ]
    for(const [lang,name,mimeType,filename] of cases){
      const buffer=name==='boundary.bin'?Buffer.alloc(262144,13):readFileSync('examples/'+name)
      const page=await browser.newPage({viewport:{width:320,height:760}})
      const issues=[]
      page.on('pageerror',e=>issues.push(e.message))
      page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(root+'/'))issues.push('external')})
      page.setDefaultTimeout(35000)
      const click=s=>page.locator(s).first().click()
      await page.goto(root+'/?lang='+lang+'&lite=1#native')
      await click('#nStart')
      await click('#nUpload')
      const title='sample-original-'+name
      await page.setInputFiles('#docFile',{name:title,mimeType,buffer})
      await click('#docSubmit')
      await page.waitForSelector('#nFile0',{timeout:180000})
      await page.fill('#nAmount','0.103')
      await click('#nReview')
      await click('#nMake')
      await click('#nSwitch')
      await click('#nPay')
      await click('#nConfirm')
      await page.waitForSelector('#proofSave')
      const [file]=await Promise.all([page.waitForEvent('download'),click('#proofSave')])
      const pack=await archive(page,readFileSync(await file.path()),filename,buffer)
      assert.ok(!pack.includes(title))
      assert.deepEqual(issues,[])
      await page.close()
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

