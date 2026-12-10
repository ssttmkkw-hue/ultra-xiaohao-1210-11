/* 真人试玩模式（第三轮，评审 C）。只在开启试玩模式时生效：
 *   - 开启：合集页 prototypes/index.html 里点「开启试玩模式」，或任一页面 URL 加 ?playtest=1
 *   - 每局结束（原型调用 Playtest.gameEnd）弹出 5 题问卷：好玩、想再来、最无聊、最困惑、一句话评价（可跳过）
 *   - 自动记录：每局时长（秒）、点击次数（步数）、第几局、输赢/得分
 *   - 数据只存在本机浏览器 localStorage，不联网、不上传；不收集姓名/设备型号/IP 等任何个人信息
 *   - 合集页生成一段 JSON，由试玩者自己复制发回
 */
(function (root) {
  'use strict';
  var KEY = 'ux11.playtest', DATA = 'ux11.playtest.data';
  var VERSION = 'ux11-playtest-v1';
  function on() {
    try {
      if (/[?&]playtest=1/.test(location.search)) localStorage.setItem(KEY, '1');
      if (/[?&]playtest=0/.test(location.search)) localStorage.removeItem(KEY);
      return localStorage.getItem(KEY) === '1';
    } catch (e) { return false; }
  }
  function load() {
    try { var d = JSON.parse(localStorage.getItem(DATA) || 'null'); if (d && d.kit === VERSION) return d; } catch (e) {}
    return { kit: VERSION, id: 'anon-' + Math.random().toString(36).slice(2, 8), started: new Date().toISOString().slice(0, 10), device: null, games: [] };
  }
  function save(d) { try { localStorage.setItem(DATA, JSON.stringify(d)); } catch (e) {} }
  function device() { return Math.min(screen.width || 9999, window.innerWidth || 9999) < 700 ? 'mobile' : 'desktop'; }

  var active = on(), proto = null, t0 = Date.now(), clicks = 0, firstClickSec = null, gameNo = 0;
  function protoId() { var m = /\/(\d\d)-[^/]+\/(index\.html)?$/.exec(location.pathname) || /\/(\d\d)-[^/]+\//.exec(location.pathname); return m ? m[1] : null; }

  function css() {
    var s = document.createElement('style');
    s.textContent = '.pt-badge{position:fixed;left:8px;bottom:8px;z-index:60;background:#2d3a2a;color:#cfe;border-radius:8px;padding:4px 8px;font-size:12px;opacity:.9}' +
      '.pt-modal{position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:70;padding:12px}' +
      '.pt-modal .panel{max-width:480px;width:100%;max-height:92vh;overflow:auto}' +
      '.pt-q{margin:10px 0}.pt-q .lbl{font-weight:600;margin-bottom:4px}.pt-scale{display:flex;gap:6px}.pt-scale button{flex:1;min-height:40px}' +
      '.pt-scale button.on{background:var(--acc);color:#111}.pt-q input{width:100%}.pt-ends{display:flex;justify-content:space-between;font-size:12px;color:var(--dim)}';
    document.head.appendChild(s);
  }
  function scale(name, lo, hi) {
    var h = '<div class="pt-scale" data-n="' + name + '">';
    for (var i = 1; i <= 5; i++) h += '<button type="button" data-v="' + i + '">' + i + '</button>';
    return h + '</div><div class="pt-ends"><span>1 ' + lo + '</span><span>5 ' + hi + '</span></div>';
  }
  function ask(rec) {
    var m = document.createElement('div');
    m.className = 'pt-modal';
    m.innerHTML = '<div class="panel"><h2>试玩问卷 · 第 ' + rec.game + ' 局</h2><p class="small dim">30 秒就好。不要写任何个人信息。</p>' +
      '<div class="pt-q"><div class="lbl">1. 好玩吗？</div>' + scale('fun', '很无聊', '很好玩') + '</div>' +
      '<div class="pt-q"><div class="lbl">2. 还想再来一局吗？</div>' + scale('again', '完全不想', '非常想') + '</div>' +
      '<div class="pt-q"><div class="lbl">3. 最无聊/拖沓的地方？</div><input type="text" maxlength="80" data-t="boring" placeholder="没有可不填"></div>' +
      '<div class="pt-q"><div class="lbl">4. 最困惑/看不懂的地方？</div><input type="text" maxlength="80" data-t="confusing" placeholder="没有可不填"></div>' +
      '<div class="pt-q"><div class="lbl">5. 一句话评价</div><input type="text" maxlength="80" data-t="oneLine"></div>' +
      '<div class="row" style="justify-content:flex-end;gap:8px"><button class="ghost" data-a="skip">跳过</button><button class="primary" data-a="ok">提交</button></div></div>';
    document.body.appendChild(m);
    var q = { fun: null, again: null };
    m.querySelectorAll('.pt-scale').forEach(function (g) {
      g.querySelectorAll('button').forEach(function (b) { b.onclick = function () { q[g.dataset.n] = +b.dataset.v; g.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
    });
    function close(skip) {
      if (!skip) m.querySelectorAll('[data-t]').forEach(function (i) { q[i.dataset.t] = i.value.trim().slice(0, 80); });
      rec.q = skip ? null : q; rec.skipped = !!skip;
      var d = load(); d.device = d.device || device(); d.games.push(rec); save(d);
      m.remove(); badge();
    }
    m.querySelector('[data-a=ok]').onclick = function () { close(false); };
    m.querySelector('[data-a=skip]').onclick = function () { close(true); };
  }
  var badgeEl = null;
  function badge() {
    if (!badgeEl) { badgeEl = document.createElement('div'); badgeEl.className = 'pt-badge'; document.body.appendChild(badgeEl); }
    var n = load().games.filter(function (g) { return g.proto === proto; }).length;
    badgeEl.textContent = '🧪 试玩模式 · 本原型已记录 ' + n + ' 局 · ' + '回合集页可导出';
  }

  /** 原型在一局结束时调用：Playtest.gameEnd({ win: bool, score: number, extra: {...} }) */
  function gameEnd(info) {
    if (!active) return;
    info = info || {};
    gameNo++;
    var prev = load().games.filter(function (g) { return g.proto === proto; }).length;
    var rec = { proto: proto, game: prev + 1, gameInPage: gameNo, sec: Math.round((Date.now() - t0) / 1000), steps: clicks, firstClickSec: firstClickSec,
      win: info.win == null ? null : !!info.win, score: typeof info.score === 'number' ? info.score : null, tutorial: !!info.tutorial, at: new Date().toISOString().slice(0, 10) };
    t0 = Date.now(); clicks = 0; firstClickSec = null;
    setTimeout(function () { ask(rec); }, 600);
  }

  /** 合集页：导出 JSON（含汇总），不含任何个人信息 */
  function exportJSON() {
    var d = load(), by = {};
    d.games.forEach(function (g) {
      var b = by[g.proto] = by[g.proto] || { games: 0, sec: 0, answered: 0, fun: 0, again: 0 };
      b.games++; b.sec += g.sec || 0;
      if (g.q && g.q.fun) { b.answered++; b.fun += g.q.fun; b.again += g.q.again || 0; }
    });
    Object.keys(by).forEach(function (k) { var b = by[k]; b.meanFun = b.answered ? +(b.fun / b.answered).toFixed(2) : null; b.meanAgain = b.answered ? +(b.again / b.answered).toFixed(2) : null; delete b.fun; delete b.again; });
    return JSON.stringify({ kit: d.kit, id: d.id, started: d.started, device: d.device || device(), summary: by, games: d.games });
  }
  function reset() { try { localStorage.removeItem(DATA); } catch (e) {} }
  function setOn(v) { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) {} active = !!v; }

  root.Playtest = { get active() { return active; }, gameEnd: gameEnd, exportJSON: exportJSON, reset: reset, setOn: setOn, load: load, VERSION: VERSION };

  proto = protoId();
  if (active && proto && typeof document !== 'undefined') {
    var boot = function () {
      css(); badge();
      document.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('.pt-modal,.pt-badge')) return;
        if (e.target.closest && e.target.closest('button,input[type=range],.tile,.card')) { clicks++; if (firstClickSec == null) firstClickSec = Math.round((Date.now() - t0) / 1000); }
      }, true);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
