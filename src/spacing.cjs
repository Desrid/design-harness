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
    for (const prop of ['minWidth','maxWidth','minDelta','maxOuter','minInner','maxInner']) {
      if (g[prop] !== undefined && (!Number.isFinite(g[prop]) || g[prop] < 0))
        throw Error('spacing: invalid ' + prop);
    }
    if ((g.minInner??0)>(g.maxInner??Infinity)) throw Error('spacing: invalid inner range');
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
      else if (inner.inkPx<(g.minInner??1)) row.issue='tight-inner';
      else if (inner.inkPx>(g.maxInner??Infinity)) row.issue='loose-inner';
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

// Runs in the inspected document. Measure the rendered box, including transforms.
// A transparent, unpainted wrapper is not the edge of a button or a panel.
function iconClearance() {
  const problems=[]
  const control='button,a[href],summary,[role=button],[role=tab],[role=switch],[role=menuitem],[role=option],[role=combobox]'
  const parent=e=>e.parentElement||e.getRootNode().host
  const sides=['left','top','right','bottom']
  const label=e=>e.id?'#'+e.id:e.localName+':nth-child('+(Array.prototype.indexOf.call(e.parentNode.children,e)+1)+')'
  const visibleColor=c=>c!=='transparent'&&!/[,/]\s*0\s*\)$/.test(c)
  function visit(root){
    for(const e of root.querySelectorAll('*')){
      if(e.shadowRoot)visit(e.shadowRoot)
      if(!e.matches('svg,[data-icon],img[src*=".svg" i],img[src^="data:image/svg+xml"]')||e.ownerSVGElement)continue
      if(e.localName!=='svg'&&e.querySelector('svg,img'))continue
      const r=e.getBoundingClientRect()
      if(!r.width||!r.height||getComputedStyle(e).visibility!=='visible')continue
      if(r.width>40&&r.width>=2*r.height&&!e.hasAttribute('data-icon')&&
        e.closest('[data-logo],.logo,[class$="-logo" i],[class*="-logo " i]'))continue
      const boxes=[]
      let inControl=false,hidden=false
      for(let a=e;a;a=parent(a)){
        const s=getComputedStyle(a)
        if(+s.opacity===0){hidden=true;break}
        if(a===e||s.display==='contents')continue
        const interactive=a.matches(control)
        inControl ||= interactive
        const bordered=sides.some(k=>parseFloat(s.getPropertyValue('border-'+k+'-width'))>0)
        const painted=visibleColor(s.backgroundColor)||s.backgroundImage!=='none'||bordered||s.boxShadow!=='none'
        if(interactive||painted||a.hasAttribute('data-icon-inset')||a===document.documentElement)
          boxes.push({a,s,interactive})
      }
      if(hidden||(!inControl&&!e.hasAttribute('data-icon')&&
         (e.hasAttribute('data-art')||Math.max(r.width,r.height)>32)))continue
      for(const {a,s,interactive} of boxes){
        const q=a.getBoundingClientRect()
        if(!q.width||!q.height)continue
        const min=Math.max(4,Number(a.getAttribute('data-icon-inset'))||0)
        const gaps=[r.left-q.left,r.top-q.top,q.right-r.right,q.bottom-r.bottom]
        // Test a scroller's own content edges rather than its current crop.
        if(/auto|scroll/.test(s.overflowY)&&a!==document.documentElement){
          gaps[1]+=a.scrollTop
          gaps[3]+=a.scrollHeight-a.clientHeight-a.scrollTop
        }
        if(/auto|scroll/.test(s.overflowX)&&a!==document.documentElement){
          const range=a.scrollWidth-a.clientWidth
          const left=s.direction==='rtl'?range+a.scrollLeft:a.scrollLeft
          gaps[0]+=left
          gaps[2]+=range-left
        }
        const failures={}
        sides.forEach((side,i)=>{
          const px=gaps[i]-parseFloat(s.getPropertyValue('border-'+side+'-width'))
          if(px<min-0.01)failures[side]=Math.round(px*100)/100
        })
        if(Object.keys(failures).length)problems.push({icon:label(e),container:label(a),min,px:failures})
        if(interactive||a.hasAttribute('data-icon-inset'))break
        // A scrolling list may legitimately have items beyond its visible window.
        if(/auto|scroll/.test(s.overflowX+' '+s.overflowY))break
      }
    }
  }
  visit(document)
  return problems
}

// Run in each live document. Return selectors and geometry only, never values.
function controlDefects(required) {
  const issues={}
  const hit=(key,detail)=>(issues[key]??=[]).push(detail)
  const clear=v=>v==='transparent'||/rgba\([^)]*,\s*0\)|\/\s*0%?\)/.test(v)
  const shown=e=>e&&e.getClientRects().length&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})
  // Computed pseudo styles in Chromium can alias the host input. Check matched
  // author rules for BOTH slider parts, including stylesheets in open shadows.
  function sliderSkin(root,el){
    const skin={thumb:{},track:{}}
    function visit(rules){
      for(const rule of rules){
        if(rule.media&&!matchMedia(rule.media.mediaText).matches)continue
        if(rule.constructor.name==='CSSSupportsRule'&&!CSS.supports(rule.conditionText))continue
        if(rule.cssRules)visit(rule.cssRules)
        if(!rule.selectorText)continue
        for(const sel of rule.selectorText.split(',')){
          const m=sel.trim().match(/^(.*)::-(webkit-slider-thumb|webkit-slider-runnable-track|moz-range-thumb|moz-range-track)$/)
          if(!m)continue
          try{if(!el.matches(m[1]||'*'))continue}catch{continue}
          const part=skin[m[2].endsWith('thumb')?'thumb':'track']
          for(const k of rule.style)part[k]=rule.style.getPropertyValue(k)
          // var() on a shorthand leaves longhands empty until computed-value time.
          if(rule.style.background)part.background=rule.style.background
        }
      }
    }
    for(const sheet of [...root.styleSheets,...(root.adoptedStyleSheets||[])]){
      if(sheet.disabled||sheet.media?.mediaText&&!matchMedia(sheet.media.mediaText).matches)continue
      try{visit(sheet.cssRules)}catch{/* inaccessible styles cannot prove a custom skin */}
    }
    const painted=part=>part.height&&(part.background||part['background-color']||part['background-image']||part['border-top-color'])
    return painted(skin.thumb)&&painted(skin.track)&&skin.thumb.width&&
      (skin.thumb.appearance==='none'||skin.thumb['-webkit-appearance']==='none'||CSS.supports('-moz-appearance','none'))
  }
  const roots=[document]
  for(const root of roots){
    for(const node of root.querySelectorAll('*'))if(node.shadowRoot)roots.push(node.shadowRoot)
    for(const el of root.querySelectorAll('[title],form,dialog,audio[controls],video[controls],meter,progress,select,input[list],button,a[href],input,textarea,summary,[role=button],[role=combobox],[aria-haspopup=listbox],[role=switch],[role=option],[role=tab],[role=radio],[data-control]')){
      const id=el.id?'#'+el.id:el.localName
      if(el.matches('select,input[list]'))hit('system-select',id)
      // Hidden pickers and number inputs can still be activated programmatically.
      if(el.localName==='input'&&['number','date','month','week','datetime-local','time','color','search'].includes(el.type))
        hit('system-input',{id,type:el.type})
      if(el.matches('audio[controls],video[controls],meter,progress'))hit('system-widget',id)
      if(!shown(el))continue
      const s=getComputedStyle(el)
      if(el.matches('[title]:not(iframe)')&&el.getAttribute('title').trim())hit('system-tooltip',id)
      if(el.matches('input[type=file]'))hit('system-file',id)
      if(el.matches('button,input,textarea')&&(s.appearance!=='none'||['inset','outset'].includes(s.borderTopStyle)))
        hit('system-appearance',id)
      if(el.matches('textarea')&&s.resize!=='none')hit('system-resizer',id)
      if(el.matches('summary')&&s.display.includes('list-item')&&s.listStyleType!=='none')hit('system-marker',id)
      if(el.matches('input[type=range]')&&!sliderSkin(root,el))hit('system-slider',id)
      if(el.matches('form:not([novalidate])')&&el.querySelector('[required],[pattern],[type=email],[type=url],[minlength]'))
        hit('system-validation',id)
      if(el.matches('dialog[open]')&&['outset','inset'].includes(s.borderTopStyle))hit('system-dialog',id)
      if(el.matches('[data-calendar]')){
        const field=root.getElementById(el.dataset.calendar),icon=el.querySelector('svg')
        if(!shown(field)||!shown(icon))hit('missing-field-icon',id)
        else{
          const r=field.getBoundingClientRect(),g=icon.getBoundingClientRect()
          const inset=r.right-g.right,dy=Math.abs(g.top+g.bottom-r.top-r.bottom)/2
          const gap=parseFloat(getComputedStyle(field).paddingRight)-inset-g.width
          if(inset<12||dy>1||gap<8)hit('field-icon-spacing',{id,inset,dy,gap})
        }
        if(required&&!required.some(selector=>{try{return el.matches(selector)}catch{return false}}))hit('untested-calendar',id)
        if(el.getAttribute('aria-expanded')==='true'){
          const calendar=root.getElementById(el.getAttribute('aria-controls'))
          if(!shown(calendar)||!calendar.matches('[role=dialog]')||!calendar.querySelector('[data-day]'))hit('missing-calendar',id)
        }
      }
      const border=['Top','Bottom','Left','Right'].every(k=>parseFloat(s['border'+k+'Width'])>0&&!clear(s['border'+k+'Color']))
      const outline=parseFloat(s.outlineWidth)>0&&s.outlineStyle!=='none'&&!clear(s.outlineColor)
      const rings=s.boxShadow.split(/,(?![^(]*\))/).filter(v=>{
        const [x,y,blur,spread]=(v.match(/-?[\d.]+px/g)||[]).map(parseFloat)
        return !clear(v)&&x===0&&y===0&&blur<1&&spread>0
      })
      if(+border + +outline + rings.length>1)hit('double-ring',id)
      if(!el.matches('[role=combobox],[aria-haspopup=listbox]'))continue
      if(required&&!required.some(selector=>{try{return el.matches(selector)}catch{return false}}))hit('untested-choice',id)
      const svg=[...el.querySelectorAll('svg')].filter(shown).at(-1)
      if(!svg||!svg.querySelector('path,polyline,polygon,line,use,image'))hit('missing-chevron',id)
      if(svg){
        const box=el.getBoundingClientRect(),r=svg.getBoundingClientRect(),rtl=s.direction==='rtl'
        const inset=rtl?r.left-box.left:box.right-r.right
        const dy=Math.abs(r.top+r.bottom-box.top-box.bottom)/2
        let gap=Infinity
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
        for(let t=walker.nextNode();t;t=walker.nextNode()){
          if(!t.textContent.trim()||t.parentElement.closest('svg'))continue
          const range=document.createRange()
          range.selectNodeContents(t)
          const b=t.parentElement===el?range.getBoundingClientRect():t.parentElement.getBoundingClientRect()
          if(b.width)gap=Math.min(gap,rtl?b.left-r.right:r.left-b.right)
        }
        if(![16,24,32].includes(r.width)||r.height!==r.width||inset<12||dy>1||gap<8)
          hit('chevron-spacing',{id,inset,dy,gap:Number.isFinite(gap)?gap:null,width:r.width,height:r.height})
      }
      const expanded=el.getAttribute('aria-expanded')
      if(expanded==='true'){
        const popup=root.getElementById(el.getAttribute('aria-controls'))
        if(!shown(popup)||!popup.matches('[role=listbox]')||![...popup.querySelectorAll('[role=option]')].some(shown))
          hit('missing-listbox',id)
      }else if(expanded!=='false')hit('missing-expanded',id)
    }
  }
  return issues
}

async function auditControls(page,required){
  const found={}
  for(const frame of page.frames()){
    const results=await frame.evaluate(controlDefects,frame===page.mainFrame()?required:undefined)
    for(const [code,items] of Object.entries(results))(found[code]??=[]).push(...items)
  }
  return found
}


module.exports = {controlDefects, auditControls, readSpacing, auditSpacing, iconClearance};
