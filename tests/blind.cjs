const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
 const root=resolve(__dirname,'..');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-gpu','--no-sandbox']});
 const temp=mkdtempSync(join(tmpdir(),'blind-check-'));
 try{
   const page=await browser.newPage({viewport:{width:1280,height:800}});
   page.setDefaultTimeout(4500);
   const failures=[];page.on('pageerror',e=>failures.push(e.message));
   await page.goto(pathToFileURL(join(root,'Desrid-Blind-Review.html')).href);
   assert(await page.locator('#save').isDisabled());
   for(const side of ['A','B']){
     await page.locator('#variants').getByRole('button',{name:side,exact:true}).click();
     await page.locator('#open').click();
     const frame=page.frameLocator('#live');
     await frame.getByRole('button',{name:/Просрочен/}).first().click();
     await frame.locator('tbody tr').first().click();
     assert((await frame.locator('dialog[open]').innerText()).includes('1048'));
     await page.locator('#modal form button').click();
   }
   for(let i=0;i<3;i++){
     await page.locator('#votes').getByRole('button',{name:'Равноценны'}).click();
     await page.locator('#why').fill('Синтетический тест сохранения');
     if(i!==2)await page.locator('#next').click();
   }
   await page.reload();assert(await page.locator('#save').isEnabled());
   const downloaded=page.waitForEvent('download');await page.locator('#save').click();
   const ballot=join(temp,'test.json');await(await downloaded).saveAs(ballot);
   const decoded=spawnSync(process.env.PYTHON||'python',[join(root,'evaluation/blind.py'),'--score',ballot],{env:{...process.env,PYTHONIOENCODING:'utf-8'},encoding:'utf8'});
   assert.equal(decoded.status,0,decoded.stderr);assert(JSON.parse(decoded.stdout).every(r=>r['выбор']==='равноценны'));
   assert.deepEqual(failures,[]);
   console.log('OK: blind viewer, both embedded workflows, persistence, offline ballot export and separate decoding.');
 }finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
})().catch(err=>{console.error(err);process.exitCode=1});
