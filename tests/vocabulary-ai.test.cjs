const test=require('node:test'),assert=require('node:assert/strict');
test('default scoring uses existing tutor route and rejects missing grades',async()=>{
const w={};let reply='';
require('node:vm').runInNewContext(['storage','vocabulary-ai'].map(n=>require('fs').readFileSync(__dirname+'/../js/'+n+'.js','utf8')).join('\n'),{window:w,setTimeout,clearTimeout,AbortController,fetch:async(url,o)=>{
assert.equal(url,'https://ai-kefu-proxy.thomaslei123.workers.dev/chat');
assert.ok(JSON.parse(o.body).messages[0].content.includes('I like apples.'));
return {ok:true,json:async()=>({reply})}
}});
const score=()=>w.VocabAI.score({kind:'sentence',answer:'I like apples.'});
for(const n of [69,70]){reply=JSON.stringify({score:n,feedback:'ok'});assert.equal((await score()).passed,n>=70)}
for(reply of ['{}','invalid','{"score":101,"feedback":"bad"}'])await assert.rejects(score);
});
