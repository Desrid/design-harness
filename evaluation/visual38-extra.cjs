// Separate diagnostic pass. It never amends the frozen results or the evaluator's ballot.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url')
const dir=path.join(__dirname,'private','3.8')
const url=f=>pathToFileURL(path.join(dir,f)).href
const norm=s=>s.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase()
const {round,tasks}=JSON.parse(fs.readFileSync(path.join(dir,'judge','briefs.json'),'utf8'))
async function inspect(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 const notes=[]
 try{
  const page=await b.newPage({deviceScaleFactor:1})
  page.setDefaultTimeout(2500)
  await page.route(/^https?:/,r=>r.abort())
  for(const t of tasks)for(const [width,height] of t.sizes){
   await page.setViewportSize({width,height})
   const measure=()=>page.evaluate(()=>{
    const r=document.querySelector('.summary')?.getBoundingClientRect()
    return r?.top
   })
   const orig=[]
   if(t.id==='22'){
    await page.goto(url('fixtures/source22.html'))
    orig.push(await measure())
    await page.locator('.switch').click()
    orig.push(await measure())
   }
   for(const l of 'ABC'){
    const id=t.id, issues=[], note={id,variant:l,width,issues}
    await page.goto(url('anonymous/'+id+l+'.html'))
    const action=page.locator('[data-test="act"]')
    const bounds=await action.boundingBox()
    note.firstView=!!bounds&&bounds.y>=0&&bounds.y+bounds.height<=height
    note.focusable=await action.evaluate(el=>el.tabIndex>=0||!!el.closest('label')?.control)
    const raw=()=>page.locator('body').innerText()
    const before=norm(await raw())
    if(id==='22')note.shift=[await measure()-orig[0]]
    await action.click()
    const after=norm(await raw())
    if(id==='22')note.shift.push(await measure()-orig[1])
    if(/(aria-[a-z]+|data-test|class|style)=["']/.test(before+' '+after))issues.push('HTML-атрибут виден как текст')
    if(id==='17'&&(!after.includes('42')||/\b(41|43)\b/.test(after)))issues.push('После фильтрации проверить состав счетов')
    if(id==='19'&&!(await page.locator('input:visible,textarea:visible').count()>=3))issues.push('Проверить поля ввода доставки')
    if(id==='20'&&(after.includes('лепка')||!after.includes('рисунок')||!after.includes('коллаж')))issues.push('Проверить перечень занятий')
    if(id==='21'&&(after.includes('башня')||after.includes('лицей')||!after.includes('роща')||!after.includes('сквер у озера')))issues.push('Проверить перечень парков')
    if(id==='22'&&(!after.includes('на рассмотрении: 8 заявок')||!after.includes('ход согласования')))issues.push('Изменились исходные тексты')
    if(['05','08'].includes(id)){
      const rect=await page.locator('svg').evaluateAll(s=>s.map(n=>n.getBoundingClientRect().width).sort((a,b)=>b-a)[0]||0)
      note.maxSvg=rect
    }
    notes.push(note)
   }
  }
  fs.writeFileSync(path.join(dir,'diagnostics.json'),JSON.stringify({round,notes},null,2))
  for(const r of notes)if(r.issues.length||r.shift||!r.focusable||!r.firstView)console.log(JSON.stringify(r))
 }finally{await b.close()}
}
inspect().catch(e=>{console.error(e);process.exitCode=1})
