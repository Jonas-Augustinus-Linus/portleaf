// Draw the three original seed assets entirely from geometry.
// Developer tools only: Node 22+, @napi-rs/canvas 0.1.80 and FFmpeg with libx264.
// npm install --prefix /tmp/port-art --no-save @napi-rs/canvas@0.1.80
// NODE_PATH=/tmp/port-art/node_modules FFMPEG=ffmpeg node tools/samples.cjs
const {createCanvas}=require('@napi-rs/canvas')
const {mkdirSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')

const root=join(__dirname,'../examples')
mkdirSync(root,{recursive:true})
const {PI,sin,cos,abs,max,min,sqrt}=Math, tau=2*PI
const clip=x=>max(0,min(1,x))
let seed=117
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
const width=960, height=600
const canvas=createCanvas(width,height)
const ctx=canvas.getContext('2d')
function gradient(y0,y1,...colors){
  const g=ctx.createLinearGradient(0,y0,0,y1)
  colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c))
  return g
}
function poly(color,...points){
  ctx.fillStyle=color
  ctx.beginPath()
  for(const [x,y] of points)ctx.lineTo(x,y)
  ctx.closePath()
  ctx.fill()
}
function rect(color,x=0,y=0,w=width,h=height){
  ctx.fillStyle=color
  ctx.fillRect(x,y,w,h)
}
function circle(color,x,y,r){
  ctx.fillStyle=color
  ctx.beginPath()
  ctx.arc(x,y,r,0,tau)
  ctx.fill()
}
function print(name,limit){
  let quality=94,buf,output=canvas
  if(name==="Studio"){output=createCanvas(640,400);output.getContext("2d").drawImage(canvas,0,0,640,400)}
  do { buf=output.toBuffer('image/webp',quality);quality-=3 }while(buf.length>limit && quality>=40)
  if (buf.length>limit)throw Error(name+' exceeds budget')
  writeFileSync(join(root,name+'.webp'),buf)
  console.log(name,buf.length+' bytes, q'+(quality+3))
}
// Midpoint displacement creates a different spiky silhouette on each ridge.
function ridge(color,points,roughness=0.12){
  const edge=[]
  const step=([x,y],[u,v])=>{
    if(u-x<5){edge.push([x,y]);return}
    const m=[(x+u)/2,(y+v)/2+roughness*(u-x)*(random()-0.5)]
    step([x,y],m)
    step(m,[u,v])
  }
  points.forEach((p,i)=>{if(i)step(points[i-1],p)})
  edge.push(points.at(-1))
  poly(color,[0,600],...edge,[960,600])
  return edge
}
function pines(color,edge,scale){
  for(const [x,y] of edge){
    if(x>490 && x<700)continue
    const h=(0.25+random()*0.8)*scale*(0.28+abs(x-570)/550)
    const w=h*0.15
    for(let j=0;j<4;j++){
      const top=y-h+j*h*0.19
      const l=w*(0.5+j*0.21)
      poly(color,[x,top],[x-l,top+h*0.47],[x,top+h*0.42],[x+l,top+h*0.48])
    }
  }
}
function horizon(){
  rect(gradient(0,375,'#346cf5','#85b4ff','#ffe1cf','#ff9d64'))
  const light=ctx.createRadialGradient(592,240,80,592,240,348)
  light.addColorStop(0,'#ffe1a4')
  light.addColorStop(1,'#ffdaba00')
  rect(light)
  circle(gradient(115,310,'#ffb32f','#ff773c','#ff6051'),598,220,99)
  for(const [x,y,s] of [[15,122,1.1],[83,136,0.6],[430,193,0.69],[537,245,0.55],[655,158,0.8],[790,116,1.2],[747,135,0.44],[242,97,0.6]]){
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(s,s)
    poly('#fff0dbbd',[-50,3],[16,1],[37,-4],[86,-4],[93,-9],[117,-10],[142,0],[208,2])
    poly('#ffc7a8bc',[-23,4],[182,3],[98,7])
    ctx.restore()
  }
  for(const [x,y,s] of [[368,134,1.0],[396,151,.6],[428,113,.8],[450,122,.46]]){
    ctx.fillStyle='#142956'
    ctx.beginPath()
    ctx.moveTo(x-12*s,y-4*s)
    ctx.quadraticCurveTo(x-5*s,y-4*s,x,y)
    ctx.quadraticCurveTo(x+4*s,y-6*s,x+12*s,y-6*s)
    ctx.quadraticCurveTo(x+3*s,y-2*s,x,y+3*s)
    ctx.closePath()
    ctx.fill()
  }
  ridge('#d49dbf',[[0,205],[338,290],[388,228],[444,264],[488,219],[553,272],[607,251],[634,263],[736,192],[960,313]],.3)
  ridge(gradient(200,380,'#867dbf','#ffb89a'),[[0,215],[360,264],[442,277],[480,262],[513,290],[543,277],[595,317],[682,255],[728,280],[814,212],[960,240]],.25)
  const near=gradient(146,382,'#3458cd','#7b95e6','#bcc7f3')
  ridge(near,[[0,222],[83,185],[128,214],[226,141],[269,187],[286,184],[371,249],[402,242],[497,307],[592,356],[721,276],[753,284],[866,211],[960,187]],.19)
  poly('#ffdfc8',[226,141],[172,191],[208,175],[225,181],[229,171],[269,210],[253,201],[265,202],[284,208],[286,184],[266,188])
  poly('#ccdcff',[226,141],[140,211],[192,184],[158,238],[213,182],[216,209])
  poly('#5775d3',[229,171],[245,233],[271,238],[316,280])
  poly('#faebdc',[286,184],[323,224],[302,209],[299,222],[275,201])
  poly('#c2d2fa',[83,185],[53,210],[81,199],[83,215],[91,201],[129,214])
  poly('#d5d9f4',[868,212],[807,263],[827,252],[828,261],[857,236],[865,240],[888,217])
  ridge(gradient(230,386,'#283b9d','#537fe0','#9cb8f4'),[[0,200],[78,232],[180,268],[259,229],[370,289],[402,280],[455,310],[498,325],[563,368],[645,340],[728,303],[818,264],[872,227],[960,239]],.15)
  // Lake with a narrow path of warm light beneath the sun.
  rect(gradient(368,600,'#ffdfbe','#84b7fa','#3d7aec','#1952bd'),0,368)
  for(let i=0;i<224;i++){
    const d=random()**1.4,x=random()*width,y=368+226*d
    rect('#d2e5ff66',x,y,random()*(5+d*70),d*1.8+0.44)
  }
  for(let i=0;i<145;i++){
    const d=random()**1.6,l=(.15+random())*(10+135*d)
    const x=592+(random()-.5)*(48+140*d)-l/2
    rect(i%3===0?'#fff3b6dd':'#ffae77df',x,368+167*d,l,.6+d*2.2)
  }
  const mid='#294fba'
  const left=[[0,267],[103,270],[182,321],[288,337],[358,360],[466,366],[497,378],[0,378]]
  poly(mid,...left)
  const right=[[960,203],[855,261],[742,338],[671,358],[637,377],[960,377]]
  poly('#3058ab',...right)
  for(const [x,y,w] of [[269,390,175],[85,396,267],[702,387,183],[656,390,94]]){
    poly('#3b6bc1',[x,y],[x+w*.37,y-7],[x+w*.72,y-3],[x+w,y])
  }
  const cliff='#153894'
  const edge=ridge(cliff,[[0,278],[110,338],[190,356],[290,395],[374,406],[499,457],[634,477],[744,411],[805,360],[940,304],[960,299]],.10)
  pines(cliff,edge,19)
  // Cut a channel into the near shore.
  const water=gradient(368,600,'#ffdfbe','#84b7fa','#3d7aec','#1952bd')
  poly(water,[364,417],[713,417],[688,428],[890,435],[730,458],[684,479],[761,508],[916,601],[142,601],[311,553],[370,514],[267,484],[142,455],[344,452],[463,432])
  for(let i=0;i<112;i++){
    const d=random()
    const x=550+(random()-.5)*(93+d*186)
    rect(i%3?'#ffbf8c':'#ffe8b0',x,416+164*d,random()*(18+d*80),random()*2.5+0.5)
  }
  const trees='#0a2263'
  const front=ridge(trees,[[0,354],[92,411],[182,434],[240,465],[333,487],[440,538],[623,603],[695,564],[776,499],[844,457],[960,408]],.10)
  pines(trees,front,44)
  const close='#071749'
  const foot=ridge(close,[[0,495],[65,513],[140,517],[255,567],[396,600],[715,610],[839,523],[960,479]],.13)
  pines(close,foot,101)
  print('Horizon',23800)
}
function studio(){
  const ink='#10253a',paper='#fff3d8',peach='#ffb58b',ember='#ff521e'
  rect(paper)
  const arc=(color,x,y,r,a,b)=>{
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.arc(x,y,r,a,b)
    ctx.fillStyle=color
    ctx.fill()
  }
  // Interlocking bands of an architectural arch and a descending disk.
  rect(peach,0,0,320,300)
  circle(ember,640,174,140)
  rect(ink,0,300,320,300)
  for(let i=0;i<10;i++){
    const r=280-i*24
    arc(i%2?paper:ink,320,300,r,PI,tau)
    rect(i%2?paper:ink,320-r,299,2*r,305)
  }
  rect(ember,320,300,280,300)
  arc(ink,320,300,280,0,PI/2)
  arc(peach,320,300,188,0,PI/2)
  circle(ember,320,300,64)
  rect(ink,600,300,360,300)
  arc(peach,780,450,150,-PI/2,PI/2)
  arc(ember,780,450,150,PI/2,PI*1.5)
  circle(ink,780,450,84)
  circle(paper,780,450,28)
  rect(peach,780,0,180,300)
  arc(ink,780,0,180,0,PI/2)
  poly(ember,[780,300],[960,120],[960,300])
  for(let i=0;i<7;i++){
    rect(ink,639+i*8,0,3,80)
  }
  print('Studio',15750)
}


horizon()
studio()

// Orbit: a periodic sweep of a twisting, elliptical ribbon in 3D.
// Sample the lit surface into an modestly foreshortened depth buffer at 2x resolution.
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const W=512,H=320, w=2*W,h=2*H
const depth=new Float32Array(w*h)
const colors=new Uint8ClampedArray(w*h*3)
const ground=new Uint8ClampedArray(w*h*3)
function normalize([x,y,z]){
  const k=1/sqrt(x*x+y*y+z*z)
  return [x*k,y*k,z*k]
}
const square=x=>x*x
function background(){
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h
    const a=Math.exp(-5*(square(u-.25)+square(v-.42)))
    const b=Math.exp(-8*(square(u-.77)+square(v-.64)))
    const shadow=Math.exp(-18*square(u-.50)-80*square(v-.93))
    ground[i++]=6+23*a+25*b
    ground[i++]=7+16*a+3*b
    ground[i++]=26+60*a+60*b-16*shadow
  }
}
function triangle(A,B,C){
  const [ax,ay,az,ar,ag,ab]=A
  const bx=B[0]-ax,by=B[1]-ay,cx=C[0]-ax,cy=C[1]-ay
  const det=bx*cy-by*cx
  if(abs(det)<0.000001)return
  const x0=max(0,Math.ceil(min(ax,B[0],C[0]))),x1=min(w-1,Math.floor(max(ax,B[0],C[0])))
  const y0=max(0,Math.ceil(min(ay,B[1],C[1]))),y1=min(h-1,Math.floor(max(ay,B[1],C[1])))
  for(let y=y0;y<=y1;y++){
    for(let x=x0,p=w*y+x0;x<=x1;x++,p++){
      const u=((x-ax)*cy-(y-ay)*cx)/det
      if(u<0 || u>1)continue
      const v=(bx*(y-ay)-by*(x-ax))/det
      if(v<0 || u+v>1.000001)continue
      const z=az+(B[2]-az)*u+(C[2]-az)*v
      if(z<=depth[p])continue
      depth[p]=z
      colors[3*p]=ar+(B[3]-ar)*u+(C[3]-ar)*v
      colors[3*p+1]=ag+(B[4]-ag)*u+(C[4]-ag)*v
      colors[3*p+2]=ab+(B[5]-ab)*u+(C[5]-ab)*v
    }
  }
}
function ring(t,phase){
  // Sweep a lemniscate with the two branches separated in depth.
  const X=2.15*cos(t), Y=1.01*sin(2*t)+.17*cos(t)+.08*sin(t+phase)
  const Z=sin(t)+.20*cos(2*t-phase)
  const dx=-2.15*sin(t), dy=2.02*cos(2*t)-.17*sin(t)+.08*cos(t+phase)
  const dz=cos(t)-.40*sin(2*t-phase)
  const [tx,ty,tz]=normalize([dx,dy,dz])
  const [nx,ny]=normalize([-dy,dx,0])
  const bin=[-tz*ny,tz*nx,tx*ny-ty*nx], norm=[nx,ny,0]
  const roll=t+.38*sin(2*t)+.5*phase-.5
  const u=norm.map((c,i)=>c*cos(roll)+bin[i]*sin(roll))
  const v=norm.map((c,i)=>-c*sin(roll)+bin[i]*cos(roll))
  const a=.44+.09*cos(4*t+.6*sin(phase)), b=.115
  const hot=.5+.5*sin(t+phase)
  const cold=clip(.38-.67*sin(t+phase))
  const bases=[122+113*hot-93*cold,52+139*cold-2*hot,255-99*hot]
  const points=[]
  for(let j=0;j<=36;j++){
    const angle=tau*j/36, C=cos(angle), S=sin(angle)
    const x=X+a*C*u[0]+b*S*v[0], y=Y+a*C*u[1]+b*S*v[1], z=Z+a*C*u[2]+b*S*v[2]
    const [i,k,l]=normalize(u.map((c,index)=>c*C/a+v[index]*S/b))
    const key=.42+.60*clip(-.25*i+.71*k+.67*l)
    const highlight=clip(-.32*i+.31*k+.895*l)**26
    const rim=(1-clip(l))**2
    const cool=clip(.62*i-.65*k+.44*l)**6
    const occlusion=1-.66*clip(-z)*Math.exp(-1.08*x*x-1.62*y*y)
    const tone=bases.map((base,c)=>occlusion*(base*key+highlight*[118,155,225][c]+rim*[88,75,100][c]+cool*[52,126,167][c]))
    const scale=162/(1-.028*z)
    points.push([w/2+x*scale,h/2-y*scale,z,...tone])
  }
  return points
}
function frame(phase){
  depth.fill(-Infinity)
  colors.set(ground)
  let prev=ring(0,phase)
  for(let i=1;i<=240;i++){
    const next=ring(i*tau/240,phase)
    for(let j=0;j<prev.length-1;j++){
      triangle(prev[j],prev[j+1],next[j])
      triangle(next[j],prev[j+1],next[j+1])
    }
    prev=next
  }
  const raw=Buffer.alloc(W*H*3)
  for(let j=0,p=0;j<h;j+=2)for(let i=0;i<w;i+=2){
    const k=(j*w+i)*3, other=k+w*3
    for(let c=0;c<3;c++){
      raw[p++]=(colors[k+c]+colors[k+c+3]+colors[other+c]+colors[other+c+3]+2)>>2
    }
  }
  return raw
}
async function orbit(){
  const frames=72, outfile=join(root,'Orbit.mp4')
  background()
  const data=Array.from({length:frames},(_,i)=>frame((i+52)*tau/frames))
  for(const crf of [27,28,29,30]){
    const ff=spawn(process.env.FFMPEG||'ffmpeg',[
      '-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgb24',
      '-video_size',W+'x'+H,'-framerate','24','-i','pipe:0','-an',
      '-c:v','libx264','-pix_fmt','yuv420p','-preset','slow','-crf',String(crf),
      '-threads','1','-movflags','+faststart',outfile
    ],{stdio:['pipe','ignore','inherit']})
    const done=once(ff,'close')
    for(const img of data)if(!ff.stdin.write(img))await once(ff.stdin,'drain')
    ff.stdin.end()
    const [code]=await done
    if(code)throw Error('FFmpeg failed')
    const size=require('node:fs').statSync(outfile).size
    console.log('Orbit',size+' bytes, crf '+crf)
    if(size<78000)return
  }
  throw Error('Orbit exceeds budget')
}
orbit().catch(err=>{console.error(err);process.exitCode=1})
