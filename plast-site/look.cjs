const {chromium}=require('playwright'),fs=require('fs'),{pathToFileURL}=require('url'),path=require('path')
;(async()=>{
let b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
let p=await b.newPage({offline:true,viewport:{width:1440,height:900},reducedMotion:'reduce'})
p.on('pageerror',e=>console.log(e.message));const file=pathToFileURL(path.resolve(__dirname,'Plast-Studio.html')).href
await p.goto(file);await p.waitForTimeout(300)
for(const [width,height] of [[1440,900],[390,844]]){
await p.setViewportSize({width,height})
let list=['home','classes','lesson/0','dates','book/0/2027-05-17/12','gallery','about','contacts'],imgs=[]
for(let i=0;i<list.length;i++){
 await p.evaluate(k=>{location.hash=k},list[i]);await p.waitForTimeout(180);await p.evaluate(()=>scrollTo(0,0))
 const png=await p.screenshot({path:path.join(__dirname,width+'-'+i+'.png')})
 imgs.push('<img src="data:image/png;base64,'+png.toString('base64')+'">')
}
let w=width===390?288:600,h=Math.round(w*height/width),col=width===390?4:2;
let sheet=await b.newPage({viewport:{width:(w+8)*col,height:(h+8)*8/col}})
await sheet.setContent('<style>body{margin:0;background:#999;display:grid;grid-template-columns:repeat('+col+',1fr)}img{width:'+w+'px;height:'+h+'px;margin:4px}</style>'+imgs.join(''))
await sheet.screenshot({path:path.join(__dirname,width+'-all.png')});await sheet.close()
}
await b.close()
})().catch(err=>{console.log(err);process.exit(1)})
