// The studio runner injects inspect(), fonts(), fs and path into this module.
function boardFacts(sample){
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width&&r.height&&r.top<innerHeight&&r.bottom>0&&r.left<innerWidth&&r.right>0&&s.visibility==='visible'&&s.opacity!=='0'}
 const all=s=>[...document.querySelectorAll(s)].filter(visible)
 const art=all('[data-art]')
 const primary=document.querySelector('[data-test=act]')?all('[data-test=act]')[0]:all('button[type=submit]')[0]||all('button,a')[0]
 const heading=all('h1,h2,[role=heading]')[0]
 const swatches=all('[data-swatch]').map(e=>getComputedStyle(e).backgroundColor)
 const zone=e=>{
  if(!e)return null
  const r=e.getBoundingClientRect()
  return [r.left/innerWidth,r.top/innerHeight,r.width/innerWidth,r.height/innerHeight].map(x=>Math.round(x*12))
 }
 const border=e=>{
  const s=getComputedStyle(e)
  return parseFloat(s.borderTopWidth)>0&&parseFloat(s.borderRightWidth)>0&&parseFloat(s.borderBottomWidth)>0&&parseFloat(s.borderLeftWidth)>0
 }
 const nested=all('*').filter(e=>border(e)&&e.parentElement?.closest('main,body')&&border(e.parentElement)).length
 const clean=s=>s.replace(/\s+/g,' ').trim()
 const facts={samplePresent:clean(document.body.innerText).includes(clean(sample)),
  boxes:[heading,art[0],primary].map(zone),nested,swatches,artCount:art.length}
 const bodySize=parseFloat(getComputedStyle(document.body).fontSize)
 facts.hierarchy={heading:heading?parseFloat(getComputedStyle(heading).fontSize):null,body:bodySize,
  action:primary?parseFloat(getComputedStyle(primary).fontSize):null}
 facts.colors=all('[data-swatch]').map(e=>({role:e.dataset.swatch,fill:getComputedStyle(e).backgroundColor,ink:getComputedStyle(e).color}))
 facts.material=art.map(e=>({tag:e.tagName,role:e.dataset.art,box:zone(e)}))
 const spec=document.createElement('div')
 spec.setAttribute('id','desrid-font-strip')
 spec.style.cssText='all:initial;display:block;position:fixed;inset:0 auto auto 0;z-index:2147483647;width:100%;padding:14px 18px;box-sizing:border-box;color:#161616;background:white;overflow-wrap:anywhere'
 for(const [el,size] of [[heading||document.body,32],[document.body,18]]){
  const node=document.createElement('div'),css=getComputedStyle(el)
  node.style.cssText='all:initial;display:block;color:#161616;overflow-wrap:anywhere'
  Object.assign(node.style,{fontFamily:css.fontFamily,fontWeight:css.fontWeight,fontStyle:css.fontStyle,
    fontSize:size+'px',lineHeight:'1.28',margin:'4px 0'})
  node.textContent=sample
  spec.append(node)
 }
 document.body.append(spec)
 return facts
}

async function renderBoard(browser,request){
 const report={states:[],patterns:[],errors:[]}
 const digest=buf=>require('crypto').createHash('sha256').update(buf).digest('hex')
 for(const size of request.sizes){
  const [width,height]=size.split('x').map(Number)
  for(const [letter,src] of Object.entries(request.pages)){
   const page=await browser.newPage({offline:true,viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce'})
   const issue=msg=>report.errors.push({letter,size,msg})
   page.on('pageerror',err=>issue(err.message))
   page.on('requestfailed',()=>issue('Не удалось загрузить ресурс'))
   page.setDefaultTimeout(7500)
   try{
    await page.route(/^https?:/,r=>r.abort())
    const session=await page.context().newCDPSession(page)
    await session.send('DOM.enable');await session.send('CSS.enable')
    await page.goto(pathToFileURL(src.path).href)
    await page.evaluate(()=>document.fonts.ready)
    const stats=await page.evaluate(inspect)
    const stem=letter+'-'+size,image=stem+'.png'
    const snapshot=async file=>page.screenshot({path:path.join(request.output,file),animations:'disabled'})
    const original=await snapshot(image),imageHash=digest(original)
    const visual=request.concept?await measureScreen(page,original):null
    const actual=await fonts(session)
    const facts=await page.evaluate(boardFacts,request.sample)
    await page.evaluate(()=>document.fonts.ready)
    const strip=page.locator('#desrid-font-strip')
    await strip.screenshot({path:path.join(request.output,stem+'-type.png')})
    const {root}=await session.send('DOM.getDocument')
    const {nodeIds}=await session.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'#desrid-font-strip>div'})
    const faces=[]
    for(const nodeId of nodeIds){
     const result=await session.send('CSS.getPlatformFontsForNode',{nodeId})
     faces.push(result.fonts.filter(f=>f.glyphCount>0).map(f=>f.familyName).join(', '))
    }
    await strip.evaluate(e=>e.remove())
    if(facts.artCount){
     const mask=await page.addStyleTag({content:'[data-art],[data-art] *{visibility:hidden!important}'})
     const withoutArt=await snapshot(stem+'-plain.png')
     await mask.evaluate(e=>e.remove())
     if(visual)visual.artDelta=await pixelDifference(page,original,withoutArt)
    }
    if(stats.overflow>1||stats.broken)issue('Проверь ширину и загрузку изображений')
    if(!facts.samplePresent)issue('Контрольная строка не найдена в тексте')
    const flow=src.steps?await captureFlow(page,src.steps,stem,snapshot):undefined
    report.states.push({letter,size,image,imageHash,actual,faces,visual,flow,...facts,...stats})
   }finally{await page.close()}
  }
  const group=report.states.filter(s=>s.size===size)
  for(let i=1;i<group.length;i++)for(let j=0;j<i;j++){
   const a=group[i],b=group[j],matches=[]
   if(a.imageHash===b.imageHash)report.errors.push({size,msg:'Совпали кадры '+a.letter+' и '+b.letter})
   for(const k of ['faces','tones','swatches','treatment']){
    if(a[k]?.length&&JSON.stringify(a[k])===JSON.stringify(b[k]))matches.push(k)
   }
   if(a.boxes.filter((box,k)=>box&&b.boxes[k]&&box.every((v,n)=>Math.abs(v-b.boxes[k][n])<=1)).length>=2)matches.push('geometry')
   if(matches.length>=2)report.patterns.push({size,pair:b.letter+a.letter,matches})
  }
 }
 fs.writeFileSync(path.join(request.output,'report.json'),JSON.stringify(report,null,2))
 const images={}
 for(const file of fs.readdirSync(request.output))if(file.endsWith('.png'))images[file]='data:image/png;base64,'+fs.readFileSync(path.join(request.output,file)).toString('base64')
 for(const single of (request.solo?['A','B','C','']:[''])){
 const subset=single?{states:report.states.filter(s=>s.letter===single),patterns:[],errors:report.errors.filter(e=>e.letter===single)}:report
 const frames=single?Object.fromEntries(Object.entries(images).filter(([name])=>name.startsWith(single+'-'))):images
 const payload=JSON.stringify({images:frames,report:subset,sizes:request.sizes}).replace(/</g,'\\u003c')
 const viewer=`<!doctype html><html lang="ru"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>Сравнение эскизов</title><style>
 *{box-sizing:border-box}body{margin:0;padding:3vw;background:#f1f0eb;color:#232420;font:16px/1.45 Arial,sans-serif}
 header,nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}header{justify-content:space-between;gap:16px;margin-bottom:20px}
 h1{font-size:clamp(24px,3vw,42px);letter-spacing:-.04em;margin:0}button{appearance:none;cursor:pointer;background:white;color:inherit;border:1px solid #ccc9c2;font:inherit;border-radius:6px;padding:9px 14px}
 [aria-pressed=true]{color:white;background:#20241f;border-color:#20241f}main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
 main.zoom{grid-template-columns:1fr}section{display:flex;flex-direction:column;align-items:center;gap:12px;min-width:0}section button{font-weight:bold;align-self:stretch}
 img{max-width:100%;display:block}small{font-size:14px}aside{margin-top:24px;border-top:1px solid #bbb;padding-top:16px}p{margin:6px 0}
 @media(max-width:840px){main{grid-template-columns:1fr}button{font-size:14px;padding:10px}}
 #sizes{display:flex;gap:6px;flex-wrap:wrap}button:focus-visible{border-color:transparent;outline:2px solid currentColor;outline-offset:2px}</style><header><h1>Сравнение эскизов</h1><nav><div id="sizes" role="group" aria-label="Размер"></div></nav></header><main></main><aside></aside>
 <script>
 const {sizes,report,images}=${payload},main=document.querySelector('main'),nav=document.querySelector('nav'),size={value:sizes[0]},bar=document.querySelector('#sizes'),aside=document.querySelector('aside')
 const modes=['Цвет','Без цвета','Шрифты','Без графики'],labels={faces:'гарнитуры',tones:'близкие цвета',swatches:'порядок акцентов',geometry:'расположение элементов',treatment:'оформление'}
 const single=${JSON.stringify(single)}
 let mode=0,zoom=single
 if(single)document.querySelector('h1').textContent='Эскиз '+single
 function add(parent,tag,txt){let e=document.createElement(tag);e.textContent=txt;parent.append(e);return e}
 for(const s of sizes)add(bar,'button',s.replace('x',' × ')).onclick=()=>{size.value=s;draw()}
 modes.forEach((m,i)=>add(nav,'button',m).onclick=()=>{mode=i;draw()})
 function draw(){
  main.replaceChildren();aside.replaceChildren()
  bar.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',size.value===sizes[i]))
  nav.querySelectorAll(':scope>button').forEach((b,i)=>b.setAttribute('aria-pressed',mode===i))
  main.classList.toggle('zoom',!!zoom)
  for(const s of report.states.filter(t=>t.size===size.value&&(!zoom||zoom===t.letter))){
   const box=add(main,'section',''),btn=add(box,'button',s.letter+(zoom?' · Все эскизы':' · Увеличить'))
   if(single)btn.hidden=true
   btn.onclick=()=>{zoom=zoom?'':s.letter;draw()}
   const img=add(box,'img','')
   img.alt='Эскиз '+s.letter
   img.src=images[s.image.replace('.png',mode===2?'-type.png':mode===3&&s.artCount?'-plain.png':'.png')]
   if(mode===1)img.style.filter='grayscale(1)'
   if(mode===2)add(box,'small',s.faces.join(' / '))
   if(mode===3&&!s.artCount)add(box,'small','Отдельная графика не отмечена')
   if(mode===0){
    const h=s.hierarchy
    add(box,'small','Заголовок / основной текст / действие · '+[h.heading,h.body,h.action].map(x=>x||'—').join(' / ')+' px')
    for(const c of s.colors)add(box,'small',(c.role||'Образец')+' · '+c.fill+' · текст '+c.ink)
   }
   if(s.visual){
    const v=s.visual
    if(mode===0)add(box,'small','Доля кадра · заголовок '+v.areas.title+'%, графика '+v.areas.art+'%, действие '+v.areas.action+'%')
    if(mode===0)add(box,'small','Частые цвета кадра · '+v.colors.map(t=>t.hex+' '+t.percent+'%').join(' / '))
    if(mode===2)add(box,'small','Строк в заголовке · '+v.titleLines+' · '+v.type)
    if(mode===3&&s.artCount)add(box,'small','Изменено пикселей при скрытии · '+v.artDelta+'%')
    for(const entry of v.contrast)if(entry.ratio!==null&&entry.ratio<entry.target)add(box,'small','Слабый контраст · '+entry.role+' · '+entry.ratio)
   }
   if(mode===0&&s.flow?.frames.length){
    const steps=add(box,'div','')
    const info=add(box,'small','')
    info.setAttribute('aria-live','polite')
    const show=(btn,f)=>{
     img.src=images[f.image]
     img.alt=s.letter+' · '+btn.textContent
     for(const b of steps.children)b.setAttribute('aria-pressed',String(b===btn))
     info.textContent=f.cluster?'От поля до действия '+f.cluster.inputToApply+' px, до результата '+f.cluster.inputToEffect+' px':''
     for(const c of f.checks||[])if(!c.pass)add(info,'p',c.check.selector+' · получено '+JSON.stringify(c.actual))
    }
    const first=add(steps,'button','Начало')
    first.onclick=()=>show(first,s)
    const names={draft:'Черновик',commit:'Сохранение',next:'Дальше',invalid:'Ошибка',undo:'Отмена',open:'Открытие',step:'Шаг'}
    s.flow.frames.forEach((f,i)=>{
     const btn=add(steps,'button',String(i+1)+' · '+(names[f.phase]||'Шаг'))
     btn.onclick=()=>show(btn,f)
    })
    show(first,s)
   }
   for(const err of s.flow?.errors||[])add(box,'small',err)
   if(s.nested)add(box,'small','Вложенные рамки · '+s.nested)
  }
  const entries=report.patterns.filter(t=>t.size===size.value)
  add(aside,'strong',single?'Сопоставь этот эскиз с каждым источником на обоих размерах':entries.length?'Что стоит сопоставить':'Сравни путь к действию и читаемость')
  for(const t of entries)add(aside,'p',t.pair+' · '+t.matches.map(x=>labels[x]).join(', '))
  for(const t of report.errors.filter(e=>e.size===size.value))add(aside,'p',(t.letter||'')+' '+t.msg)
 }
 addEventListener('keydown',e=>{if(e.key==='Escape'){zoom=single;draw()}})
 draw()
 </script></html>`
 fs.writeFileSync(path.join(request.output,single?single+'.html':'board.html'),viewer)
 }
}

