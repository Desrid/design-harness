// Compare trusted, self-contained local HTML files with a shared scenario contract.
// node src/eval.cjs <leftDir> <rightDir> [suite.json] > results.json
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {createHash}=require('node:crypto')
const {chromium}=require('playwright')
const {auditControls,iconClearance}=require('./spacing.cjs')
const hash=b=>createHash('sha256').update(b).digest('hex')
const normalize=s=>s.replace(/\s+/g,' ').trim()
async function runCase(browser,dir,name,size,steps){
  const file=path.resolve(dir,name+'.html')
  const row={name,size,completed:0,total:steps.length,status:'incomplete',issues:{}}
  if(!fs.existsSync(file))return {...row,error:'missing-file'}
  row.sha256=hash(fs.readFileSync(file))
  const [width,height]=size
  const p=await browser.newPage({offline:true,viewport:{width,height},locale:'ru-RU',timezoneId:'Europe/Moscow',acceptDownloads:false})
  p.setDefaultTimeout(3500)
  const flag=(key,step)=>{if(!Object.hasOwn(row.issues,key))row.issues[key]=step}
  let step=0
  p.on('pageerror',()=>flag('script-error',step))
  async function inspect(){
    const report=await auditControls(p)
    for(const code of Object.keys(report))flag(code,step)
    if((await p.evaluate(iconClearance)).length)flag('icon-edge',step)
    if(await p.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1))flag('overflow',step)
  }
  try{
    await p.goto(pathToFileURL(file).href,{timeout:10000})
    await p.evaluate(()=>document.fonts.ready)
    await inspect()
    for(const action of steps){
      step++
      const control=p.locator(action.selector)
      if(await control.count()!==1)return {...row,error:'action-selector',step}
      await control.click()
      for(const check of action.checks){
        const result=p.locator(check.selector)
        await result.waitFor({state:'visible'})
        if(!normalize(await result.innerText()).includes(normalize(check.text)))
          return {...row,status:'failed',error:'unexpected-text',step}
      }
      row.completed++
      await inspect()
    }
    row.status=Object.hasOwn(row.issues,'script-error')?'failed':'passed'
    return row
  }catch(e){return {...row,error:e.name,step}}
  finally{await p.close()}
}
function summarize(rows){
  const designs=[...new Set(rows.map(r=>r.name))]
  const groups=designs.map(name=>rows.filter(r=>r.name===name))
  const passed=groups.filter(g=>g.every(r=>r.status==='passed'))
  const issues=[...new Set(rows.flatMap(r=>Object.keys(r.issues)))].sort()
  return {designs:groups.length,runs:rows.length,passedRuns:rows.filter(r=>r.status==='passed').length,
    incompleteRuns:rows.filter(r=>r.status==='incomplete').length,
    passedDesigns:passed.length,cleanDesigns:passed.filter(g=>g.every(r=>!Object.keys(r.issues).length)).length,
    designsWithIssue:Object.fromEntries(issues.map(k=>[k,groups.filter(g=>g.some(r=>Object.hasOwn(r.issues,k))).length]))}
}
async function main(left,right,suite=path.join(__dirname,'../examples/stress55/tested/qa.json')){
  if(!left||!right)throw Error('Provide two directories of trusted offline HTML files')
  const {steps,variants=['A','B','C'],sizes:rawSizes=[[1280,720],[1440,900],[1920,1080]]}=JSON.parse(fs.readFileSync(suite,'utf8'))
  const sizes=rawSizes.map(v=>typeof v==='string'?v.split('x').map(Number):v)
  if(sizes.some(v=>!Array.isArray(v)||v.length!==2||!v.every(n=>Number.isInteger(n)&&n>0)))throw Error('Invalid size')
  if(!steps||!Object.keys(steps).length||!variants.length||!sizes.length)throw Error('Empty test matrix')
  const jobs=[]
  for(const [key,actions] of Object.entries(steps)){
    if(!actions.length||actions.some(a=>!a.selector||!a.checks?.length||a.checks.some(c=>!c.selector||!c.text?.trim())))
      throw Error('Each action requires a target and a non-empty expected result')
    for(const v of variants){
      const name=v?key+'-'+v:key
      if(!/^[\w-]+$/.test(name))throw Error('Invalid case id')
      for(const size of sizes)jobs.push([name,size,actions])
    }
  }
  if(new Set(jobs.map(([k,s])=>k+':'+s)).size!==jobs.length)throw Error('Repeated case')
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  try{
    const report={browser:browser.version(),suite:hash(JSON.stringify({steps,variants,sizes})),pairs:[]}
    for(const [name,size,actions] of jobs){
      const [a,b]=await Promise.all([left,right].map(dir=>runCase(browser,dir,name,size,actions)))
      report.pairs.push({left:a,right:b})
    }
    for(const key of ['left','right'])report[key]=summarize(report.pairs.map(r=>r[key]))
    const counts={both:0,leftOnly:0,rightOnly:0,neither:0,incomplete:0}
    for(const {left:a,right:b} of report.pairs){
      const x=a.status==='passed',y=b.status==='passed'
      counts[[a,b].some(r=>r.status==='incomplete')?'incomplete':x&&y?'both':x?'leftOnly':y?'rightOnly':'neither']++
    }
    report.scenarioPairs=counts
    console.log(JSON.stringify(report,null,2))
    process.exitCode=counts.incomplete?2:counts.leftOnly||counts.neither||counts.rightOnly?1:0
  }finally{await browser.close()}
}
if(require.main===module)main(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=2})
module.exports={summarize,runCase}
