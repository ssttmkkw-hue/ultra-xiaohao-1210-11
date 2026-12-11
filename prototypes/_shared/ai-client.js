/* 共享 AI 客户端：本地模拟 AI（默认）/ 云端 AI（阿里云函数，免 key）可切换。
 * 经典脚本（非 ES module），以便 file:// 双击打开时也能加载。
 * 云端调用：超时 + 失败自动回退本地，并记录延迟/失败统计，供页面展示。
 * 绝不在此放任何 API key —— 云函数本身免 key。
 */
(function (root) {
  'use strict';
  var DIRECT = 'https://aliyun-ee-quota-wbvmebudhe.cn-hangzhou.fcapp.run';
  var PROXY = 'http://localhost:8787/chat'; // tools/proxy.mjs（可选）
  var LS_KEY = 'ux11.ai.settings';

  function loadSettings() {
    try { return Object.assign({ mode: 'local', model: 'qwen-plus', route: 'direct', timeoutMs: 15000 }, JSON.parse(root.localStorage.getItem(LS_KEY) || '{}')); }
    catch (e) { return { mode: 'local', model: 'qwen-plus', route: 'direct', timeoutMs: 15000 }; }
  }
  var settings = loadSettings();
  // 第六轮：真人试玩模式下固定本地 AI（每位朋友条件一致；云端函数自 2026-12-11 起因阿里云账号欠费返回 403，朋友不会因此卡住）。
  // 判断方式与 playtest.js 相同（URL ?playtest=1 或 localStorage 'ux11.playtest'），这里只读不写，也不改用户保存的设置。
  function playtestOn() {
    try {
      if (/[?&]playtest=1/.test(root.location.search)) return true;
      if (/[?&]playtest=0/.test(root.location.search)) return false;
      return root.localStorage.getItem('ux11.playtest') === '1';
    } catch (e) { return false; }
  }
  var locked = playtestOn();
  if (locked) settings.mode = 'local';
  var stats = { calls: 0, ok: 0, fail: 0, fallbacks: 0, lastMs: null, totalMs: 0, lastError: '' };
  var listeners = [];

  function save() { try { root.localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) {} emit(); }
  function emit() { listeners.forEach(function (f) { try { f(settings, stats); } catch (e) {} }); }

  /** 调云端。返回 Promise<string>，失败抛错。 */
  function cloudChat(messages, opt) {
    opt = opt || {};
    var url = settings.route === 'proxy' ? PROXY : DIRECT;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timeout = opt.timeoutMs || settings.timeoutMs;
    var t0 = Date.now();
    stats.calls++;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeout);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: opt.model || settings.model,
        messages: messages,
        temperature: opt.temperature == null ? 0.8 : opt.temperature,
        max_tokens: opt.max_tokens || 300
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        clearTimeout(timer);
        if (!r.ok || typeof j.reply !== 'string') throw new Error('上游 ' + r.status + ' ' + (j.err || j.Message || '无 reply'));
        var ms = Date.now() - t0;
        stats.ok++; stats.lastMs = ms; stats.totalMs += ms; emit();
        return j.reply;
      });
    }).catch(function (e) {
      clearTimeout(timer);
      stats.fail++; stats.lastError = (e && e.name === 'AbortError') ? ('超时 ' + timeout + 'ms') : String(e && e.message || e);
      emit();
      throw e;
    });
  }

  /**
   * 统一入口：cloud 模式下先调云端，解析失败/超时则回退 local()。
   * opts.parse(text) -> 结果 或 抛错/返回 null（视为失败）
   * local() -> 结果（同步或 Promise）
   * 返回 Promise<{value, source:'local'|'cloud'|'fallback', ms, raw}>
   */
  function decide(opts) {
    var t0 = Date.now();
    function runLocal(source) {
      return Promise.resolve(opts.local()).then(function (v) { return { value: v, source: source, ms: Date.now() - t0, raw: null }; });
    }
    if (locked || settings.mode !== 'cloud' || !opts.messages) return runLocal('local');
    return cloudChat(opts.messages, opts).then(function (text) {
      var v = opts.parse ? opts.parse(text) : text;
      if (v == null) throw new Error('解析失败: ' + String(text).slice(0, 80));
      return { value: v, source: 'cloud', ms: Date.now() - t0, raw: text };
    }).catch(function (e) {
      stats.fallbacks++; if (!stats.lastError) stats.lastError = String(e.message || e); emit();
      if (root.console) console.warn('[AI] 云端失败，回退本地：', e && e.message);
      return runLocal('fallback');
    });
  }

  /** 宽松 JSON 解析：去 ```json 包裹，截取第一个 { 到最后一个 } */
  function parseJSON(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  /** 在 el 里挂一个 AI 开关面板 */
  function mountToggle(el) {
    if (typeof el === 'string') el = document.querySelector(el);
    if (!el) return;
    el.classList.add('ai-toggle');
    el.innerHTML =
      '<label class="ai-sw"><input type="checkbox" data-k="mode"><span>云端 AI</span></label>' +
      '<select data-k="model" title="模型"><option value="qwen-plus">qwen-plus（快）</option><option value="qwen4-max">qwen4-max（强）</option></select>' +
      '<select data-k="route" title="线路"><option value="direct">直连</option><option value="proxy">本地代理:8787</option></select>' +
      '<span class="ai-stat" data-k="stat"></span>';
    var cb = el.querySelector('[data-k=mode]'), md = el.querySelector('[data-k=model]'), rt = el.querySelector('[data-k=route]'), st = el.querySelector('[data-k=stat]');
    function render() {
      cb.checked = settings.mode === 'cloud';
      md.value = settings.model; rt.value = settings.route;
      md.disabled = rt.disabled = settings.mode !== 'cloud';
      cb.disabled = locked;
      if (locked) { st.textContent = '试玩模式：固定本地 AI · 离线可玩'; st.className = 'ai-stat'; el.title = '试玩模式下不使用云端 AI'; return; }
      if (settings.mode !== 'cloud') { st.textContent = '本地规则 AI · 离线可玩'; st.className = 'ai-stat'; return; }
      var t = '云端 ' + settings.model;
      if (stats.lastMs != null) t += ' · 上次 ' + (stats.lastMs / 1000).toFixed(1) + 's';
      // 第六轮：云端失败时明确告诉玩家"已自动改用本地 AI，可以继续玩"（403 欠费单独说明）
      if (stats.fallbacks) t = '⚠ 云端不可用' + (/403|debt|欠费/i.test(stats.lastError) ? '（服务账号欠费）' : '') + '，已自动改用本地 AI，可继续玩 · 回退 ' + stats.fallbacks + ' 次';
      st.textContent = t; st.className = 'ai-stat' + (stats.fallbacks ? ' warn' : ' ok');
      st.title = stats.lastError || '';
    }
    cb.onchange = function () { if (locked) { cb.checked = false; return; } settings.mode = cb.checked ? 'cloud' : 'local'; save(); };
    md.onchange = function () { settings.model = md.value; save(); };
    rt.onchange = function () { settings.route = rt.value; save(); };
    listeners.push(render); render();
  }

  var AI = {
    get settings() { return settings; },
    stats: stats,
    isCloud: function () { return settings.mode === 'cloud'; },
    setMode: function (m) { if (locked && m === 'cloud') return; settings.mode = m; save(); },
    get locked() { return locked; },
    chat: cloudChat,
    decide: decide,
    parseJSON: parseJSON,
    mountToggle: mountToggle,
    onChange: function (f) { listeners.push(f); },
    ENDPOINT: DIRECT
  };
  root.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
