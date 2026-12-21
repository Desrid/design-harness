// Local test flows. Only selectors and synthetic fixture values enter the page.
const fs = require('node:fs');
const dimensions = ['x','y','width','height'];
const named = s => typeof s==='string' && /^[\p{L}\d_-]{1,64}$/u.test(s);
const nonempty = s => typeof s==='string' && s.trim().length>0;
const only = (row,keys) => row && typeof row==='object' && !Array.isArray(row) &&
  Object.keys(row).every(k=>keys.includes(k));
const size = n => Number.isInteger(n) && n>0 && n<=16384;
const unique = rows => new Set(rows).size===rows.length;

function readProtect(file,steps) {
  const rows=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  const stages=['initial',...(steps||[]).map(r=>r.name)];
  if (!Array.isArray(rows) || !rows.length || !rows.every(r=>
    only(r,['name','selector','properties','tolerance','stages']) && named(r.name) && nonempty(r.selector) &&
    (r.properties===undefined || (Array.isArray(r.properties) && r.properties.length && unique(r.properties) &&
      r.properties.every(k=>[...dimensions,'text'].includes(k)))) &&
    (r.tolerance===undefined || (Number.isFinite(r.tolerance) && r.tolerance>=0)) &&
    (r.stages===undefined || (Array.isArray(r.stages) && r.stages.length && unique(r.stages) &&
      r.stages.every(k=>stages.includes(k))))) || !unique(rows.map(r=>r.name)))
    throw Error('protect: expected unique name, selector, optional properties, tolerance and existing stages');
  return rows.map(r=>({properties:dimensions,stages,...r}));
}

// Keep text only in memory until the two renderings have been compared.
async function capture(page,rules,stage) {
  const active=rules.filter(r=>r.stages.includes(stage));
  return page.evaluate(list=>{
    const scroll=[scrollX,scrollY];
    return {scroll,rows:list.map(({selector,properties})=>{
      const els=document.querySelectorAll(selector);
      if (els.length!==1) return {issue:els.length?'ambiguous':'missing'};
      const el=els[0],r=el.getBoundingClientRect();
      if (!el.checkVisibility({opacityProperty:true,visibilityProperty:true}) || !r.width || !r.height)
        return {issue:'hidden'};
      return Object.fromEntries(properties.map(k=>[k,k==='text' ?
        (el.innerText??el.textContent??'').trim().replace(/\s+/gu,' ') : r[k]]));
    })};
  },active);
}

function compare(rules,before,after,frame,stage) {
  const active=rules.filter(r=>r.stages.includes(stage));
  const rows=[],errors=[],review=[];
  active.forEach(({name,properties,tolerance},i)=>{
    const a=before.rows[i],b=after.rows[i];
    const row={name,tolerance:tolerance??null,delta:{}};
    rows.push(row);
    if (a.issue || b.issue) {
      row.issue=a.issue?'baseline-'+a.issue:b.issue;
      (a.issue || b.issue==='ambiguous' ? review : errors).push({name,issue:row.issue});
      return;
    }
    const drift=[];
    for (const key of properties) {
      if (key==='text') {
        row.textChanged=a.text!==b.text;
        if (row.textChanged) errors.push({name,issue:'text-changed'});
        continue;
      }
      const d=b[key]-a[key];
      row.delta[key]=d;
      const axis=['x','y'].indexOf(key);
      if (axis!==-1 && before.scroll[axis]!==after.scroll[axis]) {
        review.push({name,issue:'different-scroll',axis:key});
      } else if (Math.abs(d)>(tolerance??0)) drift.push(key);
    }
    if (drift.length) (tolerance===undefined?review:errors).push({
      name,issue:tolerance===undefined?'unspecified-tolerance':'shift',properties:drift,delta:row.delta});
  });
  if (rows.length) frame.protection=rows;
  if (errors.length) frame.defects.protection=errors;
  if (review.length) frame.review.protection=review;
}

const actions=['click','fill','press','resize'];
function validExpectation(e,filled) {
  if (!only(e,['selector','count','visible','inViewport','focused','checked','disabled','text','valueFrom']) ||
      !nonempty(e.selector) || Object.keys(e).length<2) return false;
  if ('count' in e) return Number.isInteger(e.count) && e.count>=0 && Object.keys(e).length===2;
  return ['visible','inViewport','focused','checked','disabled'].every(k=>!(k in e)||typeof e[k]==='boolean') &&
    (!('text' in e)||typeof e.text==='string') && (!('valueFrom' in e)||filled.has(e.valueFrom));
}

function readSteps(file,parseBrief) {
  const rows=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if (!Array.isArray(rows) || !rows.length || rows.length>30) throw Error('steps: expected 1..30 steps');
  const names=new Set(['initial']),filled=new Map();
  return rows.map((r,i)=>{
    const bad=()=>{throw Error('Invalid step '+(i+1)+': check action, waitFor, expect and unique name');};
    if (!only(r,[...actions,'name','waitFor','brief','settleMs','expect']) || !named(r.name) ||
        names.has(r.name) || !nonempty(r.waitFor) || actions.filter(k=>k in r).length!==1 ||
        ('settleMs' in r && !(Number.isInteger(r.settleMs)&&r.settleMs>=0&&r.settleMs<=10000))) bad();
    names.add(r.name);
    if ('click' in r && !nonempty(r.click)) bad();
    if ('fill' in r) {
      if (!only(r.fill,['selector','value']) || !nonempty(r.fill.selector) ||
          typeof r.fill.value!=='string' || r.fill.value.length>4096) bad();
      filled.set(r.name,r.fill.value);
    }
    if ('press' in r && !['Tab','Shift+Tab','Enter','Escape','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(r.press)) bad();
    if ('resize' in r && !(only(r.resize,['width','height']) && size(r.resize.width) && size(r.resize.height))) bad();
    if ('expect' in r && !(Array.isArray(r.expect) && r.expect.length && r.expect.every(e=>validExpectation(e,filled)))) bad();
    return {...r,brief:r.brief===undefined?undefined:parseBrief(r.brief),
      expect:(r.expect||[]).map(e=>'valueFrom' in e?{...e,fixture:filled.get(e.valueFrom)}:e)};
  });
}

async function perform(page,step,mobile) {
  const opts={timeout:5000};
  if (step.click) {
    const target=page.locator(step.click);
    if (mobile) await target.tap(opts);
    else await target.click(opts);
  } else if (step.fill) {
    const field=page.locator(step.fill.selector);
    await field.waitFor({state:'visible',...opts});
    if (!await field.evaluate(el=>el.matches('textarea,input:is([type="text"],[type="search"],[type="tel"],[type="email"],[type="number"],[type="url"],:not([type]))')))
      throw Error('Unsupported field');
    await field.fill(step.fill.value,opts);
  } else if (step.resize) await page.setViewportSize(step.resize);
  else await page.keyboard.press(step.press);
  await page.locator(step.waitFor).waitFor({state:'visible',...opts});
  if (step.settleMs) await page.waitForTimeout(step.settleMs);
}

// Do not return copied DOM strings, typed values or selector contents.
function expectations(list) {
  const errors=[];
  list.forEach((e,index)=>{
    const all=document.querySelectorAll(e.selector);
    const fail=issue=>errors.push({index,issue});
    if ('count' in e) {
      if (e.count!==all.length) fail('count');
      return;
    }
    if (all.length!==1) return fail(all.length?'ambiguous':'missing');
    const el=all[0];
    const visible=el.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
      [...el.getClientRects()].some(r=>r.width>0&&r.height>0);
    if ('visible' in e && e.visible!==visible) fail('visible');
    if ('inViewport' in e) {
      const box=el.getBoundingClientRect(),v=window.visualViewport;
      const inside=visible && box.left>=v.offsetLeft-0.5 && box.top>=v.offsetTop-0.5 &&
        box.right<=v.offsetLeft+v.width+0.5 && box.bottom<=v.offsetTop+v.height+0.5;
      const top=inside && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
      if (e.inViewport!==!!(top && (el.contains(top)||top.closest('label')?.control===el))) fail('inViewport');
    }
    if ('focused' in e && e.focused!==(el===document.activeElement)) fail('focused');
    if ('disabled' in e && e.disabled!==el.matches(':disabled,[aria-disabled="true"]')) fail('disabled');
    if ('checked' in e) {
      const checked=el.matches('input[type="radio"],input[type="checkbox"]')?el.checked:
        (el.getAttribute('aria-checked')??el.getAttribute('aria-pressed'));
      if (String(e.checked)!==String(checked)) fail('checked');
    }
    if ('text' in e && (!visible || (el.innerText??el.textContent).trim().replace(/\s+/gu,' ')!==e.text.trim().replace(/\s+/gu,' '))) fail('text');
    if ('valueFrom' in e && (!el.matches('input:not([type="password"]),textarea') || el.value!==e.fixture)) fail('valueFrom');
  });
  return errors;
}

// A target is the control or an associated label, not the glyph inside it.
function touchAudit(min) {
  const targets=[],covered=[];
  const selector='a[href],button,summary,input:not([type=hidden]),textarea,select,[role=button],[role=checkbox],[role=switch],[role=radio],[role=tab]';
  const vv=window.visualViewport;
  const visible=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
    el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0;
  const modal=document.querySelector('dialog:modal');
  const controls=[...(modal||document).querySelectorAll(selector)].filter(el=>
    !el.closest('[inert],:disabled,[aria-disabled="true"]') &&
    !el.closest('nav[hidden]') && (visible(el)||[...(el.labels||[])].some(visible)));
  for (const el of controls) {
    const areas=[el,...(el.labels||[])].filter(visible).map(node=>({node,r:node.getBoundingClientRect()}));
    areas.sort((a,b)=>Math.min(b.r.width,b.r.height)-Math.min(a.r.width,a.r.height));
    const {r}=areas[0],pos={element:el.localName,x:r.x,y:r.y,width:r.width,height:r.height};
    if (Math.min(r.width,r.height)<min) targets.push(pos);
    const hits=areas.map(({r,node})=>{
      const x=r.x+r.width/2,y=r.y+r.height/2;
      if (x<vv.offsetLeft || y<vv.offsetTop || x>=vv.offsetLeft+vv.width || y>=vv.offsetTop+vv.height) return null;
      const top=document.elementFromPoint(x,y);
      return !!top && (node.contains(top)||el.contains(top)||top.closest('label')?.control===el);
    }).filter(v=>v!==null);
    if (hits.length && !hits.some(Boolean)) covered.push(pos);
  }
  return {targets,covered,metrics:{min,controls:controls.length,width:vv.width,height:vv.height,
    layoutWidth:document.documentElement.clientWidth,scale:vv.scale,touchPoints:navigator.maxTouchPoints}};
}

module.exports={readSteps,perform,expectations,touchAudit,readProtect,capture,compare};
