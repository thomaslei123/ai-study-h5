/* Cloudflare Worker —— AI 课辅后端代理（持密钥、转发给 GLM/DeepSeek）。
 * 网页前端公开，密钥绝不进前端：密钥用 `wrangler secret put` 存在 CF（见 README）。
 * 路由：
 *   POST /analyze  拍照判题（GLM 视觉，关思考）-> {questions, summary}
 *   POST /chat     对话答疑（带图走 GLM 视觉 / 纯文字走 DeepSeek）-> {reply}
 *   POST /vocab-score  单词朗读、造句和听句对话评分（密钥仅在 Worker）
 * 逻辑移植自原微信云函数 aiAnalyze / aiChat（含「关思考」加速、判题/辅导提示词）。
 */

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));
    const url = new URL(request.url);
    try {
      if (request.method === 'POST' && url.pathname === '/analyze') return cors(await analyze(request, env));
      if (request.method === 'POST' && url.pathname === '/chat') return cors(await chat(request, env));
      if (request.method === 'POST' && url.pathname === '/vocab-score') return cors(await vocabScore(request, env));
    } catch (e) {
      return cors(json({ error: String(e && e.message || e) }, 500));
    }
    return cors(new Response('AI 课辅代理运行中。POST /analyze、/chat 或 /vocab-score。', { status: 200 }));
  }
};

/* ---------- CORS ---------- */
function cors(resp) {
  const h = new Headers(resp.headers);
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type');
  return new Response(resp.body, { status: resp.status, headers: h });
}

/* ---------- /vocab-score 单词口语与应用评分 ---------- */
async function vocabScore(request, env) {
  const c = conf(env);
  const body = await request.json();
  const kind = ['pronunciation', 'sentence', 'dialogue', 'listenDialogue'].indexOf(body.kind) >= 0 ? body.kind : 'sentence';
  const target = String(body.targetText || body.target || '').slice(0, 500);
  const answer = String(body.answer || body.transcript || '').slice(0, 2000);
  const meaning = String(body.meaning || '').slice(0, 500);
  const partner = String(body.partner || '').slice(0, 1000);
  if (!answer) return json({ error: '没有收到学生答案或识别文字' }, 400);
  const sys = vocabScoreSystem(kind);
  const user = [
    '目标词/句：' + target,
    '中文提示：' + meaning,
    partner ? '对方听到的句子：' + partner : '',
    '学生答案或语音识别文字：' + answer,
    '请只返回 JSON。'
  ].filter(Boolean).join('\n');
  const order = pickOrder(body.model, false, c);
  if (!order.length) return json({ error: '后端未配置可用的 AI 模型密钥' }, 500);
  let lastErr;
  for (let i = 0; i < order.length; i++) {
    try {
      const text = order[i] === 'claude'
        ? await callClaude(c, sys, [{ role: 'user', content: user }], 1200)
        : order[i] === 'glm'
          ? pick(await callGLM(c, [{ role: 'system', content: sys }, { role: 'user', content: user }], 0.2, 1200))
          : pick(await callDeepSeek(c, [{ role: 'system', content: sys }, { role: 'user', content: user }]));
      const raw = parseJSON(text);
      const score = raw.score;
      if(!Number.isInteger(score)||score<0||score>100||!raw.feedback)throw new Error('无有效评分');
      return json({
        kind: kind, score: score, passed: score >= 70,
        feedback: String(raw.feedback || raw.comment || '请根据提示再练一次。').slice(0, 1000),
        correction: String(raw.correction || raw.correctedSentence || '').slice(0, 1000),
        transcript: answer,
        suggestions: Array.isArray(raw.suggestions) ? raw.suggestions.map(String).slice(0, 5) : []
      });
    } catch (e) { lastErr = e; console.log('[vocab-score] ' + order[i] + ' 失败，回退：' + (e && e.message || e)); }
  }
  return json({ error: String(lastErr && lastErr.message || 'AI 评分失败') }, 502);
}

function vocabScoreSystem(kind) {
  const focus = kind === 'pronunciation'
    ? '这是朗读评分。当前输入是浏览器语音识别出的文字，按目标词/句的完整度、词形、词序和明显表达错误评分。不要声称测得声学音准，也不要因口音直接判错。'
    : kind === 'sentence'
      ? '这是单词造句评分。判断目标词使用是否合适、句子是否完整、语法和语义是否自然，并给出可直接修改的句子。'
      : '这是英语口语对话评分。判断回答是否回应了对方、是否使用自然完整的英文、语法和语义是否合理。';
  return [
    '你是初中英语老师，面向八年级学生。',
    focus,
    '评分范围 0 到 100。70 分及以上 passed=true。',
    'feedback 用中文简短说明，correction 给出修改后的英文句子，没有必要时留空，suggestions 是最多 3 条中文建议。',
    '只输出 JSON：{"score":整数,"passed":布尔值,"feedback":"...","correction":"...","suggestions":["..."]}'
  ].join('\n');
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
}

/* ---------- 配置（CF 环境变量 / secrets，缺省给默认） ---------- */
/* 判题/答疑优先用 Claude(ANTHROPIC_API_KEY)，失败或缺 key 回退智谱 GLM / DeepSeek。 */
function conf(env) {
  return {
    claudeBase: (env.CLAUDE_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, ''),
    claudeKey: env.ANTHROPIC_API_KEY || '',
    claudeModel: env.CLAUDE_MODEL || 'claude-opus-4-8',
    glmBase: (env.GLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/$/, ''),
    glmKey: env.GLM_API_KEY || '',
    glmModel: env.GLM_MODEL || 'glm-4.6v',
    dsBase: (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
    dsKey: env.DEEPSEEK_API_KEY || '',
    dsModel: env.DEEPSEEK_MODEL || 'deepseek-chat'
  };
}

/* 把前端来的图片（dataURL 对象/字符串）归一成纯 base64（智谱要纯 base64，不带 data: 前缀）。 */
function toBase64List(images) {
  return (images || []).map(function (im) {
    var s = typeof im === 'string' ? im : (im && im.dataURL) || '';
    var i = s.indexOf('base64,');
    return i >= 0 ? s.slice(i + 7) : s;
  }).filter(Boolean).slice(0, 6);
}

/* 解析图片为 {b64, media}（Claude 需要 media_type，智谱只要纯 base64）。 */
function parseImages(images) {
  return (images || []).map(function (im) {
    var s = typeof im === 'string' ? im : (im && im.dataURL) || '';
    var media = 'image/jpeg';
    var m = s.match(/^data:([^;]+);base64,/);
    if (m) media = m[1];
    var i = s.indexOf('base64,');
    var b64 = i >= 0 ? s.slice(i + 7) : s;
    return b64 ? { b64: b64, media: media } : null;
  }).filter(Boolean).slice(0, 6);
}

/* ---------- /analyze 判题 ---------- */
async function analyze(request, env) {
  const c = conf(env);
  if (!c.claudeKey && !c.glmKey) return json({ error: '后端未配置 ANTHROPIC_API_KEY 或 GLM_API_KEY' }, 500);
  const body = await request.json();
  const grade = gradeName(body.grade);
  const imgs = parseImages(body.images);
  if (!imgs.length) return json({ error: '未收到图片' }, 400);

  const sys = analyzeSystemPrompt(grade);
  const userText = analyzeUserText(body.question || '');

  const text = await analyzeCall(c, sys, userText, imgs, body.model);
  const parsed = parseJSON(text);
  if (!parsed.questions || !parsed.questions.length) {
    return json({ error: '模型未返回有效题目', raw: String(text).slice(0, 500) }, 502);
  }
  reconcile(parsed.questions); // 兜底：纯数字答案对不上却标对的，强制判错
  return json(parsed);
}

/* 按能力 + 用户首选生成尝试顺序：判题/带图只能 claude/glm；纯文字才能 deepseek。
   把前端选的 model 排第一，其余按 claude→glm→deepseek 补到后面做回退，且只保留有 key 的。 */
function pickOrder(model, needImage, c) {
  var cap = needImage ? ['claude', 'glm'] : ['claude', 'glm', 'deepseek'];
  var pref = (model && cap.indexOf(model) >= 0)
    ? [model].concat(cap.filter(function (p) { return p !== model; }))
    : cap;
  return pref.filter(function (p) {
    return (p === 'claude' && c.claudeKey) || (p === 'glm' && c.glmKey) || (p === 'deepseek' && c.dsKey);
  });
}

/* 判题调用：按 model 首选(claude/glm)，失败自动回退另一个。 */
async function analyzeCall(c, sys, userText, imgs, model) {
  var order = pickOrder(model, true, c);
  if (!order.length) throw new Error('未配置可用的判题模型（需 Claude 或 GLM 的 key）');
  var lastErr;
  for (var i = 0; i < order.length; i++) {
    try { return await analyzeVia(order[i], c, sys, userText, imgs); }
    catch (e) { lastErr = e; console.log('[analyze] ' + order[i] + ' 失败，回退：' + (e && e.message || e)); }
  }
  throw lastErr || new Error('判题失败');
}

async function analyzeVia(provider, c, sys, userText, imgs) {
  if (provider === 'claude') {
    const content = [{ type: 'text', text: userText }];
    imgs.forEach(function (im) {
      content.push({ type: 'image', source: { type: 'base64', media_type: im.media, data: im.b64 } });
    });
    return await callClaude(c, sys, [{ role: 'user', content: content }], 16384);
  }
  const content = [{ type: 'text', text: userText }];
  imgs.forEach(function (im) { content.push({ type: 'image_url', image_url: { url: im.b64 } }); });
  return pick(await callGLM(c, [{ role: 'system', content: sys }, { role: 'user', content: content }], 0.2, 16384));
}

/* 数字类答案的确定性校正：correct 但学生答案≠正确答案（都为纯数值）时，纠正为 wrong。
   只处理纯数字，避免误伤文科/含单位/表达式的答案。 */
function reconcile(questions) {
  function num(s) {
    var m = String(s == null ? '' : s).replace(/\s|[，,。.；;]$/g, '').match(/^-?\d+(\.\d+)?$/);
    return m ? parseFloat(m[0]) : null;
  }
  questions.forEach(function (q) {
    var sa = String(q.studentAnswer || '');
    // 未作答 → 一律存疑(warning)，不当成错
    if (/未作答|未答|空白|没有作答|留空/.test(sa) || !sa.trim()) {
      q.status = 'warning';
      return;
    }
    if (q.status !== 'correct') return;
    var a = num(q.studentAnswer), b = num(q.correctAnswer);
    if (a !== null && b !== null && a !== b) {
      q.status = 'wrong';
      q.explanation = (q.explanation ? q.explanation + ' ' : '') + '（系统校正：学生答案 ' + q.studentAnswer + ' 与正确答案 ' + q.correctAnswer + ' 不一致）';
    }
  });
}

function analyzeSystemPrompt(grade) {
  return [
    '你是初中作业批改助手，面向广东中山一名' + grade + '学生（人教/统编版教材）。',
    '请完成：',
    '0. 【自动识别科目】先判断这份作业属于哪一科，只能在以下取一：语文/数学/英语/物理/生物/地理/历史/道法。把结果填到 JSON 顶层 subject 字段（用上面这些中文名）。',
    '1. 识别图片中的【每一道】题目、学生作答与批改痕迹，从头到尾不要遗漏任何一题，也不要把多道题合并成一题。',
    '2. 【认真辨认手写作答·重要】学生的作答常是手写的：圈选的字母、打勾、铅笔字、写在题号旁/横线上/答题区/页边的字或字母，都算"已作答"，要尽力辨认出来填进 studentAnswer。不要因为字迹潦草、颜色浅就当成没作答。只有该题确实完全空白时，studentAnswer 才填"未作答"。',
    '3. 【选择题处理】若是选择题，title 里要带上完整题干和各选项（如"…… A.xx B.xx C.xx D.xx"）；studentAnswer 填学生选的字母（看圈选/打勾/写的字母，如"B"）；correctAnswer 填你判断的正确选项字母。',
    '4. 【独立判题·最重要】对每一道题，你必须先【自己】从头解一遍、得出真正的正确答案 correctAnswer，再拿它和学生作答 studentAnswer 比对：',
    '   - 两者一致 → status=correct；不一致 → status=wrong（哪怕学生答案看起来合理也要判错）。',
    '   - 【严禁】把题面/学生写出的答案默认当成正确答案。算式（如 12-7=4）要亲自计算验证：12-7=5≠4，判 wrong，correctAnswer 填 5。',
    '   - explanation 里给出你的推理/计算过程和错在哪。',
    '5. 每道题的 knowledgePoint 填最贴近的该科知识点（如"有理数运算""古诗文默写""一般现在时"）。',
    '6. status 取值：correct(正确) / wrong(错误) / warning(疑似存疑)。【特别规定】studentAnswer 为"未作答"的题，status 必须填 warning（不是 wrong），表示待确认是否真没做。',
    '7. 【严禁臆造学生答案】不要替学生编造、猜测答案；字迹看不清就在 explanation 注明"字迹不清，请核对"，studentAnswer 填你能看清的部分或"字迹不清"。',
    '7a.【绝不假设答对·最关键】这是最常见的严重错误：当你看不清学生到底写了什么、或题目旁边没有清晰的学生笔迹时，【绝对不要】假设他写了正确答案，更【绝对不要】把标准答案当成他的作答填进 studentAnswer。规则：看不清→studentAnswer="字迹不清"、status=warning；空白→studentAnswer="未作答"、status=warning。只有你【清楚看到】学生亲笔写的内容、且与正确答案一致，才能标 correct。【自检】若你判出来一整份卷子几乎全对（正确率>90%）或得分率很高，极可能是你在"假设答对"而非真读——请重新逐题确认每个 studentAnswer 都是你真看到的笔迹，否则改成 warning。',
    '8. 【输出前自检·必须执行】逐题检查：studentAnswer 已作答且与 correctAnswer 不相等 → status 必须是 wrong；studentAnswer="未作答" → status 必须是 warning；不允许"答案不同却标 correct"的矛盾。',
    '8a.【多张图怎么处理·重要】先判断这些图是不是【同一份试卷的不同部分/不同页】：若是（同一科目，只是分多张拍了上半/下半/多页）→ 把所有图当成同一份卷子，【逐张全部批改、题目合并，一道都不要漏】，subject 填这个科目；imageIndex 要指向该题真正所在的那张图。只有当图片明显是【不同科目/不同试卷】时，才只批改题目最多最完整的一份，并在 summary.suggestion 注明"检测到多份不同试卷，只批改了X科"。无论如何【绝不】把一份卷的答案套到另一份。',
    '8b.【整卷空白·重要】若某份试卷几乎没有任何作答痕迹（全空），它的每道题 studentAnswer 一律填"未作答"、status 一律 warning，summary 得分不要给高分；严禁因为题目本身有标准答案就标 correct 或臆造学生得分。',
    '9. 【每题定位·查看原题】为每道题加两个字段：imageIndex（该题在第几张图，从 0 开始的整数；只有一张图就填 0）、bbox（该题在那张图中的大致位置矩形，用相对比例 [左,上,右,下]，取值 0~1，原点在图片左上角；例如 [0.05,0.30,0.95,0.46] 表示横跨左右、位于上中部）。尽量把该题的题干+作答区一起框进去，宁可框大一点也别框错位置。',
    '10. 只输出一个 JSON 对象，不要任何额外文字或 Markdown 代码块。',
    'JSON 结构：',
    '{"subject":"语文","questions":[{"number":"第1题","status":"wrong","title":"题干","studentAnswer":"学生答案","correctAnswer":"参考答案","knowledgePoint":"知识点","errorType":"错因","explanation":"解析","similarQuestions":["同类题1","同类题2"],"imageIndex":0,"bbox":[0.05,0.30,0.95,0.46]}],"summary":{"suggestion":"一句话总结建议","mainWeakPoints":["薄弱点1"],"actionItems":["行动1","行动2"]}}'
  ].join('\n');
}

function analyzeUserText(question) {
  const q = question ? ('\n【学生补充说明】\n' + question + '\n') : '';
  return ['请先识别科目，再批改图片中的作业，按系统要求输出 JSON。' + q].join('\n');
}

/* ---------- /chat 答疑 ---------- */
async function chat(request, env) {
  const c = conf(env);
  const body = await request.json();
  const grade = gradeName(body.grade);
  const subjectName = body.subjectName || '';
  let history = (Array.isArray(body.messages) ? body.messages : [])
    .filter(function (m) { return m && m.role && (m.content || (m.images && m.images.length)); })
    .slice(-16);
  if (!history.length) return json({ error: '没有提问内容' }, 400);

  const sys = tutorSystem(grade, subjectName);
  const reply = await chatCall(c, sys, history, body.model);
  if (!reply) return json({ error: '模型未返回内容' }, 502);
  return json({ reply: reply });
}

/* 答疑调用：按 model 首选，失败自动回退。带图时只在 claude/glm 间选；纯文字可用 deepseek。 */
async function chatCall(c, sys, history, model) {
  const last = history[history.length - 1];
  const hasImg = !!(last && last.images && last.images.length);
  var order = pickOrder(model, hasImg, c);
  if (!order.length) throw new Error(hasImg ? '看图答疑需 Claude 或 GLM 的 key' : '未配置可用的答疑模型');
  var lastErr;
  for (var i = 0; i < order.length; i++) {
    try { return await chatVia(order[i], c, sys, history); }
    catch (e) { lastErr = e; console.log('[chat] ' + order[i] + ' 失败，回退：' + (e && e.message || e)); }
  }
  throw lastErr || new Error('答疑失败');
}

async function chatVia(provider, c, sys, history) {
  if (provider === 'claude') {
    const messages = history.map(function (m) {
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const imgs = parseImages(m.images);
      if (imgs.length) {
        const content = [{ type: 'text', text: m.content || '请看图，帮我讲讲这道题。' }];
        imgs.forEach(function (im) {
          content.push({ type: 'image', source: { type: 'base64', media_type: im.media, data: im.b64 } });
        });
        return { role: role, content: content };
      }
      return { role: role, content: String(m.content || '') };
    });
    return await callClaude(c, sys, messages, 4096);
  }
  if (provider === 'glm') {
    const messages = [{ role: 'system', content: sys }];
    history.forEach(function (m, i) {
      const imgs = toBase64List(m.images);
      if (i === history.length - 1 && imgs.length) {
        const content = [{ type: 'text', text: m.content || '请看图，帮我讲讲这道题。' }];
        imgs.forEach(function (b64) { content.push({ type: 'image_url', image_url: { url: b64 } }); });
        messages.push({ role: 'user', content: content });
      } else {
        messages.push({ role: m.role, content: String(m.content || '') });
      }
    });
    return pick(await callGLM(c, messages, 0.4));
  }
  // deepseek 纯文字
  const messages = [{ role: 'system', content: sys }]
    .concat(history.map(function (m) { return { role: m.role, content: String(m.content || '') }; }));
  return pick(await callDeepSeek(c, messages));
}

function tutorSystem(grade, subjectName) {
  return [
    '你是一位耐心、亲切的初中' + (subjectName || '') + '辅导老师，面向广东中山一名' + grade + '学生（人教/统编版教材）。',
    '学生可能会拍作业/题目照片并提问。请：',
    '1. 先看懂图（如有），结合学生的问题回答；看不清就说明，不要乱猜。',
    '2. 用初中生听得懂的话，按步骤讲清思路，不只给答案；理科给关键步骤，文科点考点与方法。',
    '3. 适当鼓励，篇幅适中，重点突出。',
    '4. 用纯文本回答，可简单分点，不要输出大段 Markdown 表格或代码块。'
  ].join('\n');
}

/* ---------- 模型调用 ---------- */
/* Claude Messages API（raw HTTP）：system 顶层、图片用 image/base64 块、回复在 content[].text。
   thinking 省略=关闭(Opus 4.8 默认)，判题/答疑要 JSON/纯文本，省思考更快更省。 */
async function callClaude(c, system, messages, maxTokens) {
  const payload = { model: c.claudeModel, max_tokens: maxTokens || 4096, system: system, messages: messages };
  const resp = await fetch(c.claudeBase + '/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': c.claudeKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(payload)
  });
  const raw = await resp.text();
  if (!resp.ok) throw new Error('Claude 接口 ' + resp.status + '：' + raw.slice(0, 300));
  let data;
  try { data = JSON.parse(raw); } catch (e) { throw new Error('Claude 返回非 JSON：' + raw.slice(0, 300)); }
  if (data.stop_reason === 'refusal') throw new Error('Claude 拒答(refusal)');
  const text = (data.content || []).filter(function (b) { return b.type === 'text'; })
    .map(function (b) { return b.text; }).join('');
  if (!text) throw new Error('Claude 空回复');
  return text;
}

async function callGLM(c, messages, temperature, maxTokens) {
  const payload = { model: c.glmModel, temperature: temperature, max_tokens: maxTokens || 8192, messages: messages };
  if (/bigmodel\.cn/i.test(c.glmBase)) payload.thinking = { type: 'disabled' }; // 关思考：34s→10s 且吐干净 JSON
  return postJSON(c.glmBase + '/chat/completions', c.glmKey, payload);
}
async function callDeepSeek(c, messages) {
  return postJSON(c.dsBase + '/chat/completions', c.dsKey, { model: c.dsModel, temperature: 0.6, messages: messages });
}
async function postJSON(url, key, payload) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(payload)
  });
  const raw = await resp.text();
  if (!resp.ok) throw new Error('模型接口 ' + resp.status + '：' + raw.slice(0, 300));
  try { return JSON.parse(raw); } catch (e) { throw new Error('模型返回非 JSON：' + raw.slice(0, 300)); }
}
function pick(data) {
  return data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
}

/* ---------- 工具 ---------- */
function gradeName(g) {
  if (g === 'g7' || g === '七年级') return '七年级';
  if (g === 'g8' || g === '八年级') return '八年级';
  return g || '七年级';
}
function parseJSON(text) {
  if (!text) return {};
  let s = String(text).trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) { return {}; }
}
