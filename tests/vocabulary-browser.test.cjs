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
  browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream'],...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{})});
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

test('optional backup recordings play on desktop, tablet and phone and preserve pitch in slow mode',{timeout:60000},async t=>{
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
    await page.locator('#open-audio').click();await page.locator('#audio-source').selectOption('shared');await page.locator('#audio-rate').selectOption('1');await page.locator('#audio-test').click();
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
  await page.locator('#open-audio').click();await page.locator('#audio-source').selectOption('shared');await page.locator('[data-close-audio]').click();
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
  await page.reload();await page.locator('#open-audio').click();await page.locator('#audio-source').selectOption('shared');await page.locator('#audio-rate').selectOption('1');await page.locator('#audio-test').click();
  await page.waitForFunction(()=>/正在播放|播放完成/.test(document.getElementById('audio-status').textContent));
});

// This harness verifies voice routing and lifecycle, not subjective sound quality.
async function speechPage(t,initialVoices){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});t.after(()=>context.close());
  await context.addInitScript(voices=>{
    window.__voices=voices;window.__spoken=[];window.__cancels=0;
    const synth=new EventTarget();
    synth.getVoices=()=>window.__voices;synth.cancel=()=>{window.__cancels++;};synth.resume=()=>{};
    synth.speak=u=>{window.__spoken.push(u);u.onstart?.();};
    Object.defineProperty(window,'speechSynthesis',{value:synth});
    window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  },initialVoices||[
    {name:'Microsoft Zira Desktop',lang:'en-US',voiceURI:'zira'},
    {name:'Original English UK',lang:'en-GB',voiceURI:'original-uk'},
    {name:'Enhanced Natural English UK',lang:'en-GB',voiceURI:'natural-uk'}
  ]);
  const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[];
  page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(base);return page;
}

test('default playback restores the historical first British voice and 0.82 speed, with no MP3 request',async t=>{
  const page=await speechPage(t);const mp3=[];page.on('request',r=>{if(r.url().endsWith('.mp3'))mp3.push(r.url());});
  await page.locator('#open-audio').click();
  assert.equal(await page.locator('#audio-source').inputValue(),'system');
  assert.equal(await page.locator('#audio-rate').inputValue(),'0.82');
  await page.locator('#audio-test').click();
  assert.deepEqual(await page.evaluate(()=>{const u=__spoken.at(-1);return {voice:u.voice.voiceURI,rate:u.rate,lang:u.lang,text:u.text};}),{voice:'original-uk',rate:.82,lang:'en-GB',text:'important'});
  assert.match(await page.locator('#audio-status').innerText(),/Original English UK/);assert.deepEqual(mp3,[]);
  await page.locator('#audio-voice').selectOption('enhanced');await page.locator('#audio-rate').selectOption('1');await page.locator('#audio-test').click();
  assert.deepEqual(await page.evaluate(()=>({voice:__spoken.at(-1).voice.voiceURI,rate:__spoken.at(-1).rate})),{voice:'natural-uk',rate:1});
  await page.reload();await page.locator('#open-audio').click();assert.equal(await page.locator('#audio-voice').inputValue(),'enhanced');assert.equal(await page.locator('#audio-rate').inputValue(),'1');
});

test('last release recording settings migrate without changing saved answers, tasks, drafts or textbooks',async t=>{
  const page=await speechPage(t);
  const before=await page.evaluate(key=>{
    const prefs=VocabEngine.defaults(VOCAB_DATA);prefs.audio={source:'shared',rate:.85};prefs.books=['junior-688'];prefs.units={'junior-688':[2]};
    const session=VocabEngine.makeSession(VocabEngine.selection(VOCAB_DATA,prefs),prefs,'normal',[],VOCAB_EXERCISES);session.index=3;session.draft='spelling draft';
    const events=[{id:'preserved-event',entryId:session.tasks[0].entryId,skill:'write',result:'wrong',answer:'previous',at:Date.now()}];
    localStorage.setItem(key,JSON.stringify({revision:5,prefs,session,events}));return {prefs,session,events};
  },KEY);
  await page.reload();await page.locator('#open-audio').click();
  assert.equal(await page.locator('#audio-source').inputValue(),'system');assert.equal(await page.locator('#audio-rate').inputValue(),'0.82');
  await page.locator('#audio-voice').selectOption('original-uk');
  const after=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  assert.ok(after.session.savedAt>=before.session.createdAt);delete after.session.savedAt;
  assert.deepEqual(after.session,before.session);assert.deepEqual(after.events,before.events);assert.deepEqual(after.prefs.books,before.prefs.books);assert.deepEqual(after.prefs.units,before.prefs.units);
  assert.equal(after.prefs.audio.version,2);assert.equal(after.prefs.audio.source,'system');
});

test('delayed voice lists play via en-GB immediately and refresh the selector without interrupting playback',async t=>{
  const page=await speechPage(t,[]);await page.locator('#open-audio').click();await page.locator('#audio-test').click();
  assert.deepEqual(await page.evaluate(()=>({lang:__spoken[0].lang,voice:__spoken[0].voice,count:__spoken.length})),{lang:'en-GB',voice:null,count:1});
  const cancels=await page.evaluate(()=>__cancels);
  await page.evaluate(()=>{__voices=[{name:'Samantha Enhanced',lang:'en-US',voiceURI:'samantha'}];speechSynthesis.dispatchEvent(new Event('voiceschanged'));});
  assert.equal(await page.locator('#audio-voice option[value="samantha"]').count(),1);
  assert.equal(await page.evaluate(()=>__cancels),cancels);assert.equal(await page.evaluate(()=>__spoken.length),1);
  await page.locator('#audio-voice').selectOption('samantha');await page.locator('#audio-test').click();
  assert.equal(await page.evaluate(()=>__spoken.at(-1).voice.voiceURI),'samantha');
});

test('unavailable English voice cannot silently select Chinese speech or add a learning error',async t=>{
  const page=await speechPage(t,[{name:'中文',lang:'zh-CN',voiceURI:'chinese'}]);
  await page.getByRole('button',{name:'开始混考 →',exact:true}).click();await page.locator('[data-speak]').click();
  assert.match(await page.locator('#notice').innerText(),/未提供英语音色/);
  assert.equal(await page.evaluate(()=>__spoken.length),0);
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);assert.equal(saved.session.index,0);assert.equal(saved.events.length,0);
});

test('all selected words option updates with scope, runs every word in one round and persists',async t=>{
  const page=await pageFor(t);await page.getByLabel('训练方式').selectOption('write');
  await page.getByLabel('每组词量').selectOption('all');
  const count=Number(await page.locator('.round-numbers strong').innerText());assert.ok(count>20);
  assert.match(await page.locator('#batch option:checked').innerText(),new RegExp(String(count)));
  await page.reload();assert.equal(await page.locator('#batch').inputValue(),'all');
  await page.getByRole('button',{name:'开始练习 →',exact:true}).click();
  const s=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).session,KEY);assert.equal(s.tasks.length,count);assert.equal(s.roundEnd,count);
});

test('PDF source ranges remain visible in picker and collapsed phone summary',async t=>{
  const page=await pageFor(t);await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'更改选择',exact:true}).click();await page.getByRole('button',{name:'教材 / 年级',exact:true}).click();await page.locator('[data-book="junior-688"]').check();await page.locator('[data-book="pep-g8-up-eight-units"]').uncheck();
  await page.getByRole('button',{name:'单元',exact:true}).click();
  assert.match(await page.locator('label.unit').first().innerText(),/第 1–22 词/);
  assert.match(await page.locator('label.unit').last().innerText(),/第 669–688 词/);
  await page.locator('[data-unit="2"]').check();await page.getByRole('button',{name:'完成选择',exact:true}).click();
  assert.match(await page.locator('.scope-panel').innerText(),/Day 2 · 原PDF第 23–43 词/);
  await page.getByLabel('每组词量').selectOption('all');
  const all=Number(await page.locator('.round-numbers strong').innerText());await page.locator('#extras').uncheck();
  assert.equal(await page.locator('.round-numbers strong').innerText(),'21');assert.ok(all>21);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test('uncovered application uses a saved original sentence with explicit self-review, never automatic correct',async t=>{
  const page=await pageFor(t);
  const entry=await page.evaluate(k=>{const e=VOCAB_DATA.entries.find(e=>VocabEngine.exercise(e,VOCAB_EXERCISES).type==='compose');const prefs={...VocabEngine.defaults(VOCAB_DATA),mode:'use',batch:'all',books:[e.bookId],units:{[e.bookId]:[e.unit]}};const session=VocabEngine.makeSession([e],prefs,'normal',[],VOCAB_EXERCISES);localStorage.setItem(k,JSON.stringify({revision:1,prefs,events:[],session}));return e;},KEY);
  await page.reload();await page.getByRole('button',{name:'接着学 →',exact:true}).click();
  await page.locator('#composition').fill('I use '+entry.word+' in this example.');
  await page.reload();await page.getByRole('button',{name:'接着学 →',exact:true}).click();assert.match(await page.locator('#composition').inputValue(),/in this example/);
  await page.locator('#compose-check').click();assert.match(await page.locator('.compose-task').innerText(),/不自动判语法/);await page.locator('#compose-done').click();
  assert.match(await page.locator('.feedback').innerText(),/自评/);
  const events=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).events,KEY);assert.equal(events[0].result,'self');assert.equal(events[0].skill,'use');
});

async function finishRecording(page){
  await page.locator('#record-start').click();await page.waitForFunction(()=>document.getElementById('record-status').textContent.includes('正在录音'));
  await new Promise(r=>setTimeout(r,1100));await page.locator('#record-stop').click();
  await page.waitForFunction(()=>!document.getElementById('record-replay').disabled);assert.ok(await page.locator('#oral-done').isDisabled());
  await page.locator('#record-replay').click();await page.waitForFunction(()=>!document.getElementById('oral-done').disabled);
}
test('real browser records synthetic audio, requires completed playback and releases microphone on pause',{timeout:30000},async t=>{
  const page=await pageFor(t);await page.context().grantPermissions(['microphone']);
  await page.addInitScript(()=>{const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{const s=await original(c);window.__testStream=s;return s;};});
  await page.reload();await page.getByLabel('训练方式').selectOption('aloud');await page.getByRole('button',{name:'开始练习 →',exact:true}).click();
  assert.ok(await page.locator('#oral-done').isDisabled());await finishRecording(page);
  assert.equal(await page.evaluate(()=>__testStream.getTracks()[0].readyState),'ended');await page.locator('#oral-done').click();
  const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);assert.equal(saved.events[0].result,'self');assert.equal(saved.events[0].skill,'aloud');
  await page.locator('[data-action="next"]').click();await page.locator('#record-start').click();await page.waitForFunction(()=>document.getElementById('record-status').textContent.includes('正在录音'));
  await page.locator('[data-action="pause"]').click();assert.equal(await page.evaluate(()=>__testStream.getTracks()[0].readyState),'ended');
});
test('two-turn dialogue saves its turn, requires a separate recording for each turn and keeps self assessment',{timeout:30000},async t=>{
  const page=await pageFor(t);await page.context().grantPermissions(['microphone']);await page.getByLabel('训练方式').selectOption('dialogue');await page.getByRole('button',{name:'开始练习 →',exact:true}).click();
  assert.match(await page.locator('.question').innerText(),/第 1 \/ 2 轮/);await finishRecording(page);await page.locator('#oral-done').click();assert.match(await page.locator('.question').innerText(),/第 2 \/ 2 轮/);assert.ok(await page.locator('#oral-done').isDisabled());
  await page.locator('[data-action="pause"]').click();await page.reload();await page.getByRole('button',{name:'接着学 →',exact:true}).click();assert.match(await page.locator('.question').innerText(),/第 2 \/ 2 轮/);
  await finishRecording(page);await page.locator('#oral-done').click();const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);assert.equal(saved.events.length,1);assert.equal(saved.events[0].skill,'dialogue');assert.equal(saved.events[0].result,'self');
});
test('denied or delayed microphone permission does not advance or leave a live microphone after navigating away',async t=>{
  const page=await pageFor(t);
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Denied','NotAllowedError'));});
  await page.getByLabel('训练方式').selectOption('aloud');await page.getByRole('button',{name:'开始练习 →',exact:true}).click();await page.locator('#record-start').click();
  await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('麦克风权限'));assert.ok(await page.locator('#oral-done').isDisabled());
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).events.length,KEY),0);
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=()=>new Promise(r=>{window.resolveMic=r;});});await page.locator('#record-start').click();await page.locator('[data-action="pause"]').click();
  await page.evaluate(()=>{window.trackStopped=false;resolveMic({getTracks:()=>[{stop(){window.trackStopped=true;}}]});});await page.waitForFunction(()=>window.trackStopped);
});
test('iPad PDF range spans days, persists and switches back to Day',async t=>{
 const p=await pageFor(t);p.setDefaultTimeout(3000);await p.setViewportSize({width:820,height:1180});
 await p.locator('[data-action="open-picker"]').click();await p.locator('[data-picker-tab="books"]').click();
 await p.locator('[data-book="junior-688"]').check();await p.locator('[data-book="pep-g8-up-eight-units"]').uncheck();
 await p.locator('[data-picker-tab="units"]').click();
 await p.fill('#pdf-range','50-20');await p.click('#apply-range');assert.ok(await p.isVisible('#pdf-range'));
 await p.fill('#pdf-range','20-50');await p.click('#apply-range');await p.reload();
 assert.match(await p.innerText('.scope-panel'),/20–50/);
 await p.uncheck('#extras');await p.selectOption('#batch','all');assert.equal(await p.innerText('.round-numbers strong'),'31');
 await p.click('[data-action="open-picker"]');await p.check('[data-unit="2"]');await p.click('.picker-footer button');assert.equal(await p.innerText('.round-numbers strong'),'21');
});
