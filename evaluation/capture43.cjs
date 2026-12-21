// Render anonymous first drafts in the same sandbox as the review page.
const fs = require('node:fs'), path = require('node:path')
const {createHash} = require('node:crypto')
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const embeddedDocument = require('./embed.cjs')
const {pathToFileURL} = require('node:url')
const base = path.resolve(process.argv[2]), root = path.join(base,'screenjudge')
const review = JSON.parse(fs.readFileSync(path.join(root,'review.json'),'utf8'))
const frames = path.join(base,'frames')
fs.mkdirSync(frames,{recursive:true})
const clean = s => s.toLowerCase().replace(/\s/g,'')
async function capture(browser,t,label,[width,height]){
  const name=t.id+label
  const bytes=fs.readFileSync(path.join(root,name+'.html'))
  if(createHash('sha256').update(bytes).digest('hex')!==t.answers[label])throw Error(name)
  const ctx=await browser.newContext({viewport:{width,height},offline:true,locale:'ru-RU',
    timezoneId:'Europe/Moscow',reducedMotion:'reduce'})
  try{
    const p=await ctx.newPage(),errors=[],states=[]
    p.setDefaultTimeout(4000)
    p.on('pageerror',e=>errors.push(String(e)))
    await p.route(/^https?:/,r=>{errors.push('request');return r.abort()})
    await p.goto(pathToFileURL(path.join(root,'review.json')).href)
    await p.setContent('<style>body{margin:0}iframe{display:block;border:0;width:100%;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>')
    await p.locator('iframe').evaluate((el,src)=>new Promise(resolve=>{
      el.onload=()=>resolve(true);el.srcdoc=src
    }),embeddedDocument(bytes.toString('utf8')))
    const f=p.frames()[1]
    await f.evaluate(async()=>{await document.fonts.ready})
    let previous
    for(let k=0;k<3;k++){
      if(k)try{
        await f.locator('[data-test="'+(k===1?'act':'next')+'"]').click()
      }catch(e){errors.push(String(e).slice(0,200))}
      await p.waitForTimeout(420)
      const buffer=await p.screenshot({path:path.join(frames,name+'-'+width+'-'+k+'.png'),animations:'disabled'})
      const state=await f.evaluate(()=>({
        text:document.body.innerText,
        overflow:document.documentElement.scrollWidth-innerWidth,
        scrollY, height:document.documentElement.scrollHeight,
        clipped:[...document.querySelectorAll('button,h1,h2,p,td,span')].filter(el=>
          el.clientWidth && el.scrollWidth-el.clientWidth>2 && ['hidden','clip'].includes(getComputedStyle(el).overflowX)
        ).map(el=>el.innerText.slice(0,60))
      }))
      state.found=!k||clean(state.text).includes(clean(t.expect[k-1]))
      state.changed=!k||!buffer.equals(previous)
      previous=buffer
      states.push(state)
    }
    return {id:t.id,label,width,height,states,errors,ok:!errors.length&&states.every(s=>s.found&&s.changed&&s.overflow<=0)}
  }finally{await ctx.close()}
}
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  const results=[]
  try{
    for(const t of review.tasks){
      for(const size of t.sizes){
        const batch=await Promise.all([...'ABC'].map(l=>capture(browser,t,l,size)))
        results.push(...batch)
        fs.writeFileSync(path.join(base,'browser.json'),JSON.stringify(results,null,2))
        console.log(t.id,size[0],batch.map(r=>r.ok?'ok':'inspect').join(' '))
      }
    }
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
