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
  const icons=[],controls=[],ends=[]
  for(const e of elements){
    if(e.matches(control)){
      controls.push(name(e))
      for(const icon of e.querySelectorAll('svg[aria-hidden="true"],svg[data-icon]')){
        const r=icon.getBoundingClientRect()
        if(r.width && r.height && (![16,24,32].includes(r.width)||r.width!==r.height))
          icons.push({control:name(e),width:r.width,height:r.height})
      }
    }
    if(e.matches('h1,h2,h3,h4,h5,h6,[role=heading]')&&/[\p{L}]\.$/u.test(e.innerText.trim()))ends.push(name(e))
  }
  return {icons,controls,ends,layers:!!document.querySelector('dialog[open],dialog:not(:empty),[role=dialog],[popover],[aria-haspopup=dialog]'),
    overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1}
}

async function inventory(page,required){
  const data=await page.evaluate(uiInventory)
  data.controlsIssues=await ui_spacing.auditControls(page,required)
  data.native=data.controlsIssues['system-select']||[]
  data.iconInsets=await page.evaluate(ui_spacing.iconClearance)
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
  for(const [code,items] of Object.entries(data.controlsIssues))fail('controls',code,items)
  if(data.icons.length)fail('icons','icon-size',data.icons)
  if(data.iconInsets.length)fail('spacing','icon-edge',data.iconInsets)
  if(data.ends.length)fail('copy','heading-stop',data.ends)
  if(data.hit.covered.length)fail('controls','covered-control',data.hit.covered)
  if(data.layers&&!cfg.layers)fail('stability','missing-layer-cycle')
}

// Record separate keyboard and pointer states. No arbitrary form submissions.
async function controlCheck(page,selector,inspectEdges) {
  const target=page.locator(selector)
  await target.click({trial:true})
  const seeded=await target.evaluate(ui_layers.seedScroll)
  await target.hover()
  await ui_layers.settle(page,160)
  await inspectEdges('hover')
  const stats=()=>target.evaluate(e=>{
    const s=getComputedStyle(e)
    return {focused:e===e.getRootNode().activeElement,keyboard:e.matches(':focus-visible'),
      paint:[s.borderColor,s.backgroundColor,s.color,s.outline,s.boxShadow,s.textDecoration]}
  })
  const hover=await stats()
  const watcher=await page.evaluateHandle(ui_layers.monitor,[])
  try{
    await target.click()
    await ui_layers.settle(page,250)
    await inspectEdges('click')
    const pointer=await stats()
    const choice=await target.evaluate(e=>e.matches('[role=combobox],[aria-haspopup=listbox],[data-calendar]'))
    const expanded=await target.getAttribute('aria-expanded')
    const menu=expanded==='true'&&await target.evaluate(e=>e.matches('[aria-haspopup=menu],[aria-haspopup=listbox],[role=combobox],[data-calendar]'))
    await page.keyboard.press('Escape')
    await ui_layers.settle(page,250)
    await inspectEdges('escape')
    const escaped=!menu||await target.evaluate(e=>e.getAttribute('aria-expanded')==='false'&&e.getRootNode().activeElement===e)
    const cycle=await watcher.evaluate(m=>m.snapshot(true))
    return {selector,hover,pointer,choice,menu,escaped,seeded,cycle}
  }finally{await watcher.dispose()}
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
    const inspectEdges=async state=>{
      for(const [code,items] of Object.entries(await ui_spacing.auditControls(page)))
        problem('controls',code,{state,mode,items})
      const edges=await page.evaluate(ui_spacing.iconClearance)
      if(edges.length)problem('spacing','icon-edge',{state,mode,edges})
    }
    page.setDefaultTimeout(3500)
    page.on('pageerror',()=>problem('meaning','script-error'))
    await ctx.route(/^https?:/,r=>{problem('meaning','remote-dependency');return r.abort()})
    async function load(){
      await openDelivery(page,request)
      await page.waitForTimeout(160)
    }
    try{
      await load()
      row.inventory=await inventory(page,cfg.controls||[])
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
      }
      for(const selector of cfg.controls||[]){
        await load()
        const keyboard=mode==='classic'?await tabCheck(page,selector):null
        if(keyboard?.reached){
          await inspectEdges('tab '+selector)
          const target=page.locator(selector)
          if(await target.evaluate(e=>e.matches('[role=combobox],[aria-haspopup=listbox],[data-calendar]'))){
            await page.keyboard.press(await target.evaluate(e=>e.hasAttribute('data-calendar'))?'Enter':'ArrowDown')
            await ui_layers.settle(page,200)
            await inspectEdges('keyboard open '+selector)
            keyboard.opened=await target.getAttribute('aria-expanded')==='true'
            if(!keyboard.opened)problem('controls','keyboard-choice-not-opened',selector)
            await page.keyboard.press('Escape')
            await ui_layers.settle(page,200)
            await inspectEdges('keyboard escape '+selector)
            keyboard.returned=await target.evaluate(e=>e.getAttribute('aria-expanded')==='false'&&e.getRootNode().activeElement===e)
            if(!keyboard.returned)problem('controls','keyboard-escape-or-focus',selector)
          }
        }
        await load()
        const pointer=await controlCheck(page,selector,state=>inspectEdges(state+' '+selector))
        row.controls.push({...pointer,keyboard})
        if(pointer.cycle.maxDelta>0.5)problem('stability','scroll-jump',{selector,mode,cycle:pointer.cycle})
        if(keyboard&&!keyboard.reached)problem('controls','tab-unreachable',selector)
        if(pointer.choice&&!pointer.menu)problem('controls','choice-not-opened',selector)
        if(!pointer.escaped)problem('controls','escape-or-focus',selector)
        if(keyboard&&!keyboard.changed)problem('controls','no-visible-tab-style',selector)
      }
      if(cfg.layers){
        await load()
        // A short document must exercise the same real browser gutter as a long one.
        if(mode==='classic')await page.addStyleTag({content:'body{min-height:calc(100vh + 128px)!important}'})
        row.layers=await ui_layers.auditLayers(page,cfg.layers,false,name=>inspectEdges('layer '+name))
        if(mode==='classic'&&!row.layers.classicCovered)problem('stability','classic-not-exercised')
        for(const c of row.layers.rows){
          if(mode==='overlay'&&c.cycle.beforeGutter!==0)problem('stability','overlay-not-exercised')
          if(c.shifted||!c.restored)problem('stability','layer-shift',{name:c.name,mode,delta:c.maxDelta,missing:c.cycle.missing,nested:c.cycle.nested})
          if(!c.focusReturned)problem('controls','focus-not-restored',c.name)
        }
      }
      // Replay only declared local actions. Let Playwright reveal the target
      // before measuring so its own auto-scroll is outside the observed cycle.
      if(request.steps?.length){
        await load()
        row.transitions=[]
        for(const [i,step] of request.steps.entries()){
          const target=page.locator(step.selector)
          if(!step.action||step.action==='click')await target.click({trial:true})
          else await target.scrollIntoViewIfNeeded()
          await ui_layers.settle(page,0)
          const watcher=await page.evaluateHandle(ui_layers.monitor,[])
          try{
            await performStep(page,step)
            await ui_layers.settle(page,350)
            if(request.six)await readStep(page,step,message=>problem('meaning','flow-check',{step:i+1,message}))
            const cycle=await watcher.evaluate(m=>m.snapshot(true))
            row.transitions.push({step:i+1,cycle})
            if(cycle.maxDelta>0.5)problem('stability','scroll-jump',{step:i+1,mode,cycle})
            await inspectEdges('step '+(i+1))
          }finally{await watcher.dispose()}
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

