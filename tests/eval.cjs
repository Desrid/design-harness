// node tests/eval.cjs
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {inspectSource}=require('../src/lint-ui.cjs')
const {auditControls}=require('../src/spacing.cjs')
const {summarize,runCase}=require('../src/eval.cjs')
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs')
;(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desrid-eval-'))
  try{
    const p=await b.newPage({offline:true})
    const lint=async source=>(await p.evaluate(inspectSource,{source,css:false})).found.map(r=>r.rule)
    const cases=[
      ['button{border:1px solid red;outline:2px solid blue}',true,true],
      ['button{border:1px solid transparent;outline:2px solid blue}',false,false],
      ['button{border:0;outline:2px solid blue}',false,false],
      ['button{border:1px solid red}button:focus-visible{outline:2px solid blue}',false,true],
      ['button{border:1px solid red;outline:2px solid blue}button:focus-visible{border-color:transparent}',true,false],
      ['button{border:1px solid red;box-shadow:0 0 0 2px gold;outline:none}',true,true]
    ]
    for(const [css,warn,defect] of cases){
      const source='<style>button{appearance:none;padding:10px}'+css+'</style><button>Выбор</button>'
      assert.equal((await lint(source)).includes('stacked-indicators'),warn,css)
      await p.setContent(source)
      await p.keyboard.press('Tab')
      assert(await p.locator('button').evaluate(e=>e.matches(':focus-visible')))
      assert.equal(!!(await auditControls(p))['double-ring'],defect,css)
    }
    assert.deepEqual(await lint('<style>button:focus{outline:none}</style>'),['check-keyboard-focus'])
    assert.deepEqual(await lint('<template><input type=date></template><select></select>'),['system-select','system-input'])
    const dynamic='<script>document.body.innerHTML="<input type=number>"</script>'
    assert.deepEqual(await lint(dynamic),[])
    await p.setContent('<body>'+dynamic)
    assert.equal((await auditControls(p))['system-input'][0].type,'number')
    const steps=[{selector:'#do',checks:[{selector:'#result',text:'Готово'}]}]
    const test=()=>runCase(b,dir,'one',[640,480],steps)
    assert.equal((await test()).status,'incomplete')
    fs.writeFileSync(path.join(dir,'one.html'),'<button id="do">Открыть</button><p id="result">Нет</p>')
    assert.equal((await test()).status,'failed')
    fs.writeFileSync(path.join(dir,'one.html'),'<button id="do" onclick="document.querySelector(\'p\').textContent=\'Готово\'">Открыть</button><p id="result">Нет</p>')
    const pass=await test()
    assert.equal(pass.status,'passed')
    const stats=summarize([pass,pass,{...pass,name:'two',status:'incomplete'}])
    assert.equal(stats.passedDesigns,1)
    assert.equal(stats.incompleteRuns,1)
    assert.equal(stats.designsWithIssue['system-appearance'],2)
    console.log('OK: CSS, cascade, keyboard, templates, dynamic markup, missing, failed and successful scenarios')
  }finally{await b.close();fs.rmSync(path.join(dir,'one.html'),{force:true});fs.rmdirSync(dir)}
})().catch(err=>{console.error(err);process.exitCode=1})
