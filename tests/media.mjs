import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mediaResponse} from '../deploy/media.mjs'

const body='abcdefghij', digest='4'.repeat(64)
const entries={'/movie.mp4':{size:body.length, digest}}
const url='https://example.org/movie.mp4'
const assets={async fetch(input) {
  assert.equal(input,url)
  return new Response(new ReadableStream({start(controller){
    for(const p of ['abc','de','fghij'])controller.enqueue(new TextEncoder().encode(p))
    controller.close()
  }}))
}}
const get=(range, more={})=>mediaResponse(new Request(url+'?ignored=1',{
  headers:{...more, ...(range?{Range:range}:{})}
}),assets,entries)

test('video ranges handle mobile probes, open ends, suffixes and cross-chunk seeks',async()=>{
  for(const [range,want] of [['0-1','ab'],['9-','j'],['3-7','defgh'],['-4','ghij'],['5-200','fghij'],['0-','abcdefghij'],['-100',body]]){
    const r=await get('bytes='+range)
    assert.equal(r.status,206)
    assert.equal(r.headers.get('content-type'),'video/mp4')
    assert.equal(Number(r.headers.get('content-length')),want.length)
    const start=body.indexOf(want)
    assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+(start+want.length-1)+'/10')
    assert.equal(await r.text(),want)
  }
})
test('a stale If-Range and a multipart request both return a complete file',async()=>{
  for(const r of [await get('bytes=1-2',{'If-Range':'"old"'}),await get('bytes=1-2,4-5'),await get()]){
    assert.equal(r.status,200)
    assert.equal(await r.text(),body)
  }
})
test('HEAD, cache validation, rejected requests and unsatisfiable ranges skip storage',async()=>{
  const noRead={fetch(){throw Error('unnecessary fetch')}}
  const read=(s,init)=>mediaResponse(new Request(s,init),noRead,entries)
  const head=await read(url,{method:'HEAD'})
  assert.equal(head.headers.get('content-length'),'10')
  assert.equal(head.headers.get('accept-ranges'),'bytes')
  assert.equal((await read(url,{headers:{'If-None-Match':head.headers.get('etag')}})).status,304)
  for(const value of ['bytes=10-','bytes=7-6','bytes=-0']){
    const result=await read(url,{headers:{Range:value}})
    assert.equal(result.status,416)
    assert.equal(result.headers.get('content-range'),'bytes */10')
  }
  assert.equal((await read(url,{method:'POST'})).status,405)
  assert.equal((await read(url+'-extra')).status,404)
  assert.equal((await read('https://example.org/')).status,404)
})
test('a short response never supplies a partial video padded with zeros',async()=>{
  const r=await mediaResponse(new Request(url,{headers:{Range:'bytes=4-6'}}),
    {async fetch(){return new Response('x')}},entries)
  assert.equal(r.status,503)
})
