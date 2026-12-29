// Offline browser regression for the actual delivery. Run from the project root.
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright')
const {monitor,settle}=require('../src/layers.cjs')
const {iconClearance,auditControls}=require('../src/spacing.cjs')
const {steps}=require('../examples/stress55/tested/qa.json')
const url=name=>pathToFileURL(path.resolve(__dirname,'../examples/stress55',name)).href

async function verifyLayout(page,label){
  assert.deepEqual(await auditControls(page),{},label)
  const edges=await page.evaluate(iconClearance)
  assert.deepEqual(edges,[],label+' '+JSON.stringify(edges.slice(0,3)))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),label)
}

async function popup(p,id,count){
  const button=p.locator('#'+id)
  const geometry=()=>button.evaluate(e=>{
    const rect=e.getBoundingClientRect(),svg=e.querySelector('svg').getBoundingClientRect(),s=getComputedStyle(e)
    return [rect.width,rect.height,rect.right-svg.right,s.outlineStyle,s.boxShadow,s.borderRightWidth]
  })
  const before=await geometry()
  await button.click()
  const after=await geometry()
  assert.deepEqual(after.slice(0,3),before.slice(0,3),id+' jumps')
  assert(after[2]>=12,id)
  assert.deepEqual(after.slice(3),['none','none','2px'])
  assert.equal(await button.getAttribute('aria-expanded'),'true')
  assert.equal(await p.locator('[role=option]').count(),count)
  assert.equal(await p.locator('[role=option][aria-selected=true]').count(),1)
  await verifyLayout(p,id+' open')
  await button.press('Escape')
  assert.equal(await p.locator('[role=listbox]').count(),0)
  assert(await button.evaluate(e=>document.activeElement===e))
  await button.press('Enter')
  await verifyLayout(p,id+' keyboard')
  await button.press('Tab')
  assert.equal(await p.locator('[role=listbox]').count(),0)
  await button.click()
  await p.mouse.click(1,1)
  assert.equal(await p.locator('[role=listbox]').count(),0)
}
async function calendar(p){
  const day=p.locator('#date'),sum=p.locator('#sum'),open=p.locator('#calendar')
  const box=p.locator('#date-panel')
  assert.equal(await sum.getAttribute('inputmode'),'numeric')
  assert.equal(await day.inputValue(),'11.01.2027')
  await sum.fill('612003')
  await verifyLayout(p,'CRM amount')
  await open.click()
  await verifyLayout(p,'calendar')
  const r=await box.boundingBox(),v=p.viewportSize()
  assert(r.x>=0&&r.y>=0&&r.x+r.width<=v.width&&r.y+r.height<=v.height)
  assert.equal(await box.locator('[aria-pressed=true]').getAttribute('data-day'),'2027-01-11')
  await box.locator('[data-shift="1"]').click()
  assert.equal(await box.locator('strong').innerText(),'Февраль 2027')
  await verifyLayout(p,'calendar February')
  await box.locator('[data-day="2027-02-11"]').click()
  assert.equal(await day.inputValue(),'11.02.2027')
  assert(await open.evaluate(e=>document.activeElement===e))
  await p.click('#commit')
  const text=(await p.innerText('#history')).replace(/\s/g,' ')
  assert(text.includes('612 003')&&text.includes('11.02.2027'))
  await p.click('#undo')
  assert.equal(await day.inputValue(),'11.01.2027')
  assert.equal(await sum.inputValue(),'612000')
  await day.fill('29.02.2027')
  await p.click('#commit')
  assert.equal(await day.getAttribute('aria-invalid'),'true')
  await day.fill('29.02.2028')
  await day.press('Alt+ArrowDown')
  assert.equal(await box.locator('[aria-pressed=true]').getAttribute('data-day'),'2028-02-29')
  await p.keyboard.press('ArrowRight')
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.day),'2028-03-01')
  await p.keyboard.press('Escape')
  assert.equal(await box.count(),0)
  assert.equal(await day.inputValue(),'29.02.2028')
  await open.press('Enter')
  await p.keyboard.press('PageDown')
  await p.keyboard.press('Enter')
  assert.equal(await day.inputValue(),'29.03.2028')
  await open.click()
  await box.locator('[data-day=""]').click()
  assert.equal(await day.inputValue(),'')
  await open.click()
  await box.locator('.dd-actions button').last().click()
  assert.match(await day.inputValue(),/^\d{2}\.\d{2}\.\d{4}$/)
  await sum.fill('-2')
  await p.click('#commit')
  assert.equal(await sum.getAttribute('aria-invalid'),'true')
  await p.click('#reset')
  assert.equal(await sum.inputValue(),'612000')
  await open.click()
  await p.click('#query')
  assert.equal(await box.count(),0)
  await verifyLayout(p,'CRM reset')
}
async function controls(p,key){
  if(key==='crm')await calendar(p)
  if(key==='trade'){
    for(const id of ['#price','#qty']){
      const f=p.locator(id),value=await f.inputValue()
      assert.equal(await f.getAttribute('inputmode'),'numeric')
      await f.fill('1e2')
      assert.match(await p.innerText('#err'),/целые/)
      await f.fill(value)
    }
  }
  if(key==='cut'||key==='beat'){
    const input=p.locator('input[type=range]').first()
    if(await input.count()){
      const before=await input.inputValue()
      await input.press(+before===+await input.getAttribute('max')?'ArrowLeft':'ArrowRight')
      assert.notEqual(await input.inputValue(),before)
      await verifyLayout(p,'slider keyboard')
      await p.reload()
      await p.evaluate(()=>document.fonts.ready)
    }
  }
}
async function crm(p){
  await popup(p,'filter',5)
  await p.locator('#filter').press('Enter')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  assert.equal(await p.locator('#filter').innerText(),'Контакт')
  assert.match(await p.locator('#total').innerText(),/^3 /)
  await p.click('#filter')
  await p.click('#filter-choices-0')
  assert.match(await p.locator('#total').innerText(),/^12 /)
  await popup(p,'owner',3)
  await p.click('#owner')
  await p.click('#owner-choices-1')
  await p.click('#commit')
  assert.match(await p.locator('#history').innerText(),/Олег Миронов/)
  await p.click('#undo')
  assert.equal(await p.locator('#owner').innerText(),'Ирина Орлова')
}

async function gallery(browser,classic){
  const p=await browser.newPage({viewport:{width:1280,height:720},offline:true})
  try{
    p.setDefaultTimeout(4000)
    await p.goto(url('Stress-18.html'))
    await p.evaluate(async()=>{await document.fonts.ready;scrollTo(0,515)})
    const trigger=p.locator('[data-open="3"]')
    await trigger.click({trial:true})
    await settle(p,40)
    const y=await p.evaluate(()=>scrollY)
    assert(y>0)
    const handle=await p.evaluateHandle(monitor,['header','#row1'])
    await verifyLayout(p,'gallery')
    await trigger.click()
    await p.frameLocator('#frame').locator('#subject').waitFor()
    await verifyLayout(p,'viewer')
    await p.hover('#restart')
    await p.locator('[role=tooltip]').waitFor()
    await p.mouse.move(1,1)
    await popup(p,'list',6)
    await popup(p,'size',3)
    await p.click('#list')
    await p.click('#list-choices-3')
    const frame=p.frameLocator('#frame')
    await frame.locator('#filter').click()
    await frame.locator('[role=listbox]').waitFor()
    await verifyLayout(p,'embedded CRM')
    await p.keyboard.press('Escape')
    await frame.locator('[role=listbox]').waitFor({state:'detached'})
    assert(await p.locator('#back').isVisible())
    await frame.locator('#calendar').click()
    await frame.locator('.dd-cal').waitFor()
    await verifyLayout(p,'embedded CRM calendar')
    await p.keyboard.press('Escape')
    await frame.locator('.dd-cal').waitFor({state:'detached'})
    assert(await p.locator('#back').isVisible())
    await p.click('#list')
    await p.click('#list-choices-1')
    await frame.locator('#subject').waitFor()
    await p.click('[data-mode="1"]')
    await p.frameLocator('#frame').locator('#subject').waitFor()
    await p.click('#back')
    await settle(p,100)
    const c=await handle.evaluate(m=>m.snapshot(true))
    await handle.dispose()
    assert.equal(c.beforeGutter>0,classic,'Unexpected scrollbar mode')
    assert(!c.missing&&c.maxDelta<=0.5,JSON.stringify(c))
    assert.equal(await p.evaluate(()=>scrollY),y)
    assert(await trigger.evaluate(el=>el===document.activeElement))
  }finally{await p.close()}
}

async function prototype(browser,key,variant){
  const p=await browser.newPage({offline:true})
  try{
    p.setDefaultTimeout(4000)
    for(const [width,height] of [[1280,720],[1440,900],[1920,1080]]){
      await p.setViewportSize({width,height})
      await p.goto(url('tested/'+key+'-'+variant+'.html'))
      await p.evaluate(()=>document.fonts.ready)
      await controls(p,key)
      if(key==='crm')await crm(p)
      for(const action of [null,...steps[key]]){
        if(action){
          await p.locator(action.selector).click()
          for(const {selector,text} of action.checks)
            assert((await p.locator(selector).innerText()).replace(/\s+/g,' ').includes(text),key+' '+selector)
        }
        await verifyLayout(p,[key,variant,width,action?.selector].join(' '))
      }
      if(width===1280&&key==='crm'&&variant==='C'){
        const list=p.locator('section')
        const y=await list.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop})
        assert(y>0)
        const handle=await p.evaluateHandle(monitor,[])
        await p.click('#deal11')
        await settle(p,80)
        const cycle=await handle.evaluate(m=>m.snapshot(true))
        await handle.dispose()
        assert.equal(await list.evaluate(el=>el.scrollTop),y)
        assert.equal(cycle.maxDelta,0,JSON.stringify(cycle))
      }
    }
  }finally{await p.close()}
}

;(async()=>{
  for(const classic of [true,false]){
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
      ...(classic?{ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']}:{})})
    try{
      await gallery(browser,classic)
      for(const key of Object.keys(steps))
        await Promise.all(Array.from('ABC',v=>prototype(browser,key,v)))
      console.log('OK',classic?'classic':'overlay','gallery, CRM list, 18 variants at 3 sizes')
    }finally{await browser.close()}
  }
})().catch(err=>{console.error(err);process.exitCode=1})
