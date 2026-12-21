// Exercise a local gallery without touching any human ballots.
const assert=require('node:assert/strict')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const dir=join(__dirname,'..','evaluation','private','3.8')
const url=pathToFileURL(join(dir,'gallery.html')).href
const {round,tasks}=JSON.parse(readFileSync(join(dir,'judge','briefs.json'),'utf8'))
const norm=s=>s.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase()
async function main(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 const errors=[],warnings=[]
 try{
  const p=await b.newPage({viewport:{width:1500,height:1000}})
  p.setDefaultTimeout(3000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')warnings.push(m.text().slice(0,200))})
  await p.route(/^https?:/,r=>{errors.push('external');return r.abort()})
  await p.goto(url)
  assert.equal(await p.locator('#progress button').count(),24)
  for(const w of [360,768,1280,1920]){
   await p.setViewportSize({width:w,height:930})
   for(const i of [0,12,18,21]){
    await p.locator('#picker').selectOption(String(i))
    await p.locator('#stage iframe').first().waitFor()
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'outer overflow '+w+' '+i)
   }
  }
  await p.locator('#picker').selectOption('0')
  await p.locator('#mode button').nth(1).click()
  assert.equal(await p.locator('#stage iframe').count(),1)
  await p.locator('#actual').click()
  assert.equal(await p.locator('#actual').getAttribute('aria-pressed'),'true')
  await p.locator('#reset').click()
  await p.locator('#mode button').first().click()
  let completed=0
  for(const [i,t] of tasks.entries()){
   assert.equal(await p.locator('h1').innerText(),t.title)
   assert(await p.locator('#export').isDisabled())
   if(t.id>='19'){
    await p.locator('#mode button').nth(4).click()
    await p.frameLocator('iframe').locator('h1').waitFor()
    if(t.id>='22'){
     await p.locator('#mode button').nth(5).click()
     await p.frameLocator('iframe').locator('h1').waitFor()
    }
    await p.locator('#mode button').first().click()
   }
   for(const j of [0,1]){
    if(j)await p.locator('#sizes button').nth(j).click()
    for(const k of [0,1,2]){
     const f=p.frameLocator('iframe').nth(k)
     const act=f.locator('[data-test="act"]'), result=f.locator('[data-test="result"]')
     await act.waitFor()
     const dimensions=await act.evaluate(el=>[el.ownerDocument.defaultView.innerWidth,el.ownerDocument.defaultView.innerHeight])
     assert.deepEqual(dimensions,t.sizes[j])
     await act.click()
     await result.waitFor({state:'visible'})
     const target=norm(t.expect)
     if(!norm(await result.innerText()).includes(target))await result.evaluate((el,target)=>new Promise(resolve=>{
       const end=performance.now()+1500
       function poll(){if(el.innerText.normalize('NFKC').replace(/\s+/gu,' ').toLowerCase().includes(target)||performance.now()>end)resolve(true);else requestAnimationFrame(poll)}
       poll()
     }),target)
     assert(norm(await result.innerText()).includes(target),'wrong outcome '+t.id+' '+k+' '+j)
     completed++
    }
   }
   await p.locator('#options button').nth(i%5).click()
   await p.locator('#why').fill('Контроль '+t.id)
   if(i===0){await p.reload();assert.equal(await p.locator('#why').inputValue(),'Контроль 01')}
   if(i<23)await p.locator('#next').click()
  }
  const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('#export').click()])
  const v=JSON.parse(readFileSync(await dl.path(),'utf8'))
  assert.equal(v.round,round);assert.equal(Object.keys(v.votes).length,24)
  assert.equal(v.votes['24'].why,'Контроль 24')
  assert.deepEqual(errors,[])
  console.log('Verified',completed,'interactive views, navigation, responsive gallery, local autosave and export')
  if(warnings.length)console.log('Browser messages',warnings.length,[...new Set(warnings)].slice(0,4))
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
