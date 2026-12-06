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
  const allowed = [16,24,32];
  for (const el of elements) {
    const css = getComputedStyle(el);
    const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (own && (glyph.test(own) || iconFont.test(css.fontFamily) || (/^[x×+<>]$/i.test(own) && el.closest(controlSelector)))) {
      textIcons.push({...rect(el), reason:'текст или иконочный шрифт'});
    }
    for (const pseudo of ['::before','::after','::marker']) {
      const p = getComputedStyle(el, pseudo);
      if (glyph.test(p.content) || (p.content && !['normal','none','""'].includes(p.content) && iconFont.test(p.fontFamily))) {
        textIcons.push({...rect(el), reason:pseudo});
      }
    }
    const declared = el.matches('[data-icon],.icon,[class*="icon-" i]');
    if (el.localName === 'svg' || (el.localName === 'img' && (declared || el.closest(controlSelector)))) {
      const r = rect(el);
      const possible = declared || !!el.closest(controlSelector) || (r.width <= 40 && r.height <= 40);
      if (possible) {
        const isSvg = el.localName === 'svg' || /\.svg(?:[?#]|$)|^data:image\/svg\+xml/i.test(el.currentSrc || el.src);
        if (!isSvg || !allowed.includes(r.width) || r.width !== r.height || el.querySelector('image,text,foreignObject')) svgIssues.push(r);
      }
    } else if (declared && !el.querySelector('svg,img') && !el.closest('svg')) reviewIcons.push(rect(el));
    if (el.matches(controlSelector) || declared || el.matches('label,[data-control]')) {
      const hasBorder = ['Top','Right','Bottom','Left'].some(side => parseFloat(css['border'+side+'Width']) > 0 && !['none','hidden'].includes(css['border'+side+'Style']));
      const outline = css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0;
      const shadows = css.boxShadow.split(/,(?![^()]*\))/);
      const ringShadow = shadows.some(shadow => {
        const px = shadow.match(/-?[\d.]+px/g)?.map(parseFloat) || [];
        return px.length >= 4 && px[0] === 0 && px[1] === 0 && px[2] === 0 && px[3] !== 0;
      });
      if ((hasBorder && (outline || ringShadow)) || (outline && ringShadow)) extraRings.push({...rect(el),hover:el.matches(':hover'),active:el.matches(':active'),focusVisible:el.matches(':focus-visible')});
    }
    if (el.matches('[class*="eyebrow" i],[class*="subtitle" i],[class*="kicker" i],[class*="badge" i],[class~="lead" i]') && own) copyReview.push(rect(el));
  }
  return {
    viewport: [page.clientWidth, page.clientHeight], documentWidth: page.scrollWidth,
    horizontalOverflow: page.scrollWidth > page.clientWidth + 1,
    possibleUnnamedControls: controls.filter(el => !label(el)).map(rect),
    possibleTextIcons: textIcons, possibleSvgIssues: svgIssues, possibleNonSvgIcons: reviewIcons,
    possibleDoubleRings: extraRings, copyToMatchAgainstBrief: copyReview,
    verticalScrollRegions: elements.filter(el => /auto|scroll/.test(getComputedStyle(el).overflowY)
      && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1).map(rect),
    missingImageAlternatives: elements.filter(el => el.matches('img:not([alt])')).map(rect),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    note: 'Кандидаты в текущем состоянии. Сверьте роль знака, CSS-маски, вложенные рамки, фокус после реального ввода и ТЗ. Большие SVG-графики и логотипы требуют отдельной классификации.'
  };
})()
