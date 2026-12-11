/* Shared files keep pronunciation consistent across desktop, phone and iPad. */
(function(root){
  'use strict';
  function text(word){return word.replace(/\bsb\b\.?/gi,'somebody').replace(/\bsth\b\.?/gi,'something').replace(/[…()]/g,' ').replace(/\s*\/\s*/g,', ').replace(/\s+/g,' ').trim();}
  function englishVoices(){
    if(!root.speechSynthesis)return [];
    function score(v){return (/premium|enhanced|natural|neural/i.test(v.name)?100:0)+(/google|samantha|daniel|ava|serena/i.test(v.name)?30:0)+(/^en[-_]US/i.test(v.lang)?20:/^en[-_]GB/i.test(v.lang)?15:0);}
    return root.speechSynthesis.getVoices().filter(function(v){return /^en[-_]/i.test(v.lang);}).sort(function(a,b){return score(b)-score(a)||a.name.localeCompare(b.name);});
  }
  function create(options){
    var player=new Audio(),generation=0,timer=null,utterance=null;
    player.preload='none';player.setAttribute('playsinline','');
    function status(message){if(options.status)options.status(message);}
    function error(message){clearTimeout(timer);status(message);options.error(message);}
    function stop(){generation++;clearTimeout(timer);player.pause();player.removeAttribute('src');player.load();player.onplaying=null;player.onerror=null;player.onended=null;if(root.speechSynthesis)root.speechSynthesis.cancel();utterance=null;}
    function play(word){
      stop();var token=generation,prefs=options.preferences()||{},rate=prefs.rate===.85?.85:1;
      function current(){return token===generation;}
      if(prefs.source==='system'){
        if(!root.speechSynthesis||!root.SpeechSynthesisUtterance){error('此浏览器没有设备语音，请在声音设置中选择“统一英语音频”。');return;}
        var voices=englishVoices(),voice=voices.find(function(v){return v.voiceURI===prefs.voice;})||voices[0];
        if(!voice){error('设备英语音色尚未就绪，请稍后重试，或切换为“统一英语音频”。');return;}
        utterance=new SpeechSynthesisUtterance(text(word));utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=rate;utterance.pitch=1;utterance.volume=1;
        utterance.onstart=function(){if(current()){clearTimeout(timer);status('正在播放设备音色：'+voice.name);}};
        utterance.onend=function(){if(current()){clearTimeout(timer);status('播放完成');utterance=null;}};
        utterance.onerror=function(ev){if(current()&&ev.error!=='canceled'&&ev.error!=='interrupted')error('设备语音播放失败，请切换为统一英语音频后重试。');};
        timer=setTimeout(function(){if(current())error('设备语音未开始播放，请检查音量或切换为统一英语音频。');},8000);
        root.speechSynthesis.resume();root.speechSynthesis.speak(utterance);return;
      }
      var file=options.files[word];
      if(!file){error('此词暂无统一音频，可在声音设置中选择设备英语音色。');return;}
      status('正在加载音频…');
      player.src='assets/word-audio/'+file+'.mp3';player.volume=1;player.playbackRate=rate;
      player.preservesPitch=true;player.webkitPreservesPitch=true;
      player.onplaying=function(){if(current()){clearTimeout(timer);status('正在播放统一英语音频 · '+(rate===1?'正常语速':'慢速'));}};
      player.onended=function(){if(current()){clearTimeout(timer);status('播放完成');}};
      player.onerror=function(){if(current())error('音频加载失败。请联网后重试，或在声音设置中切换设备英语音色。');};
      // Call play directly inside the user's click, essential for mobile Safari.
      var promise=player.play();
      if(promise&&promise.catch)promise.catch(function(ev){if(!current()||ev.name==='AbortError')return;error(ev.name==='NotAllowedError'?'浏览器阻止了播放，请再次点击播放按钮；仍失败时请用 Safari 或系统浏览器打开。':'音频未能播放。请检查网络后重试，或切换设备英语音色。');});
      timer=setTimeout(function(){if(current()){stop();error('音频加载较慢，请检查网络后重新点击播放。');}},12000);
    }
    return {play:play,stop:stop};
  }
  root.VocabAudio={create:create,englishVoices:englishVoices};
})(window);
