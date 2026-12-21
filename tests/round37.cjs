// Browser smoke test without any real answers, preferences or production keys.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const shell=fs.readFileSync(path.resolve(__dirname,'../evaluation/round37.html.in'),'utf8');
const tasks=Array.from({length:24},(_,i)=>({id:String(i+1).padStart(2,'0'),title:'Тест '+i,brief:'Проверка анкеты',
  answers:{A:'Альфа',B:'Бета',C:'Пример '.repeat(24)},criteria:['Первый','Второй']}));
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    const page=await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.route('http://localhost:3307/test',r=>r.fulfill({contentType:'text/html; charset=utf-8',
      body:shell.replace('ROUND_DATA',JSON.stringify({round:'synthetic',tasks}))}));
    await page.goto('http://localhost:3307/test');
    assert.equal(await page.locator('article').count(),3);
    assert(await page.locator('#save').isDisabled());
    for (const width of [360,768,1280]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    for(let i=0;i<24;i++){
      assert.equal(await page.locator('h1').innerText(),'Тест '+i);
      await page.locator('#cards fieldset').evaluateAll(fields=>fields.forEach(f=>f.querySelector('button').click()));
      await page.locator('#decision button').first().click();
      await page.locator('#reason').fill('Синтетический тест');
      if(i===0){
        await page.reload();
        assert.equal(await page.locator('#reason').inputValue(),'Синтетический тест');
      }
      if(i<23)await page.locator('#next').click();
    }
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
    const ballot=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(Object.keys(ballot.votes).length,24);
    assert.equal(ballot.round,'synthetic');
    console.log('OK: widths 360/768/1280, autosave, partial lock, 24 synthetic ballots exported.');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
