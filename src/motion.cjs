// Separate normal-motion replay for trusted local files. Compare equal viewport regions.
async function motionSheet(frames){
 const cells=await Promise.all(frames.map(async src=>{
  const img=new Image()
  img.src='data:image/png;base64,'+src
  await img.decode()
  return img
 }))
 const tile=document.createElement('canvas'),result=document.createElement('canvas')
 tile.width=176
 tile.height=Math.max(32,Math.min(200,Math.round(tile.width*cells[0].height/cells[0].width)))
 const ctx=tile.getContext('2d',{willReadFrequently:true})
 result.width=(tile.width+4)*3
 result.height=(tile.height+24)*Math.ceil(cells.length/3)
 const out=result.getContext('2d')
 out.fillStyle='#eee'
 out.fillRect(0,0,result.width,result.height)
 out.fillStyle='#111'
 out.font='13px Arial'
 let prev,first
 const delta=[],distance=[]
 function change(a,b){
  let sum=0
  for(let i=0;i<a.length;i+=4)
   sum+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])
  return Math.round(sum*4000/(a.length*3*255))/10
 }
 cells.forEach((img,i)=>{
  const x=i%3*(tile.width+4),y=Math.floor(i/3)*(tile.height+24)
  ctx.drawImage(img,0,0,tile.width,tile.height)
  out.drawImage(tile,x,y)
  out.fillText(Math.round(100*i/(cells.length-1))+'%',x+2,y+tile.height+16)
  const pixels=ctx.getImageData(0,0,tile.width,tile.height).data
  if(prev)delta.push(change(prev,pixels))
  if(!first)first=pixels
  distance.push(change(first,pixels))
  prev=pixels
 })
 return {delta,distance,png:result.toDataURL().split(',')[1]}
}

// Browser-side sampling. A canvas can expose its moving point in CSS pixels
// relative to its displayed rectangle. DOM elements use the rectangle centre.
function motionPoint(selector){
 const nodes=document.querySelectorAll(selector)
 if(nodes.length!==1)throw Error('Нужен один элемент motion.track: '+selector)
 const el=nodes[0],box=el.getBoundingClientRect()
 const {motionX:x,motionY:y}=el.dataset
 if(!box.width||!box.height)throw Error('Нет области motion.track: '+selector)
 if(x==null&&y==null&&el.tagName!=='CANVAS')
  return {x:box.left+box.width/2,y:box.top+box.height/2}
 if(!x?.trim()||!y?.trim()||!Number.isFinite(+x)||!Number.isFinite(+y))
  throw Error('Для motion.track нужны data-motion-x и data-motion-y: '+selector)
 return {x:box.left+Number(x),y:box.top+Number(y)}
}

function trajectory(points,track,file){
 let maxStepPx=0,peakAtMs=0,maxChangePx=0,changeAtMs=0,last
 // Only compare equal intervals. Preserve the final fractional interval in the raw trace.
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  if(b.ms-a.ms!==16)continue
  const dx=b.x-a.x,dy=b.y-a.y,step=Math.hypot(dx,dy)
  if(step>maxStepPx){maxStepPx=step;peakAtMs=b.ms}
  if(last){
   const change=Math.hypot(dx-last.dx,dy-last.dy)
   if(change>maxChangePx){maxChangePx=change;changeAtMs=a.ms}
  }
  last={dx,dy}
 }
 return {track,file,intervalMs:16,samples:points.length,maxStepPx:+maxStepPx.toFixed(2),peakAtMs,
         maxChangePx:+maxChangePx.toFixed(2),changeAtMs}
}

async function traceMotion(browser,request,size,report){
 const [width,height]=size.split('x').map(Number)
 const ctx=await browser.newContext({viewport:{width,height},offline:true,locale:'ru-RU',reducedMotion:'no-preference'})
 const issue=msg=>report.errors.push({size,msg})
 try{
  const p=await ctx.newPage(),sheet=await ctx.newPage()
  p.setDefaultTimeout(4000)
  p.on('pageerror',e=>issue(e.message))
  await ctx.route(/^https?:/,r=>{issue('Внешний ресурс в движении');return r.abort()})
  const base=new Date('2026-01-01T12:00:00Z')
  await p.clock.install({time:base})
  await p.clock.pauseAt(new Date(+base+3000))
  await p.goto(pathToFileURL(request.page).href)
  for(const selector of request.gate?.entry||[]){
    await p.locator(selector).click({force:true})
    await p.clock.runFor(120)
  }
  await p.evaluate(()=>document.fonts.ready)
  await p.clock.runFor(160)
  for(const [idx,action] of request.steps.entries()){
   const step=idx+1,button=p.locator(action.selector)
   await button.scrollIntoViewIfNeeded()
   if(!action.motion){
    await button.click()
    await p.clock.runFor(500)
    continue
   }
   const {target,ms,track}=action.motion
   const box=await p.locator(target).boundingBox()
   if(!box||box.width<=0||box.height<=0)throw Error('Нет области '+target)
   const clip={x:Math.max(0,box.x),y:Math.max(0,box.y)}
   clip.width=Math.min(width,box.x+box.width)-clip.x
   clip.height=Math.min(height,box.y+box.height)-clip.y
   if(clip.width<1||clip.height<1)throw Error('Область вне экрана '+target)
   const frames=[]
   const snap=async()=>frames.push((await p.screenshot({clip,animations:'allow'})).toString('base64'))
   // JS/Canvas uses a virtual clock. Synchronize CSS transitions with the same sample times.
   await p.evaluate(()=>{
    window.__desridTimes=new Map()
    for(const a of document.getAnimations()){
     window.__desridTimes.set(a,a.currentTime||0)
     a.pause()
    }
   })
   await snap()
   const points=[]
   if(track)points.push({ms:0,...await p.evaluate(motionPoint,track)})
   await button.click()
   let t=0
   const shots=Array.from({length:8},(_,i)=>Math.round(ms*(i+1)/8))
   const times=new Set(shots)
   if(track)for(let tick=16;tick<=ms;tick+=16)times.add(tick)
   for(const next of [...times].sort((a,b)=>a-b)){
    await p.clock.runFor(next-t)
    t=next
    await p.evaluate(t=>{
     for(const a of document.getAnimations()){
      if(!window.__desridTimes.has(a)){window.__desridTimes.set(a,0);a.pause()}
      a.currentTime=window.__desridTimes.get(a)+t
     }
    },t)
    if(track&&(t%16===0||t===ms))points.push({ms:t,...await p.evaluate(motionPoint,track)})
    if(shots.includes(t))await snap()
   }
   const {delta,distance,png}=await sheet.evaluate(motionSheet,frames)
   const image=size+'-'+step+'-motion.png'
   fs.writeFileSync(path.join(request.output,image),Buffer.from(png,'base64'))
   const max=Math.max(...delta),sum=delta.reduce((a,b)=>a+b,0)
   // Background animation can hide a one-frame replacement in the raw sum.
   const plateau=distance.slice(1).every(d=>Math.abs(d-distance[1])<=.1*distance[1])
   const abrupt=plateau && delta[0]>3*(sum-delta[0])/7
   const flag=max<.2?'no-visible-change':max/sum>.68||abrupt?'jump':'inspect'
   const entry={size,step,target,ms,image,delta,distance,flag}
   if(track){
    const file=size+'-'+step+'-trajectory.json'
    fs.writeFileSync(path.join(request.output,file),JSON.stringify(points))
    entry.trajectory=trajectory(points,track,file)
   }
   report.motion.push(entry)
   if(flag!=='inspect')issue('Проверь непрерывность '+image+' ('+flag+')')
   await p.evaluate(()=>{
    for(const a of window.__desridTimes.keys())if(a.playState==='paused')a.play()
    delete window.__desridTimes
   })
   await p.clock.runFor(80)
  }
 }finally{await ctx.close()}
}
