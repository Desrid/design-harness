// Browser regressions for both the standalone distribution and the installed skill.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'interaction-'));
const root=path.resolve(__dirname,'..');
const cli=path.join(work,'desrid_design.py');
const runner=path.join(root,'skills/desrid-design/references/scan.cjs');
function run(portable,code,...args){
  const proc=spawnSync(portable?(process.env.PYTHON||'python'):process.execPath,
    portable?[cli,'scan',...args]:[runner,...args],{cwd:root,encoding:'utf8',timeout:60000});
  assert.equal(proc.status,code,proc.stdout.slice(0,800)+proc.stderr);
  assert(!/private-token|Нина/.test(proc.stdout+proc.stderr));
  if(code===2) return assert.match(proc.stderr,/Scan incomplete/);
  return JSON.parse(proc.stdout);
}
function file(name,data){
  const out=path.join(work,name);
  fs.writeFileSync(out,typeof data==='string'?data:JSON.stringify(data));
  return out;
}
try {
  fs.copyFileSync(path.join(root,'desrid_design.py'),cli);
  const form='examples/booking.html',steps='examples/booking-steps.json',map='examples/protect.json';
  const checked=run(true,0,form,'--before',form,'--protect',map,'--mobile','--height','640','--steps',steps);
  assert.equal(checked.environment,'chromium-mobile-touch');
  assert.deepEqual(checked.reports.map(r=>r.viewport.width),[320,390,430]);
  for(const row of checked.reports){
    assert(row.touch.touchPoints>0);
    assert.equal(row.states.length,5);
    assert.deepEqual(row.states[2].viewport,{width:667,height:375});
    assert.equal(row.states[3].protection.length,2);
    assert.equal(row.states[4].protection.length,3);
    assert.equal(row.states.reduce((n,r)=>n+r.assertions.total,0),14);
    assert(row.states.every(r=>!r.assertions.failed));
  }
  const html=fs.readFileSync(path.join(root,form),'utf8');
  const bad=file('bad.html',html.replace('conflict.hidden=false;',`
    conflict.hidden=false;
    document.querySelector('#guest').value='';
    total.style.transform='translateY(12px)';
    total.textContent='private-token';`));
  const issue=run(false,1,bad,'--before',form,'--protect',map,'--steps',steps,'--mobile','--widths','390');
  const conflict=issue.reports[0].states[1];
  assert.deepEqual(conflict.review.skippedSteps,['short-window','retry','undo']);
  assert.deepEqual(conflict.defects.expectations.map(r=>r.issue),['valueFrom','text']);
  assert.equal(conflict.protection[1].delta.y,12);
  assert.equal(conflict.protection[1].textChanged,true);
  assert.equal(conflict.defects.protection.length,2);
  assert(issue.summary.some(g=>g.step==='conflict'&&g.reason==='shift'));
  const flags=['--widths','390','--height','600'];
  const fixture=file('touch.html',`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>button{display:block;width:60px;height:40px;border:none}label{display:block;width:90px;height:48px}
    #cover{position:absolute;top:8px;left:8px;width:60px;height:40px}</style>
    <button>First</button><div id="cover"></div>
    <label><input id="toggle" type="checkbox">Flag</label>
    <button id="go" onpointerdown="this.dataset.kind=event.pointerType"
     onclick="document.querySelector('output').innerText=this.dataset.kind">Send</button>
    <output></output><p>private-token</p>`);
  const taps=file('touch.json',[
    {name:'toggle',click:'label',waitFor:'#toggle:checked',expect:[{selector:'#toggle',checked:true}]},
    {name:'send',click:'#go',waitFor:'output',expect:[{selector:'output',text:'touch'}]},
    {name:'repeat',click:'#go',waitFor:'output',expect:[{selector:'output',count:1},{selector:'output',text:'touch'}]}
  ]);
  const mobile=run(false,0,fixture,...flags,'--mobile','--steps',taps).reports[0];
  assert.equal(mobile.review.smallTouchTargets.length,2);
  assert.equal(mobile.review.coveredControls.length,1);
  const compact=run(true,0,fixture,...flags,'--mobile','--touch-min','40').reports[0];
  assert(!compact.review.smallTouchTargets);
  assert(!run(true,0,fixture,...flags).reports[0].touch);
  const shifted=file('move.html',html.replace('margin:16px 0','margin:24px 0'));
  const soft=file('soft.json',[{name:'sum',selector:'#total',properties:['y']},
    {name:'unknown',selector:'.absent'},{name:'ambiguous',selector:'button'}]);
  const softResult=run(true,0,shifted,...flags,'--before',form,'--protect',soft).reports[0];
  assert.deepEqual(softResult.review.protection.map(r=>r.issue),['unspecified-tolerance','baseline-missing','baseline-ambiguous']);
  const removed=file('removed.html',html.replace('id="total"','id="old"'));
  const hard=file('strict.json',[{name:'sum',selector:'#total',tolerance:1}]);
  const verdict=run(false,1,removed,...flags,'--before',form,'--protect',hard);
  assert(verdict.reports[0].defects.protection.some(r=>r.issue==='missing'));
  const empty=file('invalid.json',[{name:'invalid',click:'#submit',press:'Enter',waitFor:'main'}]);
  run(true,2,form,'--steps',empty);
  run(false,2,form,'--protect',map);
  run(false,2,form,'--before',form,'--protect',map);
  run(true,2,form,'--touch-min','44');
  run(true,2,form,'--steps',file('wrong.json',[{name:'x',click:'button',waitFor:'main',expect:[{selector:'input',valueFrom:'unknown'}]}]));
  const layers=run(false,0,'examples/layers.html',...flags,'--mobile','--layers','examples/layers.json');
  assert.equal(layers.reports[0].layers.rows.length,2);
  console.log('OK: tap, labels, keyboard, resize, recovery, cancellation, draft loss, privacy, protected neighbors, tolerance and modal cycles.');
} finally {
  fs.rmSync(work,{force:true,recursive:true});
}
