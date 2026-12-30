(function () {
  'use strict';
  var D = window.VOCAB_DATA, E = window.VocabEngine, X = window.VOCAB_EXERCISES, A = window.VocabAI;
  var KEY = 'aikefu.vocabulary.v1', app = document.getElementById('vocab-app');
  var byId = {}; D.entries.forEach(function(e){byId[e.id]=e;});
  var db = { revision:0, prefs:E.defaults(D), events:[], session:null };
  var view = 'select', search = '', currentFilter = 'all', noticeTimer;
  var pickerOpen=false, pickerTab='units', listPage=0, reportTab='overview', historyPage=0;
  var loadFailed = false, storageFailed = false;
  try {
    var saved = localStorage.getItem(KEY);
    if (saved) {
      var parsed = JSON.parse(saved);
      E.validateBackup({format:'weekend-vocab-v1',events:parsed.events},D);
      if (!parsed.prefs || !Array.isArray(parsed.prefs.books) || !parsed.prefs.units) throw new Error('数据格式异常');
      db = E.upgrade(D,parsed);
      if (db.session && (!Array.isArray(db.session.tasks) || !db.session.tasks.every(function(t){return byId[t.entryId] && E.SKILLS[t.skill];}))) db.session = null;
    }
  } catch (err) { loadFailed = true; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function notice(message, error) {
    var el=document.getElementById('notice'); el.textContent=message; el.hidden=false; el.className='notice'+(error?' error':'');
    clearTimeout(noticeTimer); noticeTimer=setTimeout(function(){el.hidden=true;},error?10000:5000);
  }
  function save(next) {
    if (loadFailed) { notice('本机原记录读取异常，已停止写入以保护数据。请先导出原记录检查。',true); return false; }
    try {
      var latest=localStorage.getItem(KEY), revision=latest ? JSON.parse(latest).revision : 0;
      if (revision!==db.revision) { notice('另一个页面更新了记录，请刷新后继续。',true); return false; }
      next.revision=db.revision+1;next.updatedAt=Date.now();if(next.session)next.session.savedAt=next.updatedAt;
      localStorage.setItem(KEY,JSON.stringify(next)); db=next;storageFailed=false; return true;
    } catch(err) { storageFailed=true;notice('记录未能保存，请检查浏览器存储空间。当前题目不会前进。',true); return false; }
  }
  function change(fn) { var next=clone(db); fn(next); return save(next); }
  function pool(all) { return E.selection(D,db.prefs,all); }
  function unitLabel(bookId, unit) {
    var b=D.books.find(function(b){return b.id===bookId;}),u=b&&b.units.find(function(u){return u.id===unit;});
    return (u&&u.label || 'Unit '+unit)+(u&&u.sourceStart?' · 原PDF第 '+u.sourceStart+'–'+u.sourceEnd+' 词':'');
  }
  function rangeLabel(p){var r=p.pdfRange;return "原PDF第 "+r[0]+"–"+r[1]+" 词 · "+(r[1]-r[0]+1)+" 个主词";}
  function scopeText(prefs) {
    prefs=prefs||db.prefs;
    var list=E.selection(D,prefs || db.prefs,true), seen={};
    return list.filter(function(e){var key=e.bookId+(prefs.pdfRange&&e.bookId==="junior-688"?"range":e.unit);if(seen[key])return false;seen[key]=true;return true;})
      .map(function(e){var b=D.books.find(function(b){return b.id===e.bookId;});return b.grade+b.volume+' · '+(prefs.pdfRange&&e.bookId==='junior-688'?rangeLabel(prefs):unitLabel(e.bookId,e.unit));}).join('、');
  }
  function countWeak() { return Object.values(E.states(db.events)).filter(function(s){return s.weak && E.ACTIVE_SKILLS.includes(s.skill);}); }
  db.prefs.audio=window.VocabAudio.preferences(db.prefs.audio);
  var audio=window.VocabAudio.create({files:window.VOCAB_AUDIO_FILES,preferences:function(){return db.prefs.audio;},error:function(message){notice(message,true);},status:function(message){var el=document.getElementById('audio-status');if(el)el.textContent=message;}});
  var speaking=window.VocabSpeaking.create({error:function(message){notice(message,true);},update:updateRecording});
  function stopMedia() { audio.stop();speaking.clear(); }
  function updateRecording(state){
    var record=document.getElementById('record-start'),stop=document.getElementById('record-stop'),replay=document.getElementById('record-replay'),score=document.getElementById('oral-ai-score'),done=document.getElementById('oral-done'),label=document.getElementById('record-status'),transcript=document.getElementById('oral-transcript');
    if(record)record.disabled=state.recording||state.pending;
    if(stop)stop.disabled=!state.recording||state.pending;
    if(replay)replay.disabled=!state.ready||state.recording||state.pending;
    if(score)score.disabled=!state.heard||state.recording||state.pending||state.scoring;
    if(done)done.disabled=!state.heard||state.recording||state.pending;
    if(transcript&&state.transcript&&!transcript.value)transcript.value=state.transcript;
    var picker=document.getElementById('mic-select');if(picker)picker.disabled=state.pending||state.recording;
    if(label)label.textContent=state.silent?'未录到声音，请检查麦克风静音键，或换一个输入设备重录。':state.pending?'正在处理录音…':state.recording?'正在录音 · '+(state.device||'默认麦克风')+' · 最长 60 秒':state.heard?'已回听。请自查发音与表达，再继续。':state.ready?'录音完成，请完整回听一次。':'先听示范，再录音并回听。录音仅本机临时保存，离开本题会清除。';
  }
  function go(next) { stopMedia(); view=next; search='';currentFilter='all';listPage=0;render();window.scrollTo(0,0); }
  function navState() {
    document.querySelectorAll('button[data-view]').forEach(function(b){b.classList.toggle('active',b.dataset.view===view);});
    document.getElementById('weak-count').textContent=new Set(countWeak().map(function(s){return s.entryId;})).size;
  }
  function render() {
    navState();document.body.dataset.view=view;
    app.innerHTML=({select:selectView,words:wordsView,mistakes:mistakesView,report:reportView,study:studyView}[view] || selectView)();
    bind();
  }
  function hero(title,description) {
    return '<section class="hero"><div><div class="eyebrow">A LITTLE PRACTICE, EVERY WEEKEND</div><h1>'+title+'</h1><p>'+description+'</p></div><div class="weekend"><b>周六 + 周日</b><span>小步练习 · 跨周巩固</span></div></section>';
  }
  function resumeBanner() {
    var s=db.session;if(!s || (s.index>=s.tasks.length&&!s.returnSession))return '';
    return '<div class="resume"><div><b>继续上次练习</b><div class="small muted">'+esc(scopeText(s.prefs))+' · 已完成 '+s.index+'/'+s.tasks.length+' 题 · '+new Date(s.savedAt||s.createdAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' 已保存</div></div><button data-action="resume">接着学 →</button></div>';
  }
  function scopeSummary(prefs) {
    var selected=E.selection(D,prefs,true),seen={},groups=[];
    selected.forEach(function(e){var key=e.bookId+':'+e.unit;if(seen[key])return;seen[key]=true;
      var book=D.books.find(function(b){return b.id===e.bookId;}),unit=book.units.find(function(u){return u.id===e.unit;});
      if(book.id==='junior-688'&&prefs.pdfRange){
         if(!groups.some(function(g){return g.book===book;}))groups.unshift({book:book,unit:{title:''},range:true});
       }else groups.push({book:book,unit:unit});});
    var books=D.books.filter(function(b){return prefs.books.includes(b.id);});
    var title=books.length===1?books[0].grade+' · '+books[0].volume:books.length+' 册教材 · '+groups.length+' 个单元';
    return '<div class="scope-book">'+esc(title)+'</div><div class="scope-units">'+groups.slice(0,3).map(function(g){return '<span>'+esc((books.length>1?g.book.grade+g.book.volume+' ':'')+(g.range?rangeLabel(prefs):unitLabel(g.book.id,g.unit.id)))+' <small>'+esc(g.unit.title)+'</small></span>';}).join('')+(groups.length>3?'<span>另 '+(groups.length-3)+' 个单元</span>':'')+'</div>';
  }
  function selectView() {
    var selected=pool(false),all=pool(true),mixed=db.prefs.mode==='mixed';
    var eligible=selected,sample=eligible.slice(0,E.batchSize(db.prefs.batch,eligible.length));
    var count=mixed?sample.length*7:sample.length;
    var h='<div class="setup-screen"><div class="compact-heading"><div><p class="eyebrow">WEEKEND PRACTICE</p><h1>选好范围，直接开练。</h1></div><span class="pill">听 · 读 · 写 · 说 · 用 · 对话</span></div>';
    if(loadFailed)h+='<div class="hint-box">旧记录读取异常，请到学习记录导出检查。</div>';
    h+=resumeBanner()+'<div class="setup-grid"><div class="setup-main"><section class="panel scope-panel"><div class="panel-heading"><h2>当前教材与单元</h2><button data-action="open-picker" aria-haspopup="dialog">更改选择</button></div>'+scopeSummary(db.prefs)+'</section>';
    h+='<section class="panel setup-settings"><div class="setting-row"><label class="field-label">训练方式<select id="mode">'+Object.keys(E.MODES).map(function(k){return '<option value="'+k+'" '+(db.prefs.mode===k?'selected':'')+'>'+E.MODES[k]+'</option>';}).join('')+'</select></label><label class="field-label">每组词量<select id="batch">'+E.BATCH_SIZES.concat(['all']).map(function(n){return '<option value="'+n+'" '+(db.prefs.batch===n?'selected':'')+'>'+(n==='all'?'全部所选（'+eligible.length+' 词）':n+' 个词')+'</option>';}).join('')+'</select></label></div>';
    h+='<div class="check-settings"><label class="setting"><input id="random" type="checkbox" '+(db.prefs.random?'checked':'')+'>随机打乱单词顺序</label><label class="setting"><input id="core" type="checkbox" '+(db.prefs.core?'checked':'')+'>只练重点词</label><label class="setting"><input id="extras" type="checkbox" '+(db.prefs.extras?'checked':'')+'>加入拓展词</label></div></section>';
    h+='<section class="mix-explainer"><div><b>'+(mixed?'同一个词，隔几题再见。':'专项练习，集中突破。')+'</b><p class="small muted">'+(mixed?'穿插听辨、拼写、辨义、朗读、应用与两轮对话。':'本轮只练所选题型；也可以随时切回混考。')+'</p></div>';
    if(mixed)h+='<div class="mix-sequence"><span>词 A · 听</span><i>其他词</i><span>词 A · 写</span><i>其他词</i><span>词 A · 读 / 说 / 用 / 听句对话</span></div>';
    h+='</section></div><aside class="launch-panel"><div><p class="eyebrow">THIS ROUND</p><h2>这一组</h2><div class="round-numbers"><strong>'+sample.length+'</strong><span>个词</span><b>'+count+'</b><span>道题</span></div><p>'+esc(E.MODES[db.prefs.mode])+'</p><p class="small">'+(db.prefs.random?'随机引入新词':'按教材顺序引入新词')+'</p></div><div class="launch-actions"><button class="primary full" data-action="start" '+(!eligible.length||loadFailed?'disabled':'')+'>开始'+(mixed?'混考':'练习')+' →</button><button class="full" data-action="words">完整词表 · '+all.length+' 个词</button></div><p class="small">所选范围共 '+eligible.length+' 个可练词条。朗读 / 对话需要录音回听。</p></aside></div>';
    h+='<p class="setup-note">答错、看提示、想不起来都会加入待巩固。'+(mixed?'每词七项；朗读、对话和自由造句记为自评，不计自动答对。':'')+'</p></div>';
    return h;
  }
  function pickerView() {
    var h='<dialog id="scope-dialog" aria-labelledby="picker-title"><div class="picker-header"><h2 id="picker-title">选择教材与单元</h2><button data-picker-action="close" aria-label="收起选择">收起 ✕</button></div><div class="picker-tabs"><button data-picker-tab="units" class="'+(pickerTab==='units'?'active':'')+'">单元</button><button data-picker-tab="books" class="'+(pickerTab==='books'?'active':'')+'">教材 / 年级</button></div><div class="picker-body">';
    if(pickerTab==='books'){
      h+='<div class="book-options">';
      D.books.forEach(function(b){h+='<label class="check-card"><input type="checkbox" data-book="'+b.id+'" '+(db.prefs.books.includes(b.id)?'checked':'')+'><span>'+esc(b.grade+' · '+b.volume)+'<small>'+esc(b.title)+'</small></span></label>';});
      h+='</div>';
    }else{
      D.books.filter(function(b){return db.prefs.books.includes(b.id);}).forEach(function(b){
        h+='<div class="picker-subhead"><b>'+esc(b.grade+' · '+b.volume)+'</b><div><button class="link" data-action="all-units" data-scope-book="'+b.id+'">全选</button><button class="link" data-action="clear-units" data-scope-book="'+b.id+'">清空</button></div></div>';
        if(b.id==='junior-688')h+='<div class="toolbar" style="margin:0 0 12px"><label for="pdf-range">688 词 · 自选范围（1–688）</label><input id="pdf-range" type="text" style="min-width:100px;width:130px;font-size:16px" placeholder="例如 20-50" value="'+(db.prefs.pdfRange?esc(db.prefs.pdfRange.join('-')):'')+'"><button class="primary" id="apply-range">使用范围</button><small id="range-note" role="status">选择 Day 可切回按天练习</small></div>';
        h+='<div class="unit-grid">';
        b.units.forEach(function(u){var checked=(db.prefs.units[b.id]||[]).includes(u.id);h+='<label class="unit'+(checked?' checked':'')+'"><input type="checkbox" data-unit="'+u.id+'" data-unit-book="'+b.id+'" '+(checked?'checked':'')+'><span><strong>'+esc(unitLabel(b.id,u.id))+'</strong><b>'+esc(u.title)+'</b></span></label>';});h+='</div>';
      });
    }
    return h+'</div><div class="picker-footer"><span class="small muted">不选单元时，默认 Unit 1 / Day 1。支持多选。</span><button class="primary" data-picker-action="close">完成选择</button></div></dialog>';
  }
  function openPicker() {
    pickerOpen=true;document.getElementById('scope-dialog')?.remove();
    document.body.insertAdjacentHTML('beforeend',pickerView());
    var dialog=document.getElementById('scope-dialog');bindScope(dialog);
    dialog.querySelectorAll('[data-picker-action]').forEach(function(b){b.onclick=closePicker;});
    dialog.querySelectorAll('[data-picker-tab]').forEach(function(b){b.onclick=function(){pickerTab=b.dataset.pickerTab;openPicker();};});
    dialog.addEventListener('cancel',function(ev){ev.preventDefault();closePicker();});
    var field=dialog.querySelector('#pdf-range');
    if(field){
      var body=dialog.querySelector('.picker-body');
      body.before(field.parentElement);
      dialog.style.display='flex';
      dialog.style.flexDirection='column';
      body.style.minHeight='0';
      field.parentElement.style.flexShrink='0';
      field.oninput=function(){
        var m=field.value.normalize('NFKC').trim().match(/^([0-9]{1,3}) *[-–—至~] *([0-9]{1,3})$/);
        var valid=m&&+m[1]>=1&&+m[2]<=688&&+m[1]<=+m[2];
        field.setCustomValidity(valid||!field.value.trim()?'':'请输入 1 到 688 之间的范围，起点不能大于终点');
        dialog.querySelector('#range-note').textContent=valid?(+m[2]-m[1]+1)+' 个主词，含首尾':field.validationMessage||'未选天数时默认 Day 1';
        field.range=valid?[+m[1],+m[2]]:null;
      };
      field.oninput();
      field.onkeydown=function(ev){if(ev.key==='Enter')closePicker();};
      dialog.querySelector('#apply-range').onclick=closePicker;
    }
    dialog.showModal();
  }
  function closePicker() {
    var field=document.getElementById('pdf-range');
    if(field&&field.value!==field.defaultValue){
      if(!field.reportValidity())return;
      if(!change(function(n){n.prefs.pdfRange=field.range;if(field.range)n.prefs.units['junior-688']=[];}))return;
    }
    pickerOpen=false;var dialog=document.getElementById('scope-dialog');if(dialog){dialog.close();dialog.remove();}
    render();document.querySelector('[data-action="open-picker"]')?.focus();
  }
  function bindScope(root) {
    root.querySelectorAll('[data-action]').forEach(function(b){b.onclick=function(){action(b.dataset.action,b.dataset.scopeBook);};});
    root.querySelectorAll('[data-book]').forEach(function(b){b.onchange=function(){
      var restored=false;if(change(function(n){if(b.checked&&D.books.find(function(book){return book.id===b.dataset.book;}).defaultExtras)n.prefs.extras=true;n.prefs.books=b.checked?n.prefs.books.concat(b.dataset.book):n.prefs.books.filter(function(id){return id!==b.dataset.book;});if(!n.prefs.books.length){n.prefs.books=[D.books[0].id];restored=true;}})){render();openPicker();}
      if(restored)notice('已恢复默认教材：八年级上册。');
    };});
    root.querySelectorAll('[data-unit]').forEach(function(b){b.onchange=function(){var unit=b.dataset.unit,book=b.dataset.unitBook;if(change(function(n){if(book==="junior-688")delete n.prefs.pdfRange;var a=n.prefs.units[book]||[];n.prefs.units[book]=b.checked?a.concat(Number(unit)):a.filter(function(v){return v!==Number(unit);});})){render();openPicker();document.querySelector('[data-unit="'+unit+'"][data-unit-book="'+book+'"]')?.focus();}};});
  }
  function paginated(list, card) {
    var size=window.innerWidth<600?2:4,total=Math.max(1,Math.ceil(list.length/size));listPage=Math.min(listPage,total-1);
    return '<div class="word-list">'+(list.slice(listPage*size,(listPage+1)*size).map(card).join('')||'<div class="empty">没有匹配的词条。</div>')+'</div><div class="pagination"><button data-page="prev" '+(!listPage?'disabled':'')+'>上一页</button><span>'+ (listPage+1)+' / '+total+' 页 · '+list.length+' 个词</span><button data-page="next" '+(listPage>=total-1?'disabled':'')+'>下一页</button></div>';
  }
  function wordCard(e,status) {
    var weak=Object.values(status).filter(function(s){return s.entryId===e.id && s.weak && E.ACTIVE_SKILLS.includes(s.skill);});
    return '<article class="word-card"><div class="word-head"><div><b>'+esc(e.word)+'</b><div class="phonetic">'+esc(e.phonetic)+'</div></div><button data-speak="'+e.id+'" aria-label="播放 '+esc(e.word)+'">听音</button></div><p>'+esc(e.meaning)+'</p><div class="word-meta"><span>'+esc(D.books.find(function(b){return b.id===e.bookId;}).grade+D.books.find(function(b){return b.id===e.bookId;}).volume+' · '+unitLabel(e.bookId,e.unit))+' · 教材 p.'+e.page+' '+(e.core?' · 重点':'')+(e.extra?' · 拓展':'')+'</span>'+((e.details||e.parentId)?'<button class="link" data-details="'+e.id+'">搭配与拓展</button>':'')+(weak.length?'<span class="pill warn">待巩固：'+weak.map(function(s){return E.SKILLS[s.skill];}).join('、')+'</span>':'<button class="link" data-add="'+e.id+'">加入复习</button>')+'</div></article>';
  }
  function wordsView() {
    var all=pool(true),status=E.states(db.events),list=all.filter(function(e){return (!search||(e.word+' '+e.meaning).toLowerCase().includes(search.toLowerCase()))&&(currentFilter!=='core'||e.core);});
    return '<div class="library-screen">'+hero('单元词表',esc(scopeText())+' · 英语发音可在右上角切换')+'<div class="toolbar"><input id="search" type="search" placeholder="搜索单词或中文意思" aria-label="搜索单词或中文意思" value="'+esc(search)+'"><select id="word-filter" aria-label="词表筛选"><option value="all">全部词条</option><option value="core" '+(currentFilter==='core'?'selected':'')+'>教材重点词</option></select><button class="primary" data-action="start">开始练习</button></div>'+paginated(list,function(e){return wordCard(e,status);})+'</div>';
  }
  function mistakesView() {
    var all=pool(true),ids=new Set(all.map(function(e){return e.id;})),status=E.states(db.events),weak=countWeak().filter(function(s){return ids.has(s.entryId);});
    var list=all.filter(function(e){return weak.some(function(s){return s.entryId===e.id;});});
    return '<div class="library-screen">'+hero('待巩固词',esc(scopeText())+' · 只复习所选范围')+'<div class="toolbar"><button class="primary" data-action="review" '+(!weak.length?'disabled':'')+'>复习薄弱项（'+weak.length+'）</button><button data-action="select">更换范围</button><span class="small muted">下一次独立答对后移出，借助提示仍保留。</span></div>'+paginated(list,function(e){return wordCard(e,status);})+'</div>';
  }
  function reportView() {
    var events=db.events,weak=countWeak(),today=E.day(Date.now());
    var h='<div class="report-screen">'+hero('记录与设置','每题自动保存到本机，明天打开可接着学。')+'<div class="report-tabs"><button data-report="overview" class="'+(reportTab==='overview'?'primary':'')+'">学习概况</button><button data-report="history" class="'+(reportTab==='history'?'primary':'')+'">作答记录</button><button data-report="settings" class="'+(reportTab==='settings'?'primary':'')+'">备份与重置</button></div>';
    if(reportTab==='overview'){
      h+='<div class="stats"><div class="stat"><b>'+new Set(events.map(function(e){return e.entryId;})).size+'</b><span>练过的词条</span></div><div class="stat"><b>'+new Set(weak.map(function(s){return s.entryId;})).size+'</b><span>待巩固词条</span></div><div class="stat"><b>'+events.filter(function(e){return E.day(e.at)===today;}).length+'</b><span>今天练习次数</span></div></div><section class="panel"><h2>独立答对记录</h2>';
      E.ACTIVE_SKILLS.forEach(function(skill){var es=events.filter(function(e){return e.skill===skill;}),c=es.filter(function(e){return e.result==='correct';}).length,selfCount=es.filter(function(e){return e.result==='self';}).length,graded=es.length-selfCount;
        h+='<div class="skill-row"><span>'+E.SKILLS[skill]+'</span><div class="skill-bar"><i style="width:'+(graded?Math.round(c/graded*100):0)+'%"></i></div><span class="small muted">'+(graded?c+'/'+graded:'未评分')+(selfCount?' · 自评 '+selfCount+' 次':'')+'</span></div>';
      });h+='<p class="small muted">答对次数不代表长期掌握。'+weak.filter(function(s){return s.due<=Date.now();}).length+' 个薄弱项目已到复习时间。</p></section>';
    }else if(reportTab==='settings'){
       h+='<section class="panel settings-panel"><h2>进度自动保存</h2><p>当前题目、混考顺序、错词和未提交草稿都会保存在本机。下次打开，点击“接着学”。</p><p class="small muted">换设备请导出文件，再到另一台设备导入。当前没有自动云同步。</p><div class="toolbar"><button data-action="export">导出学习记录</button><button data-action="import">导入并合并记录</button></div><input type="file" id="import-file" accept="application/json,.json" hidden><hr><h3>AI评分接口</h3><p class="small muted">默认使用 AI 课辅后端。清空地址并保存可恢复默认。</p><div class="endpoint-row"><input id="vocab-ai-endpoint" type="url" placeholder="https://你的-worker.workers.dev" value="'+esc(A.getEndpoint())+'"><button id="save-vocab-ai-endpoint" class="primary">保存地址</button></div><div class="reset-setting"><div><h3>重新开始</h3><p class="small muted">清空本机单词进度、错词与设置，恢复 Unit 1 和默认混考。</p></div><button class="danger" data-action="reset">重置单词学习</button></div>'+(loadFailed?'<button class="full danger" data-action="raw-export">导出无法读取的原记录</button>':'')+'</section>';
    }else{
      var size=window.innerWidth<600?5:6,sorted=events.slice().sort(function(a,b){return b.at-a.at;}),pages=Math.max(1,Math.ceil(sorted.length/size));historyPage=Math.min(historyPage,pages-1);
      h+='<section class="panel history-panel">'+sorted.slice(historyPage*size,(historyPage+1)*size).map(function(e){var labels={correct:'独立答对',wrong:'答错',forgot:'想不起来',hinted:'借助提示',uncertain:'还不确定',manual:'主动加入',self:'练习完成（自评）',pending:'待评测'};return '<div class="history"><div><b>'+esc(byId[e.entryId].word)+'</b><div class="small muted">'+esc(unitLabel(byId[e.entryId].bookId,byId[e.entryId].unit))+' · '+E.SKILLS[e.skill]+' · '+new Date(e.at).toLocaleString('zh-CN')+'</div></div><span>'+labels[e.result]+'</span></div>';}).join('')+(events.length?'':'<p class="empty">完成第一轮练习后，这里会留下记录。</p>')+'</section><div class="pagination"><button data-history="prev" '+(!historyPage?'disabled':'')+'>上一页</button><span>'+(historyPage+1)+' / '+pages+' 页</span><button data-history="next" '+(historyPage>=pages-1?'disabled':'')+'>下一页</button></div>';
    }
    return h+'</div>';
  }
  function start(kind) {
    var entries=pool(kind==='review');
    var s=E.makeSession(entries,db.prefs,kind,db.events,X);
    if(!s.tasks.length){notice(kind==='review'?'所选范围没有待巩固项目。':'当前筛选下没有可用题目，请调整范围或训练方式。');return;}
    if(db.session && db.session.index<db.session.tasks.length && !confirm('开始新练习将替换尚未完成的题序，已经保存的作答记录会保留。继续吗？'))return;
    if(change(function(next){next.session=s;}))go('study');
  }
  function current() { var s=db.session;return s && s.tasks[s.index]; }
  function prepareOptions() {
    var s=db.session,t=current(); if(!t || s.revealed || s.optionIds || ['read','listen'].indexOf(t.skill)<0)return;
    var e=byId[t.entryId],seen=new Set([e.meaning]);
    var candidates=E.shuffle(D.entries.filter(function(x){return x.id!==e.id && x.bookId===e.bookId && x.unit===e.unit;}))
      .filter(function(x){if(seen.has(x.meaning))return false;seen.add(x.meaning);return true;}).slice(0,3);
    change(function(next){next.session.optionIds=E.shuffle([e].concat(candidates)).map(function(x){return x.id;});});
  }
  function aiResultHtml(result){
    if(!result)return '';
    return '<div class="ai-result '+(result.passed?'passed':'review')+'"><b>AI评分：'+result.score+' 分 · '+(result.passed?'达到 70 分':'建议再练')+'</b><p>'+esc(result.feedback)+'</p>'+(result.correction?'<p lang="en"><b>建议修改：</b>'+esc(result.correction)+'</p>':'')+(result.suggestions&&result.suggestions.length?'<ul>'+result.suggestions.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul>':'')+'</div>';
  }
  function oralView(e,t,s){
    var ex=E.exercise(e,X),dialogue=t.skill==='listenDialogue'?E.listenDialogue(e,X):E.dialogue(e,X),turn=dialogue.turns[s.dialogueTurn||0],h='';
    h+='<div class="oral-target"><b lang="en">'+esc(e.word)+'</b><span>'+esc(e.meaning)+'</span><button data-speak="'+e.id+'">听单词</button></div>';
    if(t.skill==='dialogue'||t.skill==='listenDialogue'){
      h+='<p class="small muted">'+esc(dialogue.title)+' · 第 '+((s.dialogueTurn||0)+1)+' / '+(t.skill==='listenDialogue'?1:2)+' 轮</p><div class="dialogue-line"><b>搭档</b><p lang="en">'+esc(turn.partner)+'</p><button data-demo="partner">▶ 听搭档</button></div><p>'+esc(turn.instruction)+'</p>';
      if(turn.model)h+='<details class="practice-example"><summary>参考回答（可换成自己的话）</summary><p lang="en">'+esc(turn.model)+'</p><p class="small muted">'+esc(turn.translation)+'</p><button data-demo="model">听参考回答</button></details>';
    }else{
      h+='<p class="small">先读目标词'+(ex.sentence?'，再读下面的例句。':'，再尝试用它说一句话。')+'</p>';
      if(ex.sentence)h+='<div class="dialogue-line"><p lang="en">'+esc(ex.sentence.replace('____',ex.answers[0]))+'</p><p class="small muted">'+esc(ex.chinese)+'</p><button data-demo="example">▶ 听例句</button></div>';
    }
    h+='<div class="record-actions"><select id="mic-select" aria-label="录音输入设备" style="max-width:100%"><option value="">系统默认麦克风</option></select><label class="setting"><input type="checkbox" id="mic-asr">同时语音识别（可选）</label></div><div class="record-actions"><button id="record-start">开始录音 / 重录</button><button id="record-stop" disabled>停止录音</button><button id="record-replay" disabled>回放录音</button></div><p id="record-status" class="small muted" role="status"></p><label class="field-label">AI评分用的识别文字（可手动修正）<input id="oral-transcript" type="text" maxlength="1000" placeholder="例如：I use this word in a sentence." value="'+esc(s.oralTranscript||'')+'"></label><p class="small muted">先回放确认录音，再填写或核对识别文字。AI评分会把文字与目标表达比较，评分只提交文字，不评价音准。</p><div class="toolbar"><button id="oral-ai-score">AI评分</button><button class="primary" id="oral-done" disabled>'+(t.skill==='dialogue'&&!(s.dialogueTurn||0)?'已回听，进入第 2 轮':'已回听，记录自评完成')+'</button></div>'+aiResultHtml(s.aiResult);
    return h;
  }
  function composeView(e,ex,s){
    var example=E.exercise(e,X),line=example.sentence?example.sentence.replace('____',example.answers[0]):'',zh=example.chinese;
    var examples={landscape:['We stopped to enjoy the beautiful landscape.','我们停下来欣赏美丽的风景。'],improve:['I read every day to improve my English.','我每天阅读来提高英语水平。']};
    if(!line&&examples[e.word]){line=examples[e.word][0];zh=examples[e.word][1];}
    var sample='<details class="practice-example"><summary>查看参考例句'+(line?'':'（造句示范）')+'</summary><p lang="en">'+esc(line||'After school, I help my sister with her homework.')+'</p><p>'+esc(zh||'放学后，我帮妹妹做作业。')+'</p><p class="small muted">'+(line?'换一个场景，用自己的话写。':'参考“时间 + 人物 + 动作”的结构，另用 '+esc(e.word)+' 造句。')+'</p></details>';
    return '<div class="compose-task">'+sample+'<p>'+esc(ex.prompt)+'</p><p class="small muted">词义：'+esc(e.meaning)+'</p><textarea id="composition" aria-label="应用造句" placeholder="写一句完整的英文，而不只是单词" rows="3" maxlength="1000" autocapitalize="none" spellcheck="false">'+esc(s.draft||'')+'</textarea><div class="toolbar"><button id="compose-ai" class="primary">AI评分并给修改建议</button><button id="compose-check">先自查</button></div>'+(s.composeReview?'<div class="hint-box"><p>'+esc(ex.checklist)+'</p><p class="small">未配置 AI 接口时不自动判语法。已配置时，AI评分只作学习建议，最后请自己确认词义和句意。</p><button id="compose-done" class="primary">已自查，记录完成</button><button data-action="uncertain-compose">还不确定，加入待巩固</button></div>':'')+aiResultHtml(s.aiResult)+'</div>';
  }
  function bindPractice(){
    var record=document.getElementById('record-start');
    if(record){
      updateRecording(speaking.state());
      record.onclick=function(){audio.stop();document.getElementById('oral-transcript').value='';
        if(db.session.aiResult||db.session.oralTranscript){change(function(n){n.session.aiResult=null;n.session.oralTranscript='';});app.querySelector('.ai-result')?.remove();}
        speaking.record(document.getElementById('mic-select').value,document.getElementById('mic-asr').checked);};
      document.getElementById('record-stop').onclick=speaking.stop;
      document.getElementById('record-replay').onclick=function(){audio.stop();speaking.replay();};
      var oralScore=document.getElementById('oral-ai-score'),transcript=document.getElementById('oral-transcript');
      if(transcript)transcript.oninput=function(){change(function(n){n.session.oralTranscript=transcript.value;});};
      if(oralScore)oralScore.onclick=async function(){
        var t=current(),e=byId[t.entryId],ex=E.exercise(e,X),d=t.skill==='listenDialogue'?E.listenDialogue(e,X):E.dialogue(e,X),turn=d.turns[db.session.dialogueTurn||0],value=(transcript&&transcript.value||speaking.state().transcript||'').trim();
        if(!value){notice('请先填写或核对录音的识别文字。');return;}
        if(!A.hasEndpoint()){notice('尚未配置 AI 评分接口，请到“记录与设置”填入后端地址。',true);return;}
        oralScore.disabled=true;oralScore.textContent='评分中…';
        var target=t.skill==='aloud'?(ex.sentence?ex.sentence.replace('____',ex.answers[0]):e.word):(turn.model||e.word);
        try{
          var result=await A.score({kind:t.skill==='listenDialogue'?'listenDialogue':t.skill==='dialogue'?'dialogue':'pronunciation',targetText:target,meaning:e.meaning,partner:turn.partner,answer:value});
          if(!oralScore.isConnected)return;if(change(function(n){n.session.oralTranscript=value;n.session.aiResult=result;n.session.aiResultKind='oral';})){render();}
        }catch(err){notice(err.message||'AI评分失败，请稍后重试。',true);oralScore.disabled=false;oralScore.textContent='AI评分';}
      };
      document.getElementById('oral-done').onclick=function(){
        if(!speaking.state().heard)return;
        var t=current(),s=db.session;
        if(t.skill==='dialogue'&&!(s.dialogueTurn||0)){if(change(function(n){n.session.dialogueTurn=1;n.session.aiResult=null;n.session.oralTranscript='';})){stopMedia();render();}}
        else answer('self',t.skill==='dialogue'?'已完成两轮录音与回听；自评':'已朗读并回听；自评');
      };
    }
    app.querySelectorAll('[data-demo]').forEach(function(b){b.onclick=function(){
      if(speaking.state().recording||speaking.state().pending){notice('请先停止录音再听示范。');return;}
       var e=byId[current().entryId],ex=E.exercise(e,X),turn=(current().skill==='listenDialogue'?E.listenDialogue(e,X):E.dialogue(e,X)).turns[db.session.dialogueTurn||0];
      audio.playText(b.dataset.demo==='partner'?turn.partner:b.dataset.demo==='model'?turn.model:ex.sentence.replace('____',ex.answers[0]));
    };});
    var input=document.getElementById('composition');if(input)input.oninput=function(){change(function(n){n.session.draft=input.value;n.session.composeReview=false;n.session.aiResult=null;});var done=document.getElementById('compose-done');if(done){render();document.getElementById('composition').focus();}};
    var check=document.getElementById('compose-check');if(check)check.onclick=function(){
      var value=input.value.trim();if((value.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g)||[]).length<3){notice('请写完整的英文句子，再进行自查。');return;}
      if(change(function(n){n.session.draft=value;n.session.composeReview=true;}))render();
    };
    var done=document.getElementById('compose-done');if(done)done.onclick=function(){if(db.session.composeReview)answer('self',db.session.draft);};
    var aiButton=document.getElementById('compose-ai');if(aiButton)aiButton.onclick=async function(){
      var value=input&&input.value.trim()||'',t=current(),e=byId[t.entryId];
      if((value.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g)||[]).length<3){notice('请先写完整的英文句子。');return;}
      if(!A.hasEndpoint()){notice('尚未配置 AI 评分接口，请到“记录与设置”填入后端地址。',true);return;}
      input.readOnly=true;aiButton.disabled=true;aiButton.textContent='评分中…';
      try{var result=await A.score({kind:'sentence',targetText:e.word,meaning:e.meaning,answer:value});if(!aiButton.isConnected||input.value.trim()!==value)return;if(change(function(n){n.session.draft=value;n.session.aiResult=result;n.session.aiResultKind='sentence';n.session.composeReview=true;}))render();}
      catch(err){notice(err.message||'AI评分失败，请稍后重试。',true);input.readOnly=false;aiButton.disabled=false;aiButton.textContent='AI评分并给修改建议';}
    };
  }
  function studyView() {
    var s=db.session;
    if(!s)return '<div class="empty">先选择教材与单元。<button data-action="select">选择范围</button></div>';
    if(s.index>=s.roundEnd)return roundView(s);
    prepareOptions();s=db.session;
    var t=current(),e=byId[t.entryId],ex=E.exercise(e,X),answer=s.answers.find(function(a){return a.index===s.index;});
    var mixed=s.prefs.mode==='mixed'&&s.kind!=='review';
    var h='<div class="study-shell"><div class="study-top"><div><span class="pill">'+(mixed?'混考 · ':'')+E.SKILLS[t.skill]+'</span><b> '+esc(unitLabel(e.bookId,e.unit))+'</b><span class="study-position">本组 '+(s.index-s.roundStart+1)+' / '+(s.roundEnd-s.roundStart)+' 题</span></div><button data-action="pause">保存并暂停</button></div><div class="progress"><span style="width:'+Math.round((s.index-s.roundStart)/(s.roundEnd-s.roundStart)*100)+'%"></span></div><section class="panel question'+(s.revealed?' answered':'')+'">';
    if(s.revealed){
      var good=answer&&answer.result==='correct',self=answer&&answer.result==='self';
      h+='<div class="feedback'+(good||self?'':' wrong')+'" role="status"><h2>'+(good?'答对了。':self?'已记录练习完成（自评）。':'已加入待巩固。')+'</h2><div class="answer-word" lang="en">'+esc(t.skill==='use'&&ex.answers?ex.answers[0]:e.word)+'</div><p>'+esc(e.meaning)+'</p>';
      if(answer&&answer.answer)h+='<p class="small muted">你的回答：'+esc(answer.answer)+'</p>';
      // Do not reveal the later application question during earlier listening/spelling tests.
      if(t.skill==='use'&&ex.sentence)h+='<div class="example"><p lang="en">'+esc(ex.sentence.replace('____',ex.answers[0]))+'</p><p class="small muted">'+esc(ex.chinese)+' · '+esc(ex.source||'自编练习例句')+'</p></div>';
      h+='</div><div class="question-actions"><button data-speak="'+e.id+'">听正确读音</button>'+(good?'<button data-action="uncertain">还不确定</button>':'')+'<button class="primary" data-action="next">下一题 →</button></div>';
    }else{
      var prompts={read:'看一看，选择正确的意思',listen:'听一听，选择正确的意思',write:'根据中文，拼出单词或词组',dictate:'听一听，写出你听到的词',aloud:'朗读单词与例句',dialogue:'与搭档进行两轮口语对话',listenDialogue:'听句子，再完成口语回答',compose:'用目标词写一句话',use:'把单词用到句子里'};
      h+='<div class="question-content"><h2>'+prompts[t.skill]+'</h2>';
      if(['listen','dictate'].includes(t.skill))h+='<button class="speaker soft" data-speak="'+e.id+'">▶ 播放题目</button>';
      if(t.skill==='read')h+='<div class="prompt" lang="en">'+esc(e.word)+'</div>';
      if(t.skill==='write')h+='<div class="prompt">'+esc(e.meaning)+'</div>';
      if(t.skill==='use'&&ex.sentence)h+='<div class="prompt cloze" lang="en">'+esc(ex.sentence)+'</div><p class="context-translation">'+esc(ex.chinese)+'</p>';
      if(['aloud','dialogue','listenDialogue'].includes(t.skill))h+=oralView(e,t,s);
      if(t.skill==='compose')h+=composeView(e,E.exercise({word:e.word},{}),s);
      if(t.skill==='use'&&ex.type==='compose')h+=composeView(e,ex,s);
      if(['listen','read'].includes(t.skill))h+='<div class="options">'+(s.optionIds||[]).map(function(id){return '<button data-answer-id="'+id+'">'+esc(byId[id].meaning)+'</button>';}).join('')+'</div>';
      if(['write','dictate'].includes(t.skill)||(t.skill==='use'&&ex.sentence))h+='<form id="answer-form"><input class="answer-field" id="answer" type="text" aria-label="输入英文答案" placeholder="输入英文答案" value="'+esc(s.draft||'')+'" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="200"><button class="primary" type="submit">提交答案</button></form>';
      if(s.hint)h+='<div class="hint-box">提示：'+esc(['listen','read'].includes(t.skill)?e.word+' · '+e.meaning:t.skill==='use'?'目标词：'+e.word:'开头是 '+e.word.slice(0,2)+'，共 '+e.word.length+' 个字符（含空格）')+'<span class="small"> · 已加入待巩固</span></div>';
      h+='</div><div class="help-actions"><button data-action="forgot">想不起来</button><button data-action="hint" '+(s.hint?'disabled':'')+'>给我提示</button><button class="link" data-action="skip">暂时跳过</button></div>';
    }
    h+='</section><div class="study-caption"><span>'+esc(scopeText(s.prefs))+'</span><span>'+ (mixed?'听、读、写、说、用和听句对话间隔穿插':'专项练习')+' · 本机自动保存</span></div></div>';
    return h;
  }
  function roundView(s) {
    var answers=s.answers.filter(function(a){return a.index>=s.roundStart && a.index<s.roundEnd;}),correct=answers.filter(function(a){return a.result==='correct';}).length;
    var missed=answers.filter(function(a){return E.FAIL.indexOf(a.result)>=0;});
    return '<div class="study-shell">'+hero('这一轮，完成了。','停一停，再回忆一下刚才遇到的词。')+'<section class="panel"><div class="stats"><div class="stat"><b>'+answers.length+'</b><span>本轮作答（不含跳过）</span></div><div class="stat"><b>'+correct+'</b><span>独立答对</span></div><div class="stat"><b>'+missed.length+'</b><span>待巩固项目</span></div></div><p class="muted">'+(s.index>=s.tasks.length?'本次题目已练完。练完不等于长期掌握，周日和下周末再复测。':'已完成 '+s.index+' / '+s.tasks.length+' 题；可以继续下一组，也可以周末再来。')+'</p><div class="toolbar">'+(s.returnSession?'<button class="primary" data-action="return-round">返回原练习进度</button>':'')+(s.index<s.tasks.length?'<button class="primary" data-action="continue">继续下一组</button>':'')+(missed.length?'<button data-action="retry-round">再试本轮薄弱项</button>':'')+'<button data-action="mistakes">查看待巩固词</button><button data-action="select">返回选择单元</button></div></section></div>';
  }
  function answer(result,input) {
    var s=db.session,t=current();if(!s||!t||s.revealed)return;
    if(s.hint && (result==='correct'||result==='self'))result='hinted';
    var ai=s.aiResult&&typeof s.aiResult.score==='number'?s.aiResult:null;
    var event={id:E.uid(),entryId:t.entryId,skill:t.skill,result:result,answer:String(input||'').slice(0,2000),at:Date.now(),source:result==='self'?'self':'rule'};
    if(ai){event.aiScore=ai.score;event.aiPassed=!!ai.passed;event.aiFeedback=String(ai.feedback||'').slice(0,1000);event.aiKind=s.aiResultKind||ai.kind||'';}
    if(change(function(next){
      if(next.session.hintEventId)next.events=next.events.filter(function(ev){return ev.id!==next.session.hintEventId;});
      next.events.push(event);next.session.hintEventId=null;
      next.session.answers.push({index:next.session.index,eventId:event.id,result:result,answer:event.answer,aiScore:event.aiScore});next.session.revealed=true;
      next.session.aiResult=null;next.session.aiResultKind='';next.session.oralTranscript='';
    })){stopMedia();render();}
  }
  function advance() {
    if(change(function(next){var s=next.session;s.index++;s.revealed=false;s.hint=false;s.hintEventId=null;s.optionIds=null;s.draft='';s.dialogueTurn=0;s.composeReview=false;s.aiResult=null;s.aiResultKind='';s.oralTranscript='';})){stopMedia();render();window.scrollTo(0,0);}
  }
  function speak(e) { if(speaking.state().recording||speaking.state().pending){notice('请先停止录音再听示范。');return;}audio.play(e.word); }
  function openDetails(entry) {
    var e=entry.parentId?byId[entry.parentId]:entry,d=e.details;
    if(!d)return;
    var existing=document.getElementById('word-details');if(existing)existing.remove();
    var children=D.entries.filter(function(item){return item.parentId===e.id;});
    var h='<dialog id="word-details" aria-labelledby="details-title"><div class="picker-header"><h2 id="details-title">'+esc(e.word)+' · 原文学习卡</h2><button data-close-details>关闭 ✕</button></div><div class="detail-content"><p>'+esc(e.phonetic+' '+e.meaning)+'</p>';
    if(d.collocation)h+='<section><h3>搭配</h3><p>'+esc(d.collocation)+'</p></section>';
    if(d.expansion)h+='<section><h3>拓展</h3><p>'+esc(d.expansion)+'</p></section>';
    h+='<section><h3>例句</h3><p lang="en">'+esc(d.example)+'</p><p class="muted">'+esc(d.chinese)+'</p></section><section class="detail-audio"><button data-detail-speak="'+e.id+'">听主词</button>';
    children.forEach(function(item){h+='<button data-detail-speak="'+item.id+'">听 '+esc(item.word)+'</button>';});
    h+='</section><p class="small muted">688 词 PDF · 第 '+e.sourceNumber+' 词 · Day '+e.unit+' · p.'+e.page+'。搭配与拓展已列入词表；勾选“加入拓展词”即可训练。</p>';
    children.filter(function(item){return item.note;}).forEach(function(item){h+='<p class="small muted">'+esc(item.note)+'</p>';});
    h+='</div></dialog>';document.body.insertAdjacentHTML('beforeend',h);
    var dialog=document.getElementById('word-details');
    function close(){stopMedia();dialog.close();dialog.remove();}
    dialog.querySelector('[data-close-details]').onclick=close;
    dialog.addEventListener('cancel',function(ev){ev.preventDefault();close();});
    dialog.querySelectorAll('[data-detail-speak]').forEach(function(b){b.onclick=function(){speak(byId[b.dataset.detailSpeak]);};});
    dialog.showModal();
  }
  function openAudioSettings() {
    stopMedia();
    var old=document.getElementById('audio-dialog');if(old)old.remove();
    var prefs=window.VocabAudio.preferences(db.prefs.audio),source=prefs.source,voices=window.VocabAudio.englishVoices(),selectedVoice=window.VocabAudio.selectVoice(voices,prefs.voice);
    var h='<dialog id="audio-dialog" aria-labelledby="audio-title"><div class="picker-header"><h2 id="audio-title">声音设置</h2><button data-close-audio>关闭 ✕</button></div><div class="audio-settings"><label class="field-label">播放来源<select id="audio-source"><option value="system" '+(source==='system'?'selected':'')+'>设备英语发音（已恢复）</option><option value="shared" '+(source==='shared'?'selected':'')+'>备用合成录音 · Zira</option></select></label><label class="field-label">语速<select id="audio-rate"><option value="0.82" '+(prefs.rate===.82?'selected':'')+'>原版语速（0.82 倍）</option><option value="1" '+(prefs.rate===1?'selected':'')+'>正常语速（1 倍）</option><option value="0.85" '+(prefs.rate===.85?'selected':'')+'>慢速 · 保持音调</option></select></label>';
    if(source==='system')h+='<label class="field-label">英语音色<select id="audio-voice"><option value="" '+(!prefs.voice?'selected':'')+'>原版自动（优先英音）</option><option value="enhanced" '+(prefs.voice==='enhanced'?'selected':'')+'>优先自然 / 增强音色</option>'+voices.map(function(v){return '<option value="'+esc(v.voiceURI)+'" '+(prefs.voice===v.voiceURI?'selected':'')+'>'+esc(v.name+' · '+v.lang)+'</option>';}).join('')+'</select></label>';
    h+='<p class="small muted">默认已恢复更新前的设备发音。手机若仍含混，可选择“优先自然 / 增强音色”和正常语速，再试听比较。备用录音为上次的 Zira 合成音，不再默认使用。</p><div class="toolbar"><button class="primary" id="audio-test">▶ 试听 important</button><button id="audio-stop">停止播放</button></div><p id="audio-status" class="small" role="status">'+esc(source==='system'?'当前音色：'+(selectedVoice?selectedVoice.name:'等待浏览器提供英语音色'):'当前来源：Zira 备用合成录音')+'</p></div></dialog>';
    document.body.insertAdjacentHTML('beforeend',h);var dialog=document.getElementById('audio-dialog');
    function close(){stopMedia();dialog.close();dialog.remove();document.getElementById('open-audio').focus();}
    dialog.querySelector('[data-close-audio]').onclick=close;
    dialog.addEventListener('cancel',function(ev){ev.preventDefault();close();});
    ['source','rate','voice'].forEach(function(key){var el=document.getElementById('audio-'+key);if(el)el.onchange=function(){stopMedia();if(change(function(n){n.prefs.audio=window.VocabAudio.preferences(n.prefs.audio);n.prefs.audio[key]=key==='rate'?Number(el.value):el.value;}))openAudioSettings();};});
    document.getElementById('audio-test').onclick=function(){audio.play('important');};
    document.getElementById('audio-stop').onclick=function(){stopMedia();document.getElementById('audio-status').textContent='已停止';};
    dialog.showModal();
  }
  function download(content,name) { var url=URL.createObjectURL(new Blob([content],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000); }
  async function importFile(file) {
    if(!file)return;if(file.size>20*1024*1024){notice('备份文件超过 20 MB，暂不能导入。',true);return;}
    try {
      var incoming=E.validateBackup(JSON.parse(await file.text()),D),ids=new Set(db.events.map(function(e){return e.id;})),fresh=incoming.filter(function(e){return !ids.has(e.id);});
      if(change(function(next){next.events=next.events.concat(fresh);})){render();notice('已合并 '+fresh.length+' 条新记录，重复记录已跳过。');}
    } catch(err) {notice('未导入：'+err.message,true);}
  }
  function bind() {
    app.querySelectorAll('[data-action]').forEach(function(b){b.onclick=function(){action(b.dataset.action,b.dataset.scopeBook);};});
    ['random','extras','core','mode','batch'].forEach(function(id){var el=document.getElementById(id);if(el)el.onchange=function(){if(change(function(n){n.prefs[id]=el.type==='checkbox'?el.checked:id==='batch'?E.normalizeBatch(el.value):el.value;}))render();};});
    var se=document.getElementById('search');if(se)se.oninput=function(){var position=se.selectionStart;search=se.value;listPage=0;render();var newInput=document.getElementById('search');newInput.focus();try{newInput.setSelectionRange(position,position);}catch(err){}};
    var filter=document.getElementById('word-filter');if(filter)filter.onchange=function(){currentFilter=filter.value;listPage=0;render();};
    app.querySelectorAll('[data-details]').forEach(function(b){b.onclick=function(){openDetails(byId[b.dataset.details]);};});
    app.querySelectorAll('[data-speak]').forEach(function(b){b.onclick=function(){speak(byId[b.dataset.speak]);};});
    app.querySelectorAll('[data-add]').forEach(function(b){b.onclick=function(){var event={id:E.uid(),entryId:b.dataset.add,skill:'listen',result:'manual',answer:'',at:Date.now(),source:'rule'};if(change(function(n){n.events.push(event);})){render();notice('已加入听辨复习。其他薄弱项会在训练中分别记录。');}};});
    app.querySelectorAll('[data-answer-id]').forEach(function(b){b.onclick=function(){answer(b.dataset.answerId===current().entryId?'correct':'wrong',byId[b.dataset.answerId].meaning);};});
    var form=document.getElementById('answer-form');if(form)form.onsubmit=function(ev){ev.preventDefault();var value=document.getElementById('answer').value;if(!value.trim()){notice('先输入答案，或点击“想不起来”。');return;}var t=current(),e=byId[t.entryId];answer(E.check(e,value,t.skill==='use'?E.exercise(e,X).answers:null)?'correct':'wrong',value);};
    var input=document.getElementById('answer');if(input)input.oninput=function(){change(function(n){n.session.draft=input.value;});};
    app.querySelectorAll('[data-page]').forEach(function(b){b.onclick=function(){listPage+=b.dataset.page==='next'?1:-1;render();};});
    app.querySelectorAll('[data-report]').forEach(function(b){b.onclick=function(){reportTab=b.dataset.report;render();};});
    app.querySelectorAll('[data-history]').forEach(function(b){b.onclick=function(){historyPage+=b.dataset.history==='next'?1:-1;render();};});
    bindPractice();
    var file=document.getElementById('import-file');if(file)file.onchange=function(){importFile(file.files[0]);};
    var endpoint=document.getElementById('vocab-ai-endpoint');if(endpoint){var saveEndpoint=document.getElementById('save-vocab-ai-endpoint');saveEndpoint.onclick=function(){try{A.setEndpoint(endpoint.value);}catch(e){notice(e.message,true);return;}notice(A.getEndpoint()?'AI评分地址已保存。':'已清除 AI评分地址。');render();};}
  }
  function action(a,scopeBook) {
    if(['select','words','mistakes','report'].indexOf(a)>=0){go(a);return;}
    if(a==='start'||a==='review'){start(a==='review'?'review':'normal');return;}
    if(a==='resume'){go('study');return;}
    if(a==='open-picker'){openPicker();return;}
    if(a==='pause'){if(storageFailed){notice('刚才的记录未能保存，请重试后再退出。',true);return;}go('select');notice('进度和草稿已保存，明天可接着学。');return;}
    if(a==='reset'){
      if(!confirm('重置单词学习？这会清空本机的单词进度、错词与训练设置，回到 Unit 1 和默认混考。建议先导出备份。'))return;
      try{var initial={revision:db.revision+1,prefs:E.defaults(D),events:[],session:null,updatedAt:Date.now()};localStorage.setItem(KEY,JSON.stringify(initial));A.setEndpoint('');db=initial;loadFailed=false;storageFailed=false;go('select');notice('单词学习已重置：Unit 1 · 默认混考。');}catch(err){notice('重置未成功，记录仍保留。',true);}return;
    }
    if(a==='all-units'||a==='clear-units'){if(change(function(n){if(scopeBook==='junior-688')delete n.prefs.pdfRange;D.books.forEach(function(b){if(n.prefs.books.includes(b.id)&&(!scopeBook||scopeBook===b.id))n.prefs.units[b.id]=a==='all-units'?b.units.map(function(u){return u.id;}):[];});})){render();if(pickerOpen)openPicker();}return;}
    if(a==='uncertain-compose'){answer('uncertain',db.session.draft);return;}
    if(a==='forgot'){answer('forgot','');return;}
    if(a==='hint') {
      var task=current();
      if(change(function(n){var event={id:E.uid(),entryId:task.entryId,skill:task.skill,result:'hinted',answer:'已查看提示',at:Date.now(),source:'rule'};n.events.push(event);n.session.hint=true;n.session.hintEventId=event.id;})){stopMedia();render();}return;
    }
    if(a==='skip'){advance();notice('已跳过，没有计为错误。');return;}
    if(a==='next'){advance();return;}
    if(a==='uncertain'){
      if(change(function(n){var ans=n.session.answers.find(function(x){return x.index===n.session.index;});var ev=n.events.find(function(x){return x.id===ans.eventId;});n.events.push({id:E.uid(),entryId:ev.entryId,skill:ev.skill,result:'uncertain',answer:'答对后仍不确定',at:Math.max(Date.now(),ev.at+1),source:'self'});ans.result='uncertain';}))render();return;
    }
    if(a==='continue'){if(change(function(n){var s=n.session;s.roundStart=s.index;s.roundEnd=E.roundEnd(s,s.index);})){stopMedia();render();window.scrollTo(0,0);}return;}
    if(a==='retry-round'){
      var s=db.session,tasks=s.answers.filter(function(x){return x.index>=s.roundStart&&x.index<s.roundEnd&&E.FAIL.includes(x.result);}).map(function(x){return s.tasks[x.index];});
      if(change(function(n){n.session={id:E.uid(),createdAt:Date.now(),kind:'review',prefs:clone(s.prefs),tasks:clone(tasks),index:0,roundStart:0,roundEnd:tasks.length,answers:[],hint:false,revealed:false,optionIds:null,returnSession:clone(s.returnSession||s)};})){stopMedia();render();window.scrollTo(0,0);}return;
    }
    if(a==='return-round'){if(change(function(n){n.session=n.session.returnSession;})){stopMedia();render();}return;}
    if(a==='export'){download(JSON.stringify({format:'weekend-vocab-v1',exportedAt:new Date().toISOString(),events:db.events},null,2),'单词学习记录-'+E.day(Date.now())+'.json');return;}
    if(a==='raw-export'){download(localStorage.getItem(KEY)||'','单词原记录-待检查.json');return;}
    if(a==='import'){document.getElementById('import-file').click();}
  }
  document.querySelectorAll('button[data-view]').forEach(function(b){b.onclick=function(){go(b.dataset.view);};});
  document.getElementById('open-audio').onclick=openAudioSettings;
  if(window.speechSynthesis)window.speechSynthesis.addEventListener('voiceschanged',function(){
    var select=document.getElementById('audio-voice');if(!select)return;
    var choice=select.value,prefs=window.VocabAudio.preferences(db.prefs.audio),voices=window.VocabAudio.englishVoices();
    select.innerHTML='<option value="">原版自动（优先英音）</option><option value="enhanced">优先自然 / 增强音色</option>'+voices.map(function(v){return '<option value="'+esc(v.voiceURI)+'">'+esc(v.name+' · '+v.lang)+'</option>';}).join('');
    select.value=Array.from(select.options).some(function(o){return o.value===choice;})?choice:(prefs.voice||'');
  });
  window.addEventListener('pagehide',stopMedia);
  document.addEventListener('visibilitychange',function(){if(document.hidden){stopMedia();if(view==='study')render();}});
  window.addEventListener('storage',function(ev){if(ev.key===KEY){stopMedia();try{var update=JSON.parse(ev.newValue);if(update){E.validateBackup({format:'weekend-vocab-v1',events:update.events},D);db=E.upgrade(D,update);go('select');notice('已载入另一个页面保存的最新记录。');}else{notice('记录已被其他页面清除，请刷新。',true);}}catch(err){notice('另一个页面的记录无法读取，请刷新检查。',true);}}});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(function(){});
  function fitViewport(){
    var vv=window.visualViewport;document.documentElement.style.setProperty('--app-height',(vv?vv.height:window.innerHeight)+'px');
    document.body.classList.toggle('keyboard-open',!!(vv&&window.innerHeight-vv.height>150));
  }
  window.addEventListener('resize',fitViewport);if(window.visualViewport)window.visualViewport.addEventListener('resize',fitViewport);
  fitViewport();render();
})();
