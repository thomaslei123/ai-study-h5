/* Deterministic, DOM-free training rules. Also used by the Node tests. */
(function (root) {
  'use strict';
  var SKILLS = { read: '词义', listen: '听辨', write: '拼写', dictate: '听写', speak: '历史口语', aloud: '朗读', dialogue: '对话', listenDialogue: '听句对话', compose:'造句', use: '应用' };
  var ACTIVE_SKILLS = ['listen', 'read', 'write', 'dictate', 'aloud', 'dialogue', 'listenDialogue', 'compose', 'use'];
  var BATCH_SIZES = [6, 10, 15, 20];
  var MODES = { mixed: '混考 · 听、读、写、说、用', listen: '听 · 听音辨义', read: '辨义 · 看词选义', aloud: '读 · 朗读与回听', dialogue: '说 · 双轮口语对话', listenDialogue: '听句对话 · 听后作答', write: '写 · 看义拼写', dictate: '听写 · 听音拼写', compose:'造句 · AI 批改', use: '用 · 情境填空 / 造句' };
  var FAIL = ['wrong', 'forgot', 'hinted', 'uncertain', 'manual'];
  function normalize(s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'")
      .replace(/\bsb\b/g, 'somebody').replace(/\bsth\b/g, 'something')
      .replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').replace(/\s*…\s*/g, '…').trim();
  }
  function uid() {
    return root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  function shuffle(items, random) {
    var a = items.slice(); random = random || Math.random;
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function defaults(data) { return { books: [data.books[0].id], units: {}, random: false, extras: false, core: false, mode: 'mixed', batch: 6, version: 2 }; }
  function normalizeBatch(value) {
    if(value==='all')return 'all';
    var size = Number(value);
    return BATCH_SIZES.indexOf(size) >= 0 ? size : 6;
  }
  function upgrade(data, db) {
    if (db.prefs.version !== 2) { db.prefs.mode = 'mixed'; db.prefs.batch = 6; db.prefs.version = 2; }
    if (!MODES[db.prefs.mode]) db.prefs.mode = 'mixed';
    db.prefs.batch = normalizeBatch(db.prefs.batch);
    function session(s) {
      if (!s) return;
      s.prefs.batch = normalizeBatch(s.prefs.batch);
      s.tasks.forEach(function(t) { if (t.skill === 'speak') t.skill = 'listen'; });
      if (s.prefs.mode === 'speak') s.prefs.mode = 'listen';
      session(s.returnSession);
    }
    session(db.session);
    return db;
  }
  function selection(data, prefs, includeAll) {
    var books = data.books.filter(function (b) { return b.available && prefs.books.indexOf(b.id) >= 0; });
    if (!books.length) books = [data.books[0]];
    var result = [];
    books.forEach(function (book) {
      var range=book.id==="junior-688" && prefs.pdfRange;
      var selected = (prefs.units[book.id] || []).filter(function (id) { return book.units.some(function (u) { return u.id === id; }); });
      if (!selected.length) selected = [book.defaultUnit || book.units[0].id];
      book.units.forEach(function (unit) {
        if (!range && selected.indexOf(unit.id) < 0) return;
        data.entries.filter(function (e) { return e.bookId === book.id && e.unit === unit.id; })
          .sort(function (a, b) { return a.order - b.order; }).forEach(function (e) {
            if(range && (e.sourceNumber<range[0]||e.sourceNumber>range[1]))return;
            if (includeAll || ((!e.extra || prefs.extras) && (!prefs.core || e.core))) result.push(e);
          });
      });
    });
    return result;
  }
  function check(entry, input, accepted) {
    return (accepted || [entry.word].concat(entry.aliases || [])).some(function (a) { return normalize(input) === normalize(a); });
  }
  function day(ts) { var d = new Date(ts); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); }
  function reviewDate(ts, passed) {
    var d = new Date(ts); d.setHours(0,0,0,0); d.setDate(d.getDate() + (passed ? 7 : 1));
    while (d.getDay() !== 0 && d.getDay() !== 6) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  function states(events) {
    var out = {};
    events.slice().sort(function (a,b) { return a.at-b.at || a.id.localeCompare(b.id); }).forEach(function (ev) {
      var skill = ev.skill;
      var key = ev.entryId + ':' + skill;
      var s = out[key] || (out[key] = { entryId: ev.entryId, skill: skill, weak: false, days: [], firstPass: null, last: null, due: null, practiced: false, self: false });
      s.last = ev;
      if (FAIL.indexOf(ev.result) >= 0) {
        s.weak = true; s.days = []; s.firstPass = null; s.due = reviewDate(ev.at, false);
      } else if (ev.result === 'correct') {
        s.practiced = true;
        if (!s.firstPass) s.firstPass = ev.at;
        var date = day(ev.at); if (s.days.indexOf(date) < 0) s.days.push(date);
        // A fresh independent correct answer clears the review item immediately.
        // Hinted answers remain in FAIL and therefore still keep the item weak.
        if (s.weak) { s.weak = false; s.due = null; }
      } else if (ev.result === 'self') { s.self = true; if (s.weak) s.due = reviewDate(ev.at, true); }
    });
    return out;
  }
  function exercise(entry, exercises) {
    return exercises[entry.id] || exercises[entry.word] || {type:'compose',prompt:'用“'+entry.word+'”写一句与你的生活、学习或一个具体情境有关的完整英文句子。可按需要改变词形或替换 sb / sth。',checklist:'检查：词义是否合适；主语和动词是否完整；时态、单复数和拼写是否正确。'};
  }
  function batchSize(value, total) { return normalizeBatch(value)==='all'?Math.max(1,total):normalizeBatch(value); }
  function dialogue(entry, exercises) {
    if(entry.dialogue)return entry.dialogue;
    var ex=exercise(entry,exercises);
    return {title:'词汇交流 · 两轮对话',turns:[
      {partner:'Can you give me an example using "'+entry.word+'"?',instruction:'用目标词说一句完整的话，回答对方。',model:ex.sentence?ex.sentence.replace('____',ex.answers[0]):'',translation:ex.chinese||''},
      {partner:'Can you give me another example from your own life?',instruction:'再用目标词说一个自己的例子；不要只重复刚才的句子。',model:'',translation:''}
    ]};
  }
  function listenDialogue(entry, exercises) {
    var d = dialogue(entry, exercises);
    return {title:'听句对话 · 听后作答',turns:[{
      partner:d.turns[0].partner,
      instruction:'先听搭档的问题，再用自己的英文回答。回答后可交给 AI 评分。',
      model:d.turns[0].model,
      translation:d.turns[0].translation
    }]};
  }
  function mixedTasks(entries, exercises) {
    var tasks = [], lastSkill = null;
    var queue = entries.map(function(e, i) { return { entry:e, order:i, stage:0, last:-100,
      skills: ['listen','write','read','aloud','use','dialogue','listenDialogue'] }; });
    while (queue.some(function(q) { return q.stage < q.skills.length; })) {
      var pending = queue.filter(function(q) { return q.stage < q.skills.length; });
      // Leave at least two other questions between appearances whenever the group allows it.
      var candidates = pending.filter(function(q) { return tasks.length - q.last >= 3; });
      if (!candidates.length) candidates = pending;
      candidates.sort(function(a,b) {
        var offsets = [0,4,10,16,22,28,34];
        var score = function(q) { return q.order * 2 + offsets[q.stage] + (q.skills[q.stage] === lastSkill ? 1.5 : 0); };
        return score(a)-score(b) || a.order-b.order;
      });
      var q = candidates[0]; lastSkill = q.skills[q.stage++];
      tasks.push({entryId:q.entry.id,skill:lastSkill});q.last=tasks.length-1;
    }
    return tasks;
  }
  function roundEnd(session, start) {
    return (session.roundEnds || []).find(function(end) { return end > start; }) || Math.min(start+batchSize(session.prefs.batch,session.tasks.length),session.tasks.length);
  }
  function makeSession(entries, prefs, kind, events, exercises, now) {
    // Stored settings and callers must never give the grouping loop a zero/invalid step.
    prefs = Object.assign({}, prefs, { batch:normalizeBatch(prefs.batch) });
    var tasks = [], ends = [], skill = prefs.mode, status = states(events);
    var ordered = prefs.random ? shuffle(entries) : entries.slice();
    if (kind === 'review') {
      ordered.forEach(function (e) {
        ACTIVE_SKILLS.forEach(function (s) { var st = status[e.id+':'+s];
          if (st && st.weak && (s !== 'use' || exercise(e, exercises))) tasks.push({ entryId:e.id, skill:s });
        });
      });
      if (prefs.random) tasks = shuffle(tasks);
    } else if (skill === 'mixed') {
      var group=batchSize(prefs.batch,ordered.length);
      for (var i=0; i<ordered.length; i+=group) {
        // An all-words round still spaces practice in small windows, avoiding a quadratic queue.
        for(var j=i;j<Math.min(i+group,ordered.length);j+=20)tasks=tasks.concat(mixedTasks(ordered.slice(j,Math.min(j+20,i+group,ordered.length)),exercises));
        ends.push(tasks.length);
      }
    } else {
      ordered.forEach(function (e) { if (ACTIVE_SKILLS.indexOf(skill)>=0 && (skill !== 'use' || exercise(e, exercises))) tasks.push({ entryId:e.id, skill:skill }); });
    }
    return { id:uid(), createdAt:now || Date.now(), kind:kind, prefs:JSON.parse(JSON.stringify(prefs)), tasks:tasks,
      roundEnds:ends, index:0, roundStart:0, roundEnd:ends[0] || Math.min(batchSize(prefs.batch,tasks.length),tasks.length), answers:[], hint:false, revealed:false, optionIds:null };
  }
  function validateBackup(raw, data) {
    if (!raw || raw.format !== 'weekend-vocab-v1' || !Array.isArray(raw.events) || raw.events.length > 100000) throw new Error('不是有效的单词学习备份。');
    var known = new Set(data.entries.map(function(e){return e.id;})), ids = new Set();
    var allowed = FAIL.concat(['correct','self','pending','ai_pass','ai_review']);
    raw.events.forEach(function (e) {
      if (!e || typeof e.id !== 'string' || e.id.length > 150 || ids.has(e.id) || !known.has(e.entryId) || !SKILLS[e.skill] || allowed.indexOf(e.result)<0 || !Number.isFinite(e.at) || e.at<0 || e.at>Date.now()+86400000 || typeof e.answer!=='string' || e.answer.length>2000 || (e.aiScore!==undefined && (!Number.isFinite(e.aiScore) || e.aiScore<0 || e.aiScore>100))) throw new Error('备份记录不完整、重复或包含尚未导入的教材。');
      ids.add(e.id);
    });
    return raw.events.map(function(e){var out={id:e.id,entryId:e.entryId,skill:e.skill,result:e.result,at:e.at,answer:e.answer,source:e.source==='self'?'self':'rule'};if(e.aiScore!==undefined){out.aiScore=e.aiScore;out.aiPassed=!!e.aiPassed;out.aiFeedback=typeof e.aiFeedback==='string'?e.aiFeedback.slice(0,1000):'';out.aiKind=typeof e.aiKind==='string'?e.aiKind.slice(0,50):'';}return out;});
  }
  var api = { SKILLS:SKILLS, ACTIVE_SKILLS:ACTIVE_SKILLS, BATCH_SIZES:BATCH_SIZES, normalizeBatch:normalizeBatch, MODES:MODES, upgrade:upgrade, mixedTasks:mixedTasks, exercise:exercise, batchSize:batchSize, dialogue:dialogue, listenDialogue:listenDialogue, roundEnd:roundEnd, FAIL:FAIL, uid:uid, normalize:normalize, shuffle:shuffle, defaults:defaults, selection:selection,
    check:check, day:day, reviewDate:reviewDate, states:states, makeSession:makeSession, validateBackup:validateBackup };
  root.VocabEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
