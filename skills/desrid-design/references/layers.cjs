// Explicit, local test scenarios only. No UI actions on a regular scan.
const fs = require('node:fs');

function readLayers(file) {
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/,''));
  const text = s => typeof s === 'string' && s.trim().length > 0;
  if (!Array.isArray(cfg?.anchors) || !cfg.anchors.length || !cfg.anchors.every(text) ||
      !Array.isArray(cfg.cases) || !cfg.cases.length ||
      !cfg.cases.every(c => c && [c.name,c.open,c.layer,c.close].every(text)))
    throw Error('layers: expected anchors and cases with name, open, layer, close');
  const tolerance=cfg.tolerance??0.5, settleMs=cfg.settleMs??250;
  if (!Number.isFinite(tolerance) || tolerance<0 || tolerance>1 ||
      !Number.isInteger(settleMs) || settleMs<0 || settleMs>10000)
    throw Error('layers: invalid tolerance (0..1) or settleMs (0..10000)');
  return {anchors:cfg.anchors,cases:cfg.cases,tolerance,settleMs};
}

// Runs in the page. Return only geometry, never markup, text or field values.
function monitor(anchors) {
  const bounds = () => anchors.map(selector => {
    const els=document.querySelectorAll(selector);
    if (els.length!==1 || !els[0].getClientRects().length) return null;
    const r=els[0].getBoundingClientRect();
    return [r.x,r.y,r.width,r.height];
  });
  const start=bounds(), x=scrollX, y=scrollY, root=document.documentElement;
  const beforeGutter=innerWidth-root.clientWidth;
  const scrollable=root.scrollHeight>root.clientHeight;
  const peak=start.map(()=>[0,0,0,0]);
  let dx=0, dy=0, frames=0, raf, missing=false;
  function sample() {
    frames++;
    dx=Math.max(dx,Math.abs(scrollX-x));
    dy=Math.max(dy,Math.abs(scrollY-y));
    bounds().forEach((box,i)=>{
      if (!box || !start[i]) { missing=true; return; }
      for(let j=0;j<4;j++) peak[i][j]=Math.max(peak[i][j],Math.abs(box[j]-start[i][j]));
    });
  }
  function tick() { sample(); raf=requestAnimationFrame(tick); }
  tick();
  return {
    snapshot(done) {
      sample();
      if(done)cancelAnimationFrame(raf);
      return {scrollable,beforeGutter,gutter:innerWidth-root.clientWidth,frames,missing,
        peak:peak.map(([x,y,width,height])=>({x,y,width,height})),scrollDelta:{x:dx,y:dy}};
    }
  };
}

async function settle(page,ms) {
  await page.evaluate(async delay=>{
    await document.fonts.ready;
    await new Promise(resolve=>setTimeout(resolve,delay));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
  },ms);
}

async function auditLayers(page,cfg,mobile=false) {
  const activate=mobile?'tap':'click';
  const rows=[];
  const opts={timeout:4000};
  for (const c of cfg.cases) {
    // Each scenario declares how to dismiss the overlay. Use two cases for Esc and close control.
    const trigger=page.locator(c.open), layer=page.locator(c.layer);
    if(await layer.isVisible())throw Error('layers: overlay must initially be closed');
    await trigger[activate]({...opts,trial:true});
    await settle(page,0);
    const handle=await page.evaluateHandle(monitor,cfg.anchors);
    try {
      await trigger[activate](opts);
      await layer.waitFor({state:'visible', ...opts});
      await settle(page,cfg.settleMs);
      const opened=await handle.evaluate(m=>m.snapshot(false));
      if(c.close==='Escape')await page.keyboard.press('Escape');
      else await page.locator(c.close)[activate](opts);
      await layer.waitFor({state:'hidden', ...opts});
      await settle(page,cfg.settleMs);
      const cycle=await handle.evaluate(m=>m.snapshot(true));
      const maxDelta=Math.max(cycle.scrollDelta.x,cycle.scrollDelta.y,...cycle.peak.flatMap(Object.values));
      const focusReturned=await trigger.evaluate(el=>el===document.activeElement||el.contains(document.activeElement));
      rows.push({name:c.name,opened,cycle,maxDelta,focusReturned,
        shifted:maxDelta>cfg.tolerance,restored:cycle.beforeGutter===cycle.gutter});
    } finally { await handle.dispose(); }
  }
  return {rows, tolerance:cfg.tolerance,classicCovered:rows.some(r=>r.cycle.scrollable && r.cycle.beforeGutter>0)};
}

module.exports={readLayers,auditLayers};
