const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const E = require('../js/vocabulary-engine.js');
const ctx = {window:{}};
for (const name of ['vocabulary-data.js','vocabulary-exercises.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js',name),'utf8'),ctx);
const D = JSON.parse(JSON.stringify(ctx.window.VOCAB_DATA));
const X = JSON.parse(JSON.stringify(ctx.window.VOCAB_EXERCISES));
const book = D.books[0].id;
const prefs = () => E.defaults(D);

test('supplied textbook has eight complete unit ranges, including all 62 Unit 2 entries',()=>{
  assert.deepEqual(D.books[0].units.map(u=>u.id),[1,2,3,4,5,6,7,8]);
  assert.equal(D.entries.length,542);
  assert.equal(new Set(D.entries.map(e=>e.id)).size,542);
  for(const e of D.entries){assert.ok(e.word && e.meaning && e.page && e.pdfPage);assert.ok(!/f ish|f ill|sci-f i|eff icient/.test(e.word));}
  const entries=D.entries.filter(e=>e.unit===2);
  assert.equal(entries.length,62);assert.equal(entries[0].word,'pack');assert.equal(entries.at(-1).word,'paper cutting');
  for(const e of entries)assert.ok(X[e.word],e.word+' needs a contextual exercise');
  assert.equal(entries.find(e=>e.word==='mm').core,false);
  assert.equal(entries.find(e=>e.word==='treasure hunt').core,false);
  assert.equal(entries.find(e=>e.word==='borrow').core,true);
});
test('no selected unit means Unit 1, never whole book; explicit Unit 2 stays isolated',()=>{
  const p=prefs();assert.ok(E.selection(D,p,true).every(e=>e.unit===1));
  p.units[book]=[2];const entries=E.selection(D,p,true);assert.equal(entries.length,62);assert.ok(entries.every(e=>e.unit===2));
  p.units[book]=[4,2];assert.deepEqual([...new Set(E.selection(D,p,true).map(e=>e.unit))],[2,4]);
  p.units[book]=[];assert.equal(E.selection(D,p,true).length,75);
  p.books=[];assert.ok(E.selection(D,p,true).every(e=>e.unit===1));
});
test('future textbooks retain their own unit selection and defaults',()=>{
  const d=structuredClone(D);d.books.push({id:'new',available:true,units:[{id:1},{id:2}]});
  d.entries.push({id:'new-u1',bookId:'new',unit:1,order:1},{id:'new-u2',bookId:'new',unit:2,order:1});
  const p=prefs();p.books=[book,'new'];p.units[book]=[2];
  const list=E.selection(d,p,true);assert.equal(list.at(-1).id,'new-u1');assert.ok(!list.some(e=>e.id==='new-u2'));
});
test('shuffle never loses or duplicates words; serialized session retains order and index',()=>{
  const p=prefs();p.mode='write';p.units[book]=[2];const entries=E.selection(D,p,true);
  const regular=E.makeSession(entries,p,'normal',[],X);assert.deepEqual(regular.tasks.map(t=>t.entryId),entries.map(e=>e.id));
  const shuffled=E.shuffle(entries,()=>0);assert.notDeepEqual(shuffled.map(e=>e.id),entries.map(e=>e.id));
  assert.deepEqual(shuffled.map(e=>e.id).sort(),entries.map(e=>e.id).sort());
  p.random=true;const session=E.makeSession(entries,p,'normal',[],X);session.index=3;
  assert.deepEqual(JSON.parse(JSON.stringify(session)),session);
});
test('mistakes remain capability specific and review remains inside selected scope',()=>{
  const p=prefs();p.units[book]=[2];const entries=E.selection(D,p,true),id=entries[0].id;
  const events=[{id:'1',entryId:id,skill:'write',result:'wrong',at:Date.now(),answer:'pak'},
    {id:'2',entryId:D.entries[0].id,skill:'listen',result:'forgot',at:Date.now(),answer:''},
    {id:'3',entryId:id,skill:'speak',result:'pending',at:Date.now(),answer:''}];
  const s=E.states(events);assert.equal(s[id+':write'].weak,true);assert.equal(s[id+':speak'].weak,false);
  const session=E.makeSession(entries,p,'review',events,X);assert.deepEqual(session.tasks,[{entryId:id,skill:'write'}]);
});
test('hints, uncertainty and forgetting enqueue; same-day repeats never clear a weakness',()=>{
  for(const result of ['hinted','uncertain','forgot','manual'])assert.equal(E.states([{id:'x',entryId:'w',skill:'listen',result,at:1000}])['w:listen'].weak,true);
  const base=new Date(2026,11,5,10).getTime();
  let events=[{id:'0',entryId:'w',skill:'write',result:'wrong',at:base}];
  for(let i=1;i<=20;i++)events.push({id:String(i),entryId:'w',skill:'write',result:'correct',at:base+i*1000});
  assert.equal(E.states(events)['w:write'].weak,true);
  events.push({id:'21',entryId:'w',skill:'write',result:'correct',at:base+86400000});
  assert.equal(E.states(events)['w:write'].weak,true);
  events.push({id:'22',entryId:'w',skill:'write',result:'correct',at:base+8*86400000});
  assert.equal(E.states(events)['w:write'].weak,false);
  events.push({id:'23',entryId:'w',skill:'write',result:'wrong',at:base+9*86400000});
  assert.equal(E.states(events)['w:write'].weak,true);
});
test('mixed is the default, introduces each word once and revisits it with spaced skills',()=>{
  const p=prefs();assert.equal(p.mode,'mixed');assert.equal(p.random,false);p.units[book]=[2];
  const words=E.selection(D,p,true),s=E.makeSession(words,p,'normal',[],X);
  assert.equal(s.tasks.length,62*6);assert.equal(s.roundEnd,6*6);
  const firstRound=s.tasks.slice(0,s.roundEnd);assert.equal(new Set(firstRound.map(t=>t.entryId)).size,6);
  for(const e of words){const steps=s.tasks.map((t,i)=>({...t,i})).filter(t=>t.entryId===e.id);
    assert.deepEqual(steps.map(t=>t.skill),['listen','write','read','aloud','use','dialogue']);
    if(firstRound.some(t=>t.entryId===e.id))for(let i=1;i<steps.length;i++)assert.ok(steps[i].i-steps[i-1].i>=3);
  }
  const firstWrite=firstRound.findIndex(t=>t.skill==='write');const lastListen=firstRound.findLastIndex(t=>t.skill==='listen');
  assert.ok(firstWrite<lastListen,'skills must interleave rather than form three separate tests');
  assert.deepEqual(s.tasks.filter(t=>t.skill==='listen').map(t=>t.entryId),words.map(e=>e.id));
  assert.equal(E.roundEnd(s,36),72);assert.equal(s.roundEnds.at(-1),372);
  const restored=JSON.parse(JSON.stringify(s));restored.index=4;restored.draft='pa';
  assert.deepEqual(restored.tasks,s.tasks);assert.equal(restored.draft,'pa');
});
test('mixed random order preserves all word-skill pairs and includes application and oral practice for every entry',()=>{
  const p=prefs();p.random=true;p.units[book]=[1];const words=E.selection(D,p,true);
  const session=E.makeSession(words,p,'normal',[],X);
  assert.equal(session.tasks.length,words.length*6);
  assert.equal(new Set(session.tasks.map(t=>t.entryId+':'+t.skill)).size,session.tasks.length);
  assert.ok(session.tasks.every(t=>['listen','write','read','aloud','use','dialogue'].includes(t.skill)));
  for(const t of session.tasks.filter(t=>t.skill==='use'))assert.ok(E.exercise(words.find(e=>e.id===t.entryId),X));
});
test('every group size produces a usable first round in every training mode',()=>{
  const p=prefs();p.units[book]=[2];const words=E.selection(D,p,true);
  for(const batch of [6,10,15,20])for(const mode of Object.keys(E.MODES)){
    const s=E.makeSession(words,{...p,batch:String(batch),mode},'normal',[],X);
    assert.equal(s.prefs.batch,batch);
    assert.equal(s.roundEnd,batch*(mode==='mixed'?6:1));
    assert.equal(new Set(s.tasks.slice(0,s.roundEnd).map(t=>t.entryId)).size,batch);
  }
});
test('invalid group sizes recover to six instead of empty rounds or a non-advancing loop',()=>{
  const p=prefs();p.units[book]=[2];const words=E.selection(D,p,true);
  for(const batch of [null,undefined,NaN,Infinity,0,-1,1.5,1000000,'','10 个词','invalid']){
    const settings={...p,batch};const s=E.makeSession(words,settings,'normal',[],X);
    assert.equal(s.prefs.batch,6);assert.equal(s.roundEnd,36);assert.equal(s.tasks.length,372);
    assert.equal(settings.batch,batch,'normalizing a new session must not mutate caller settings');
    const review=E.makeSession(words,settings,'review',[{id:'bad',entryId:words[0].id,skill:'write',result:'wrong',at:1000}],X);
    assert.equal(review.roundEnd,1);
  }
});
test('repairing stored group sizes preserves history, selections and resumed task positions',()=>{
  const p=prefs();p.units[book]=[2];p.batch=10;p.random=true;
  const s=E.makeSession(E.selection(D,p,true),p,'normal',[],X);s.index=4;s.draft='pa';
  const db={prefs:{...p,batch:null},events:[{id:'old',entryId:s.tasks[0].entryId,skill:'write',result:'wrong',at:1000,answer:'pak'}],session:s};
  db.session.prefs.batch=null;db.session.returnSession=structuredClone(s);db.session.returnSession.prefs.batch=0;
  const before=structuredClone(db);E.upgrade(D,db);
  assert.equal(db.prefs.batch,6);assert.equal(db.session.prefs.batch,6);assert.equal(db.session.returnSession.prefs.batch,6);
  assert.deepEqual(db.events,before.events);assert.deepEqual(db.prefs.units,before.prefs.units);assert.equal(db.prefs.random,true);
  assert.deepEqual(db.session.tasks,before.session.tasks);assert.deepEqual(db.session.roundEnds,before.session.roundEnds);
  assert.equal(db.session.index,4);assert.equal(db.session.draft,'pa');
  assert.equal(E.roundEnd({prefs:{batch:null},tasks:Array(20)},6),12);
});
test('old preferences migrate to mixed without discarding range, past results or saved position',()=>{
  const db={prefs:{books:[book],units:{[book]:[2]},random:true,mode:'read',batch:10},events:[{id:'old',entryId:D.entries[0].id,skill:'read',result:'wrong',at:1000}],session:{prefs:{mode:'read'},tasks:[{entryId:D.entries[0].id,skill:'read'}],index:0}};
  E.upgrade(D,db);assert.equal(db.prefs.mode,'mixed');assert.deepEqual(db.prefs.units[book],[2]);assert.equal(db.prefs.random,true);
  assert.equal(db.events[0].skill,'read');assert.equal(db.session.index,0);assert.equal(db.session.tasks[0].skill,'read');
  assert.equal(E.states(db.events)[D.entries[0].id+':read'].weak,true);
  db.prefs.mode='write';E.upgrade(D,db);assert.equal(db.prefs.mode,'write','later deliberate choice must be retained');
});
test('weekend review dates and self assessment do not falsely certify pronunciation',()=>{
  const saturday=new Date(2026,11,5,10).getTime();assert.equal(new Date(E.reviewDate(saturday,false)).getDay(),0);
  const sunday=saturday+86400000;assert.equal(new Date(E.reviewDate(sunday,false)).getDay(),6);
  const es=[{id:'0',entryId:'w',skill:'speak',result:'forgot',at:saturday}];
  for(let i=1;i<=4;i++)es.push({id:String(i),entryId:'w',skill:'speak',result:'self',at:saturday+i*7*86400000});
  assert.equal(E.states(es)['w:speak'].weak,true);
});
test('spelling accepts casing, whitespace and declared variants but not misspellings',()=>{
  const e={word:'organized',aliases:['organised']};assert.ok(E.check(e,' ORGANISED '));assert.ok(!E.check(e,'orgnized'));
  assert.ok(E.check({word:'pack up'},'pack   up'));assert.ok(!E.check({word:'pack up'},'pack'));
  assert.ok(E.check({word:'give sb a lift'},'give me a lift',['give me a lift']));
  assert.ok(E.check({word:'give sb a lift'},'give somebody a lift'));
});
test('backup rejects unknown words, invalid records, oversized answers and duplicate IDs',()=>{
  const event={id:'x',entryId:D.entries[0].id,skill:'write',result:'correct',at:Date.now(),answer:'ancient',source:'rule'};
  assert.equal(E.validateBackup({format:'weekend-vocab-v1',events:[event]},D).length,1);
  for(const events of [[event,event],[{...event,entryId:'unknown'}],[{...event,at:NaN}],[{...event,answer:'x'.repeat(2001)}]])assert.throws(()=>E.validateBackup({format:'weekend-vocab-v1',events},D));
});
