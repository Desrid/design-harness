// Static pilot. Use Chromium as a parser only; never navigate to the input document.
const {chromium}=require('playwright')
const fs=require('node:fs')
const path=require('node:path')
function inspectSource({source,css}){
  const found=[],coverage={stylesheets:0,inline:0,external:0,scripts:0}
  const record=(severity,rule,target)=>found.push({severity,rule,target})
  const clear=v=>v==='transparent'||/rgba\([^)]*,\s*0\)|\/\s*0%?\)/.test(v)
  function check(selector,s){
    const outline=s.outlineStyle&&s.outlineStyle!=='none'&&s.outlineStyle!=='hidden'&&s.outlineWidth!=='0px'&&!clear(s.outlineColor)
    const border=['Top','Right','Bottom','Left'].every(k=>{
      const side='border'+k
      return s[side+'Style']&&!['none','hidden'].includes(s[side+'Style'])&&s[side+'Width']!=='0px'&&!clear(s[side+'Color'])
    })
    const rings=s.boxShadow.split(/,(?![^(]*\))/).filter(layer=>{
      const [x,y,blur,spread]=(layer.match(/-?[\d.]+px/g)||[]).map(parseFloat)
      return !clear(layer)&&x===0&&y===0&&blur===0&&spread>0
    })
    if(Number(!!outline)+Number(border)+rings.length>1)record('review','stacked-indicators',selector)
    const removed=s.outlineStyle==='none'||s.outlineWidth==='0px'||clear(s.outlineColor)
    const replacement=border||s.borderColor||s.backgroundColor||s.color||s.textDecorationLine||rings.length
    if(removed&&!replacement&&!selector.includes(':not(:focus-visible)'))record('review','check-keyboard-focus',selector)
  }
  function visit(rules){
    for(const rule of rules){
      if(rule.style&&rule.selectorText)check(rule.selectorText,rule.style)
      if(rule.cssRules)visit(rule.cssRules)
    }
  }
  function parse(text){
    coverage.stylesheets++
    const sheet=new CSSStyleSheet()
    sheet.replaceSync(text)
    visit(sheet.cssRules)
  }
  if(css)parse(source)
  else{
    const doc=new DOMParser().parseFromString(source,'text/html')
    function walk(root){
      for(const node of root.querySelectorAll('select,input,audio[controls],video[controls]')){
        if(node.localName==='select'||node.matches('input[list]'))record('error','system-select',node.localName)
        if(node.localName==='input'&&['number','date','time','month','week','datetime-local','search','color'].includes(node.type))
          record('error','system-input',node.type)
        if(node.matches('video,audio'))record('error','system-media',node.localName)
      }
      for(const style of root.querySelectorAll('style'))parse(style.textContent)
      for(const node of root.querySelectorAll('[style]')){coverage.inline++;check(node.localName,node.style)}
      coverage.external+=root.querySelectorAll('link[rel~=stylesheet]').length
      coverage.scripts+=root.querySelectorAll('script').length
      for(const t of root.querySelectorAll('template'))walk(t.content)
    }
    walk(doc)
  }
  return {found,coverage}
}
async function lint(files){
  if(!files.length)throw Error('Provide .html or .css files')
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  try{
    const page=await browser.newPage({offline:true})
    const reports=[]
    for(const file of files){
      if(!/\.(?:css|html?)$/i.test(file))throw Error('Expected HTML or CSS')
      const result=await page.evaluate(inspectSource,{source:fs.readFileSync(file,'utf8'),css:/\.css$/i.test(file)})
      reports.push({name:path.basename(file),...result})
    }
    return reports
  }finally{await browser.close()}
}
if(require.main===module)lint(process.argv.slice(2)).then(results=>{
  console.log(JSON.stringify(results,null,2))
  if(results.some(r=>r.found.some(f=>f.severity==='error')))process.exitCode=1
}).catch(e=>{console.error(e.message);process.exitCode=2})
module.exports={inspectSource,lint}
