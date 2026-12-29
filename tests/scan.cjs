// End-to-end tests for the portable command and installed Node runner.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'desrid-scan-'));
const doc = body => '<!doctype html><meta charset="utf-8"><style>p,h2{margin:0}button,input,textarea{appearance:none;border:0;padding:8px;resize:none}button{background:#222;color:white}</style>' + body;
function fixture(name, body) {
  const file = path.join(work, name + '.html');
  fs.writeFileSync(file, doc(body));
  return file;
}
function run(portable, expected, ...args) {
  const command = portable ? process.env.PYTHON || 'python' : process.execPath;
  const script = portable ? path.join(work,'desrid_design.py') : 'skills/desrid-design/references/scan.cjs';
  const result = spawnSync(command, portable ? [script, 'scan', ...args] : [script, ...args],
    {cwd:root, encoding:'utf8',timeout:45000});
  assert.equal(result.status, expected, result.stderr + result.stdout);
  if (expected === 2) return assert.match(result.stderr, /Scan incomplete/);
  assert(!result.stdout.includes('private-token'));
  return JSON.parse(result.stdout);
}
try {
  fs.copyFileSync(path.join(root,'desrid_design.py'), path.join(work,'desrid_design.py'));
  const brief=path.join(work,'brief.json'),steps=path.join(work,'steps.json');
  const demo=run(true,0,'examples/content.html','--brief','examples/brief.json','--steps','examples/steps.json',
                 '--widths','390,1440','--screens',path.join(work,'demo'));
  assert.deepEqual(demo.summary.filter(x=>x.reason==='unlisted-value').map(x=>[x.step,x.widths]),
    [[null,[390,1440]],['back',[390,1440]]]);
  assert(fs.existsSync(path.join(work,'demo','current-390.step-2.png')));
  for (const row of demo.reports) {
    assert.equal(row.states[0].brief.facts[0].status,'matched');
    assert(!row.states[0].review.content);
  }
  const grid='<section style="display:grid;grid-template-columns:repeat(3,1fr)">'+
    '<article style="min-height:80px"><h3>Этап</h3><p>Описание</p></article>'.repeat(3)+'</section>';
  const planted=fixture('content',`
    <h2>Высокое качество</h2><h2>Индивидуальный подход</h2>
    <p>Здесь будет текст</p><main> aria-live="polite"&gt;<button>this.onclick=null</button></main>
    <code>&lt;div&gt;</code><div hidden>this.onclick=null</div><textarea>private-token</textarea>
    <figure><figcaption style="position:absolute;clip:rect(0,0,0,0);width:1px;height:1px;overflow:hidden">99 дней</figcaption></figure>
    <a class="shop-logo" href="/"><svg width="202" height="32"></svg></a>
    <a class="shop-logo" href="/"><svg id="tiny" width="18" height="18"></svg></a>
    <div contenteditable>aria-live="polite"&gt;</div>${grid}${grid}<div data-comparison>${grid}</div>
    <p id="a">10&nbsp;дней</p><p id="b">Пример 30 ₽</p><p id="c">20%</p>
    <p id="d">15 мм</p><p style="opacity:0">100 ₽</p><p id="other">50 <strong>кг</strong></p>
    <p id="below" style="margin-top:1000px">Заявка</p>`);
  const pickers=fixture('choices',`
    <select hidden style="appearance:base-select"><option>Этап</option></select>
    <input list="names"><datalist id="names"><option value="A"></datalist>
    <button id="duplicate" style="border:1px solid;outline:2px solid blue">B</button>
    <button id="single" style="border:1px solid transparent;outline:2px solid blue">C</button>
    <button role="combobox" aria-expanded="true" style="padding:0"><span>Этап</span><svg width="16" height="16"><path d="M2 5L8 10L14 5"/></svg></button>
    <button role="combobox" aria-expanded="false" id="noicon">Список</button>`);
  const issues=run(false,1,pickers,'--widths','820').reports[0].defects;
  assert.equal(issues['system-select'].length,2);
  assert.deepEqual(issues['double-ring'],['#duplicate']);
  assert.deepEqual(issues['missing-chevron'],['#noicon']);
  assert(issues['chevron-spacing'][0].inset<12&&issues['missing-listbox'].length===1);
  const defaults=fixture('native-widgets',`
    <input type="number"><input hidden type="date"><input type="color"><input type="time">
    <input type="range"><button style="appearance:auto" title="Открыть">Тест</button>
    <details><summary>Читать</summary></details><form><input required></form>
    <progress></progress><audio controls></audio><input type="file">
    <textarea style="resize:both"></textarea>`);
  const native=run(false,1,defaults,'--widths','820').reports[0].defects;
  assert.deepEqual(native['system-input'].map(e=>e.type),['number','date','color','time']);
  for(const key of ['appearance','slider','tooltip','marker','validation','widget','file','resizer'])
    assert(native['system-'+key]?.length,key);
  const entries=[
    {id:'a',selector:'#a',text:'10 дней'}, {id:'b',selector:'#b',text:'Пример 30 ₽',kind:'example',marker:'Пример'},
    {id:'c',selector:'#c',text:'20%',kind:'assumption'}, {id:'d',selector:'#d',text:'private-token',source:'private-token'},
    {id:'absent',selector:'#absent',text:'нет'}, {id:'ambiguous',selector:'h2',text:'нет'}
  ];
  fs.writeFileSync(brief,JSON.stringify({facts:entries,firstScreen:['#below','h2','#absent']}));
  const audit=run(false,1,planted,'--brief',brief,'--widths','820').reports[0];
  assert.deepEqual(audit.defects.iconEdge.map(x=>x.icon),['#tiny']);
  assert.deepEqual(audit.brief.facts.map(f=>f.status),['source-missing','matched','label-missing','mismatch','missing','ambiguous']);
  assert.deepEqual(audit.brief.firstScreen.map(f=>f.issue),['outside-viewport','ambiguous','missing']);
  assert.equal(audit.review.content.filter(x=>x.issue==='unlisted-value').length,1);
  assert(!audit.review.possibleClippedText);
  assert.deepEqual(audit.review.possibleSvgIssues.map(x=>x.id),['tiny']);
  assert.deepEqual(audit.review.possibleMarkupLeak.map(x=>x.reason),['attribute','script']);
  assert.equal(audit.review.possibleRepeatedGrids.length,2);
  assert.equal(audit.review.possibleGenericHeadings.length,2);
  assert.equal(audit.review.possiblePlaceholderCopy.length,1);
  const post=fixture('after-click','<button onclick="document.querySelector(\'p\').hidden=false">Далее</button>'+
    '<p hidden style="width:1600px">&lt;span&gt;</p>');
  fs.writeFileSync(steps,JSON.stringify([{name:'show',click:'button',waitFor:'p'}]));
  const stepped=run(false,1,post,'--steps',steps,'--before',post,'--widths','390').reports[0];
  assert(!stepped.defects.overflowPx && stepped.states[0].defects.overflowPx>0);
  assert.equal(stepped.baselineStates[0].review.possibleMarkupLeak[0].reason,'tag');
  assert(!run(true,0,post,'--widths','390').reports[0].states);
  fs.writeFileSync(steps,'[]');
  run(false,2,post,'--steps',steps);
  fs.writeFileSync(brief,JSON.stringify({facts:[entries[0],entries[0]]}));
  run(true,2,post,'--brief',brief);
  const form = '<form action="/save"><input name="mail" value="private-token" aria-label="Почта"><button>Записаться</button></form>';
  const link = '<a href="/news?private-token">Новости</a>';
  const clean = fixture('после правки', '<h1>Мастерская</h1>' + form + link + '<input hidden name="day" aria-label="Дата">');
  const before = fixture('до правки', '<h1>Мастерская</h1>' + form + link + link + '<button>Отмена</button><input name="day" aria-label="Дата">');
  const shots = path.join(work,'screens');
  const checked = run(true, 0, clean, '--before', before, '--widths','390,760,761', '--screens',shots);
  assert.equal(checked.status,'review');
  assert.equal(checked.reports.length, 3);
  for (const {review, viewport} of checked.reports) {
    assert.deepEqual(review.removedOrChanged.map(x => x.kind), ['link','action','field']);
    for (const side of ['current','before']) assert(fs.statSync(path.join(shots,side+'-'+viewport.width+'.png')).size > 0);
  }
  const bad = fixture('broken', `
    <style>.panel{border:1px solid #444;border-radius:12px;padding:8px;min-height:44px}
      @media(max-width:500px){#short{width:24px;white-space:nowrap;overflow:hidden}}</style>
    <p id="short">Записаться на субботу</p>
    <section><p>Описание</p><h2 style="margin:4px 0 30px">Цена</h2><p>500 ₽</p></section>
    <div class="panel"><div class="panel">Группа</div></div>
    <div><button>Начать</button><button>Заказать</button></div>
    <section><h2>Отзывы</h2><p>Отзывы</p></section>
    ${[1,2,3].map(n=>'<section><small>Пункт</small><h2>Раздел '+n+'</h2></section>').join('')}
    <img alt="Фото" width="100" height="100" src="missing.png">`);
  const report = run(false,1,bad);
  assert.equal(report.status,'defects');
  assert.deepEqual(report.reports.map(r=>r.viewport.width), [390,768,1440]);
  for (const {defects,review,viewport} of report.reports) {
    assert.equal(defects.brokenImages.length,1);
    assert.equal(review.possibleRepeatedEyebrows.length,3);
    for (const key of ['possibleDetachedHeadings','possibleCompetingActions','possibleNestedPanels','possibleDuplicateCopy'])
      assert.equal(review[key]?.length,1,key);
    assert.equal(review.possibleClippedText?.[0]?.id,viewport.width===390?'short':undefined);
  }
  const fixed = fixture('fixed', `<p style="width:60px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Коротко о нас</p>
    <nav><button>Архив</button><button>Карта</button></nav>
    <div><button>Запись</button><button disabled>Далее</button></div>
    <img hidden alt="" src="missing.png"><section><small>Курс</small><h2>Набор</h2></section>`);
  assert.equal(run(true,0,fixed,'--before',fixed,'--widths','390').status,'clear');
  assert.equal(run(false,0,fixture('empty',''),'--widths','390').status,'review');
  run(true,2,clean,'--widths','0');
  run(false,2,clean,'--screens',shots);
  const layout = px => '<main style="display:flex;flex-direction:column;align-items:start">' +
    '<i style="background:black;width:20px;height:20px"></i>' +
    '<b style="margin-top:10px;width:20px;height:20px;background:black"></b>' +
    '<u style="margin-top:'+px+'px;background:black;width:20px;height:20px"></u></main>';
  const map=path.join(work,'pairs.json'), annotated=path.join(work,'annotated');
  const group={name:'vertical',axis:'y',inner:['i','b'],outer:['b','u']};
  fs.writeFileSync(map,JSON.stringify({background:'#ffffff',groups:[group],visible:['u']}));
  const good=fixture('after',layout(26)), weak=fixture('weak',layout(8));
  const measured=run(true,0,good,'--widths','390','--spacing',map,'--before',weak,'--screens',annotated).reports[0];
  assert.equal(measured.spacing.groups[0].deltaPx,16);
  assert.equal(measured.baselineSpacing.groups[0].issue,'weak-grouping');
  fs.writeFileSync(map,JSON.stringify({background:'#ffffff',groups:[
    {...group,minInner:12},{...group,name:'wide',maxInner:8},{...group,name:'exact',minInner:10,maxInner:10}
  ]}));
  const gaps=run(true,1,good,'--widths','390','--spacing',map).reports[0];
  assert.equal(gaps.defects.spacingBounds.length,2);
  assert.deepEqual(gaps.spacing.groups.map(g=>g.issue),['tight-inner','loose-inner',undefined]);
  assert(fs.readFileSync(path.join(annotated,'current-390.spacing.svg'),'utf8').includes('1 · 26'));
  const row=fixture('row',layout(26).replace('column','row').replaceAll('margin-top','margin-left'));
  fs.writeFileSync(map,JSON.stringify({background:'#ffffff',groups:[
    {...group,axis:'x',minDelta:20},{...group,name:'missing',inner:['i','div']},
    {...group,name:'duplicate',inner:['i','i,b']}, {...group,name:'skip',minWidth:900}
  ],visible:['u']}));
  const horizontal=run(false,0,row,'--spacing',map,'--widths','390','--height','18').reports[0];
  assert.deepEqual(horizontal.review.spacing.map(x=>x.issue),['low-separation','missing','ambiguous','outside-viewport']);
  assert.equal(horizontal.spacing.groups[0].inner.inkPx,10);
  fs.writeFileSync(map,'{}');
  run(true,2,good,'--spacing',map);
  const layerFile=path.join(work,'layers.json');
  const example=path.join(root,'examples','layers.html');
  const layerConfig=path.join(root,'examples','layers.json');
  const plain=run(true,0,example,'--widths','720').reports[0];
  assert.equal(plain.review.layerStabilityUntested,true);
  const layerArgs=['--widths','720','--height','500','--layers',layerConfig];
  const stable=run(false,0,example,...layerArgs).reports[0];
  assert(stable.layers.rows.every(r=>!r.shifted && r.restored && r.focusReturned));
  assert(stable.layers.classicCovered || stable.review.noClassicScrollbar);
  const source=fs.readFileSync(example,'utf8');
  const badLock=fixture('jump',source.replace('scrollbar-gutter:stable','scrollbar-gutter:auto'));
  if (stable.layers.classicCovered) {
    const regression=run(true,1,badLock,...layerArgs).reports[0];
    assert(regression.defects.layerShift[0].maxDelta>0);
  }
  const transient=fixture('flash',source.replace('panel.showModal()',`panel.showModal();
      document.querySelector("main").style.transform="translateX(7px)";
      requestAnimationFrame(()=>requestAnimationFrame(()=>document.querySelector("main").style.transform=""))`));
  const flash=run(true,1,transient,...layerArgs).reports[0];
  assert.equal(flash.layers.rows[0].maxDelta,7);
  fs.writeFileSync(layerFile,'{"anchors":[]}');
  run(false,2,example,'--layers',layerFile);
  console.log('OK: isolated CLI, installed scan, widths, snapshots, duplicate counts, privacy, defects, exceptions and incomplete scans.');
} finally {
  fs.rmSync(work,{force:true,recursive:true});
}
