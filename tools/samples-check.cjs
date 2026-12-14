// Validate the checked-in originals without installing the drawing library.
// FFMPEG=/path/to/ffmpeg node tools/samples-check.cjs
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const binary = process.env.FFMPEG || 'ffmpeg'
for (const [name,limit] of [['Horizon.webp',24000],['Studio.webp',16000],['Orbit.mp4',78000]]) {
  const path=join(__dirname,'../examples',name)
  const data=readFileSync(path)
  assert.ok(data.length<=limit, name+' too large: '+data.length)
  const out=execFileSync(binary,['-hide_banner','-loglevel','error','-i',path,'-vf','scale=64:40','-f','rawvideo','-pix_fmt','rgb24','-'])
  const stride=64*40*3
  if(name.endsWith('.mp4')){
    assert.ok(data.includes('avc1') && data.includes('moov') && data.indexOf('moov')<data.indexOf('mdat'))
    assert.ok(!data.includes('soun'))
    const frames=out.length/stride
    assert.ok(frames>=48)
    const diff=(a,b)=>out.subarray(a*stride,(a+1)*stride).reduce((n,v,i)=>n+Math.abs(v-out[b*stride+i]),0)/stride
    assert.ok(diff(0,Math.floor(frames/2))>4, 'missing motion')
    assert.ok(diff(0,frames-1)<2*diff(0,1)+1, 'loop seam')
  } else {
    assert.ok(data.includes('WEBP'))
    assert.equal(out.length,stride)
  }
  console.log(name, data.length+' bytes', out.length/stride+' frame(s)')
}
