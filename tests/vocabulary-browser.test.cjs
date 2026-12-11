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
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=path.resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
    if(!file.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    try{
      const body=await fs.readFile(file);
      const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'}[path.extname(file)];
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
  assert.equal(await page.locator('[data-book]').count(),6);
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

test('688 collection includes expansions, opens original detail and starts only the selected day',{timeout:30000},async t=>{
  const page=await pageFor(t);
  await page.getByRole('button',{name:'更改选择',exact:true}).click();
  await page.getByRole('button',{name:'教材 / 年级',exact:true}).click();
  await page.locator('[data-book="junior-688"]').check();
  await page.locator('[data-book="pep-g8-up-eight-units"]').uncheck();
  await page.getByRole('button',{name:'完成选择',exact:true}).click();
  assert.match(await page.locator('.scope-panel').innerText(),/Day 1/);
  assert.ok(await page.locator('#extras').isChecked());
  await page.getByRole('button',{name:/完整词表/}).click();
  await page.locator('[data-details="junior-688-001"]').click();
  assert.match(await page.locator('#word-details').innerText(),/valuable adj.有价值的/);
  assert.match(await page.locator('#word-details').innerText(),/This painting has great value/);
  await page.locator('[data-close-details]').click();
  await page.locator('[data-view="select"]').click();
  await page.getByRole('button',{name:'更改选择',exact:true}).click();
  await page.getByRole('button',{name:'单元',exact:true}).click();
  assert.equal(await page.locator('[data-unit-book="junior-688"]').count(),33);
  await page.locator('[data-unit-book="junior-688"][data-unit="2"]').check();
  await page.getByRole('button',{name:'完成选择',exact:true}).click();
  await page.getByRole('button',{name:'开始混考 →',exact:true}).click();
  const result=await page.evaluate(key=>{const s=JSON.parse(localStorage.getItem(key)).session;return {days:[...new Set(s.tasks.map(t=>VOCAB_DATA.entries.find(e=>e.id===t.entryId).unit))],skills:[...new Set(s.tasks.map(t=>t.skill))]};},KEY);
  assert.deepEqual(result.days,[2]);assert.ok(result.skills.includes('use'));assert.ok(result.skills.includes('read'));
});

test('desktop, tablet and phone play the same MP3 with normal speed and preserve pitch in slow mode',{timeout:60000},async t=>{
  const files=[];
  for(const viewport of [{width:1180,height:820},{width:820,height:1180},{width:390,height:844}])await t.test(viewport.width+' px',async t=>{
    const context=await browser.newContext({viewport,serviceWorkers:'block',hasTouch:viewport.width!==1180});t.after(()=>context.close());
    const page=await context.newPage();
    await page.addInitScript(()=>{
      const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__lastAudio=this;return play.call(this);};
      if(window.speechSynthesis){window.speechSynthesis.getVoices=()=>[];window.speechSynthesis.speak=()=>{throw Error('Default must not depend on system voices');};}
    });
    await page.goto(base);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('#open-audio').click();await page.locator('#audio-test').click();
    await page.waitForFunction(()=>window.__lastAudio&&window.__lastAudio.currentTime>0);
    const audio=await page.evaluate(()=>({src:__lastAudio.currentSrc,rate:__lastAudio.playbackRate,pitch:__lastAudio.preservesPitch,duration:__lastAudio.duration}));
    assert.equal(audio.rate,1);assert.equal(audio.pitch,true);assert.ok(audio.duration>.2);files.push(audio.src);
    await page.locator('#audio-rate').selectOption('0.85');
    await page.locator('#audio-test').click();await page.waitForFunction(()=>__lastAudio.currentTime>0);
    assert.equal(await page.evaluate(()=>__lastAudio.playbackRate),.85);
    assert.equal(await page.evaluate(()=>__lastAudio.preservesPitch),true);
    await page.locator('[data-close-audio]').click();assert.ok(await page.evaluate(()=>__lastAudio.paused));
    await page.reload();await page.locator('#open-audio').click();assert.equal(await page.locator('#audio-rate').inputValue(),'0.85');
  });
  assert.equal(new Set(files).size,1);
});

test('audio load failure leaves the listening question and progress untouched',{timeout:20000},async t=>{
  const page=await pageFor(t);await page.route('**/assets/word-audio/**',route=>route.abort());
  await page.getByRole('button',{name:'开始混考 →',exact:true}).click();
  await page.getByRole('button',{name:'▶ 播放题目',exact:true}).click();
  await page.waitForFunction(()=>!document.getElementById('notice').hidden&&/音频/.test(document.getElementById('notice').textContent));
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.equal(saved.session.index,0);assert.equal(saved.session.revealed,false);assert.equal(saved.events.length,0);
});

test('service worker serves MP3 byte ranges online and offline without depending on a computer voice',{timeout:30000},async t=>{
  const context=await browser.newContext();t.after(()=>context.close());const page=await context.newPage();
  await page.goto(base);await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const check=()=>page.evaluate(async()=>{
    const url='assets/word-audio/'+VOCAB_AUDIO_FILES.important+'.mp3';
    const res=await fetch(url,{headers:{Range:'bytes=0-31'}});
    return {status:res.status,range:res.headers.get('content-range'),bytes:Array.from(new Uint8Array(await res.arrayBuffer()))};
  });
  const online=await check();assert.equal(online.status,206);assert.equal(online.bytes.length,32);assert.match(online.range,/^bytes 0-31\/\d+$/);
  await context.setOffline(true);assert.deepEqual(await check(),online);
  await page.reload();await page.locator('#open-audio').click();await page.locator('#audio-test').click();
  await page.waitForFunction(()=>/正在播放|播放完成/.test(document.getElementById('audio-status').textContent));
});
