// Render the good and deliberately broken variants at the same width.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage();
    const probe = fs.readFileSync(path.join(__dirname, '../src/probe.js'), 'utf8');
    await page.setContent(`<html lang="ru"><style>
      p { font:16px/26px monospace; width:8ch }
      .section { display:grid; gap:26px } .group { display:grid; gap:6px }
      #outer { border-radius:26px; padding:10px } #inner { border-radius:16px }
      </style><h1 id="stop">Выбор.</h1><h2>Готовы?</h2><h3>Далее...</h3>
      <div class="subtitle" id="subtitle">Подзаголовок.</div>
      <p id="bad">Планы в <span>мае</span></p><p id="good">Планы в&nbsp;<span>мае</span></p>
      <div class="section"><div class="group"><label for="field">Длинное название поля для связи</label>
      <input id="field"></div><div id="next">Следующая группа</div></div>
      <div id="outer"><div id="inner">Содержание</div></div></html>`);
    for (const width of [320, 960]) {
      await page.setViewportSize({width, height:640});
      const observed = await page.evaluate(probe);
      assert.deepEqual(observed.possibleHeadingStops.map(item => item.id), ['stop', 'subtitle']);
      assert.deepEqual(observed.possibleHangingWords.map(item => item.id).filter(id => id === 'bad' || id === 'good'), ['bad']);
      const gaps = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        return [box('#field').top - box('label').bottom, box('#next').top - box('#field').bottom,
          box('#inner').left - box('#outer').left];
      });
      assert.deepEqual(gaps, [6, 26, 10]);
    }
    await page.setContent('<style>#more::after{content:"＋"}</style>' +
      '<button onclick="this.firstChild.textContent=\'−\'"><span id="sign">＋</span>Программа</button>' +
      '<button id="read">＋ Добавить 20 страниц</button><button id="more">Подробнее</button>' +
      '<button>+600 ₽</button><button>− 15 °C</button><button>2 + 3</button>' +
      '<button><span>+</span>600 ₽</button><button>Ноябрь-декабрь</button>');
    for (const sign of ['＋','−']) {
      if (sign === '−') await page.locator('#sign').click();
      assert.equal(await page.locator('#sign').innerText(), sign);
      assert.deepEqual((await page.evaluate(probe)).possibleTextIcons.map(x=>x.id), ['sign','read','more']);
    }
    console.log('OK: typography, spacing, text icons before/after, pseudo-elements and signed values.');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
