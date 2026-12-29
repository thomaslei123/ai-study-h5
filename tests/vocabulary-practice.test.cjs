const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const E=require('../js/vocabulary-engine.js'),ctx={window:{}};
for(const f of ['data','extra-data','exercises','688-data','practice-content'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/vocabulary-'+f+'.js'),'utf8'),ctx);
const D=JSON.parse(JSON.stringify(ctx.window.VOCAB_DATA)),X=JSON.parse(JSON.stringify(ctx.window.VOCAB_EXERCISES));

test('every word in every book has application and two-turn speaking practice',()=>{
  for(const e of D.entries){const ex=E.exercise(e,X);assert.ok(ex.sentence||ex.type==='compose',e.id);const d=E.dialogue(e,X);assert.equal(d.turns.length,2);assert.ok(d.turns.every(t=>t.partner&&t.instruction));}
  const p={...E.defaults(D),batch:'all'},s=E.makeSession(D.entries,p,'normal',[],X);
  assert.equal(s.tasks.length,D.entries.length*6);assert.equal(s.roundEnd,s.tasks.length);assert.equal(s.roundEnds.length,1);
  assert.equal(new Set(s.tasks.map(t=>t.entryId+':'+t.skill)).size,s.tasks.length);
});
test('all-words mode respects selection and filters in every mode, survives reload and handles an empty scope',()=>{
  const p={...E.defaults(D),batch:'all',books:['junior-688'],units:{'junior-688':[2]},extras:false};
  const words=E.selection(D,p);assert.equal(words.length,21);
  for(const mode of Object.keys(E.MODES)){const s=E.makeSession(words,{...p,mode},'normal',[],X);assert.equal(s.roundEnd,s.tasks.length);assert.equal(s.tasks.length,21*(mode==='mixed'?6:1));assert.equal(new Set(s.tasks.map(t=>t.entryId)).size,21);const db={prefs:{...p,mode},session:JSON.parse(JSON.stringify(s)),events:[]};E.upgrade(D,db);assert.equal(db.prefs.batch,'all');assert.equal(db.session.prefs.batch,'all');assert.deepEqual(db.session,s);}
  assert.equal(E.makeSession([],p,'normal',[],X).tasks.length,0);
});
test('688 day ranges partition original numbers 1 to 688 with no gaps or overlap',()=>{
  const b=D.books.find(b=>b.id==='junior-688');let next=1;
  for(const u of b.units){assert.equal(u.sourceStart,next);const main=D.entries.filter(e=>e.bookId===b.id&&e.unit===u.id&&!e.extra);assert.equal(u.sourceEnd-u.sourceStart+1,main.length);assert.ok(main.every(e=>e.sourceNumber>=u.sourceStart&&e.sourceNumber<=u.sourceEnd));next=u.sourceEnd+1;}
  assert.equal(next,689);assert.equal(b.units[0].sourceEnd,22);assert.equal(b.units[1].sourceStart,23);assert.equal(b.units.at(-1).sourceStart,669);
});
test('oral and composition self-completions never count as graded correct or clear a weak item',()=>{
  for(const skill of ['aloud','dialogue','use']){const events=[{id:'miss',entryId:D.entries[0].id,skill,result:'forgot',answer:'',at:1000}];for(let i=1;i<=4;i++)events.push({id:'self'+i,entryId:D.entries[0].id,skill,result:'self',answer:'回听完成',at:1000+i*86400000*8,source:'self'});const state=E.states(events)[D.entries[0].id+':'+skill];assert.equal(state.weak,true);assert.equal(state.practiced,false);assert.equal(state.self,true);assert.equal(E.validateBackup({format:'weekend-vocab-v1',events},D).length,5);}
});
