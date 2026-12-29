(() => {
  const page = document.documentElement;
  const elements = [];
  function collect(root) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) collect(el.shadowRoot);
      if (el.getClientRects().length && getComputedStyle(el).visibility === 'visible') elements.push(el);
    }
  }
  collect(document.body);
  const controlSelector = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="radio"]';
  const controls = elements.filter(el => el.matches(controlSelector));
  // Only flag signs at a control's edge. Leave signed amounts and expressions alone.
  function signIcon(el, text) {
    const control = el.closest(controlSelector);
    if (!control) return false;
    const value = text.trim().replace(/^(['"])(.*)\1$/u, '$2').trim();
    if (/^[+＋−﹣－-]$/u.test(value)) {
      return !/^[+＋−﹣－-]\s*\d/u.test(control.textContent.trim());
    }
    return /^[+＋−﹣－-]\s+(?!\s|\d)\S/u.test(value) || /\s[+＋−﹣－-]$/u.test(value);
  }
  const rect = el => {
    const r = el.getBoundingClientRect();
    return {element: el.localName, id: el.id, x: Math.round(r.x), y: Math.round(r.y),
            width: r.width, height: r.height};
  };
  function label(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    return ids.map(id => el.getRootNode().getElementById?.(id)?.textContent || '').join(' ').trim()
      || el.getAttribute('aria-label')?.trim() || el.innerText?.trim()
      || Array.from(el.labels || [], l => l.innerText).join(' ').trim()
      || el.getAttribute('value') || el.querySelector('img[alt]')?.alt || el.title || '';
  }
  const glyph = /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u25ff\u2600-\u27bf\ue000-\uf8ff]|\p{Extended_Pictographic}/u;
  const iconFont = /material (icons|symbols)|font\s*awesome|icomoon|bootstrap-icons|iconfont/i;
  const textIcons = [], svgIssues = [], reviewIcons = [], extraRings = [], copyReview = [];
  const headingStops = [], hangingWords = [];
  const heading = 'h1,h2,h3,h4,h5,h6,[role="heading"],[data-subtitle],.subtitle';
  const textBlock = heading + ',p,li,dt,dd,label,figcaption,button,th,td';
  function checkRussianLines(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const spans = [];
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const owner = node.parentElement;
      if (owner.closest(textBlock) !== el || owner.closest('script,style,code,pre,textarea,[contenteditable="true"]')
          || !owner.getClientRects().length || getComputedStyle(owner).visibility !== 'visible') {
        text += '\u0000';
        continue;
      }
      spans.push({node, start:text.length, end:text.length + node.length});
      text += node.data;
    }
    const short = /(?:^|[^\p{L}\p{N}_])(без|для|при|про|над|под|из|на|по|от|до|за|со|во|об|ко|но|в|к|с|у|о|и|а)([ \t\r\n]+)(?=[«„"(\p{L}\p{N}])/giu;
    const range = document.createRange();
    let index = 0;
    function glyphAt(offset) {
      while (index < spans.length && spans[index].end <= offset) index++;
      const span = spans[index];
      if (!span || span.start > offset) return null;
      range.setStart(span.node, offset - span.start);
      range.setEnd(span.node, offset - span.start + 1);
      return range.getBoundingClientRect();
    }
    for (const match of text.matchAll(short)) {
      const next = match.index + match[0].length;
      const last = glyphAt(next - match[2].length - 1);
      const first = glyphAt(next);
      if (last?.width && first?.width && first.top >= last.bottom - 1)
        hangingWords.push({...rect(el), word:match[1], context:text.slice(next, next + 24)});
    }
  }
  const allowed = [16,24,32];
  const clipped = [], broken = [], nested = [], headingGaps = [], actions = [];
  const repeatedLabels = [], duplicateCopy = [];
  const panels = new Set(), actionGroups = new Map();
  const painted = color => color !== 'transparent' && !/^rgba\(.*,[\s]*0\)$/.test(color);
  const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const panel = 'article,section,aside,li,div,fieldset,[data-card]';
  const readerOnly = (el,css) => ['absolute','fixed'].includes(css.position) &&
    el.offsetWidth<=1 && el.offsetHeight<=1 &&
    (css.clip==='rect(0px, 0px, 0px, 0px)' || css.clipPath==='inset(50%)');
  const markup = [], filler = [], generic = [], grids = new Map();
  const excluded = 'pre,code,kbd,samp,textarea,select,script,style,[role="textbox"],[data-code-example]';
  const visible = el => {
    if (el.checkVisibility && !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Keep the text out of the audit record. Never treat a copy heuristic as a defect.
  function reviewCopy(el, own) {
    if (!own || el.isContentEditable || el.closest(excluded) || !visible(el)) return;
    const raw = /<\/?(?:article|div|span|button|section|footer|header|script|input|img|strong|p|a|h[1-6])(?:\s[^<>]*)?\/?>/iu;
    const attr = /(?:^|[\s"';])(?:aria-[\w-]+|data-[\w-]+|class(?:Name)?|on(?:click|input|change)|href|style)\s*=\s*(?:["'][^"']*["']\s*>|[^\s<>]+>)/iu;
    const js = /(?:\bthis\.(?:on\w+|innerHTML|textContent)\s*[+]?=|\bdocument\.(?:getElementById|querySelector)\s*\(|\bclassList\.(?:toggle|add|remove)\s*\()/u;
    for (const [pattern,reason] of [[raw,'tag'],[attr,'attribute'],[js,'script']]) {
      if (!pattern.test(own)) continue;
      const location=rect(el);
      for (const node of el.childNodes) {
        if (node.nodeType!==3) continue;
        const match=node.data.match(pattern);
        if (!match) continue;
        const range=document.createRange();
        range.setStart(node,match.index);
        range.setEnd(node,match.index+match[0].length);
        const r=range.getBoundingClientRect();
        if (r.width && r.height) markup.push({...location,x:Math.round(r.x),y:Math.round(r.y),
          width:Math.ceil(r.width),height:Math.ceil(r.height),reason});
        break;
      }
      break;
    }
    if (/lorem\s+ipsum|рыба\s+текста|(?:здесь будет|вставьте сюда) (?:ваш |ваша )?(?:текст|заголовок|описание|картинка)|\{\{\s*[\w.]+\s*\}\}|\$\{[\w.]+\}/iu.test(own))
      filler.push(rect(el));
    if (el.matches(headings + ',strong,dt,[data-subtitle],.subtitle') &&
        /^(?:индивидуальный подход|высокое качество|команда профессионалов|инновационные решения|выгодные цены|почему выбирают нас|над[её]жный партн[её]р|новый уровень возможностей)[.!?]?$/iu.test(own))
      generic.push(rect(el));
  }
  function reviewGrid(el, css) {
    if (!['grid','flex','inline-grid'].includes(css.display) || el.children.length < 3 ||
        el.closest('nav,table,form,[role="grid"],[role="listbox"],[role="navigation"],[data-comparison]') ||
        !visible(el)) return;
    const cells = Array.from(el.children).filter(c=>c.matches(panel) && visible(c));
    if (cells.length < 3 || !cells.every(c=>c.querySelector(headings) && c.querySelector('p'))) return;
    const boxes = cells.map(c=>c.getBoundingClientRect());
    if (boxes.some(r=>r.width < 96 || r.height < 56 || Math.abs(r.width-boxes[0].width)>2)) return;
    const shape = c => Array.from(c.children).map(child=>child.matches(headings) ? 'heading' : child.localName).join('/');
    const pattern = shape(cells[0]);
    if (!pattern || !cells.every(c=>shape(c)===pattern)) return;
    const columns = boxes.filter(r=>Math.abs(r.top-boxes[0].top)<2).length;
    const key = [columns,pattern].join(':');
    if (!grids.has(key)) grids.set(key,[]);
    grids.get(key).push({group:rect(el),columns,count:cells.length});
  }
  const normalizeTitle = s => s?.trim().toLowerCase().replace(/\s+/gu,' ').replace(/[.:]$/u,'');
  function reviewLayout(el, css) {
    if (el.matches('img') && el.complete && !el.naturalWidth &&
        (el.currentSrc || el.getAttribute('src') || el.getAttribute('srcset'))) broken.push(rect(el));
    if (el.matches(textBlock + ',a[href],[role="button"]') && el.innerText?.trim() &&
        css.textOverflow !== 'ellipsis' && css.webkitLineClamp === 'none') {
      const dx = el.scrollWidth - el.clientWidth, dy = el.scrollHeight - el.clientHeight;
      const x = el.clientWidth && dx > 1 && /hidden|clip/.test(css.overflowX);
      const y = el.clientHeight && dy > 1 && /hidden|clip/.test(css.overflowY);
      if (x || y) clipped.push({...rect(el), excessX:x ? dx : 0, excessY:y ? dy : 0});
    }
    if (el.matches(headings)) {
      const prev = el.previousElementSibling, next = el.nextElementSibling;
      const title = el.innerText?.trim().toLowerCase();
      for (const neighbor of [prev, next]) {
        if (!neighbor?.matches('p,span,small,div,strong') || !neighbor.getClientRects().length ||
            neighbor.querySelector('a,button,input,img,svg') || getComputedStyle(neighbor).visibility !== 'visible') continue;
        const text = neighbor.innerText?.trim();
        if (text && normalizeTitle(title) === normalizeTitle(text)) {
          duplicateCopy.push({heading:rect(el), copy:rect(neighbor)});
        } else if (neighbor === prev && text && text.length <= 40 &&
            neighbor.matches('small,span,strong,[data-eyebrow],.eyebrow,.kicker') &&
            parseFloat(getComputedStyle(neighbor).fontSize) < parseFloat(css.fontSize)) {
          const labelBox = neighbor.getBoundingClientRect(), titleBox = el.getBoundingClientRect();
          if (labelBox.bottom <= titleBox.top + 1 && titleBox.top - labelBox.bottom <= 24)
            repeatedLabels.push(rect(neighbor));
        }
      }
      if (prev?.matches('p,ul,ol,figure,table') && next?.matches('p,ul,ol,figure,table') &&
          prev.getClientRects().length && next.getClientRects().length) {
        const a = prev.getBoundingClientRect(), b = el.getBoundingClientRect(), c = next.getBoundingClientRect();
        const above = Math.round(b.top - a.bottom), below = Math.round(c.top - b.bottom);
        if (above >= 0 && below > above + 2 && Math.max(a.left,b.left,c.left) < Math.min(a.right,b.right,c.right))
          headingGaps.push({...rect(el), above, below});
      }
    }
    if (el.matches(panel) && el.clientWidth >= 80 && el.clientHeight >= 40 &&
        parseFloat(css.borderTopLeftRadius) > 0 &&
        ((parseFloat(css.borderTopWidth) > 0 && painted(css.borderTopColor)) || css.boxShadow !== 'none')) {
      panels.add(el);
      const parent = el.parentElement;
      const outer = panels.has(parent) ? parent : panels.has(parent?.parentElement) ? parent.parentElement : null;
      if (outer) nested.push({outer:rect(outer), inner:rect(el)});
    }
    if (el.matches('button,a[href],[role="button"],input[type="submit"]') &&
        !el.matches(':disabled,[aria-disabled="true"],[aria-pressed],[aria-expanded]') &&
        !el.closest('nav,[role="toolbar"],[role="navigation"]') && el.parentElement &&
        css.backgroundImage === 'none' && painted(css.backgroundColor) && label(el)) {
      const parent = el.parentElement;
      if (!actionGroups.has(parent)) actionGroups.set(parent, new Map());
      const group = actionGroups.get(parent), key = [css.backgroundColor,css.color,css.fontWeight].join('|');
      if (!group.has(key)) group.set(key, []);
      group.get(key).push(rect(el));
    }
  }
  for (const el of elements) {
    const css = getComputedStyle(el);
    if (readerOnly(el,css)) continue;
    if (el.matches(heading) && /(?<!\.)\.$/u.test(el.innerText?.trim() || '')) headingStops.push(rect(el));
    if (el.matches(textBlock) && /[А-Яа-яЁё]/u.test(el.textContent) && !el.isContentEditable) checkRussianLines(el);
    reviewLayout(el, css);
    const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    reviewCopy(el, own);
    reviewGrid(el, css);
    if (own && (glyph.test(own) || signIcon(el, own) || iconFont.test(css.fontFamily) || (/^[x×<>]$/i.test(own) && el.closest(controlSelector)))) {
      textIcons.push({...rect(el), reason:'текст или иконочный шрифт'});
    }
    for (const pseudo of ['::before','::after','::marker']) {
      const p = getComputedStyle(el, pseudo);
      if (glyph.test(p.content) || (p.content && !['normal','none','""'].includes(p.content) &&
          (signIcon(el, p.content) || iconFont.test(p.fontFamily)))) {
        textIcons.push({...rect(el), reason:pseudo});
      }
    }
    const declared = el.matches('[data-icon],.icon,[class*="icon-" i]');
    if (el.localName === 'svg' || (el.localName === 'img' && (declared || el.closest(controlSelector)))) {
      const r = rect(el);
      const wordmark = r.width>40 && r.width>=2*r.height &&
        el.closest('[data-logo],.logo,[class$="-logo" i],[class*="-logo " i]');
      const possible = declared || (!wordmark && !!el.closest(controlSelector)) || (r.width <= 40 && r.height <= 40);
      if (possible) {
        const isSvg = el.localName === 'svg' || /\.svg(?:[?#]|$)|^data:image\/svg\+xml/i.test(el.currentSrc || el.src);
        if (!isSvg || !allowed.includes(r.width) || r.width !== r.height || el.querySelector('image,text,foreignObject')) svgIssues.push(r);
      }
    } else if (declared && !el.querySelector('svg,img') && !el.closest('svg')) reviewIcons.push(rect(el));
    if (el.matches(controlSelector) || declared || el.matches('label,[data-control]')) {
      const clear = v => v==='transparent'||/rgba\([^)]*,\s*0\)|\/\s*0%?\)/.test(v);
      const hasBorder = ['Top','Right','Bottom','Left'].every(side => !clear(css['border'+side+'Color']) && parseFloat(css['border'+side+'Width']) > 0 && !['none','hidden'].includes(css['border'+side+'Style']));
      const outline = !clear(css.outlineColor) && css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0;
      const shadows = css.boxShadow.split(/,(?![^()]*\))/);
      const ringShadow = shadows.some(shadow => {
        const px = shadow.match(/-?[\d.]+px/g)?.map(parseFloat) || [];
        return !clear(shadow) && px.length >= 4 && px[0] === 0 && px[1] === 0 && px[2] === 0 && px[3] !== 0;
      });
      if ((hasBorder && (outline || ringShadow)) || (outline && ringShadow)) extraRings.push({...rect(el),hover:el.matches(':hover'),active:el.matches(':active'),focusVisible:el.matches(':focus-visible')});
    }
    if (el.matches('[class*="eyebrow" i],[class*="subtitle" i],[class*="kicker" i],[class*="badge" i],[class~="lead" i]') && own) copyReview.push(rect(el));
  }
  for (const [parent, groups] of actionGroups) {
    for (const buttons of groups.values()) {
      if (buttons.length > 1) actions.push({group:rect(parent), buttons});
    }
  }
  return {
    viewport: [page.clientWidth, page.clientHeight], documentWidth: page.scrollWidth,
    brokenImages: broken, possibleClippedText: clipped, possibleDetachedHeadings: headingGaps,
    possibleNestedPanels: nested, possibleCompetingActions: actions,
    possibleRepeatedEyebrows: repeatedLabels.length >= 3 ? repeatedLabels : [],
    possibleDuplicateCopy: duplicateCopy,
    possibleMarkupLeak: markup, possiblePlaceholderCopy: filler,
    possibleGenericHeadings: generic.length >= 2 ? generic : [],
    possibleRepeatedGrids: Array.from(grids.values()).filter(group=>group.length>1).flat(),
    horizontalOverflow: page.scrollWidth > page.clientWidth + 1,
    possibleUnnamedControls: controls.filter(el => !label(el)).map(rect),
    possibleTextIcons: textIcons, possibleSvgIssues: svgIssues, possibleNonSvgIcons: reviewIcons,
    possibleDoubleRings: extraRings, copyToMatchAgainstBrief: copyReview,
    possibleHeadingStops: headingStops, possibleHangingWords: hangingWords,
    verticalScrollRegions: elements.filter(el => /auto|scroll/.test(getComputedStyle(el).overflowY)
      && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1).map(rect),
    missingImageAlternatives: elements.filter(el => el.matches('img:not([alt])')).map(rect),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    note: 'Кандидаты в текущем состоянии. Сверьте роль знака, CSS-маски, вложенные рамки, фокус после реального ввода и ТЗ. Большие SVG-графики и логотипы требуют отдельной классификации.'
  };
})()
