/* Build offline fallbacks from the existing anonymous browser captures. */
const fs=require('node:fs'),path=require('node:path')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
;(async()=>{
 const root=process.argv[2]
 const review=JSON.parse(fs.readFileSync(path.join(root,'screenjudge','review.json'),'utf8'))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 const frames={}
 try{
  const page=await browser.newPage({offline:true})
  for(const t of review.tasks)for(const [w,h] of t.sizes)for(const l of 'ABC')for(let step=0;step<3;step++){
   const key=t.id+l+'-'+w+'-'+step
   const raw=fs.readFileSync(path.join(root,'frames',key+'.png'))
   frames[key]=await page.evaluate(async({w,h,url})=>{
    const img=new Image()
    img.src=url
    await img.decode()
    if(img.naturalWidth!==w||img.naturalHeight!==h)throw Error('Size mismatch')
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    canvas.getContext('2d').drawImage(img,0,0)
    return canvas.toDataURL('image/webp',.88)
   },{w,h,url:'data:image/png;base64,'+raw.toString('base64')})
  }
 }finally{await browser.close()}
 const json=JSON.stringify({round:review.round,frames})
 fs.writeFileSync(path.join(root,'fallback.json'),json)
 console.log('Frames',Object.keys(frames).length,'bytes',json.length)
})().catch(err=>{console.error(err);process.exitCode=1})
