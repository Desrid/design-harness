const {chromium}=require('playwright'),fs=require('fs'),{pathToFileURL}=require('url'),path=require('path'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 try{
 const p=await b.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:375,height:812}})
 p.setDefaultTimeout(4000)
 const err=[]
 p.on('pageerror',e=>err.push(e.message))
 await p.goto(pathToFileURL(path.resolve(__dirname,'Plast-Light.html')).href)
 const tap=async(sel)=>p.locator(sel).first().tap()
 await tap('.menu');await tap('nav a[href="#gallery"]')
 await tap('[data-action=thumb][data-id="2"]')
 await tap('.plate')
 await tap('[data-action=next]')
 await tap('[data-action=close]')
 await p.waitForSelector('.plate[data-id="3"]')
 await tap('.gdetail a')
 await tap('.topic .cta')
 await tap('.slot .cta')
 await p.locator('#reserve').waitFor()
 await p.goBack()
 await p.waitForSelector('#course')
 await tap('.brand')
 await p.waitForSelector('.wheel')
 await p.mouse.move(160,194);await p.mouse.down();await p.mouse.move(270,315,{steps:10});await p.mouse.up()
 assert(await p.locator('.wheel').evaluate(c=>c.style.getPropertyValue('--turn').includes('rad')))
 const n=await p.evaluate(async()=>{
  const sizes=[]
  for(const k of ['A','B']){
   const item=document.createElement('i');item.className='atlas'+k;document.body.append(item)
   let i=new Image();i.src=getComputedStyle(item).backgroundImage.slice(5,-2);await i.decode()
   sizes.push([i.width,i.height]);item.remove()
  }
  return sizes
 })
 assert.deepEqual(err,[]);console.log('Touch, gallery, lesson, booking, back, rotation OK. Atlases:',n)
 }finally{await b.close()}
})().catch(err=>{console.error(err.stack?.slice(0,440));process.exit(1)})
