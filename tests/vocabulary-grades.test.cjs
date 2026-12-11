const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const E=require('../js/vocabulary-engine.js'),ctx={window:{}};
for(const file of ['vocabulary-data.js','vocabulary-extra-data.js','vocabulary-exercises.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js',file),'utf8'),ctx);
const D=JSON.parse(JSON.stringify(ctx.window.VOCAB_DATA)),X=JSON.parse(JSON.stringify(ctx.window.VOCAB_EXERCISES));

test('five books preserve the original IDs and exactly match source vocabulary-page counts',()=>{
  assert.equal(D.books.length,5);assert.equal(D.entries.length,2621);
  assert.equal(new Set(D.entries.map(e=>e.id)).size,2621);
  assert.deepEqual(D.books.map(b=>D.entries.filter(e=>e.bookId===b.id).length),[542,333,461,603,682]);
  assert.equal(D.entries[0].id,'pep-g8-up-eight-units-u1-001');
  for(const b of D.books){
    const entries=D.entries.filter(e=>e.bookId===b.id);
    for(const u of b.units){
      const words=entries.filter(e=>e.unit===u.id);assert.ok(words.length>0);
      assert.deepEqual(words.map(e=>e.order),words.map((_,i)=>i+1));
    }
    assert.ok(entries.every(e=>e.word&&e.meaning&&e.pdfPage&&e.page));
  }
  for(const e of D.entries.filter(e=>e.bookId!=='pep-g8-up-eight-units')){
    assert.ok(!/[《\u4e00-\u9fff]|\b(?:adj|adv|prep|pron|n|v)$/.test(e.word),e.word);
    assert.ok(!/f ish|f ill/.test(e.word),e.word);
  }
  const g9=D.entries.filter(e=>e.bookId==='pep-g9-full');
  assert.ok(g9.every(e=>e.phonetic===''),'legacy font encoding must not appear as IPA');
  assert.ok(g9.some(e=>e.word==='fairy tale'));assert.ok(g9.some(e=>e.word==='J. K. Rowling'));
});
test('each book defaults to Unit 1; Starter units and explicit units stay inside their book',()=>{
  for(const b of D.books){
    const p=E.defaults(D);p.books=[b.id];
    assert.ok(E.selection(D,p,true).every(e=>e.bookId===b.id&&e.unit===1));
    for(const u of b.units){
      p.units[b.id]=[u.id];const words=E.selection(D,p,true);
      assert.ok(words.length>0);assert.ok(words.every(e=>e.bookId===b.id&&e.unit===u.id));
      const s=E.makeSession(words,p,'normal',[],X);
      for(const e of words){assert.deepEqual(s.tasks.filter(t=>t.entryId===e.id).map(t=>t.skill),X[e.word]?['listen','write','read','use']:['listen','write','read']);}
    }
  }
});
test('reading weaknesses are reviewed as reading and saved mixed sessions keep their original sequence',()=>{
  const p=E.defaults(D),words=E.selection(D,p,true),event={id:'read-wrong',entryId:words[0].id,skill:'read',result:'wrong',at:1000,answer:'wrong'};
  const review=E.makeSession(words,p,'review',[event],X);assert.deepEqual(review.tasks,[{entryId:words[0].id,skill:'read'}]);
  const db={prefs:p,events:[event],session:{prefs:{...p},tasks:[{entryId:words[0].id,skill:'listen'},{entryId:words[0].id,skill:'write'}],index:1,draft:'anc',roundEnds:[2]}};
  const before=structuredClone(db);E.upgrade(D,db);assert.deepEqual(db,before);
  assert.ok(!E.ACTIVE_SKILLS.includes('speak'));assert.ok(!E.MODES.speak);
});
