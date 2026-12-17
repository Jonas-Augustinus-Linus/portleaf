// Shared amount input and Amino fields for the two separate dev denominations.
export function micros(v){
  if(!/^(?:0|[1-9][0-9]{0,4})(?:[.,][0-9]{0,6})?$/.test(v))return 0
  const [units,fraction='']=v.split(/[.,]/)
  return 1e6*Number(units)+Number(fraction.padEnd(6,'0'))
}
export function field(index,value){
  const bytes=[]
  const put=n=>{while(n>=128){bytes.push(n%128+128);n=Math.floor(n/128)}bytes.push(n)}
  if(typeof value==='number'){put(index*8);put(value*2)}
  else{
    const raw=typeof value==='string'?new TextEncoder().encode(value):value
    put(index*8+2);put(raw.length);bytes.push(...raw)
  }
  return bytes
}
