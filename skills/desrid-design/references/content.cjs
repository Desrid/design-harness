// The brief stays in Node. Only CSS selectors are passed to the page.
const fs = require('node:fs');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/,''));
const text = s => typeof s === 'string' && !!s.trim();
const safeName = s => text(s) && /^[\p{L}\d_-]{1,64}$/u.test(s);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const only = (row, keys) => object(row) && Object.keys(row).every(k=>keys.includes(k));

function brief(config) {
  if (!only(config,['scope','facts','firstScreen'])) throw Error('brief: expected scope, facts or firstScreen');
  const {scope='body',facts=[],firstScreen=[]} = config;
  if (!text(scope) || !Array.isArray(firstScreen) || !firstScreen.every(text) || !Array.isArray(facts) ||
      !facts.every(f=>only(f,['id','selector','text','source','kind','marker']) && safeName(f.id) &&
        text(f.selector) && text(f.text) && (f.source===undefined || typeof f.source==='string') &&
        ['fact','example','assumption'].includes(f.kind===undefined?'fact':f.kind) &&
        (f.marker===undefined || text(f.marker))) || new Set(facts.map(f=>f.id)).size!==facts.length)
    throw Error('brief: invalid scope, firstScreen or facts (unique id, selector, text, source, kind, marker)');
  return {scope,facts,firstScreen};
}

// Capture only requested visible text, excluding examples, hidden branches and form values.
function collect({scope,selectors,firstScreen}) {
  const skip = 'input,textarea,select,script,style,pre,code,kbd,samp,[role="textbox"],[data-code-example]';
  const visible = el => {
    if (el.isContentEditable || el.closest(skip) ||
        !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
    if (el.offsetWidth<=1 && el.offsetHeight<=1) {
      const css=getComputedStyle(el);
      if (['absolute','fixed'].includes(css.position) &&
          (css.clip==='rect(0px, 0px, 0px, 0px)' || css.clipPath==='inset(50%)')) return false;
    }
    return [...el.getClientRects()].some(r=>r.width>0 && r.height>0);
  };
  const lookup = (root,sel) => {
    const nodes = [...root.querySelectorAll(sel)].filter(visible);
    if (root!==document && root.matches(sel) && visible(root)) nodes.unshift(root);
    return nodes.length===1 ? nodes[0] : nodes.length ? 'ambiguous' : 'missing';
  };
  const pos = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return {element:el.localName,x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)};
  };
  const first = firstScreen.map((sel,index)=>{
    const el=lookup(document,sel);
    if (typeof el==='string') return {index,issue:el};
    const r=el.getBoundingClientRect();
    if (r.left < -0.5 || r.top < -0.5 || r.right>document.documentElement.clientWidth+0.5 || r.bottom>innerHeight+0.5)
      return {index,...pos(el),issue:'outside-viewport'};
    const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if (top && !el.contains(top) && !top.contains(el)) return {index,...pos(el),issue:'center-covered'};
    return {index,...pos(el)};
  });
  const root=lookup(document,scope);
  if (typeof root==='string') return {issue:root,first};
  const nodes=selectors.map(s=>lookup(root,s));
  const records=nodes.map(el=>typeof el==='string'?{issue:el}:{...pos(el),parts:[]});
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const unlisted=new Map();
  for (let n=walker.nextNode();n;n=walker.nextNode()) {
    const el=n.parentElement;
    if (!n.data.trim() || !visible(el)) continue;
    let covered=false;
    nodes.forEach((v,i)=>{
      if (typeof v!=='string' && v.contains(el)) {
        records[i].parts.push(n.data);
        covered=true;
      }
    });
    if (!covered) {
      const owner=el.closest('p,li,td,th,div,section,article,button,h1,h2,h3,h4,h5,h6,dt,dd,figcaption') || el;
      if (!unlisted.has(owner)) unlisted.set(owner,[]);
      unlisted.get(owner).push(n.data);
    }
  }
  const candidates=[];
  for (const [el,parts] of unlisted) {
    const value=parts.join(' ');
    const units=/\d\s*(?:₽|%|€|\$|руб(?:лей|ля)?|дн(?:ей|я)|день|сут(?:ок|ки)|час(?:а|ов)?|мин(?:ут[ыа]?)?|месяц(?:а|ев)?|лет|год(?:а|ов)?|клиент(?:а|ов)?|проект(?:а|ов)?|заказ(?:а|ов)?|мм|см|кг)(?!\p{L})/iu;
    if (units.test(value) || /[$€₽]\s*\d/u.test(value)) candidates.push(pos(el));
  }
  return {records,candidates,first};
}

const normalize = s => s.normalize('NFC').replace(/\s+/gu,' ').trim();
async function checkBrief(page,config) {
  const {facts,scope,firstScreen}=config;
  const data=await page.evaluate(collect,{scope,selectors:facts.map(f=>f.selector),firstScreen});
  const issues=[];
  if (data.issue) issues.push({issue:'scope-'+data.issue});
  for (const row of data.first) if (row.issue) issues.push({type:'firstScreen',...row});
  const results=(data.records || []).map(({parts, ...row},i)=>{
    const {id,kind='fact',source,text:expected,marker}=facts[i];
    if (parts) {
      const value=normalize(parts.join(' '));
      if (value!==normalize(expected)) row.issue='mismatch';
      else if (kind==='fact' && (!text(source) || /^(?:todo|tbd|уточнить|[-—?]+)$/iu.test(source.trim())))
        row.issue='source-missing';
      else if (kind!=='fact' && (!marker || !value.includes(normalize(marker)))) row.issue='label-missing';
    }
    if (row.issue) issues.push({id,...row});
    return {id,kind,status:row.issue || 'matched'};
  });
  for (const pos of data.candidates || []) issues.push({issue:'unlisted-value',...pos});
  return {facts:results,firstScreen:data.first,issues};
}

module.exports={readBrief:file=>brief(read(file)),brief,checkBrief};
