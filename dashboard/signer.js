// Only the private gateway serves this module. Do not auto-connect on page load.
export async function establish(ext,chain){
  if(typeof ext?.AddEstablish!=='function')throw Error('getAdena')
  return ext.AddEstablish('Portleaf',[chain])
}
export async function sign(ext,request){
  if(typeof ext?.DoContract!=='function')throw Error('getAdena')
  return ext.DoContract(request)
}
