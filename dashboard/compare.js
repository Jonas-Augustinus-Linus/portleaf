import {$,ui,t,icon,number,featureCSS,btn,saveBlob} from './widgets.js'

// All observations are static. Opening this view never needs a wallet or RPC.
const c=k=>t('cp'+k)
const money=n=>number(n/1e6,{maximumFractionDigits:6})
const profiles=['mixed','ten','one','dust']
const sizes={ten:10,one:1,dust:0.01}
const label=r=>money(r.target)+(r.limit?' · '+c('Cap').replace('{n}',r.limit):'')
const headings=[['Count','burnCount'],['App','fee'],['Used','budget'],['Pending','pending'],
  ['Burned','burn'],['Wait','wait'],['Fixed','network'],['Sized','sized'],['Lock','deposit'],['Gas','gas']]
const whole=new Set(['burnCount','wait','gas'])
const format=(k,v)=>whole.has(k)?number(v):money(v)

function exportCSV(samples){
  const keys=['target','limit',...headings.map(([,k])=>k)]
  const headers=['threshold_TEST_GNOT','swap_limit','burn_count','app_fee_TEST_GNOT','spent_TEST_GNOT',
    'pending_TEST_GNOT','burned_LEAF','longest_run_without_burn','fixed_network_TEST_GNOT',
    'adjusted_network_TEST_GNOT','locked_TEST_GNOT','fixed_gas_used']
  const lines=[['dev_orders','swaps',...headers].join(',')]
  for(const p of profiles){
    for(const r of samples[p]){
      lines.push([p,samples[p][1].path.length,...keys.map(k=>whole.has(k)||k==='limit'?r[k]:(r[k]/1e6).toFixed(6))].join(','))
    }
  }
  saveBlob('Portleaf-LEAF-dev.csv',lines.join('\r\n')+'\r\n','text/csv;charset=utf-8')
}

function totals(a,b){
  const delta=(b.sized-a.sized)/a.sized
  $('studyDelta').textContent=number(delta,{style:'percent',maximumFractionDigits:2})
  $('studyTotals').innerHTML=headings.map(([key,k])=>
    '<tr id="cp-'+k+'"><th scope="row">'+c(key)+'</th><td>'+format(k,a[k])+'</td><td>'+format(k,b[k])+'</td></tr>').join('')
}

// Each bar is the available amount just before that swap's settlement. A
// negative sample encodes a burn. Its magnitude is spent, leaving zero.
function graph(row){
  const {path,burns}=row
  const peak=Math.max(...path.map(Math.abs))
  const trigger=path.map(v=>v<0)
  let j=0
  const fired=trigger.map(v=>v?burns[j++]:0)
  const step=600/path.length
  const x=i=>((i+.5)*step).toFixed(2)
  const y=n=>130-124*Math.abs(n)/peak
  const series=path.map((v,i)=>'<path d="M'+x(i)+' 130V'+y(v).toFixed(2)+'" class="'+(trigger[i]?'cpBurn':'cpHold')+'"/>').join('')
  const chart=$('studyGraph'),slider=$('studyStep')
  chart.innerHTML='<path class="cpGrid" d="M0 6h600M0 68h600M0 130h600"/>'+
    '<g stroke-width="'+(step*.72).toFixed(2)+'">'+series+'</g>'+
    '<line id="studyMark" y1="0" y2="134" stroke="white" stroke-width="2"/>'
  $('studyPeak').textContent=c('Peak')+' '+money(peak)+' TEST GNOT'
  slider.max=path.length
  function show(n){
    const i=n-1
    slider.value=n
    $('studyMark').setAttribute('x1',x(i))
    $('studyMark').setAttribute('x2',x(i))
    $('studyIndex').textContent=n+' / '+path.length
    $('studyNow').textContent=c(trigger[i]?'Settled':'Held')
    $('studyNow').classList.toggle('cpDone',trigger[i])
    const amountKey=trigger[i]?'Used':'Pending'
    $('studyKey').textContent=c(amountKey)
    $('studyBalance').textContent=money(Math.abs(path[i]))+' TEST GNOT'
    $('studyBurn').textContent=money(fired[i])+' LEAF'
    slider.setAttribute('aria-valuetext',[$('studyIndex').textContent,c(amountKey),$('studyBalance').textContent,
      c('Burned'),$('studyBurn').textContent].join(' · '))
  }
  slider.oninput=()=>show(Number(slider.value))
  chart.onclick=e=>{
    const rect=chart.getBoundingClientRect()
    const n=1+Math.floor((e.clientX-rect.left)*path.length/rect.width)
    show(Math.min(path.length,Math.max(1,n)))
  }
  show(path.length)
}

export async function mount(){
  const version=ui.version
  featureCSS('compare')
  const res=await fetch('/leaf-study.json')
  if(!res.ok)throw Error('unavailable')
  const {chain,profiles:samples,version:schema}=await res.json()
  if(version!==ui.version)return
  if(chain!=='dev'||schema!==1||!profiles.every(p=>samples[p][0].target===0&&
    samples[p].every(r=>Number.isSafeInteger(r.sized)&&r.sized>0)))throw Error('unavailable')
  const choices=profiles.map(p=>'<option value="'+p+'">'+(p==='mixed'?c('Mixed'):
    c('Buys')+' × '+number(sizes[p])+' TEST GNOT')+'</option>').join('')
  $('foot').textContent=c('Intro')
  $('page').innerHTML='<div class="cpStudy"><div class="cpBar">'+
    '<a href="#leaf" class="go">'+icon('right',16)+c('Back')+'</a>'+btn('studySave','cpCSV','save','text-button')+'</div>'+
    '<div class="cpIntro"><div><h2>'+c('Title')+'</h2><p>'+c('Intro')+'</p></div>'+
    '<label>'+c('Orders')+'<select id="studyProfile" class="entry">'+choices+'</select></label>'+
    '<label>'+c('Threshold')+'<select id="studyTarget" class="entry"></select></label></div>'+
    '<div class="cpLayout"><div class="cpLeft"><section class="cpChart">'+
    '<div class="cpRow"><h3>'+c('Timeline')+'</h3><span id="studyNow"></span></div>'+
    '<div class="cpRow cpLegend"><span id="studyPeak"></span><span>'+c('Held')+'</span><span>'+c('Settled')+'</span></div>'+
    '<svg id="studyGraph" viewBox="0 0 600 134" aria-hidden="true" preserveAspectRatio="none"></svg>'+
    '<input type="range" id="studyStep" min="1" step="1" aria-label="'+c('Step')+'">'+
    '<div class="cpRead"><div>'+c('Step')+'<strong id="studyIndex"></strong></div>'+
    '<div><span id="studyKey"></span><strong id="studyBalance"></strong></div>'+
    '<div>'+c('Burned')+'<strong id="studyBurn"></strong></div></div></section>'+
    '<section class="panel cpNotes"><h3>'+c('Rule')+'</h3>'+
    '<details><summary>'+c('Why')+'</summary><p>'+c('Explain')+'</p></details><details><summary>'+c('Read')+'</summary>'+
    ['Method','Costs','Caveat'].map(k=>'<p>'+c(k)+'</p>').join('')+'</details></section></div>'+
    '<section class="panel cpResults"><div class="cpRow cpSavings" role="status">'+
    '<div><h3>'+c('Delta')+'</h3><p>'+c('Equal')+'</p></div><strong id="studyDelta"></strong></div>'+
    '<table><thead><tr><th scope="col">'+c('Totals')+'</th><th scope="col">'+c('Immediate')+'</th>'+
    '<th scope="col">'+c('Batch')+'</th></tr></thead><tbody id="studyTotals"></tbody></table>'+
    '<p class="hint">'+c('Limits')+'</p></section></div></div>'
  const profile=$('studyProfile'),target=$('studyTarget')
  function update(){
    const rows=samples[profile.value],row=rows.find(r=>r.target+'-'+r.limit===target.value)
    totals(rows[0],row)
    graph(row)
  }
  function change(){
    const list=samples[profile.value].slice(1)
    const previous=target.value
    target.innerHTML=list.map(r=>'<option value="'+r.target+'-'+r.limit+'">'+label(r)+'</option>').join('')
    target.value=list.some(r=>r.target+'-'+r.limit===previous)?previous:'10000-10'
    update()
  }
  profile.onchange=change
  target.onchange=update
  $('studySave').onclick=()=>exportCSV(samples)
  change()
}
