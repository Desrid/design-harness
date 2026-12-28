// Separate from studio motion sampling: exercise interruption, real RAF and both preferences.
const assert=require('node:assert/strict')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 try{
  for(const [width,height] of [[390,844],[1280,800]]){
   const p=await b.newPage({viewport:{width,height},offline:true,reducedMotion:'no-preference'})
   const errors=[]
   p.on('pageerror',e=>errors.push(e.message))
   await p.goto(pathToFileURL(path.resolve(__dirname,'../examples/izgib/Izgib-5.1.html')).href)
   assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth))
   await p.locator('[data-test=act]').click()
   await p.waitForFunction(()=>mix>.05&&mix<.9)
   const result=await p.evaluate(()=>{
    let mid=mix
    document.querySelector('[data-test=next]').click()
    let reverse=from
    document.querySelector('[data-test=act]').click()
    return [mid,reverse,from,mix]
   })
   assert(result.every(x=>x===result[0]&&x>0&&x<1))
   await p.waitForFunction(()=>mix===1&&started===null)
   await p.locator('[data-test=next]').press('Enter')
   await p.waitForFunction(()=>mix===0&&started===null)
   await p.emulateMedia({reducedMotion:'reduce'})
   await p.waitForFunction(()=>reduce.matches)
   await p.locator('[data-test=act]').click()
   assert(await p.evaluate(()=>mix===1&&started===null&&buttons[1].getAttribute('aria-pressed')==='true'))
   await p.locator('[data-test=next]').click()
   assert(await p.evaluate(()=>mix===0&&started===null))
   assert.deepEqual(errors,[])
   await p.close()
  }
  console.log('OK: wave, knot, mid-transition reversal, keyboard and reduced motion at 390 and 1280.')
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
