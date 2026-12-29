// Standalone beside probe.js, or embedded in the portable Python distribution.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {parseArgs} = require('node:util');
const {createRequire} = require('node:module');
const spacing = typeof embeddedSpacing === 'undefined' ? require('./spacing.cjs') : embeddedSpacing;
const layers = typeof embeddedLayers === 'undefined' ? require('./layers.cjs') : embeddedLayers;
const content = typeof embeddedContent === 'undefined' ? require('./content.cjs') : embeddedContent;
const flow = typeof embeddedInteraction === 'undefined' ? require('./interaction.cjs') : embeddedInteraction;

function target(value) {
  if (/^https?:\/\//i.test(value)) return new URL(value).href;
  if (!fs.statSync(value).isFile()) throw Error('Expected an HTML file or HTTP(S) URL');
  return pathToFileURL(path.resolve(value)).href;
}

// Keep names and destinations in memory only. Never read field values.
function inventory() {
  const rows = [];
  for (const el of document.querySelectorAll('a[href],button,[role="button"],input,select,textarea,form,h1,h2,h3,h4,h5,h6,[role="heading"]')) {
    if (el.matches('input[type="hidden"]') || !el.getClientRects().length
        || getComputedStyle(el).visibility !== 'visible') continue;
    const field = el.matches('input,select,textarea');
    const text = field ? '' : (el.getAttribute('aria-label') || el.innerText || el.title || '').trim().replace(/\s+/g,' ');
    let signature;
    if (el.matches('a[href]')) signature = ['link', el.getAttribute('href'), text];
    else if (el.localName === 'form') signature = ['form', el.method, el.getAttribute('action') || ''];
    else if (field) signature = ['field', el.type, el.name || el.id || el.labels?.[0]?.innerText || el.getAttribute('aria-label'), el.required, el.disabled];
    else if (el.matches('button,[role="button"]')) signature = ['action', el.type, text || el.id, el.disabled || el.getAttribute('aria-disabled') === 'true'];
    else signature = ['heading', text];
    const r = el.getBoundingClientRect();
    rows.push({signature:JSON.stringify(signature), kind:signature[0], x:Math.round(r.x), y:Math.round(r.y)});
  }
  return rows;
}

function missing(previous, current) {
  const counts = new Map(), result = [];
  for (const {signature} of current) counts.set(signature, (counts.get(signature) || 0) + 1);
  for (const {signature, ...position} of previous) {
    if (counts.get(signature)) counts.set(signature, counts.get(signature) - 1);
    else result.push(position);
  }
  return result;
}

async function snapshot(page, probe, screenshot, brief) {
    await page.waitForFunction(() => document.fonts.status === 'loaded' &&
      [...document.images].every(img => img.loading === 'lazy' || img.complete), null, {timeout:10000});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
    const result = await page.evaluate(probe);
    const items = await page.evaluate(inventory);
    if (screenshot) await page.screenshot({path:screenshot, fullPage:true, animations:'disabled'});
    const defects = await spacing.auditControls(page), review = {};
    const edges = await page.evaluate(spacing.iconClearance);
    if (edges.length) defects.iconEdge = edges;
    if (!await page.evaluate(() => !!document.body.innerText.trim() ||
      document.querySelector('img,svg,video,canvas,iframe,input,select,textarea') !== null)) review.possibleEmptyPage = true;
    if (result.horizontalOverflow) defects.overflowPx = result.documentWidth - result.viewport[0];
    if (result.brokenImages.length) defects.brokenImages = result.brokenImages;
    for (const [key, list] of Object.entries(result)) {
      if (!Array.isArray(list) || !list.length || !/^(possible|missingImage|copyTo)/.test(key)) continue;
      review[key] = list.map(({context, ...item}) => item);
    }
    const audit=brief && await content.checkBrief(page,brief);
    if (audit?.issues.length) review.content=audit.issues;
    return {defects,review,items,brief:audit && {facts:audit.facts,firstScreen:audit.firstScreen}};
}

async function inspect(browser, url, viewport, probe, screenshot, config, scenarios, brief, steps, options) {
  const {mobile,min,protect}=options;
  const page = await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  const anchors=[];
  async function checkState(frame,step) {
    if (protect) anchors.push(await flow.capture(page,protect,step?.name??'initial'));
    if (mobile) {
      const {metrics,targets,covered}=await page.evaluate(flow.touchAudit,min);
      frame.touch=metrics;
      if (targets.length) frame.review.smallTouchTargets=targets;
      if (covered.length) frame.review.coveredControls=covered;
      if (Math.abs(metrics.layoutWidth-page.viewportSize().width)>1 || Math.abs(metrics.scale-1)>0.01)
        frame.review.mobileViewport=true;
    }
    if (step?.expect.length) {
      const errors=await page.evaluate(flow.expectations,step.expect);
      frame.assertions={total:step.expect.length,failed:new Set(errors.map(r=>r.index)).size};
      if (errors.length) frame.defects.expectations=errors;
    }
  }
  let pageErrors = 0;
  page.on('pageerror', () => pageErrors++);
  try {
    const response = await page.goto(url, {waitUntil:'load', timeout:30000});
    if (response && !response.ok()) throw Error('HTTP ' + response.status());
    const initial=await snapshot(page,probe,screenshot,brief);
    await checkState(initial);
    const {defects,review}=initial;
    const metrics = config && await spacing.auditSpacing(page,viewport,config,screenshot);
    if (metrics) {
      const issues = [...metrics.groups,...metrics.visibility].filter(row=>row.issue);
      if (!metrics.groups.length) issues.push({issue:'no-applicable-groups'});
      if (issues.length) review.spacing = issues.map(({name,index,issue})=>({name,index,issue}));
      const invalid=issues.filter(row=>['tight-inner','loose-inner','overlap'].includes(row.issue));
      if(invalid.length)defects.spacingBounds=invalid.map(({name,issue,inner})=>({name,issue,px:inner.inkPx}));
    }
    if (!scenarios && await page.locator('dialog,[aria-modal="true"],[aria-haspopup="dialog"]').count())
      review.layerStabilityUntested = true;
    const cycles = scenarios && await layers.auditLayers(page,scenarios,mobile,async name=>{
      for(const [code,issues] of Object.entries(await spacing.auditControls(page)))
        (defects[code]??=[]).push({name,issues});
      const edges=await page.evaluate(spacing.iconClearance);
      if(edges.length)(defects.layerIconEdge??=[]).push({name,edges});
    });
    if (cycles) {
      const unstable = cycles.rows.filter(r=>r.shifted || !r.restored);
      if (unstable.length) defects.layerShift = unstable.map(r=>({name:r.name,maxDelta:r.maxDelta,restored:r.restored}));
      const incomplete = cycles.rows.filter(r=>r.cycle.missing || !r.focusReturned);
      if (incomplete.length) review.layerChecks = incomplete.map(r=>({name:r.name,missing:r.cycle.missing,focusReturned:r.focusReturned}));
      if (!cycles.classicCovered) review.noClassicScrollbar = true;
    }
    if (pageErrors) defects.pageErrors=pageErrors;
    const states=steps && [], inventories=[initial.items];
    for (const [i,step] of (steps || []).entries()) {
      const previousErrors=pageErrors;
      let watcher,cycle;
      try {
        if(step.click){
          await page.locator(step.click)[mobile?'tap':'click']({trial:true});
          await layers.settle(page,0);
          watcher=await page.evaluateHandle(layers.monitor,[]);
        }
        await flow.perform(page,step,mobile);
        if(watcher){
          await layers.settle(page,250);
          cycle=await watcher.evaluate(m=>m.snapshot(true));
        }
      } catch {
        throw Error('Step '+step.name+' at '+viewport.width+': check action and waitFor on the test page');
      } finally { if(watcher)await watcher.dispose(); }
      const shot=screenshot && screenshot.replace(/\.png$/,'.step-'+(i+1)+'.png');
      const current=await snapshot(page,probe,shot,step.brief || brief);
      if(cycle?.maxDelta>0.5)current.defects.scrollJump=cycle;
      await checkState(current,step);
      if (pageErrors>previousErrors) current.defects.pageErrors=pageErrors-previousErrors;
      const {items,...state}=current;
      inventories.push(items);
      states.push({name:step.name,viewport:page.viewportSize(),...state});
      if (state.assertions?.failed) {
        if (i+1<steps.length) state.review.skippedSteps=steps.slice(i+1).map(s=>s.name);
        break;
      }
    }
    return {...initial,metrics,cycles,states,anchors,inventories};
  } finally { await page.close(); }
}

function summarize(reports) {
  const groups=new Map();
  for (const report of reports) {
    for (const frame of [report,...(report.states || [])]) {
      for (const level of ['defects','review']) {
        for (const [signal,items] of Object.entries(frame[level])) {
          for (const row of Array.isArray(items)?items:[items]) {
            const reason=['content','protection','expectations'].includes(signal) ? row.issue : signal==='possibleMarkupLeak' ? row.reason : undefined;
            const key=JSON.stringify([level,signal,reason,frame.name]);
            if (!groups.has(key)) groups.set(key,{level,signal,reason,step:frame.name||null,widths:[],count:0});
            const group=groups.get(key);
            group.count++;
            if (!group.widths.includes(frame.viewport.width)) group.widths.push(frame.viewport.width);
          }
        }
      }
    }
  }
  return [...groups.values()].sort((a,b)=>a.level.localeCompare(b.level));
}

async function main() {
  const {values, positionals} = parseArgs({allowPositionals:true, options:{
    before:{type:'string'}, widths:{type:'string'},
    height:{type:'string', default:'900'}, screens:{type:'string'}, spacing:{type:'string'}, layers:{type:'string'},
    brief:{type:'string'},steps:{type:'string'},mobile:{type:'boolean',default:false},
    'touch-min':{type:'string'},protect:{type:'string'}
  }});
  if (positionals.length !== 1) throw Error('Expected one HTML file or HTTP(S) URL');
  const current = target(positionals[0]), original = values.before !== undefined ? target(values.before) : null;
  const min=Number(values['touch-min']??44);
  if ((!values.mobile && values['touch-min']!==undefined) || !Number.isInteger(min) || min<1 || min>256)
    throw Error('Use --touch-min 1..256 with --mobile');
  const sizes=values.widths??(values.mobile?'320,390,430':'390,768,1440');
  const widths = [...new Set(sizes.split(',').map(Number))], height = Number(values.height);
  if (![...widths,height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384))
    throw Error('Invalid viewport dimensions');
  const probe = typeof embeddedProbe === 'string' ? embeddedProbe : fs.readFileSync(path.join(__dirname,'probe.js'),'utf8');
  const projectRequire = createRequire(path.resolve('package.json'));
  const config = values.spacing === undefined ? undefined : spacing.readSpacing(values.spacing);
  const scenarios = values.layers === undefined ? undefined : layers.readLayers(values.layers);
  const brief = values.brief === undefined ? undefined : content.readBrief(values.brief);
  const steps = values.steps === undefined ? undefined : flow.readSteps(values.steps,content.brief);
  if (values.protect!==undefined && !original) throw Error('--protect requires --before');
  const protect=values.protect===undefined ? undefined : flow.readProtect(values.protect,steps);
  const options={protect,min,mobile:values.mobile};
  if (steps && scenarios) throw Error('Run --steps and --layers separately from a clean initial state');
  const {chromium} = projectRequire(process.env.PLAYWRIGHT_MODULE || 'playwright');
  if (values.screens !== undefined) fs.mkdirSync(values.screens);
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
    ...(scenarios ? {ignoreDefaultArgs:['--hide-scrollbars']} : {})});
  const reports = [];
  try {
    for (const width of widths) {
      const viewport = {width, height};
      const shot = name => values.screens && path.join(values.screens, name + '-' + width + '.png');
      const before = original && await inspect(browser, original, viewport, probe, shot('before'), config, scenarios, brief, steps, options);
      const after = await inspect(browser, current, viewport, probe, shot('current'), config, scenarios, brief, steps, options);
      const {defects, review, metrics, cycles, states,brief:checked} = after;
      if (before) {
        const baseline=[before,...(before.states||[])];
        [after,...(states||[])].forEach((frame,i)=>{
          if (!baseline[i]) {
            frame.review.baselineUnavailable=true;
            return;
          }
          if (protect) flow.compare(protect,before.anchors[i],after.anchors[i],frame,frame.name??'initial');
          const changes=missing(before.inventories[i],after.inventories[i]);
          if (changes.length) frame.review.removedOrChanged=changes;
          if (Object.keys(baseline[i].defects).length) frame.review.baselineDefects=baseline[i].defects;
        });
      }
      reports.push({viewport, defects, review, touch:after.touch,baselineTouch:before?.touch,
        protection:after.protection,spacing:metrics, baselineSpacing:before?.metrics,
        layers:cycles, baselineLayers:before?.cycles,brief:checked,states,baselineStates:before?.states,
        baselineReview:before?.review,baselineBrief:before?.brief});
    }
  } finally { await browser.close(); }
  const frames = reports.flatMap(r=>[r,...(r.states || [])]);
  const failed = frames.some(r => Object.keys(r.defects).length);
  const inspectManually = frames.some(r => Object.keys(r.review).length);
  console.log(JSON.stringify({status:failed ? 'defects' : inspectManually ? 'review' : 'clear',
    environment:values.mobile?'chromium-mobile-touch':'chromium-desktop',
    scope:steps ? 'initial DOM and declared steps' : scenarios ? 'initial DOM and declared overlay cycles' : 'initial DOM only',
    compared:!!original,summary:summarize(reports),reports}, null, 2));
  if (failed) process.exitCode = 1;
}

main().catch(error => {
  console.error('Scan incomplete: ' + error.message);
  process.exitCode = 2;
});
