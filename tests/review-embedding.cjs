const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
 try{
 const source=fs.readFileSync(process.argv[2]||'Desrid-Review-4.2.html','utf8')
 for(const [rule,live] of [["'self'",true],["'none'",false]]){
  const p=await b.newPage({offline:true,viewport:{width:1366,height:900}})
  p.setDefaultTimeout(9000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('https://preview.test/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><iframe sandbox="allow-scripts" width="1280" height="840"></iframe>'}))
  await p.goto('https://preview.test/')
  const policy="frame-src "+rule+"; base-uri 'none'"+(live?"":"; script-src 'nonce-YS1yZXZpZXctdGVzdA=='")
  const html=source.replace('<html lang="ru">','<html lang="ru"><meta http-equiv="Content-Security-Policy" content="'+policy+'">').replace('<script>','<script nonce="YS1yZXZpZXctdGVzdA==">')
  await p.evaluate(()=>{window.parts=[]})
  for(let offset=0;offset<html.length;offset+=100000)await p.evaluate(part=>window.parts.push(part),html.slice(offset,offset+100000))
  await p.locator('iframe').evaluate(host=>{host.srcdoc=window.parts.join('')})
  const root=p.locator('iframe').contentFrame()
  await root.locator('.vote').first().waitFor()
  const shots=root.locator('#steps')
  if(live){
   await shots.getByText('Посмотреть по шагам').waitFor()
   const second=root.locator('#views iframe').nth(1).contentFrame()
   for(const action of ['act','next']){
    await second.locator('[data-test='+action+']').evaluate(el=>el.click())
    await second.locator('[data-test='+(action==='act'?'next':'act')+']').waitFor()
   }
   await shots.getByText('Посмотреть по шагам').click()
   await shots.getByText('После первого действия').click()
   await shots.getByText('Открыть интерактивные макеты').click()
   assert.equal(await root.locator('.viewport img:visible').count(),0)
  }else{
   await shots.getByText(/Интерактив недоступен/).waitFor()
   for(let i=0;i<3;i++){
    await root.locator('#task').selectOption(String(i))
    for(let n=0;n<2;n++){
     await root.locator('#controls div button').nth(n).click()
     for(let step=0;step<3;step++){
      await shots.locator('button').nth(step).click()
      const sizes=await root.locator('.viewport img:visible').evaluateAll(imgs=>Promise.all(imgs.map(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight]})))
      const expected=(await root.locator('#controls div button[aria-pressed=true]').innerText()).split(' × ').map(Number)
      assert.deepEqual(sizes,[expected,expected,expected])
     }
    }
    await root.locator('.vote').nth(i).click()
   }
   assert.match(await root.locator('#progress').innerText(),/3 из 3/)
   assert.ok(await root.locator('#save').isEnabled())
  }
  assert.deepEqual(errors,[])
  console.log('OK nested preview, frame-src',rule)
  await p.close()
 }
 }finally{await b.close()}
})().catch(err=>{console.error(err.message.slice(0,350),err.message.slice(-420));process.exitCode=1})
