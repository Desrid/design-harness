// Trusted local web prototypes only. No external requests or storage credentials.
const fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url')
const {createRequire}=require('node:module')
const {chromium}=createRequire(path.join(process.cwd(),'package.json'))(process.env.PLAYWRIGHT_MODULE||'playwright')

function inspect(){
 const visible=e=>{
  const r=e.getBoundingClientRect(),s=getComputedStyle(e)
  return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&r.left<innerWidth&&r.right>0&&
    s.visibility!=='hidden'&&s.opacity!=='0'
 }
 const all=s=>[...document.querySelectorAll(s)].filter(visible)
 const heading=all('h1,[role=heading],h2')[0]
 const body=getComputedStyle(document.body)
 const h=heading?.getBoundingClientRect()
 const ink=heading?getComputedStyle(heading):body
 const media=all('canvas,svg,img,video,picture,[role=img]').map(e=>e.getBoundingClientRect())
  .sort((a,b)=>b.width*b.height-a.width*a.height)[0]
 const at=r=>r.left+r.width/2<innerWidth*.4?'left':r.left+r.width/2>innerWidth*.6?'right':'center'
 const layout=h?'title-'+at(h)+(media&&media.width>innerWidth*.16?'/art-'+at(media):''):''
 const controls=all('a,button,input,[role=button]')
 const first=controls.find(e=>e.matches('[data-test=act],button[type=submit]'))||controls[0]
 const bg=e=>getComputedStyle(e).backgroundColor
 const palette=[body.backgroundColor,ink.color,first?bg(first):''].join(' / ')
 const typePair=[ink,body].map(s=>s.fontFamily.split(',')[0].replace(/["']/g,'')).join(' / ')
 const eyebrow=heading?.previousElementSibling
 const treatment=[],signals=[]
 if(h&&eyebrow&&visible(eyebrow)&&eyebrow.innerText?.trim()&&eyebrow.innerText.length<80&&
    eyebrow.getBoundingClientRect().bottom<=h.top+3&&parseFloat(getComputedStyle(eyebrow).fontSize)<parseFloat(ink.fontSize)*.7){
   treatment.push('eyebrow')
   signals.push({kind:'eyebrow',text:eyebrow.innerText.trim()})
 }
 if(heading&&[heading,...heading.querySelectorAll('*')].some(e=>getComputedStyle(e).fontStyle==='italic')){
   treatment.push('italic')
   signals.push({kind:'italic',text:heading.innerText})
 }
 if(layout==='title-left/art-right')signals.push({kind:'split'})
 if(/^(Georgia|Times New Roman|Arial) \//i.test(typePair))signals.push({kind:'commonStack'})
 const boxes=all('article,li,section,div').filter(e=>e.clientWidth>=100&&e.clientHeight>=72&&
    parseFloat(getComputedStyle(e).borderRadius)>0)
 if(boxes.some(e=>boxes.filter(a=>a.parentElement===e.parentElement).length>=3))signals.push({kind:'panels'})
 const paints=all('main,section,div,header,body').filter(e=>getComputedStyle(e).backgroundImage.includes('gradient('))
 if(paints.length)signals.push({kind:'gradient',count:paints.length})
 const colors=[...new Set(all('body,main,section,button,h1,header,div,a').flatMap(e=>[bg(e),getComputedStyle(e).color]))]
 const warm=colors.map(c=>c.match(/^rgb\((\d+), (\d+), (\d+)\)$/)).filter(Boolean).map(m=>m.slice(1).map(Number))
 if(warm.some(([r,g,b])=>r>=220&&g>=200&&r-b>=9&&r-b<60&&r>=g&&g>=b)&&
    warm.some(([r,g,b])=>r>=130&&r<230&&r-g>55&&g>=b&&b<105))signals.push({kind:'earthPalette'})
 const zone=r=>r?at(r)+'-'+Math.min(2,Math.max(0,Math.floor((r.top+r.height/2)*3/innerHeight))):'-'
 const zones=h?[zone(h),zone(media&&media.width>innerWidth*.16?media:null),zone(first?.getBoundingClientRect())].join('/'):''
 const tone=c=>{
   const m=c.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
   if(!m)return '-'
   const [r,g,b]=m.slice(1).map(Number),hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo
   const hue=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4
   return Math.round((lo+hi)/102)+':'+(d<20?'neutral':Math.round(hue*2+12)%12)
 }
 const tones=[bg(document.querySelector('main')||document.body),body.backgroundColor,ink.color,first?bg(first):''].map(tone).join('/')
 return {layout,typePair,palette,treatment:treatment.join('+'),signals,zones,tones,
   overflow:document.documentElement.scrollWidth-innerWidth,scrollY,
   title:heading?.innerText||'',fontSize:ink.fontSize,letterSpacing:ink.letterSpacing,
   controls:controls.map(e=>({label:e.innerText||e.getAttribute('aria-label')||e.value||'',
     height:Math.round(e.getBoundingClientRect().height),disabled:!!e.disabled})),
   broken:all('img').filter(i=>!i.naturalWidth).length}
}
async function fonts(session){
 const {root}=await session.send('DOM.getDocument')
 const result={}
 for(const selector of ['h1','button','p']){
  const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector})
  if(nodeId)result[selector]=(await session.send('CSS.getPlatformFontsForNode',{nodeId})).fonts
 }
 return result
}
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 if(request.preflight){
   try{fs.writeFileSync(path.join(request.output,'report.json'),JSON.stringify(await gateRun(b,request),null,2))}
   finally{await b.close()}
   return
 }
 if(request.board){
  try{await renderBoard(b,request)}finally{await b.close()}
  return
 }
 const report={states:[],errors:[],surroundings:[],motion:[],offline:true}
 try{
  if(request.gate)report.acceptance=await gateRun(b,request)
  for(const size of request.sizes){
   const [width,height]=size.split('x').map(Number)
   const context=await b.newContext({viewport:{width,height},offline:true,locale:'ru-RU',reducedMotion:'reduce'})
   try{
    const p=await context.newPage()
    p.setDefaultTimeout(5000)
    const issue=msg=>report.errors.push({size,msg})
    p.on('pageerror',e=>issue(e.message))
    await context.route(/^https?:/,r=>{issue('Требуется внешний ресурс');return r.abort()})
    const session=await context.newCDPSession(p)
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    await openDelivery(p,request)
    let before
    for(const [step,action] of [null,...request.steps].entries()){
     if(action){
      await p.locator(action.selector).click()
      try{await p.waitForFunction(text=>{
       const normalize=s=>s.toLowerCase().replace(/\s+/g,' ')
       return normalize(document.body.innerText).includes(normalize(text))
      },action.expect,{timeout:1500})}
      catch{issue('Шаг '+step+' — проверь видимость «'+action.expect+'»')}
     }
     await p.evaluate(async()=>{await document.fonts.ready})
     await p.waitForTimeout(300)
     const image=size+'-'+step+'.png'
     const shot=await p.screenshot({path:path.join(request.output,image),animations:'disabled'})
     if(before&&before.equals(shot))issue('После действия кадр не изменился '+image)
     before=shot
     const state=await p.evaluate(inspect)
     if(state.overflow>0||state.broken)issue('Проверь ширину и изображения '+image)
     const checks=[]
     for(const check of action?.checks||[]){
      const el=p.locator(check.selector)
      const count=await el.count()
      const ok=count===1&&await el.isVisible()
      const actual={hidden:!ok}
      if(ok)Object.assign(actual,await el.evaluate(e=>({
       text:e.innerText??e.textContent,value:e.value,focused:document.activeElement===e,
       pressed:e.hasAttribute('aria-pressed')?e.getAttribute('aria-pressed')==='true':null,
       disabled:e.matches(':disabled')||e.getAttribute('aria-disabled')==='true'
      })))
      const normalize=x=>typeof x==='string'?x.trim().replace(/\s+/g,' '):x
      const pass=count<=1&&(ok||check.hidden===true)&&Object.keys(check).every(k=>
       k==='selector'||(k==='text'?normalize(actual.text).includes(normalize(check.text)):actual[k]===check[k]))
      if(!pass)issue('Шаг '+step+' — проверь '+check.selector)
      checks.push({check,count,pass,actual:Object.fromEntries(Object.keys(check).filter(k=>k!=='selector').map(k=>[k,actual[k]]))})
     }
     if(request.concept)state.visual=await measureScreen(p,shot)
     if(request.gate){
       state.inventory=await inventory(p)
       checkInventory(state.inventory,(rule,code,data)=>{
         if(!report.acceptance.blockers.some(x=>x.size===size&&x.rule===rule&&x.code===code))
           report.acceptance.blockers.push({size,image,rule,code,data})
       },request.gate)
     }
     report.states.push({size,step,image,...state,checks,fonts:await fonts(session)})
     if(!step&&request.subject){
      const subject=p.locator(request.subject)
      const box=await subject.count()===1&&await subject.boundingBox()
      if(!box||!await subject.isVisible()||box.y>=height||box.x>=width||box.y+box.height<=0||box.x+box.width<=0)
       issue('Главный блок отсутствует в первом кадре или селектор неоднозначен')
      else{
       const image=size+'-outside.png'
       await p.screenshot({path:path.join(request.output,image),mask:[subject],maskColor:'#989c9b',animations:'disabled'})
       const area=(Math.min(width,box.x+box.width)-Math.max(0,box.x))*(Math.min(height,box.y+box.height)-Math.max(0,box.y))
       report.surroundings.push({size,image,coverage:Math.round(100*area/width/height),box})
      }
     }
    }
   }finally{await context.close()}
   if(request.steps.some(s=>s.motion))await traceMotion(b,request,size,report)
  }
  fs.writeFileSync(path.join(request.output,'report.json'),JSON.stringify(report,null,2))
 }finally{await b.close()}
})().catch(err=>{console.error(err.message);process.exitCode=1})
