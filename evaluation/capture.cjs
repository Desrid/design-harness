// Capture the original submissions at identical sizes without editing them.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const root=__dirname, captures=join(root,'captures');
mkdirSync(captures,{recursive:true});
const measure=readFileSync(resolve(root,'../src/measure.js'),'utf8');
const read=file=>pathToFileURL(file).href;
async function save(page,name,fullPage=false){
  const shot=await page.screenshot({fullPage,animations:'disabled'});
  const py=spawnSync(process.env.PYTHON || 'python',['-c',
    'import io,sys;from PIL import Image;Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB").save(sys.argv[1],"WEBP",lossless=True,method=3)',join(captures,name+'.webp')],{input:shot});
  if(py.status!==0)throw Error(String(py.stderr));
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--disable-gpu','--no-sandbox']});
  try {
    const report={};
    for(const task of ['desk','story','fix']){
      for(const arm of task==='fix'?['one','two','ref']:['one','two']){
        const name=task+'-'+arm, page=await browser.newPage({viewport:{width:1280,height:task==='story'?800:600},deviceScaleFactor:1});
        let external=0;
        await page.route(/^https?:/,r=>{external++;return r.abort()});
        const url=read(arm==='ref'?join(root,'briefs/reference.html'):join(root,'renders',name+'.html'));
        await page.goto(url);await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>Promise.all([...document.images].map(e=>e.decode().catch(()=>{}))));
        await save(page,name+'-0',task==='story');
        const result={};
        if(task==='desk'){
          result.initialRows=await page.locator('tbody tr').count();
          await page.getByRole('button',{name:/Просрочен/}).first().click();
          result.filteredRows=await page.locator('tbody tr').count();
          await page.locator('tbody tr').first().click();
          const contents=await page.locator('dialog[open]').innerText();
          result.detail=['1048','Склад Северный','09:00','Просрочена','Елена Миронова'].every(v=>contents.includes(v));
          await page.keyboard.press('Escape');
          await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
          result.restored=await page.locator('tbody tr').count()===1;
        }
        if(task==='story'){
          await page.setViewportSize({width:390,height:844});await save(page,name+'-1',true);
          result.mobileOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
          await page.goto(url+'#stitch');
          result.anchor=await page.locator('#stitch').count()===1;
          const body=await page.locator('body').innerText();
          const paras=readFileSync(join(root,'briefs/story.md'),'utf8').split(/\r?\n/).filter(v=>/^(Отдельный|Страницы|Нить проходит|Ленты проходят)/.test(v));
          const norm=t=>t.replace(/\s+/gu,' ').trim();
          result.allParagraphs=paras.every(p=>norm(body).includes(norm(p)));
        }
        if(task==='fix'){
          const anchors={copy:'.copy',button:'.switch',steps:'.steps',marker:'.circle:first-child',summary:'.summary'};
          anchors.marker='.step:first-child .circle';
          for(const [i,state] of ['long','short'].entries()){
            if(i){await page.locator('.switch').click();await page.mouse.move(0,0);await save(page,name+'-1')}
            const snap=await page.evaluate('('+measure+')('+JSON.stringify(anchors)+')');
            writeFileSync(join(captures,name+'-'+state+'.json'),JSON.stringify(snap,null,2));
          }
        }
        result.externalRequests=external;report[name]=result;await page.close();
      }
    }
    writeFileSync(join(captures,'observations.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
