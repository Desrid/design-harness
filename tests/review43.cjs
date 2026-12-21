// Smoke-test the distributed HTML, including a restricted browser.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const url=pathToFileURL(process.argv[2]||'Desrid-Review-4.3.html').href
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 const errors=[]
 async function open(restricted){
  const p=await browser.newPage({offline:true,viewport:{width:1366,height:900}})
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(String(e)))
  await p.addInitScript(block=>{
   if(window!==window.top)return
   Object.defineProperty(navigator,'clipboard',{value:block?undefined:{writeText:async s=>window.copied=s}})
   if(block){
    Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}})
    window.addEventListener('message',e=>e.stopImmediatePropagation(),true)
   }
  },restricted)
  await p.goto(url)
  return p
 }
 try{
  const p=await open(false)
  assert.equal(await p.locator('#task option').count(),12)
  assert.ok(await p.locator('#summary').isHidden())
  assert.ok(await p.locator('#save').isDisabled())
  for(let i=0;i<12;i++){
   await p.selectOption('#task',String(i))
   for(let j=0;j<2;j++){
    if(j)await p.locator('#controls div button').last().click()
    await p.waitForFunction(()=>document.querySelectorAll('iframe[data-ready]').length===3)
    const [w,h]=(await p.locator('#controls div button[aria-pressed=true]').innerText()).split(' × ').map(Number)
    for(let n=0;n<3;n++){
     const box=p.locator('iframe').nth(n)
     assert.equal(await box.getAttribute('sandbox'),'allow-scripts')
     assert.deepEqual(await box.contentFrame().locator('body').evaluate(()=>[innerWidth,innerHeight]),[w,h])
     if(i===3){
      assert.ok(await box.contentFrame().locator('canvas').first().evaluate(c=>c.width>0&&c.height>0))
     }
    }
    await p.locator('#steps button').last().click()
    for(let k=0;k<3;k++){
     await p.locator('#steps button').nth(k).click()
     await p.waitForFunction(([w,h])=>[...document.querySelectorAll('.viewport img')].every(img=>
       !img.hidden&&img.complete&&img.naturalWidth===w&&img.naturalHeight===h),[w,h])
    }
   }
   await p.locator('#pick button').nth(i%5).click()
   if(!i){
    await p.fill('#why','Тест')
    await p.reload()
    assert.equal(await p.inputValue('#task'),'1')
   }
  }
  await p.reload()
  assert.match(await p.locator('#progress').innerText(),/12 из 12/)
  await p.click('#copy')
  const summary=await p.evaluate(()=>window.copied)
  assert.equal(summary.split('\n').length,12)
  assert.ok(summary.startsWith('1 — A (Тест)'))
  for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:720})
   await p.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth)
  }
  const download=p.waitForEvent('download')
  await p.click('#save')
  const file=await (await download).path()
  const ballot=JSON.parse(fs.readFileSync(file,'utf8'))
  assert.deepEqual(Object.values(ballot.votes).map(v=>v.pick).sort(),
    Array.from({length:12},(_,i)=>['A','B','C','tie','reject'][i%5]).sort())
  const q=await open(true)
  await q.setInputFiles('#file',file)
  await q.waitForFunction(()=>document.querySelector('#progress').innerText.includes('12 из 12'))
  assert.match(await q.innerText('#notice'),/Автосохранение недоступно/)
  await q.click('#copy')
  assert.equal(await q.inputValue('#summary'),summary)
  assert.ok(await q.locator('#summary').isVisible())
  await q.locator('#steps button').nth(1).click()
  assert.equal(await q.locator('.viewport img:visible').count(),3)
  await q.locator('#pick button').last().click()
  await q.selectOption('#task','11')
  await q.click('#advance')
  assert.equal(await q.inputValue('#task'),'0')
  assert.deepEqual(errors,[])
  console.log('OK: 72 live frames, 216 fallback images, votes, resume, copy, export, import and restrictions.')
 }finally{await browser.close()}
})().catch(err=>{console.error(err.stack.slice(0,600));process.exitCode=1})
