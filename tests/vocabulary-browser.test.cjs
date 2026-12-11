// Run with Playwright installed; optionally set PLAYWRIGHT_EXECUTABLE_PATH to a local browser.
const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const KEY = 'aikefu.vocabulary.v1';
let server,browser,base;

before(async()=>{
  const root=path.resolve(__dirname,'..');
  server=http.createServer(async(req,res)=>{
    const file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!file.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    try{
      const body=await fs.readFile(file);
      const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json'}[path.extname(file)];
      res.setHeader('Content-Type',(type||'application/octet-stream')+'; charset=utf-8');res.end(body);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+server.address().port+'/vocabulary.html';
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{})});
});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));});

async function pageFor(t){
  const context=await browser.newContext({viewport:{width:1180,height:820},serviceWorkers:'block'});
  t.after(()=>context.close());
  const page=await context.newPage();page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(base);return page;
}

test('changing each group-size dropdown option persists a number and starts mixed practice',{timeout:60000},async t=>{
  for(const size of [10,15,20,6])await t.test(size+' words',async t=>{
    const page=await pageFor(t);
    await page.getByLabel('每组词量').selectOption({label:size+' 个词'});
    assert.equal(await page.locator('.round-numbers strong').innerText(),String(size));
    assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).prefs.batch,KEY),size);
    await page.reload();assert.equal(await page.getByLabel('每组词量').inputValue(),String(size));
    await page.getByRole('button',{name:'开始混考 →',exact:true}).click();
    await page.locator('body[data-view="study"]').waitFor();
    const session=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).session,KEY);
    assert.equal(session.index,0);assert.equal(session.prefs.batch,size);
    assert.equal(new Set(session.tasks.slice(0,session.roundEnd).map(t=>t.entryId)).size,size);
  });
});

test('a previously saved null group size recovers on reload and starts without clearing records',{timeout:15000},async t=>{
  const page=await pageFor(t);
  const oldEvent=await page.evaluate(key=>{
    const p=VocabEngine.defaults(VOCAB_DATA);p.batch=null;
    const event={id:'saved-answer',entryId:VOCAB_DATA.entries[0].id,skill:'write',result:'wrong',at:Date.now(),answer:'old answer'};
    localStorage.setItem(key,JSON.stringify({revision:3,prefs:p,events:[event],session:null}));return event;
  },KEY);
  await page.reload();assert.equal(await page.locator('.round-numbers strong').innerText(),'6');
  await page.getByRole('button',{name:'开始混考 →',exact:true}).click();
  await page.locator('body[data-view="study"]').waitFor();
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.equal(saved.prefs.batch,6);assert.ok(saved.session.tasks.length>0);assert.deepEqual(saved.events,[oldEvent]);
});

test('automatic repair keeps the existing session, draft and unit selection resumable',{timeout:15000},async t=>{
  const page=await pageFor(t);
  const original=await page.evaluate(key=>{
    const p=VocabEngine.defaults(VOCAB_DATA);p.units[p.books[0]]=[2];p.batch=10;p.random=true;
    const s=VocabEngine.makeSession(VocabEngine.selection(VOCAB_DATA,p),p,'normal',[],VOCAB_EXERCISES);
    s.index=s.tasks.findIndex(t=>t.skill==='write');s.draft='pa';s.prefs.batch=null;p.batch=null;
    const db={revision:7,prefs:p,events:[],session:s};localStorage.setItem(key,JSON.stringify(db));return db;
  },KEY);
  await page.reload();assert.equal(await page.getByLabel('每组词量').inputValue(),'6');
  await page.getByRole('button',{name:'接着学 →',exact:true}).click();
  await page.locator('body[data-view="study"]').waitFor();
  assert.equal(await page.locator('#answer').inputValue(),'pa');
  await page.locator('#answer').fill('pack');
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.equal(saved.session.index,original.session.index);assert.deepEqual(saved.session.tasks,original.session.tasks);
  assert.deepEqual(saved.session.roundEnds,original.session.roundEnds);assert.deepEqual(saved.prefs.units,original.prefs.units);
  assert.equal(saved.prefs.random,true);assert.equal(saved.prefs.batch,6);assert.equal(saved.session.draft,'pack');
});

test('new books are selectable, default to Unit 1 and offer real reading questions',{timeout:30000},async t=>{
  const page=await pageFor(t);
  await page.getByRole('button',{name:'更改选择',exact:true}).click();
  await page.getByRole('button',{name:'教材 / 年级',exact:true}).click();
  assert.equal(await page.locator('[data-book]').count(),5);
  await page.locator('[data-book="pep-g7-up"]').check();
  await page.locator('[data-book="pep-g8-up-eight-units"]').uncheck();
  await page.getByRole('button',{name:'完成选择',exact:true}).click();
  assert.match(await page.locator('.scope-panel').innerText(),/七年级.*上册/s);
  assert.match(await page.locator('.scope-panel').innerText(),/Unit 1/);
  assert.doesNotMatch(await page.locator('.scope-panel').innerText(),/Starter/);
  await page.getByLabel('训练方式').selectOption('read');
  await page.getByRole('button',{name:'开始练习 →',exact:true}).click();
  await page.getByRole('heading',{name:'看一看，选择正确的意思',exact:true}).waitFor();
  assert.equal(await page.locator('.prompt').innerText(),'make friends');
  assert.equal(await page.locator('[data-answer-id]').count(),4);
  await page.getByRole('button',{name:'想不起来',exact:true}).click();
  assert.match(await page.locator('.feedback').innerText(),/已加入待巩固/);
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.equal(saved.events.at(-1).skill,'read');assert.equal(saved.events.at(-1).result,'forgot');
  assert.equal(saved.session.tasks[0].entryId,'pep-g7-up-u1-001');
});

test('Starter selection and select-all apply only to the targeted textbook',{timeout:30000},async t=>{
  const page=await pageFor(t);
  await page.getByRole('button',{name:'更改选择',exact:true}).click();
  await page.getByRole('button',{name:'教材 / 年级',exact:true}).click();
  await page.locator('[data-book="pep-g7-up"]').check();
  await page.getByRole('button',{name:'单元',exact:true}).click();
  await page.locator('[data-action="all-units"][data-scope-book="pep-g7-up"]').click();
  assert.equal(await page.locator('[data-unit-book="pep-g7-up"]:checked').count(),10);
  assert.equal(await page.locator('[data-unit-book="pep-g8-up-eight-units"]:checked').count(),0);
  await page.locator('[data-action="clear-units"][data-scope-book="pep-g7-up"]').click();
  await page.locator('[data-unit-book="pep-g7-up"][data-unit="-2"]').check();
  await page.getByRole('button',{name:'完成选择',exact:true}).click();
  assert.match(await page.locator('.scope-panel').innerText(),/Starter Unit 2/);
  await page.getByRole('button',{name:'开始混考 →',exact:true}).click();
  await page.locator('body[data-view="study"]').waitFor();
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.ok(saved.session.tasks.some(t=>t.skill==='read'));
  assert.ok(saved.session.tasks.every(t=>t.entryId.startsWith('pep-g7-up-u-2-')||t.entryId.startsWith('pep-g8-up-eight-units-u1-')));
});
