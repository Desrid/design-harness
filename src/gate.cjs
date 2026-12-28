// Runs only against the local page under review. Actions must be explicitly declared.
async function openDelivery(page, request) {
  await page.goto(pathToFileURL(request.page).href)
  for (const selector of request.gate?.entry||[]) await page.locator(selector).click()
  await page.evaluate(async()=>{await document.fonts.ready})
}

function uiInventory(){
  const elements=[]
  function collect(root){
    for(const el of root.querySelectorAll('*')){
      if(el.shadowRoot) collect(el.shadowRoot)
      if(el.getClientRects().length && getComputedStyle(el).visibility==='visible')elements.push(el)
    }
  }
  collect(document)
  const control='button,a[href],input,textarea,select,summary,[role=button],[role=tab],[role=combobox],[role=switch]'
  const name=e=>e.id?'#'+e.id:e.localName
  const native=[],icons=[],controls=[],ends=[]
  for(const e of elements){
    if(e.matches(control)){
      controls.push(name(e))
      if(e.localName==='select'&&getComputedStyle(e).appearance!=='base-select')native.push(name(e))
      for(const icon of e.querySelectorAll('svg[aria-hidden="true"],svg[data-icon]')){
        const r=icon.getBoundingClientRect()
        if(r.width && r.height && (![16,24,32].includes(r.width)||r.width!==r.height))
          icons.push({control:name(e),width:r.width,height:r.height})
      }
    }
    if(e.matches('h1,h2,h3,h4,h5,h6,[role=heading]')&&/[\p{L}]\.$/u.test(e.innerText.trim()))ends.push(name(e))
  }
  return {native,icons,controls,ends,layers:!!document.querySelector('dialog[open],dialog:not(:empty),[role=dialog],[popover],[aria-haspopup=dialog]'),
    overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1}
}

async function inventory(page){
  const data=await page.evaluate(uiInventory)
  const probe=await page.evaluate(uiProbe)
  const hit=await page.evaluate(ui_interaction.touchAudit,24)
  data.hit={small:hit.targets,covered:hit.covered}
  data.review={}
  for(const [key,list] of Object.entries(probe)){
    if(Array.isArray(list)&&list.length&&/^(possible|missingImage)/.test(key))data.review[key]=list.length
  }
  return data
}

function checkInventory(data,fail,cfg){
  if(data.overflow)fail('spacing','horizontal-overflow')
  if(data.native.length&&!cfg.systemSelect)fail('controls','system-select',data.native)
  if(data.icons.length)fail('icons','icon-size',data.icons)
  if(data.ends.length)fail('copy','heading-stop',data.ends)
  if(data.hit.covered.length)fail('controls','covered-control',data.hit.covered)
  if(data.layers&&!cfg.layers)fail('stability','missing-layer-cycle')
}

// Record separate keyboard and pointer states. No arbitrary form submissions.
async function controlCheck(page,selector) {
  const target=page.locator(selector)
  await target.hover()
  const stats=()=>target.evaluate(e=>{
    const s=getComputedStyle(e)
    const border=['Top','Bottom','Left','Right'].some(k=>parseFloat(s['border'+k+'Width'])>0)
    const outline=parseFloat(s.outlineWidth)>0&&s.outlineStyle!=='none'
    const spread=s.boxShadow.split(/,(?![^(]*\))/).some(v=>{
      const n=v.match(/-?[\d.]+px/g)||[]
      return n.length>=4&&parseFloat(n[3])>0&&parseFloat(n[2])<1
    })
    return {border,outline,spread,double:[border,outline,spread].filter(Boolean).length>1,
      focused:e===e.getRootNode().activeElement,keyboard:e.matches(':focus-visible'),
      paint:[s.borderColor,s.backgroundColor,s.color,s.outline,s.boxShadow,s.textDecoration]}
  })
  const hover=await stats()
  await target.click()
  await page.waitForTimeout(120)
  const pointer=await stats()
  const expanded=await target.getAttribute('aria-expanded')
  const menu=expanded==='true'&&await target.evaluate(e=>e.matches('[aria-haspopup=menu],[aria-haspopup=listbox],[role=combobox]'))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(80)
  const escaped=!menu||await target.evaluate(e=>e.getAttribute('aria-expanded')==='false'&&e.getRootNode().activeElement===e)
  return {selector,hover,pointer,menu,escaped}
}

async function tabCheck(page,selector){
  const el=page.locator(selector)
  const paint=()=>el.evaluate(e=>{
    const s=getComputedStyle(e)
    return [s.borderColor,s.backgroundColor,s.color,s.outline,s.boxShadow,s.textDecoration].join('|')
  })
  const initial=await paint()
  for(let n=0;n<100;n++){
    await page.keyboard.press('Tab')
    if(await el.evaluate(e=>e===e.getRootNode().activeElement)){
      await page.waitForTimeout(160)
      return {reached:true,changed:initial!==await paint()}
    }
  }
  return {reached:false,changed:false}
}

async function gateRun(browser,request) {
  const cfg=request.gate,report={schema:'desrid-acceptance/1',rules:request.rules,source:request.source,
    checks:[],blockers:[],config:cfg,files:[]}
  const seen=new Set()
  const fail=(size,rule,code,data)=>{
    const id=JSON.stringify([size,rule,code,data])
    if(!seen.has(id)){seen.add(id);report.blockers.push({size,rule,code,data})}
  }
  const run=async(b,size,mode)=>{
    const [width,height]=size.split('x').map(Number),viewport={width,height}
    const row={size,mode,controls:[]}
    report.checks.push(row)
    const problem=(...args)=>fail(size,...args)
    const ctx=await b.newContext({viewport,offline:true,locale:'ru-RU',reducedMotion:'no-preference'})
    const page=await ctx.newPage()
    page.setDefaultTimeout(3500)
    page.on('pageerror',()=>problem('meaning','script-error'))
    await ctx.route(/^https?:/,r=>{problem('meaning','remote-dependency');return r.abort()})
    async function load(){
      await openDelivery(page,request)
      await page.waitForTimeout(160)
    }
    try{
      await load()
      row.inventory=await inventory(page)
      checkInventory(row.inventory,problem,cfg)
      row.gutter=await page.evaluate(()=>innerWidth-document.documentElement.clientWidth)
      if(mode==='classic'){
        if(cfg.spacing){
          const file=size+'-spacing.png'
          row.spacing=await ui_spacing.auditSpacing(page,viewport,cfg.spacing,path.join(request.output,file))
          if(!row.spacing.groups.length)problem('spacing','missing-group')
          for(const g of row.spacing.groups)if(g.issue)problem('spacing',g.issue,g.name)
          for(const v of row.spacing.visibility)if(v.issue)problem('spacing',v.issue,v.index)
          report.files.push(file.replace('.png','.spacing.svg'))
        }else problem('spacing','missing-spacing')
        if(row.inventory.controls.length&&!cfg.controls?.length)problem('controls','missing-pointer-tab')
        for(const selector of cfg.controls||[]){
          await load()
          const keyboard=await tabCheck(page,selector)
          await load()
          const pointer=await controlCheck(page,selector)
          row.controls.push({...pointer,keyboard})
          if(!keyboard.reached)problem('controls','tab-unreachable',selector)
          if(pointer.hover.double||pointer.pointer.double)problem('controls','double-ring',selector)
          if(!pointer.escaped)problem('controls','escape-or-focus',selector)
          if(!keyboard.changed)problem('controls','no-visible-tab-style',selector)
        }
      }
      if(cfg.layers){
        await load()
        // A short document must exercise the same real browser gutter as a long one.
        if(mode==='classic')await page.addStyleTag({content:'body{min-height:calc(100vh + 128px)!important}'})
        row.layers=await ui_layers.auditLayers(page,cfg.layers)
        if(mode==='classic'&&!row.layers.classicCovered)problem('stability','classic-not-exercised')
        for(const c of row.layers.rows){
          if(mode==='overlay'&&c.cycle.beforeGutter!==0)problem('stability','overlay-not-exercised')
          if(c.shifted||!c.restored)problem('stability','layer-shift',{name:c.name,mode,delta:c.maxDelta})
          if(!c.focusReturned)problem('controls','focus-not-restored',c.name)
        }
      }
    }catch(e){problem('meaning','incomplete-run',{mode,message:e.message.slice(0,250)})}
    finally{await ctx.close()}
  }
  const classic=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
    ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']})
  try{
    for(const size of request.sizes){
      await run(classic,size,'classic')
      await run(browser,size,'overlay')
    }
  }finally{await classic.close()}
  return report
}

