// Same action semantics in the board, the final review, the scroll probes and the motion trace.
async function performStep(page,step){
 const target=page.locator(step.selector)
 switch(step.action||'click'){
  case 'click':return target.click()
  case 'fill':return target.fill(step.input)
  case 'press':
   // A focus regression must not be hidden by locator.press() focusing a different field.
   if(!await target.evaluate(el=>el===document.activeElement))throw Error('Фокус перед нажатием потерян: '+step.selector)
   return page.keyboard.press(step.key)
  default:throw Error('Неизвестное действие')
 }
}

async function stepProof(page,step){
 const checks=[]
 for(const check of step.checks||[]){
  const el=page.locator(check.selector)
  const count=await el.count()
  const visible=count===1&&await el.isVisible()
  const actual={hidden:!visible}
  if(visible)Object.assign(actual,await el.evaluate(e=>({
   text:e.innerText??e.textContent,value:e.value,focused:document.activeElement===e,
   pressed:e.hasAttribute('aria-pressed')?e.getAttribute('aria-pressed')==='true':null,
   disabled:e.matches(':disabled')||e.getAttribute('aria-disabled')==='true'
  })))
  actual.exact=actual.text
  const normalize=x=>typeof x==='string'?x.trim().replace(/\s+/g,' '):x
  const keys=Object.keys(check).filter(k=>!['selector','role'].includes(k))
  const pass=count<=1&&(visible||check.hidden===true)&&keys.every(k=>
   k==='text'?normalize(actual.text||'').includes(normalize(check.text)):
   k==='exact'?normalize(actual.text)===normalize(check.exact):actual[k]===check[k])
  checks.push({check,count,pass,actual:Object.fromEntries(keys.map(k=>[k,actual[k]]))})
 }
 return checks
}

async function readStep(page,step,issue){
 const normalize=s=>s.toLowerCase().trim().replace(/\s+/g,' ')
 const deadline=Date.now()+1500
 let checks,found
 do{
  found=normalize(await page.locator('body').innerText()).includes(normalize(step.expect))
  checks=await stepProof(page,step)
  if(found&&checks.every(c=>c.pass))break
  await page.waitForTimeout(70)
 }while(Date.now()<deadline)
 if(!found)issue('Проверь видимость «'+step.expect+'»')
 for(const c of checks)if(!c.pass)issue('Проверь '+c.check.selector)
 const roles=checks.filter(c=>c.pass&&c.check.role)
 if(roles.length>1){
  const handles=[]
  try{
   for(const c of roles)handles.push(await page.locator(c.check.selector).elementHandle())
   if(!await page.evaluate(nodes=>new Set(nodes).size===nodes.length,handles))
    issue('Разные роли указывают на один элемент')
  }finally{await Promise.all(handles.map(h=>h.dispose()))}
 }
 return checks
}

// The gaps are observations. The appropriate distance depends on the operation and viewport.
async function measureTaskGroup(page,group,issue){
 if(!group)return null
 const boxes={}
 for(const [role,selector] of Object.entries(group)){
  const el=page.locator(selector)
  const box=await el.count()===1&&await el.isVisible()?await el.boundingBox():null
  if(!box){issue('Не виден элемент группы '+role);return null}
  boxes[role]=box
 }
 const gap=(a,b)=>Math.round(Math.hypot(Math.max(0,b.x-a.x-a.width,a.x-b.x-b.width),
                                      Math.max(0,b.y-a.y-a.height,a.y-b.y-b.height)))
 return {boxes,inputToApply:gap(boxes.input,boxes.apply),inputToEffect:gap(boxes.input,boxes.effect)}
}

async function captureFlow(page,steps,stem,snapshot){
 const result={frames:[],errors:[]}
 for(const [i,step] of steps.entries()){
  const issue=msg=>result.errors.push('Шаг '+(i+1)+' · '+msg)
  try{
   await performStep(page,step)
   await page.waitForTimeout(300)
   const checks=await readStep(page,step,issue)
   const cluster=await measureTaskGroup(page,step.group,issue)
   const image=stem+'-step-'+(i+1)+'.png'
   await snapshot(image)
   result.frames.push({image,phase:step.phase||'step',checks,cluster})
  }catch(e){issue(e.message.split('\n')[0]);break}
 }
 return result
}

async function runReplay(browser,request){
 const report={views:[],passed:true}
 for(const size of request.sizes){
  const [width,height]=size.split('x').map(Number)
  const p=await browser.newPage({offline:true,viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce'})
  const errors=[]
  p.setDefaultTimeout(4000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route(/^https?:/,r=>{errors.push('Внешний ресурс');return r.abort()})
  try{
   await p.goto(pathToFileURL(request.page).href)
   await p.evaluate(()=>document.fonts.ready)
   const snap=file=>p.screenshot({path:path.join(request.output,file),animations:'disabled'})
   await snap(size+'-start.png')
   const run=await captureFlow(p,request.steps,size,snap)
   run.errors.push(...errors)
   report.views.push({size,...run})
   if(run.errors.length)report.passed=false
  }finally{await p.close()}
 }
 fs.writeFileSync(path.join(request.output,'report.json'),JSON.stringify(report,null,2))
}
