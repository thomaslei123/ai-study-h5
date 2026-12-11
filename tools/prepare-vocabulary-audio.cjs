// Builds a reproducible queue for export-vocabulary-audio.ps1 (no remote TTS calls).
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),ctx={window:{}};vm.createContext(ctx);
for(const file of ['vocabulary-data','vocabulary-extra-data','vocabulary-exercises','vocabulary-688-data'])
  vm.runInContext(fs.readFileSync(path.join(root,'js',file+'.js'),'utf8'),ctx);
function speechText(word){return word.replace(/\bsb\b\.?/gi,'somebody').replace(/\bsth\b\.?/gi,'something').replace(/\b(one'?s)\b/gi,"one's").replace(/[…()]/g,' ').replace(/\s*\/\s*/g,', ').replace(/\s+/g,' ').trim();}
const queue=new Map(),manifest={};
for(const entry of ctx.window.VOCAB_DATA.entries){
  const text=speechText(entry.word),id=crypto.createHash('sha256').update('zira-normal-v1:'+text).digest('hex').slice(0,20);
  manifest[entry.word]=id;
  queue.set(id,{id,text});
}
const queuePath=process.argv[2];if(!queuePath)throw new Error('Provide an output queue JSON path.');
fs.writeFileSync(queuePath,JSON.stringify([...queue.values()],null,2));
fs.writeFileSync(path.join(root,'js/vocabulary-audio-data.js'),'/* Generated audio lookup. Microsoft Zira en-US, normal rate, mono MP3. */\nwindow.VOCAB_AUDIO_FILES='+JSON.stringify(manifest)+';\n');
console.log(JSON.stringify({entries:ctx.window.VOCAB_DATA.entries.length,audioFiles:queue.size,queuePath}));
