(async (anchors) => {
  await document.fonts.ready;
  await Promise.all([...document.images].filter(el => el.getClientRects().length > 0 && el.loading !== 'lazy').map(el => el.decode().catch(() => undefined)));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const boxes = {};
  for (const [name, selector] of Object.entries(anchors)) {
    const matches = document.querySelectorAll(selector);
    if (matches.length !== 1) throw Error(name + ': нужен один элемент, найдено ' + matches.length);
    const r = matches[0].getBoundingClientRect();
    if (!r.width || !r.height) throw Error(name + ': элемент скрыт');
    boxes[name] = {left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:r.width, height:r.height,
                   centerX:r.left + r.width / 2, centerY:r.top + r.height / 2};
  }
  return {viewport:[innerWidth, innerHeight], dpr:devicePixelRatio, boxes};
})
