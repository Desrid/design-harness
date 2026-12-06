// Optional rendered regression. Requires Playwright and a local Chromium browser.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const root = resolve(__dirname, '..');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true, timeout: 15000, args: ['--disable-gpu', '--no-sandbox']
  });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800}});
    const file = pathToFileURL(resolve(root,'examples/tetrad/pereplet-booking.html')).href;
    const probe = readFileSync(resolve(root,'src/probe.js'),'utf8');
    const remoteRequests = [];
    page.on('request', req => { if (/^https?:/.test(req.url())) remoteRequests.push(req.url()); });
    await page.goto(file);
    await page.evaluate(() => document.fonts.ready);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const {root: doc} = await cdp.send('DOM.getDocument');
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:doc.nodeId,selector:'h1'});
    const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId});
    assert(fonts.some(f => f.isCustomFont && f.glyphCount>0 && /golos/i.test(f.familyName)));
    assert((await page.locator('#photo').evaluate(e => e.naturalWidth)) > 0);
    const btn = page.locator('#book');
    await btn.hover(); assert.equal((await page.evaluate(probe)).possibleDoubleRings.length,0);
    await page.mouse.down(); assert.equal((await page.evaluate(probe)).possibleDoubleRings.length,0);
    await page.mouse.up();
    assert(await page.locator('#dialog').evaluate(el=>el.open));
    assert.equal((await page.evaluate(probe)).possibleDoubleRings.length,0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+Tab');
    assert(await page.locator('input[name=slot]:checked').evaluate(e => document.activeElement===e && getComputedStyle(e.closest('label')).outlineStyle==='solid'));
    await page.keyboard.press('ArrowDown');
    assert((await btn.innerText()).includes('16:00'));
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    await page.locator('#guest').fill('Нина'); await page.locator('#submit').click();
    await page.locator('#later').waitFor();
    await page.locator('#later').click(); assert.equal(await page.locator('#guest').inputValue(),'Нина');
    await page.locator('#submit').click(); await page.locator('#record').waitFor();
    assert((await page.locator('#receipt').innerText()).includes('16:00'));
    await page.goto(file+'?available=1'); await btn.click();
    await page.locator('#guest').fill('Марк'); await page.locator('#submit').click();
    await page.locator('#record').waitFor(); assert((await page.locator('#receipt').innerText()).includes('14:00'));
    await page.goto(file); await page.mouse.move(0,0);
    for(const width of [320,390,760,761,1280]){
      await page.setViewportSize({width,height:800});
      const result=await page.evaluate(probe);
      assert(!result.horizontalOverflow, 'overflow '+width);
      for(const field of ['possibleTextIcons','possibleSvgIssues','possibleUnnamedControls','possibleDoubleRings','copyToMatchAgainstBrief']){
        assert.equal(result[field].length,0,field+' at '+width);
      }
    }
    await page.screenshot({path:resolve(root,'examples/tetrad/tetrad-desktop.png')});
    assert.equal(remoteRequests.length,0,'example must work offline');
    await page.setContent('<style>.bad:before{content:"→"}.rings{border:1px solid;box-shadow:0 0 0 2px red}</style><span class="bad"></span><aside>★</aside><button class="rings">OK</button><svg data-icon="bad" width="20" height="20"></svg><p>5 − 3 = 2</p>');
    const bad=await page.evaluate(probe);
    assert(bad.possibleTextIcons.length>=2);
    assert.equal(bad.possibleDoubleRings.length,1);assert.equal(bad.possibleSvgIssues.length,1);
    console.log('OK: real pointer and keyboard, single focus, font glyphs, both outcomes, offline, five widths, seeded defects.');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
