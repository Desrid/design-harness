// Rendered spacing audit. The caller declares semantic pairs in physical order.
const fs = require('node:fs');
function readSpacing(file) {
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const word = s => typeof s === 'string' && s.trim().length > 0;
  const pair = p => Array.isArray(p) && p.length === 2 && p.every(word);
  if (!cfg || !Array.isArray(cfg.groups) || !cfg.groups.length ||
      !/^#[a-f0-9]{6}$/i.test(cfg.background) ||
      (cfg.visible !== undefined && (!Array.isArray(cfg.visible) || !cfg.visible.every(word))))
    throw Error('spacing: expected background #rrggbb, groups and optional visible selectors');
  const names = new Set();
  for (const g of cfg.groups) {
    if (!g || !word(g.name) || names.has(g.name) || !['x','y'].includes(g.axis) ||
        !pair(g.inner) || !pair(g.outer) || (g.minWidth ?? 0) > (g.maxWidth ?? Infinity))
      throw Error('spacing: invalid or duplicate group');
    for (const prop of ['minWidth','maxWidth','minDelta','maxOuter']) {
      if (g[prop] !== undefined && (!Number.isFinite(g[prop]) || g[prop] < 0))
        throw Error('spacing: invalid ' + prop);
    }
    names.add(g.name);
  }
  return cfg;
}

// Evaluate selectors only in the inspected document. Never copy text or form values.
function anchorsFor(selectors) {
  return selectors.map(s => {
    const matches = document.querySelectorAll(s);
    if (matches.length !== 1) return {issue:matches.length ? 'ambiguous' : 'missing'};
    const el = matches[0], r = el.getBoundingClientRect(), style = getComputedStyle(el);
    if (!r.width || !r.height || style.visibility !== 'visible' || style.opacity === '0')
      return {issue:'hidden'};
    return {left:r.left+scrollX, right:r.right+scrollX, top:r.top+scrollY, bottom:r.bottom+scrollY};
  });
}

// Sample just the selected boxes on a separate blank page, independent of site JS and CSP.
async function inkBounds({png, boxes, background}) {
  const img = new Image();
  img.src = 'data:image/png;base64,' + png;
  await img.decode();
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d',{willReadFrequently:true});
  const bg = background.slice(1).match(/../g).map(s=>parseInt(s,16));
  return boxes.map(r => {
    if (r.issue) return r;
    const x = Math.floor(r.left), y = Math.floor(r.top);
    const w = Math.ceil(r.right)-x, h = Math.ceil(r.bottom)-y;
    if (x<0 || y<0 || x+w>img.width || y+h>img.height || w*h>16000000) return {issue:'out-of-bounds'};
    canvas.width=w; canvas.height=h;
    ctx.drawImage(img,x,y,w,h,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h).data;
    let left=w, top=h, right=0, bottom=0;
    for (let i=0;i<data.length;i+=4) {
      if (Math.max(Math.abs(data[i]-bg[0]),Math.abs(data[i+1]-bg[1]),Math.abs(data[i+2]-bg[2]))<=22) continue;
      const col=(i/4)%w, row=Math.floor(i/4/w);
      left=Math.min(left,col); top=Math.min(top,row);
      right=Math.max(right,col+1); bottom=Math.max(bottom,row+1);
    }
    return right ? {left:x+left,top:y+top,right:x+right,bottom:y+bottom} : {issue:'no-contrast'};
  });
}

function spacingPair([a,b], axis, boxes, ink) {
  const horizontal = axis === 'x';
  const [start,end,near,far] = horizontal ? ['left','right','top','bottom'] : ['top','bottom','left','right'];
  const gap = map => map.get(b)[start]-map.get(a)[end];
  const issue = [a,b].map(k=>ink.get(k).issue).find(Boolean);
  if (issue) return {issue};
  const u=ink.get(a), v=ink.get(b);
  const lo=Math.max(u[near],v[near]), hi=Math.min(u[far],v[far]);
  const pos=Math.round((lo+hi)/2);
  return {boxPx:Math.round(gap(boxes)*100)/100, inkPx:gap(ink),
    ...(hi<=lo ? {issue:'different-lines'} : {}),
    line:horizontal ? [u[end],pos,v[start],pos] : [pos,u[end],pos,v[start]]};
}

function drawSpacing(file, png, results) {
  const lines=[];
  for (const [i,row] of results.entries()) {
    for (const name of ['inner','outer']) {
      const pair=row[name];
      if (!pair.line) continue;
      const [x,y,a,b]=pair.line, color=name==='inner'?'#075bb0':'#b2390e';
      const dx=row.axis==='x'?0:4, dy=row.axis==='x'?4:0;
      lines.push('<g stroke="'+color+'" stroke-width="1.5"><path d="M'+x+' '+y+' L'+a+' '+b+
        ' M'+(x-dx)+' '+(y-dy)+' l'+(2*dx)+' '+(2*dy)+' M'+(a-dx)+' '+(b-dy)+' l'+(2*dx)+' '+(2*dy)+'"/></g>'+
        '<text x="'+((x+a)/2+dy+dx+2)+'" y="'+((y+b)/2-dy+dx)+'" fill="'+color+
        '" stroke="white" stroke-width="3" paint-order="stroke" font-family="Arial" font-size="13">'+(i+1)+' · '+pair.inkPx+'</text>');
    }
  }
  const w=png.readUInt32BE(16),h=png.readUInt32BE(20);
  fs.writeFileSync(file,'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+
    '<image width="'+w+'" height="'+h+'" href="data:image/png;base64,'+png.toString('base64')+'"/>'+lines.join('')+'</svg>');
}

async function auditSpacing(page, viewport, cfg, screenshot) {
  const groups=cfg.groups.filter(g=>viewport.width>=(g.minWidth??0) && viewport.width<=(g.maxWidth??Infinity));
  const selectors=[...new Set([...groups.flatMap(g=>[...g.inner,...g.outer]),...(cfg.visible||[])])];
  const png=await page.screenshot({fullPage:true,animations:'disabled',scale:'css'});
  const rects=await page.evaluate(anchorsFor,selectors);
  const sampler=await page.context().browser().newPage();
  let bounds;
  try {
    bounds=await sampler.evaluate(inkBounds,{png:png.toString('base64'),boxes:rects,background:cfg.background});
  } finally { await sampler.close(); }
  const map=rows=>new Map(selectors.map((s,i)=>[s,rows[i]]));
  const boxes=map(rects), ink=map(bounds);
  const groupsMeasured=groups.map(g=>{
    const inner=spacingPair(g.inner,g.axis,boxes,ink), outer=spacingPair(g.outer,g.axis,boxes,ink);
    const row={name:g.name,axis:g.axis,inner,outer};
    if (inner.issue || outer.issue) row.issue=inner.issue||outer.issue;
    else {
      row.deltaPx=outer.inkPx-inner.inkPx;
      if (Math.min(inner.inkPx,outer.inkPx)<0) row.issue='overlap';
      else if (row.deltaPx<=0) row.issue='weak-grouping';
      else if (row.deltaPx<(g.minDelta??0)) row.issue='low-separation';
      else if (outer.inkPx>(g.maxOuter??Infinity)) row.issue='excess-space';
    }
    return row;
  });
  const visibility=(cfg.visible||[]).map((s,i)=>{
    const r=boxes.get(s);
    return {index:i+1,issue:r.issue||ink.get(s).issue||
      (r.top<0||r.left<0||r.bottom>viewport.height||r.right>viewport.width?'outside-viewport':null)};
  });
  if (screenshot) drawSpacing(screenshot.replace(/\.png$/,'.spacing.svg'),png,groupsMeasured);
  return {groups:groupsMeasured,visibility};
}

module.exports = {readSpacing, auditSpacing};
