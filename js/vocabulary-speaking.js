/* Local recording only: no speech recognition, uploads or fabricated scores. */
(function(root){
  'use strict';
  function create(options){
    var generation=0,stream=null,recorder=null,chunks=[],url=null,timer=null,started=0;
    var playback=new Audio(),state={recording:false,ready:false,heard:false,pending:false};
    function update(){options.update(Object.assign({},state));}
    function releaseStream(){if(stream)stream.getTracks().forEach(function(t){t.stop();});stream=null;}
    function clear(){generation++;clearTimeout(timer);if(recorder&&recorder.state!=='inactive')recorder.stop();recorder=null;releaseStream();playback.pause();playback.removeAttribute('src');playback.load();if(url)URL.revokeObjectURL(url);url=null;state={recording:false,ready:false,heard:false,pending:false};update();}
    async function record(){
      clear();var token=generation;
      if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!root.MediaRecorder){options.error('此浏览器不支持录音。请用 HTTPS 网页在 Safari、Edge 或 Chrome 打开；也可以先跳过此题。');return;}
      state.pending=true;update();
      try{
        var acquired=await navigator.mediaDevices.getUserMedia({audio:true});
        if(token!==generation){acquired.getTracks().forEach(function(t){t.stop();});return;}
        stream=acquired;
        var type=['audio/mp4','audio/webm;codecs=opus','audio/webm'].find(function(t){return MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t);});
        recorder=new MediaRecorder(stream,type?{mimeType:type}:undefined);chunks=[];
        recorder.ondataavailable=function(ev){if(token===generation&&ev.data.size)chunks.push(ev.data);};
        recorder.onerror=function(){if(token===generation){clear();options.error('录音失败，请重新录制。');}};
        recorder.onstop=function(){
          if(token!==generation)return;clearTimeout(timer);releaseStream();state.recording=false;state.pending=false;
          var blob=new Blob(chunks,{type:recorder.mimeType||type||'audio/webm'});
          if(!blob.size||Date.now()-started<600){update();options.error('录音太短，请完整读出单词或句子后再停止。');return;}
          url=URL.createObjectURL(blob);playback.src=url;state.ready=true;state.heard=false;update();
        };
        recorder.start();started=Date.now();state.pending=false;state.recording=true;update();
        timer=setTimeout(stop,60000);
      }catch(err){if(token===generation){clear();options.error(err.name==='NotAllowedError'?'未获得麦克风权限。请在浏览器设置中允许录音后重试；本题不会计错。':'无法打开麦克风，请检查设备占用后重试。');}}
    }
    function stop(){if(recorder&&recorder.state==='recording'){state.pending=true;update();recorder.stop();}}
    function replay(){if(!state.ready)return;playback.currentTime=0;var p=playback.play();if(p&&p.catch)p.catch(function(){options.error('回放未能开始，请再次点击“回放录音”。');});}
    playback.onended=function(){if(state.ready){state.heard=true;update();}};
    playback.onerror=function(){if(state.ready)options.error('此录音无法回放，请重新录制。');};
    return {record:record,stop:stop,replay:replay,clear:clear,state:function(){return Object.assign({},state);}};
  }
  root.VocabSpeaking={create:create};
})(window);
