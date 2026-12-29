/* Default to the original browser speech path; generated recordings are opt-in. */
(function(root){
  'use strict';
  function text(word){return word.replace(/\bsb\b\.?/gi,'somebody').replace(/\bsth\b\.?/gi,'something').replace(/[…()]/g,' ').replace(/\s*\/\s*/g,', ').replace(/\s+/g,' ').trim();}
  function preferences(saved){
    var p=Object.assign({},saved||{});
    // Undo the Zira recording default without touching any learning data.
    // Keep a deliberately selected device voice, and all choices made after this repair.
    if(p.version!==2){
      if(p.source!=='system'){p.source='system';p.voice='';p.rate=.82;}
      p.version=2;
    }
    if(p.source!=='shared')p.source='system';
    if([.82,.85,1].indexOf(p.rate)<0)p.rate=.82;
    return p;
  }
  function englishVoices(){
    if(!root.speechSynthesis)return [];
    return root.speechSynthesis.getVoices().filter(function(v){return /^en[-_]/i.test(v.lang);});
  }
  function selectVoice(voices,choice){
    var selected=voices.find(function(v){return v.voiceURI===choice;});if(selected)return selected;
    // Original selection order from a7e649f: first en-GB, then first English voice.
    if(choice!=='enhanced')return voices.find(function(v){return /^en[-_]GB/i.test(v.lang);})||voices[0]||null;
    function score(v){return (/premium|enhanced|natural|neural/i.test(v.name)?100:0)+(/google|samantha|daniel|ava|serena/i.test(v.name)?30:0)+(/^en[-_]US/i.test(v.lang)?20:/^en[-_]GB/i.test(v.lang)?15:0);}
    return voices.slice().sort(function(a,b){return score(b)-score(a)||a.name.localeCompare(b.name);})[0]||null;
  }
  function create(options){
    var player=new Audio(),generation=0,timer=null,utterance=null;
    player.preload='none';player.setAttribute('playsinline','');
    function status(message){if(options.status)options.status(message);}
    function error(message){clearTimeout(timer);status(message);options.error(message);}
    function stop(){generation++;clearTimeout(timer);player.pause();player.removeAttribute('src');player.load();player.onplaying=null;player.onerror=null;player.onended=null;if(root.speechSynthesis)root.speechSynthesis.cancel();utterance=null;}
    function play(word,forceSystem){
      stop();var token=generation,prefs=preferences(options.preferences()),rate=prefs.rate;
      if(forceSystem)prefs.source='system';
      function current(){return token===generation;}
      if(prefs.source==='system'){
        if(!root.speechSynthesis||!root.SpeechSynthesisUtterance){error('此浏览器没有设备语音，请用 Safari、Edge 或 Chrome 打开，也可手动选择备用录音。');return;}
        var voices=englishVoices(),voice=selectVoice(voices,prefs.voice);
        if(!voice&&root.speechSynthesis.getVoices().length){error('此浏览器未提供英语音色，请在设备上添加英语语音，或手动选择备用录音。');return;}
        // Some browsers load voices lazily. Keep speak() in the original click gesture;
        // a language-only utterance lets the browser initialize its English voice.
        var name=voice?voice.name:'浏览器默认英音（音色列表尚未加载）';
        utterance=new SpeechSynthesisUtterance(text(word));utterance.voice=voice;utterance.lang=voice?voice.lang:'en-GB';utterance.rate=rate;utterance.pitch=1;utterance.volume=1;
        utterance.onstart=function(){if(current()){clearTimeout(timer);status('正在播放：'+name+' · '+rate+' 倍');}};
        utterance.onend=function(){if(current()){clearTimeout(timer);status('播放完成 · '+name);utterance=null;}};
        utterance.onerror=function(ev){if(current()&&ev.error!=='canceled'&&ev.error!=='interrupted')error('设备语音播放失败，请换一个英语音色后重试，或在系统浏览器中打开。');};
        timer=setTimeout(function(){if(current()){stop();error('设备语音未开始播放，请重新点击，或选择另一个英语音色。');}},8000);
        root.speechSynthesis.resume();root.speechSynthesis.speak(utterance);return;
      }
      var file=options.files[word];
      if(!file){error('此词暂无备用录音，请在声音设置中选择设备英语音色。');return;}
      status('正在加载音频…');
      player.src='assets/word-audio/'+file+'.mp3';player.volume=1;player.playbackRate=rate;
      player.preservesPitch=true;player.webkitPreservesPitch=true;
      player.onplaying=function(){if(current()){clearTimeout(timer);status('正在播放备用合成录音 · '+rate+' 倍');}};
      player.onended=function(){if(current()){clearTimeout(timer);status('播放完成');}};
      player.onerror=function(){if(current())error('音频加载失败。请联网后重试，或在声音设置中切换设备英语音色。');};
      // Call play directly inside the user's click, essential for mobile Safari.
      var promise=player.play();
      if(promise&&promise.catch)promise.catch(function(ev){if(!current()||ev.name==='AbortError')return;error(ev.name==='NotAllowedError'?'浏览器阻止了播放，请再次点击播放按钮；仍失败时请用 Safari 或系统浏览器打开。':'音频未能播放。请检查网络后重试，或切换设备英语音色。');});
      timer=setTimeout(function(){if(current()){stop();error('音频加载较慢，请检查网络后重新点击播放。');}},12000);
    }
    return {play:play,playText:function(text){play(text,true);},stop:stop};
  }
  root.VocabAudio={create:create,englishVoices:englishVoices,selectVoice:selectVoice,preferences:preferences};
})(window);
