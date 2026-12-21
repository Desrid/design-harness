const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 try{
 const p=await b.newPage({viewport:{width:1366,height:900},offline:true})
 p.setDefaultTimeout(4500)
 const errs=[]
 p.on('pageerror',e=>errs.push(String(e)))
 await p.goto(pathToFileURL(process.argv[2]||'Desrid-Review-4.2.html').href)
 assert.equal(await p.locator('#task option').count(),3)
 assert.ok(await p.locator('#save').isDisabled())
 for(let i=0;i<3;i++){
  await p.selectOption('#task',String(i))
  for(let size=0;size<2;size++){
   if(size)await p.locator('#controls div button').last().click()
   const [w,h]=(await p.locator('#controls div button[aria-pressed=true]').innerText()).split(' × ').map(Number)
   await p.waitForTimeout(700)
   for(let j=0;j<3;j++){
    const box=p.locator('iframe').nth(j),frame=box.contentFrame()
    assert.equal(await box.getAttribute('sandbox'),'allow-scripts')
    assert.deepEqual(await frame.locator('body').evaluate(()=>[innerWidth,innerHeight]),[w,h])
    for(const action of ['act','next']){
     const btn=frame.locator('[data-test="'+action+'"]')
     await btn.waitFor()
     await btn.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
     await box.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
     await p.waitForTimeout(350)
     const outer=await box.boundingBox()
     const point=await btn.evaluate(el=>{const r=el.getBoundingClientRect();return [(r.x+r.width/2)/innerWidth,(r.y+r.height/2)/innerHeight]})
     const before=await frame.locator('body').innerHTML()
     console.log(i,size,j,action,Math.round(outer.y+outer.height*point[1]))
     await p.mouse.click(outer.x+outer.width*point[0],outer.y+outer.height*point[1])
     await p.waitForTimeout(300)
     assert.notEqual(await frame.locator('body').innerHTML(),before,'task '+i+' version '+j+' action '+action)
    }
   }
  }
  if(i===0)await p.locator('.vote').first().click()
  else await p.locator('#pick button').nth(i+2).click()
  console.log('Passed both sizes for task',i+1)
 }
 await p.reload()
 assert.match(await p.locator('#progress').innerText(),/3 из 3/)
 for(const width of [320,390,1280]){
  await p.setViewportSize({width,height:720})
  await p.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth)
 }
 const download=p.waitForEvent('download')
 await p.locator('#save').click()
 const f=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'))
 assert.deepEqual(Object.values(f.votes).map(v=>v.pick),['A','tie','reject'])
 assert.deepEqual(errs,[])
 console.log('OK: 36 actions, mobile layout, votes, tie, rejection, reload and export')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
