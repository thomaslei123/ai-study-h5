/* Recording stays local until the learner explicitly asks for AI scoring. */
(function(root){
  'use strict';
  
  // Decode locally so an empty microphone cannot count as a completed replay.
  function prepare(buffer){
    var samples=buffer.getChannelData(0),peak=0;
    for(var i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));
    if(peak<0.001)return null;
    var gain=Math.min(12,0.8/peak),size=samples.length*2;
    var bytes=new DataView(new ArrayBuffer(44+size));
    function tag(pos,text){for(var j=0;j<text.length;j++)bytes.setUint8(pos+j,text.charCodeAt(j));}
    tag(0,'RIFF');bytes.setUint32(4,size+36,true);tag(8,'WAVEfmt ');
    bytes.setUint32(16,16,true);bytes.setUint16(20,1,true);bytes.setUint16(22,1,true);
    bytes.setUint32(24,buffer.sampleRate,true);bytes.setUint32(28,buffer.sampleRate*2,true);
    bytes.setUint16(32,2,true);bytes.setUint16(34,16,true);tag(36,'data');bytes.setUint32(40,size,true);
    for(i=0;i<samples.length;i++)bytes.setInt16(44+2*i,Math.round(samples[i]*gain*32767),true);
    return new Blob([bytes],{type:'audio/wav'});
  }
  function create(options){
    var generation=0,stream=null,recorder=null,recognition=null,chunks=[],url=null,timer=null,started=0;
    var playback=new Audio(),recordingBlob=null,state={recording:false,ready:false,heard:false,pending:false,transcript:''};
    function update(){options.update(Object.assign({},state));}
    function releaseStream(){if(stream)stream.getTracks().forEach(function(t){t.stop();});stream=null;}
    function stopRecognition(){if(recognition){try{recognition.onresult=null;recognition.onerror=null;recognition.onend=null;recognition.abort();}catch(e){}recognition=null;}}
    function clear(){generation++;clearTimeout(timer);stopRecognition();if(recorder&&recorder.state!=='inactive')recorder.stop();recorder=null;releaseStream();playback.pause();playback.removeAttribute('src');playback.load();if(url)URL.revokeObjectURL(url);url=null;recordingBlob=null;state={recording:false,ready:false,heard:false,pending:false,transcript:''};update();}
    function startRecognition(token){
      var C=root.SpeechRecognition||root.webkitSpeechRecognition;if(!C)return;
      try{
        recognition=new C();recognition.lang='en-US';recognition.continuous=true;recognition.interimResults=false;recognition.maxAlternatives=1;
        recognition.onresult=function(ev){if(token!==generation)return;var parts=[];for(var i=0;i<ev.results.length;i++)if(ev.results[i].isFinal&&ev.results[i][0])parts.push(ev.results[i][0].transcript);if(parts.length){state.transcript=parts.join(' ').trim();update();}};
        recognition.onerror=function(){};recognition.onend=function(){if(token===generation&&state.recording){try{recognition.start();}catch(e){}}};recognition.start();
      }catch(e){recognition=null;}
    }
    async function record(device,recognize){
      clear();var token=generation;
      if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!root.MediaRecorder){options.error('此浏览器不支持录音。请用 HTTPS 网页在 Safari、Edge 或 Chrome 打开；也可以先跳过此题。');return;}
      state.pending=true;update();
      try{
        var acquired=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,autoGainControl:true,deviceId:device?{exact:device}:undefined}});
        if(token!==generation){acquired.getTracks().forEach(function(t){t.stop();});return;}
        stream=acquired;
        state.device=stream.getAudioTracks()[0].label;
        if(navigator.mediaDevices.enumerateDevices)navigator.mediaDevices.enumerateDevices().then(function(devices){
          if(token!==generation)return;
          var picker=document.getElementById('mic-select');if(!picker)return;
          picker.options.length=1;
          devices.filter(function(d){return d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default';}).forEach(function(d){picker.add(new Option(d.label||'麦克风 '+picker.options.length,d.deviceId));});
          picker.value=device||'';
        }).catch(function(){});
        var type=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(function(t){return MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t);});
        recorder=new MediaRecorder(stream,type?{mimeType:type}:undefined);chunks=[];
        recorder.ondataavailable=function(ev){if(token===generation&&ev.data.size)chunks.push(ev.data);};
        recorder.onerror=function(){if(token===generation){clear();options.error('录音失败，请重新录制。');}};
        recorder.onstop=async function(){
          if(token!==generation)return;clearTimeout(timer);stopRecognition();releaseStream();state.recording=false;state.pending=false;
          var blob=new Blob(chunks,{type:recorder.mimeType||type||'audio/webm'});
          if(!blob.size||Date.now()-started<600){update();options.error('录音太短，请完整读出单词或句子后再停止。');return;}
          var Offline=root.OfflineAudioContext||root.webkitOfflineAudioContext;
          if(Offline&&blob.arrayBuffer){
            state.pending=true;update();
            try{
              var decoded=await new Offline(1,1,44100).decodeAudioData(await blob.arrayBuffer());
              if(token!==generation)return;
              blob=prepare(decoded);
            }catch(err){ /* Keep native playback for formats the offline decoder cannot read. */ }
            if(token!==generation)return;
            state.pending=false;
            if(!blob){state.silent=true;update();return;}
          }
          recordingBlob=blob;
          url=URL.createObjectURL(blob);playback.src=url;state.ready=true;state.heard=false;update();
        };
        recorder.start();started=Date.now();state.pending=false;state.recording=true;update();if(recognize)startRecognition(token);
        timer=setTimeout(stop,60000);
      }catch(err){if(token===generation){clear();options.error(err.name==='NotAllowedError'?'未获得麦克风权限。请在浏览器设置中允许录音后重试；本题不会计错。':'无法打开麦克风，请检查设备占用后重试。');}}
    }
    function stop(){if(recorder&&recorder.state==='recording'){state.pending=true;update();recorder.stop();}}
    function replay(){if(!state.ready)return;playback.muted=false;playback.volume=1;playback.currentTime=0;var p=playback.play();if(p&&p.catch)p.catch(function(){options.error('回放未能开始，请再次点击“回放录音”。');});}
    playback.onended=function(){if(state.ready){state.heard=true;update();}};
    playback.onerror=function(){if(state.ready)options.error('此录音无法回放，请重新录制。');};
    return {record:record,stop:stop,replay:replay,clear:clear,getBlob:function(){return recordingBlob;},state:function(){return Object.assign({},state);}};
  }
  root.VocabSpeaking={create:create};
})(window);
