/* Service Worker — 网络优先（在线永远拿最新代码，离线才用缓存）。
   开发期最重要：避免旧 JS 被缓存导致"改了不生效"。AI 判题/对话是 POST，不经此。 */
var CACHE = 'ai-kefu-v13-ai-score';
var AUDIO_CACHE = 'ai-kefu-audio-v1';
var ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest', './icon.svg',
  './js/data.js', './js/knowledge.js', './js/digest.js', './js/storage.js', './js/api.js', './js/app.js',
  './vocabulary.html', './vocabulary.css', './js/vocabulary-data.js',
  './js/vocabulary-extra-data.js?v=20261211-grades', './js/vocabulary-exercises.js', './js/vocabulary-688-data.js?v=20261211-audio', './js/vocabulary-audio-data.js?v=20261211-audio', './js/vocabulary-audio.js?v=practice3',
  './js/vocabulary-engine.js?v=practice3', './js/vocabulary-app.js?v=practice3',
  './js/vocabulary-practice-content.js?v=practice3', './js/vocabulary-speaking.js?v=practice3', './js/vocabulary-ai.js?v=ai1',
  './vocabulary.webmanifest', './assets/vocabulary-180.png', './assets/vocabulary-192.png', './assets/vocabulary-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('ai-kefu-') === 0 && k !== CACHE && k !== AUDIO_CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;                 // 判题/对话(POST)直接走网络
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;       // 后端 API(跨域)不拦
  if (url.pathname.indexOf('/assets/word-audio/') >= 0) {
    e.respondWith(audioResponse(req));return;
  }
  // 网络优先：拿到最新就更新缓存；断网才回退缓存
  e.respondWith(
    fetch(req).then(function (resp) {
      if (resp && resp.status === 200) {
        var copy = resp.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return resp;
    }).catch(function () { return caches.match(req); })
  );
});

// Audio files are immutable and cached on demand, separate from application updates.
// Safari requests byte ranges; cache the full MP3 and serve a correct 206 response.
async function audioResponse(req) {
  try {
    var cache=await caches.open(AUDIO_CACHE),full=await cache.match(req.url);
    if(!full){
      full=await fetch(new Request(req.url,{credentials:'same-origin'}));
      if(!full.ok)return full;
      try { await cache.put(req.url,full.clone()); } catch(err) { /* Playback still works if storage is full. */ }
    }
    var range=req.headers.get('Range');if(!range)return full;
    var buffer=await full.arrayBuffer(),size=buffer.byteLength,match=/^bytes=(\d*)-(\d*)$/.exec(range);
    var start=match&&match[1]?Number(match[1]):match&&match[2]?Math.max(0,size-Number(match[2])):0;
    var end=match&&match[1]&&match[2]?Math.min(Number(match[2]),size-1):size-1;
    if(!match||(!match[1]&&!match[2])||start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    return new Response(buffer.slice(start,end+1),{status:206,headers:{'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size}});
  } catch(err) { return new Response('Audio unavailable offline',{status:503}); }
}
