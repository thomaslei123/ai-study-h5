const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),context={window:{}};vm.createContext(context);
for(const name of ['data','extra-data','exercises','688-data','audio-data'])vm.runInContext(fs.readFileSync(path.join(root,'js/vocabulary-'+name+'.js'),'utf8'),context);
const D=context.window.VOCAB_DATA,X=context.window.VOCAB_EXERCISES,E=require('../js/vocabulary-engine.js');
const entries=D.entries.filter(e=>e.bookId==='junior-688');
test('all 688 numbered words and every expansion/collocation survive import with unique stable IDs',()=>{
  assert.equal(entries.length,1952);
  const main=entries.filter(e=>e.kind==='main');assert.equal(main.length,688);
  assert.equal(entries.filter(e=>e.kind==='expansion').length,577);
  assert.equal(entries.filter(e=>e.kind==='collocation').length,687);
  assert.equal(new Set(D.entries.map(e=>e.id)).size,D.entries.length);
  assert.deepEqual(Array.from(main,e=>e.sourceNumber),Array.from({length:688},(_,i)=>i+1));
  for(const e of entries){assert.ok(e.word.trim()&&e.meaning.trim());assert.ok(e.unit>=1&&e.unit<=33);if(e.extra){const parent=main.find(p=>p.id===e.parentId);assert.ok(parent);assert.equal(parent.unit,e.unit);}}
  assert.equal(entries.find(e=>e.id==='junior-688-409-collocation').word,'monthly income');
  assert.equal(main[21].details.example,"I'm busy with my work."); // Cross-page continuation.
});
test('Day 1 default and selected Day 2 stay isolated, with expansion filtering and stable save/load',()=>{
  const p=E.defaults(D);p.books=['junior-688'];p.extras=true;
  let selected=E.selection(D,p);assert.ok(selected.every(e=>e.unit===1));assert.ok(selected.some(e=>e.extra));
  p.units={'junior-688':[2]};selected=E.selection(D,p);assert.ok(selected.every(e=>e.unit===2));
  const s=E.makeSession(selected,p,'normal',[],X);const restored=JSON.parse(JSON.stringify(s));
  assert.ok(restored.tasks.every(t=>selected.some(e=>e.id===t.entryId)));
  assert.ok(s.tasks.some(t=>t.skill==='use'));assert.ok(s.tasks.some(t=>t.skill==='read'));
  p.extras=false;assert.equal(E.selection(D,p).length,21);assert.ok(E.selection(D,p).every(e=>!e.extra));
});
test('all source examples are available, retain inflected answers and take precedence over shared exercises',()=>{
  for(const e of entries.filter(e=>!e.extra)){
    const ex=E.exercise(e,X);assert.equal(ex.source,'688 词 PDF 原文例句');
    assert.equal(ex.sentence.split('____').length,2);
    assert.equal(ex.sentence.replace('____',ex.answers[0]),e.details.example);
    assert.equal(ex.chinese,e.details.chinese);
  }
  const write=entries.find(e=>e.word==='write'),ex=E.exercise(write,X);
  assert.ok(E.check(write,'writing',ex.answers));assert.equal(E.check(write,'write',ex.answers),false);
  assert.equal(E.exercise({id:'existing-book',word:'write'},X).type,'compose');
});
test('every entry has a nonempty local MP3, with the same spelling sharing the same audio file',()=>{
  const manifest=context.window.VOCAB_AUDIO_FILES;
  for(const e of D.entries){const id=manifest[e.word];assert.match(id,/^[a-f0-9]{20}$/);assert.ok(fs.statSync(path.join(root,'assets/word-audio',id+'.mp3')).size>1000,e.word);}
});
