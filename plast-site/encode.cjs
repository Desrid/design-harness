const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 try{
 const p=await b.newPage({offline:true})
 for(const k of ['A','B']){
  const src=fs.readFileSync(path.join(__dirname,k+'.base64'),'utf8').trim()
  const webp=await p.evaluate(async src=>{
    const i=new Image();i.src='data:image/png;base64,'+src;await i.decode()
    const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight
    c.getContext('2d').drawImage(i,0,0)
    return c.toDataURL('image/webp',.94)
  },src)
  if(!webp.startsWith('data:image/webp'))throw Error(k)
  fs.writeFileSync(path.join(__dirname,k+'.webp.txt'),webp)
 }
 }finally{await b.close()}
})()
