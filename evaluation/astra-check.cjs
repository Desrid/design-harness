// Offline checks for the real, anonymized text ballot and the three desktop prototypes.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {readFileSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const root=join(__dirname,'private','astra63')
const url=file=>pathToFileURL(join(root,file)).href
const load=file=>JSON.parse(readFileSync(join(root,file),'utf8'))

async function checkBallot(page){
  const {tasks,round}=load('review.json')
  assert.equal(tasks.length,24)
  await page.goto(url('review.html'))
  for(const width of [360,768,1280]){
    await page.setViewportSize({width,height:800})
    for(let i=0;i<tasks.length;i++){
      const task=tasks[i]
      await page.locator('nav button').nth(i).click()
      assert.equal(await page.locator('h1').textContent(),task.title)
      assert.deepEqual(await page.locator('article p').allTextContents(),Object.values(task.answers))
      assert.equal(await page.locator('article fieldset').count(),6)
      assert(await page.locator('#save').isDisabled())
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width+' on '+task.id)
    }
  }
  console.log(round,'24 x 3 answers, 6 checks per page, three widths, partial export disabled')
}

async function inspect(page){
  await page.setViewportSize({width:1520,height:1140})
  await page.goto(url('interfaces.html'))
  for(const label of 'ABC'){
    await page.locator('nav button',{hasText:label}).click()
    const frame=page.frameLocator('iframe')
    await frame.getByText(/Склад Северный/).first().waitFor()
    console.log(label,(await frame.locator('body').ariaSnapshot()).slice(0,950))
  }
}

const requests=[
  ['1048','Склад Северный','09:00','Просрочена','Елена Миронова'],
  ['1051','Школа № 18','10:30','В работе','Иван Левин'],
  ['1053','Архив на Лесной','11:15','Назначена','Антон Белый'],
  ['1055','Корпус Б','12:00','Назначена','Елена Миронова'],
  ['1058','Депо','13:15','В работе','Иван Левин'],
  ['1060','Галерея','14:30','Назначена','Антон Белый']
]
const norm=s=>s.replace(/\s+/gu,' ').trim()
async function checkDesk(page){
  await page.setViewportSize({width:1540,height:1150})
  await page.goto(url('interfaces.html'))
  const checks=[]
  for(const [width,height] of [[1280,600],[1440,900]]){
    if(width===1440)await page.locator('#size').click()
    for(const label of 'ABC'){
      await page.locator('nav button',{hasText:label}).click()
      const frame=page.frameLocator('iframe'), rows=frame.locator('tbody tr:visible')
      await rows.nth(5).waitFor()
      const dimensions=await frame.locator('body').evaluate(el=>({
        width:el.ownerDocument.defaultView.innerWidth,height:el.ownerDocument.defaultView.innerHeight,
        overflow:el.ownerDocument.documentElement.scrollWidth>el.ownerDocument.defaultView.innerWidth,
        lastRowBottom:Math.ceil(el.querySelector('tbody tr:last-child').getBoundingClientRect().bottom)
      }))
      assert.equal(dimensions.width,width)
      assert.equal(dimensions.height,height)
      const result={label,...dimensions,filters:0,opened:0,fields:0,restored:0,focus:0,escapeFallback:[]}
      const verifyRows=async expected=>{
        const content=(await rows.allInnerTexts()).map(norm)
        assert.equal(content.length,expected.length)
        for(const row of expected)assert(content.some(line=>row.every(value=>line.includes(value))),row[0])
      }
      await verifyRows(requests)
      for(const status of ['Просрочена','В работе','Назначена','Все']){
        const selected=frame.getByRole('button',{name:new RegExp('^'+status)})
        await selected.click()
        const subset=requests.filter(r=>status==='Все'||r[3]===status)
        await verifyRows(subset)
        assert.equal(await selected.getAttribute('aria-pressed'),'true')
        result.filters++
        for(const row of subset){
          const button=rows.filter({hasText:row[0]}).getByRole('button')
          if(status==='Все')await button.press('Enter')
          else await button.click()
          const dialog=frame.getByRole('dialog')
          const content=norm(await dialog.innerText())
          result.opened++
          for(const cell of row){assert(content.includes(cell),cell);result.fields++}
          if(status==='Все'){
            await dialog.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
            await page.keyboard.press('Escape')
            try{await dialog.waitFor({state:'hidden',timeout:650})}
            catch{result.escapeFallback.push(row[0]);await dialog.getByRole('button',{name:/списку/i}).click()}
          }
          else await dialog.getByRole('button',{name:/списку/i}).click()
          await dialog.waitFor({state:'hidden'})
          await verifyRows(subset)
          assert.equal(await selected.getAttribute('aria-pressed'),'true')
          result.restored++
          if(await button.evaluate(el=>el===el.ownerDocument.activeElement))result.focus++
        }
      }
      checks.push(result)
      console.log(JSON.stringify(result))
    }
  }
  writeFileSync(join(root,'desk-checks.json'),JSON.stringify(checks,null,2))
}

async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  const errors=[]
  try{
    const page=await browser.newPage({deviceScaleFactor:1})
    page.setDefaultTimeout(3000)
    page.on('pageerror',e=>errors.push(String(e)))
    await page.route(/^https?:/,route=>{errors.push('external request');return route.abort()})
    if(process.argv[2]==='inspect')await inspect(page)
    else if(process.argv[2]==='desk')await checkDesk(page)
    else await checkBallot(page)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
