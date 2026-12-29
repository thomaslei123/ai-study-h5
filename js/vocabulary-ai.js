/* Optional AI scoring client. API keys stay in the server-side worker. */
(function (root) {
  'use strict';
  var KEY = 'aikefu.vocabulary.aiEndpoint';
  function storage() { try { return root.localStorage; } catch (e) { return null; } }
  function getEndpoint() {
    var configured = root.VOCAB_AI_ENDPOINT;
    if (configured) return String(configured).trim();
    var s = storage();
    return s ? String(s.getItem(KEY) || '').trim() : '';
  }
  function setEndpoint(value) {
    var v = String(value || '').trim().replace(/\/$/, '');
    var s = storage();
    if (s) { if (v) s.setItem(KEY, v); else s.removeItem(KEY); }
    return v;
  }
  function url() {
    var base = getEndpoint();
    if (!base) throw new Error('尚未配置 AI 评分接口。请在“记录与设置”中填入后端地址。');
    return /\/vocab-score$/i.test(base) ? base : base + '/vocab-score';
  }
  function normalize(raw) {
    raw = raw || {};
    var score = Number(raw.score);
    if (!Number.isFinite(score)) score = 0;
    score = Math.max(0, Math.min(100, Math.round(score)));
    return {
      kind: raw.kind || '', score: score, passed: raw.passed === true || score >= 70,
      feedback: String(raw.feedback || raw.comment || '请根据提示再练一次。'),
      correction: String(raw.correction || raw.correctedSentence || ''),
      transcript: String(raw.transcript || ''),
      suggestions: Array.isArray(raw.suggestions) ? raw.suggestions.map(String).slice(0, 5) : [],
      evaluatedAt: Date.now()
    };
  }
  function request(payload) {
    return fetch(url(), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data && data.error ? data.error : 'AI 评分接口 HTTP ' + r.status);
        return normalize(data);
      });
    });
  }
  function asDataURL(blob) {
    if (!blob) return Promise.resolve('');
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('录音读取失败，请重新录制。')); };
      reader.readAsDataURL(blob);
    });
  }
  function score(payload, blob) {
    return asDataURL(blob).then(function (audio) {
      var body = Object.assign({}, payload);
      if (audio) body.audio = audio;
      return request(body);
    });
  }
  root.VocabAI = { getEndpoint: getEndpoint, setEndpoint: setEndpoint, hasEndpoint: function () { return !!getEndpoint(); }, score: score, normalize: normalize };
})(window);
