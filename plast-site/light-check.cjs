const {chromium}=require('playwright'),fs=require('fs'),{pathToFileURL}=require('url'),path=require('path'),assert=require('node:assert/strict')
;(async()=>{
let b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try{
let p=await b.newPage({offline:true,viewport:{width:1440,height:900},reducedMotion:'reduce'})
p.setDefaultTimeout(3600)
let err=[]
p.on('pageerror',e=>err.push(e.message));const file=pathToFileURL(path.resolve(__dirname,'Plast-Light.html')).href
await p.goto(file);await p.waitForTimeout(300)
const go=async k=>{await p.evaluate(k=>{location.hash=k},k);await p.waitForFunction(k=>active===k, k)}
const click=async q=>p.locator(q).first().click()
const act=async k=>click('[data-action='+k+']')
const inspect=async(k,w)=>{
const r=await p.evaluate(()=>{let a=[]
if(innerWidth<document.documentElement.scrollWidth)a.push('window')
const art=document.querySelector('.print')?.getBoundingClientRect()
if(art&&(art.left<-.5||art.right>innerWidth+.5))a.push('poster')
for(let e of document.querySelectorAll('h1,h2,h3,.hero,.heroSlots,.event,.summary,.slot,.calendar,.card,.homeAction,.bar,button,.cta,.work,.facts,.details,input,main,header,footer,.print,.split,.topic,.booking,.schedule,.caption,.foot,.address')){
 if(e.offsetWidth&&e.clientWidth+3<e.scrollWidth&&!e.matches('.print,.hero'))a.push([e.className||e.tagName,e.scrollWidth-e.clientWidth])
}
if(document.querySelector('.hero')&&document.querySelector('.hero').getBoundingClientRect().bottom>innerHeight+1)a.push('hero height')
return a})
if(r.length)err.push([w,k,r])
}
for(const [width,height] of [[320,600],[360,740],[390,844],[412,892],[540,830],[760,920],[768,1024],[820,1000],[990,700],[1024,768],[1231,720],[1280,640],[1440,900],[1920,1080]]){
 await p.setViewportSize({width,height})
 for(let k of ['home','classes','lesson/0','lesson/4','dates','book/1/2027-05-17/19','gallery','about','contacts']){
  await go(k);await inspect(k,width)
  if(k==='home'){await p.evaluate(()=>times(true));await inspect('slots',width);await p.evaluate(()=>times(false))}
 }
}
console.log('Responsive:',JSON.stringify(err))
for(let width of [390,1280]){
 await p.setViewportSize({width,height:width===390?844:720})
 await go('home')
 if(await p.locator('#hours').isVisible())await act('hide')
 await act('show');await p.keyboard.press('Escape');assert(await p.locator('#hours').isHidden())
 await act('show');await click('#hours a')
 await p.locator('#reserve').waitFor()
 await click('.summary a')
 await p.waitForSelector('#course')
 for(let i=0;i<6;i++){
  await p.selectOption('#course',String(i))
  assert((await p.locator('.slot .cta').count())>0,'no open hour '+i)

  await p.locator('[data-action=month]:enabled').first().click()
  assert((await p.locator('.slot .cta').count())>0,'no other month '+i)
 }
 await go('dates/all/2027-05-17')
 await p.locator('.slot .cta').last().click()
 await p.waitForSelector('#reserve')
 await act('more');assert.equal(await p.locator('#price').textContent(),'5 200 ₽')
 await click('#reserve .cta');assert(await p.locator('#reserve').isVisible())
 await p.fill('#name','Тест');await p.fill('#email','test@example.com')
 await click('#reserve .cta');await p.waitForSelector('.ticket')
 assert((await p.locator('.ticket').innerText()).includes('5 200 ₽'))
 await go('gallery');await click('[data-action=collection][data-id="2"]')
 await act('view');await p.keyboard.press('ArrowRight');await act('prev')
 await click('dialog a');await p.waitForSelector('.topic');assert(await p.locator('dialog').isHidden())
 await go('classes');await click('[data-action=filter][data-id="2"]')
 assert.equal(await p.locator('.card').count(),2);await click('.card');await p.waitForSelector('.topic')
 await p.goBack();await p.waitForSelector('.catalog');assert.equal(await p.locator('.card').count(),2)
 await go('contacts');await click('[data-action=path][data-id="1"]');assert((await p.locator('.address').innerText()).includes('Велопарковка'))
 if(width<760){await act('menu');await click('nav a[href="#about"]');await p.waitForSelector('.studioIntro')}
 console.log('Passed routes',width)
}
assert.deepEqual(err,[])
}finally{await b.close()}
})().catch(err=>{console.error(err.stack?.slice(0,600));process.exit(1)})
