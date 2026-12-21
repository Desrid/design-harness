const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 const p=await b.newPage({offline:true})
 const errors=[]
 p.on('pageerror',e=>errors.push(String(e)))
 try{
  await p.goto(pathToFileURL('examples/plast/Plast-5.0.html').href)
  const act=p.locator('[data-test=act]'),back=p.locator('[data-test=next]')
  for(const [width,height] of [[320,608],[360,740],[390,844],[768,1024],[861,690],[1024,620],[1101,680],[1280,720],[1440,900],[1920,1080]]){
   await p.setViewportSize({width,height})
   await p.reload()
   await p.keyboard.press('Tab')
   assert.ok(await act.evaluate(e=>e===document.activeElement))
   await p.keyboard.press('Enter')
   assert.ok(await back.isVisible())
   await p.keyboard.press('Enter')
   assert.equal(await p.locator('#chosen').innerText(),'12:00')
   await p.keyboard.press('Escape')
   assert.ok(await act.evaluate(e=>e===document.activeElement))
   await act.click()
   await p.getByRole('button',{name:'16:00'}).click()
   await back.click()
   assert.equal(await p.locator('#chosen').innerText(),'16:00')
   const issues=await p.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,
     document.querySelector('.details').getBoundingClientRect().bottom>innerHeight,
     [...document.querySelectorAll('button,.facts,.choose')].some(e=>e.scrollWidth-e.clientWidth>1)])
   assert.deepEqual(issues,[false,false,false],width+'px '+issues)
  }
  assert.deepEqual(errors,[])
  console.log('OK: 10 viewports, slots, keyboard, Escape, click, return, width and visibility.')
 }finally{await b.close()}
})().catch(err=>{console.error(err.message);process.exitCode=1})
