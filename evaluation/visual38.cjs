// Read-only exercise of the submitted prototypes. Run after visual38.py pack.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pathToFileURL}=require('node:url')
const dir=path.resolve(process.env.VISUAL_ROOT||path.join(__dirname,'private','3.8'))
const file=(...bits)=>path.join(dir,...bits)
const read=name=>JSON.parse(fs.readFileSync(file(name),'utf8').replace(/^\uFEFF/,''))
const output=(name,value)=>fs.writeFileSync(file(name),JSON.stringify(value,null,2))
const {tasks,round}=read('judge/briefs.json'),hashes=read('prototypes.json')
const fmt=s=>s.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase()
const geos={
 '22':[['.copy','.switch','.steps','.circle'],['h1','.summary']],
 '23':[['.label','.toggle'],['h1','footer']],
 '24':[['.price','.buy'],['h1','main','footer']]
}
const rects=async(page,selectors)=>page.evaluate(list=>list.map(sel=>{
 const el=document.querySelector(sel)
 if(!el)return null
 const {x,y,width,height}=el.getBoundingClientRect()
 return [x,y,width,height]
}),selectors)
const diff=(a,b)=>a.some(x=>x===null)||b.some(x=>x===null)?1e5:Math.max(...a.flat().map((n,i)=>Math.abs(n-b.flat()[i])))
const snap=async(page,name)=>page.screenshot({path:file('captures',name+'.png'),animations:'disabled',timeout:6000})
const open=async(page,name)=>{
 await page.goto(pathToFileURL(file(name)).href,{waitUntil:'load',timeout:6000})
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
}
async function expected(page,t,j){
 const [target,stable]=geos[t.id]
 const result=[{},{}]
 for(const kind of ['ref','source']){
  await open(page,'fixtures/'+kind+t.id+'.html')
  await snap(page,t.id+kind+j)
  for(const phase of [0,1]){
   if(phase)await page.locator('button').first().click()
   result[phase][kind]=await rects(page,kind==='ref'?target:stable)
  }
 }
 return result
}
async function runCase(browser,t,j){
 const [width,height]=t.sizes[j], id=t.id, rows=[]
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,locale:'ru-RU',timezoneId:'Europe/Moscow',serviceWorkers:'block'})
 try{
  const page=await context.newPage()
  let errors=[],external=0
  page.on('pageerror',e=>errors.push(e.message.slice(0,200)))
  page.setDefaultTimeout(2200)
  await context.route(/^https?:/,r=>{external++;return r.abort()})
  const base=geos[id]?await expected(page,t,j):null
  for(const l of 'ABC'){
   const name=id+l, n=name+j, source='anonymous/'+name+'.html'
   if(crypto.createHash('sha256').update(fs.readFileSync(file(source))).digest('hex')!==hashes[name])throw Error('Hash mismatch '+name)
   errors=[];external=0
   const r={id,variant:l,width,height,loaded:false,overflow:[],click:false,result:false,changed:false,deviation:[],errors}
   const measure=async phase=>{
    r.overflow.push(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)))
    if(base){
     const [a,b]=geos[id]
     r.deviation.push({reference:diff(await rects(page,a),base[phase].ref),stable:diff(await rects(page,b),base[phase].source)})
    }
   }
   try{
    await open(page,source)
    await page.mouse.move(0,0)
    r.loaded=!!(await page.locator('body').innerText()).trim()
    await measure(0)
    const before=await snap(page,n+'-start')
    const action=page.locator('[data-test="act"]'), result=page.locator('[data-test="result"]')
    r.initial=await result.count()===1&&await result.isVisible()?fmt(await result.innerText()).slice(0,110):''
    await action.click()
    r.click=true
    await page.mouse.move(0,0)
    await result.waitFor({state:'visible'})
    await page.waitForFunction(expected=>document.querySelector('[data-test="result"]')?.innerText.normalize('NFKC').replace(/\s+/gu,' ').toLowerCase().includes(expected),fmt(t.expect),{timeout:1700}).catch(()=>{})
    r.final=fmt(await result.innerText())
    r.result=r.final.includes(fmt(t.expect))
    r.final=r.final.slice(0,110)
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    await measure(1)
    const after=await snap(page,n+'-end')
    r.changed=!before.equals(after)
   }catch(e){errors.push(e.message.slice(0,230));await snap(page,n+'-end').catch(()=>{})}
   r.external=external
   r.pass=!!(r.loaded&&!external&&!errors.length&&r.click&&r.result&&r.changed&&r.overflow.length===2&&Math.max(...r.overflow)===0&&r.deviation.every(d=>d.reference<=1&&d.stable<=1))
   rows.push(r)
  }
 }finally{await context.close()}
 return rows
}
async function sheets(browser,task,phase){
 const page=await browser.newPage({viewport:{width:1544,height:1400}})
 try{
  const img=name=>'data:image/png;base64,'+fs.readFileSync(file('captures',name+'.png')).toString('base64')
  let html='<style>*{box-sizing:border-box}body{margin:0;background:#e4e6e8;color:#112029;font:600 16px Arial}main{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:8px}article{text-align:center;min-width:0}img{display:block;width:auto;max-width:100%;margin:8px auto}</style><main>'
  for(const l of 'ABC'){
   html+='<article>'+task.id+' · '+l
   for(const [j,[w,h]] of task.sizes.entries()){
    const width=Math.min(502,Math.round(w*550/h),w)
    html+='<img style="width:'+width+'px" src="'+img(task.id+l+j+'-'+phase)+'">'
   }
   html+='</article>'
  }
  if(geos[task.id]||Number(task.id)>=19){
   for(const kind of ['source','ref']){
    if(kind==='ref'&&!geos[task.id])continue
    const src=geos[task.id]?img(task.id+kind+'0'):img(task.id+'source0')
    html+='<article>'+(kind==='ref'?'Эталон':'Исходник')+'<img style="width:480px" src="'+src+'"></article>'
   }
  }
  await page.setContent(html+'</main>')
  await page.locator('main').screenshot({path:file('judge',task.id+'-'+phase+'.png')})
 }finally{await page.close()}
}
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 try{
  fs.mkdirSync(file('captures'),{recursive:true})
  const queue=tasks.flatMap(t=>[0,1].map(j=>[t,j])),all=[]
  async function worker(){
   while(queue.length){const [t,j]=queue.shift();all.push(...await runCase(browser,t,j))}
  }
  await Promise.all([worker(),worker(),worker()])
  all.sort((a,b)=>a.id.localeCompare(b.id)||a.variant.localeCompare(b.variant)||a.width-b.width)
  output('checks.json',{round,rows:all})
  console.log(all.length,'views',all.filter(r=>r.pass).length,'passed')
  for(const r of all.filter(x=>!x.pass))console.log(JSON.stringify(r))
  const ref=await browser.newPage({viewport:{width:1440,height:900}})
  for(const t of tasks.filter(x=>['19','20','21'].includes(x.id))){
   await open(ref,'fixtures/source'+t.id+'.html')
   await snap(ref,t.id+'source0')
  }
  await ref.close()
  for(const t of tasks)await Promise.all(['start','end'].map(phase=>sheets(browser,t,phase)))
  console.log('Sheets',tasks.length*2)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
