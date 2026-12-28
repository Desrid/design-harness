// Run inside the captured page. Sample the rendered frame, not the CSS palette.
async function analyseFrame([png,other]){
 async function pixels(src){
  const bytes=Uint8Array.from(atob(src),c=>c.charCodeAt(0))
  const im=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
  const c=document.createElement('canvas')
  c.width=im.width;c.height=im.height
  const ctx=c.getContext('2d')
  ctx.drawImage(im,0,0);im.close()
  return ctx.getImageData(0,0,c.width,c.height).data
 }
 const raw=await pixels(png)
 const pct=n=>Math.round(n*1000)/10
 if(other){
  const b=await pixels(other)
  if(raw.length!==b.length)throw Error('Разные размеры кадров')
  let count=0
  for(let i=0;i<raw.length;i+=4){
   if(Math.max(Math.abs(raw[i]-b[i]),Math.abs(raw[i+1]-b[i+1]),Math.abs(raw[i+2]-b[i+2]))>10)count++
  }
  return +(count*400/raw.length).toFixed(4)
 }
 const bins=new Map(),stride=Math.max(1,Math.floor(raw.length/240000))
 let n=0
 for(let i=0;i<raw.length;i+=4*stride){
  const key=(raw[i]>>4)*256+(raw[i+1]>>4)*16+(raw[i+2]>>4)
  const bucket=bins.get(key)||[0,0,0,0]
  for(let j=0;j<3;j++)bucket[j]+=raw[i+j]
  bucket[3]++;bins.set(key,bucket);n++
 }
 const colors=[...bins.values()].sort((a,b)=>b[3]-a[3]).slice(0,5).map(b=>({
  hex:'#'+b.slice(0,3).map(x=>Math.round(x/b[3]).toString(16).padStart(2,'0')).join(''),percent:pct(b[3]/n)
 }))
 const visible=s=>[...document.querySelectorAll(s)].filter(e=>{
  const r=e.getBoundingClientRect(),cs=getComputedStyle(e)
  return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&r.left<innerWidth&&r.right>0&&cs.visibility==='visible'&&cs.opacity!=='0'
 })
 const title=visible('h1,[role=heading],h2')[0],art=visible('[data-art]')
 const marked='[data-test=act]'
 const action=document.querySelector(marked)?visible(marked)[0]:visible('button[type=submit]')[0]||visible('a,button')[0]
 function area(nodes){
  const boxes=nodes.filter(Boolean).map(e=>e.getBoundingClientRect())
  const xs=[...new Set(boxes.flatMap(b=>[Math.max(0,b.left),Math.min(innerWidth,b.right)]))].sort((a,b)=>a-b)
  let sum=0
  for(let k=1;k<xs.length;k++){
   let edge=0
   for(const r of boxes.filter(b=>b.left<xs[k]&&b.right>xs[k-1]).sort((a,b)=>a.top-b.top)){
    sum+=Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(edge,r.top))*(xs[k]-xs[k-1])
    edge=Math.max(edge,r.bottom)
   }
  }
  return pct(sum/(innerWidth*innerHeight))
 }
 const lines=new Set()
 if(title){
  const walker=document.createTreeWalker(title,NodeFilter.SHOW_TEXT)
  while(walker.nextNode()){
   if(!walker.currentNode.textContent.trim())continue
   const range=document.createRange()
   range.selectNodeContents(walker.currentNode)
   for(const r of range.getClientRects())if(r.width&&r.height)lines.add(Math.round(r.y))
  }
 }
 function luma(rgb){
  const m=rgb.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
  if(!m)return null
  return m.slice(1).map(x=>+x/255).reduce((sum,c,i)=>sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0)
 }
 const contrast=visible('[data-swatch]').map(e=>{
  const css=getComputedStyle(e),size=parseFloat(css.fontSize)
  const a=luma(css.color),b=luma(css.backgroundColor)
  const solid=a!==null&&b!==null&&css.backgroundImage==='none'&&css.opacity==='1'
  return {role:e.dataset.swatch||'Образец',ratio:solid?+((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2):null,
   target:size>=24||size>=18.67&&+css.fontWeight>=700?3:4.5}
 })
 return {colors,areas:{title:area([title]),art:area(art),action:area([action])},
  titleLines:lines.size,type:title?getComputedStyle(title).fontFamily:'',contrast}
}
const measureScreen=(page,buf)=>page.evaluate(analyseFrame,[buf.toString('base64')])
const pixelDifference=(page,a,b)=>page.evaluate(analyseFrame,[a.toString('base64'),b.toString('base64')])
