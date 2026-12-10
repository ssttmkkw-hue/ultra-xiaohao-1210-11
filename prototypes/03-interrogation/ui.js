/* 03-interrogation UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var SRC = { local: '本地 AI', cloud: '云端 AI', fallback: '云端失败→本地回退' };
  var G = null, cur = 0, sel = [], busy = false, filter = 'all', acc = { c: null, s: null, l: null }, lastMsg = '';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pname(p) { return L.sName(G, p); }

  function newGame(seed) {
    G = L.newGame(seed);
    cur = G.cs.evidence[0].matches[0] || 0; sel = []; busy = false; filter = 'all'; acc = { c: null, s: null, l: null }; lastMsg = '';
    G.ui = [];
    G.ui.push({ sys: true, text: '案件已立。' + G.cs.victim.title + G.cs.victim.name + ' 今晚遇害，法医推断死亡时间在 20:00~22:00 之间（20:00 或 21:00 那一小时）。三名嫌疑人已带到。' });
    renderAll();
  }

  // ---------- 渲染 ----------
  function renderCase() {
    var cs = G.cs;
    $('#case').innerHTML = '<div class="row"><div class="grow"><b>死者：</b>' + esc(cs.victim.title + ' ' + cs.victim.name) +
      ' <span class="dim small">· 地点：' + cs.locs.map(esc).join('、') + '</span></div>' +
      '<span class="tag">剩余 <b class="acc">' + G.qLeft + '</b> / ' + G.cfg.Q + ' 问</span>' +
      '<span class="tag">矛盾 ✓' + G.goodMarks + ' ✗' + G.badMarks + '</span></div>';
  }
  function renderSuspects() {
    $('#suspects').innerHTML = G.cs.suspects.map(function (S, p) {
      var pr = G.pressure[p];
      return '<button class="sus ' + (p === cur ? 'on' : '') + (G.broken[p] ? ' broken' : '') + '" data-p="' + p + '">' +
        '<div class="nm">' + esc(S.name) + '</div><div class="rl">' + esc(S.role) + ' · ' + L.PERS[S.pers].label + '</div>' +
        '<div class="bar"><i style="width:' + pr + '%"></i></div><div class="st">' + (G.broken[p] ? '💥 已崩溃' : '压力 ' + pr) + '</div></button>';
    }).join('');
    document.querySelectorAll('.sus').forEach(function (b) { b.onclick = function () { cur = +b.dataset.p; renderSuspects(); renderAsk(); }; });
  }
  function askedMark(key) { return G.asked[key] ? ' asked' : ''; }
  function renderAsk() {
    var cs = G.cs, S = cs.suspects[cur], dis = (busy || G.over || G.qLeft <= 0) ? ' disabled' : '';
    var h = '<div class="row"><h3 class="grow">问 ' + esc(S.name) + '（' + esc(S.role) + '，' + esc(S.rel) + '）</h3>' + (busy ? '<span class="busy small">🤔 ' + esc(S.name) + ' 思考中…</span>' : '') + '</div>';
    h += '<div class="small dim">你几点在哪？见到了谁？</div><div class="qs">' + L.SLOTS.map(function (s, t) {
      return '<button data-a="slot" data-t="' + t + '" class="' + askedMark(cur + '|s|' + t) + '"' + dis + '>' + s + (L.WINDOW.indexOf(t) >= 0 ? ' ⚠' : '') + '</button>';
    }).join('') + '</div>';
    h += '<div class="qs2"><button data-a="rel" class="' + askedMark(cur + '|rel') + '"' + dis + '>和死者有过节吗？</button>';
    [0, 1, 2].forEach(function (q) { if (q !== cur) h += '<button data-a="op" data-q="' + q + '" class="' + askedMark(cur + '|op|' + q) + '"' + dis + '>你怎么看 ' + esc(cs.suspects[q].name) + '？</button>'; });
    h += '</div><div class="small dim">出示证据（每件证据只能出示一次）：</div><div class="qs2">';
    cs.evidence.forEach(function (e) {
      var used = G.usedEv[e.id] != null;
      h += '<button data-a="ev" data-e="' + e.id + '"' + (used ? ' disabled' : dis) + '>' + e.id + ' ' + L.evidenceTitle(e) + (used ? '（已给 ' + esc(pname(G.usedEv[e.id])) + '）' : '') + '</button>';
    });
    h += '</div><div class="freeq"><input type="text" id="fq" maxlength="60" placeholder="自由提问（云端 AI 更会接话）"' + dis + '><button id="fqb"' + dis + '>问</button></div>';
    if (lastMsg) h += '<div class="small acc">' + esc(lastMsg) + '</div>';
    $('#askp').innerHTML = h;
    document.querySelectorAll('#askp [data-a]').forEach(function (b) {
      b.onclick = function () {
        var a = { p: cur, kind: b.dataset.a };
        if (a.kind === 'slot') a.t = +b.dataset.t;
        if (a.kind === 'op') a.q = +b.dataset.q;
        if (a.kind === 'ev') a.e = b.dataset.e;
        ask(a, questionText(a));
      };
    });
    var fq = $('#fq'), fqb = $('#fqb');
    fqb.onclick = function () { var t = fq.value.trim(); if (!t) return; ask(null, t); };
    fq.onkeydown = function (e) { if (e.key === 'Enter') fqb.onclick(); };
  }
  function questionText(a) {
    if (a.kind === 'slot') return L.SLOTS[a.t] + ' 你在哪里？和谁在一起？';
    if (a.kind === 'rel') return '你和死者是什么关系？你们之间有没有矛盾？';
    if (a.kind === 'op') return '你怎么看 ' + pname(a.q) + '？';
    if (a.kind === 'ev') { var e = G.cs.evidence.filter(function (x) { return x.id === a.e; })[0]; return '（出示 ' + e.id + ' ' + L.evidenceTitle(e) + '）' + L.evidenceText(G, e); }
    return '';
  }
  function renderLog() {
    var el = $('#log');
    el.innerHTML = G.ui.map(function (u) {
      if (u.sys) return '<div class="turn sys">' + esc(u.text) + '</div>';
      if (u.brk) return '<div class="turn brk"><div class="q">💥 ' + esc(pname(u.p)) + ' 崩溃了</div><div class="a">' + esc(u.text) + '</div></div>';
      return '<div class="turn"><div class="q">第 ' + u.n + ' 问 · 你问 ' + esc(pname(u.p)) + '：' + esc(u.q) + '</div><div class="a">' + esc(u.text) + '<span class="src">' + SRC[u.src] + '</span></div></div>';
    }).join('');
    el.scrollTop = el.scrollHeight;
  }
  function entryOwner(en) { return en.kind === 'evidence' ? null : en.p; }
  function renderBook() {
    var h = '<div class="row"><h3 class="grow">📒 证词簿</h3><button class="primary" id="mk"' + (sel.length === 2 && !G.over ? '' : ' disabled') + '>标记矛盾（' + sel.length + '/2）</button></div>';
    h += '<div class="filter"><button data-f="all" class="' + (filter === 'all' ? 'on' : '') + '">全部</button><button data-f="ev" class="' + (filter === 'ev' ? 'on' : '') + '">证据</button>' +
      G.cs.suspects.map(function (S, p) { return '<button data-f="' + p + '" class="' + (filter === String(p) ? 'on' : '') + '">' + esc(S.name) + '</button>'; }).join('') + '</div>';
    h += '<div class="entries">';
    G.entries.forEach(function (en) {
      var o = entryOwner(en);
      if (filter === 'ev' && en.kind !== 'evidence') return;
      if (filter !== 'all' && filter !== 'ev' && String(o) !== filter && sel.indexOf(en.id) < 0) return;
      var marked = G.marks.some(function (m) { return m.valid && (m.a === en.id || m.b === en.id); });
      h += '<button class="ent ' + (en.kind === 'evidence' ? 'evi' : '') + (en.kind === 'fact' ? ' fact' : '') + (sel.indexOf(en.id) >= 0 ? ' sel' : '') + (marked ? ' hl' : '') + '" data-id="' + en.id + '">' +
        '<span class="who">' + en.id + ' ' + (en.kind === 'evidence' ? '证据' : esc(pname(o))) + '</span>' + esc(L.entryText(G, en)) + '</button>';
    });
    h += '</div><div class="small dim">提示：点两条记录（可以跨人、跨证据），它们不可能同时为真时就是矛盾。</div>';
    $('#book').innerHTML = h;
    document.querySelectorAll('.ent').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.id, i = sel.indexOf(id);
        if (i >= 0) sel.splice(i, 1); else { if (sel.length >= 2) sel.shift(); sel.push(id); }
        renderBook();
      };
    });
    document.querySelectorAll('.filter button').forEach(function (b) { b.onclick = function () { filter = b.dataset.f; renderBook(); }; });
    $('#mk').onclick = doMark;
  }
  function renderAccuse() {
    var cs = G.cs, el = $('#accuse');
    if (G.over) { renderResult(); return; }
    var opt = function (k, v, label) { return '<button data-k="' + k + '" data-v="' + v + '" class="' + (acc[k] === v ? 'on' : '') + '">' + esc(label) + '</button>'; };
    el.innerHTML = '<h3>⚖️ 结案</h3><div class="acc-grid">' +
      '<div>凶手：<div class="opts">' + cs.suspects.map(function (S, p) { return opt('c', p, S.name); }).join('') + '</div></div>' +
      '<div>作案时段：<div class="opts">' + L.WINDOW.map(function (t) { return opt('s', t, L.SLOTS[t]); }).join('') + '</div></div>' +
      '<div>现场：<div class="opts">' + cs.locs.map(function (n, l) { return opt('l', l, n); }).join('') + '</div></div>' +
      '<button class="primary" id="acc"' + (acc.c != null && acc.s != null && acc.l != null ? '' : ' disabled') + '>就是 TA！结案</button></div>' +
      '<div class="small dim">计分：凶手 50 · 时段 20 · 现场 10 · 剩余每问 2（需凶手正确）· 有效矛盾每条 4（最多 6 条）· 错标 −5</div>';
    el.querySelectorAll('[data-k]').forEach(function (b) { b.onclick = function () { acc[b.dataset.k] = +b.dataset.v; renderAccuse(); }; });
    $('#acc').onclick = function () { L.accuse(G, acc.c, acc.s, acc.l); renderAll(); $('#accuse').scrollIntoView({ behavior: 'smooth' }); };
  }
  function renderResult() {
    var r = G.result, rv = L.reveal(G), p = r.pts;
    $('#accuse').innerHTML = '<div class="result"><div class="grade">' + r.grade + '</div><div>' + (r.win ? '✅ 抓对了凶手！' : '❌ 抓错人了。') + ' 总分 <b class="acc">' + r.total + '</b></div>' +
      '<div class="small dim">凶手 ' + p.culprit + ' · 时段 ' + p.slot + ' · 现场 ' + p.loc + ' · 剩余问题 ' + p.questions + ' · 矛盾 ' + p.marks + ' · 错标 ' + p.wrong + '</div></div>' +
      '<h3>真相</h3>' + rv.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
      '<table class="grid"><tr><th></th>' + L.SLOTS.map(function (s) { return '<th>' + s + '</th>'; }).join('') + '</tr>' +
      rv.grid.map(function (g) { return '<tr><td>' + esc(g.name) + '</td>' + g.truth.map(function (l, t) { return '<td class="' + (g.lie === t ? 'lie' : '') + '">' + esc(l) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' +
      '<p class="small dim">红字 = 该时段 TA 撒了谎。案件编号 ' + G.seed + '</p><button class="primary" id="again" style="width:100%">再审一案 🔄</button>';
    $('#again').onclick = function () { newGame(); window.scrollTo(0, 0); };
  }
  function renderAll() { renderCase(); renderSuspects(); renderAsk(); renderLog(); renderBook(); renderAccuse(); }

  // ---------- 动作 ----------
  function ask(a, text) {
    if (busy || G.over || G.qLeft <= 0) return Promise.resolve();
    if (!a) a = L.parseQuestion(G, cur, text) || { p: cur, kind: 'free' };
    a.text = text;
    var plan = L.prepare(G, a);
    if (!plan) { lastMsg = '这个问题现在问不了。'; renderAsk(); return Promise.resolve(); }
    busy = true; lastMsg = ''; renderAsk();
    return AI.decide({
      messages: AI.isCloud() ? L.buildMessages(G, plan) : null,
      parse: function (t) { return L.parseCloud(G, plan, t, AI.parseJSON); },
      local: function () { return { text: L.localSay(G, plan), claims: plan.claims || [] }; },
      temperature: 0.8, max_tokens: 220, timeoutMs: 15000
    }).then(function (r) {
      var v = r.value || { text: '……', claims: [] };
      if (plan.kind === 'free' && r.source !== 'cloud' && !v.text) v.text = L.localSay(G, plan);
      var res = L.commit(G, plan, v.text, r.source, { claims: v.claims });
      G.ui.push({ n: G.qUsed, p: plan.p, q: text, text: v.text, src: r.source });
      if (res.broke) res.broke.forEach(function (b) { G.ui.push({ brk: true, p: b.p, text: b.text }); });
      if (res.added.length) lastMsg = '证词簿 +' + res.added.length + ' 条';
      if (G.qLeft <= 0) G.ui.push({ sys: true, text: '十二问已用完。整理证词簿，然后结案吧。' });
      busy = false; renderAll();
    }, function () { busy = false; renderAll(); });
  }
  function doMark() {
    if (sel.length !== 2) return;
    var r = L.mark(G, sel[0], sel[1]);
    if (!r.ok) { G.ui.push({ sys: true, text: r.reason }); }
    else if (r.valid) {
      var t = '✔ 矛盾成立（' + sel.join(' × ') + '）。';
      var ds = Object.keys(r.deltas).map(function (p) { return pname(+p) + (r.deltas[p] >= 20 ? ' 压力大增 +' : ' 压力 +') + r.deltas[p]; });
      G.ui.push({ sys: true, text: t + (ds.length ? ds.join('，') : '（只涉及证据）') });
    } else {
      G.ui.push({ sys: true, text: '✘ 这两条并不矛盾（' + sel.join(' × ') + '），−5 分，相关嫌疑人放松了警惕。' });
    }
    if (r.broke) r.broke.forEach(function (b) { G.ui.push({ brk: true, p: b.p, text: b.text }); });
    sel = []; renderAll();
  }

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  try { if (localStorage.getItem('ux11.03.seen')) $('#help').open = false; localStorage.setItem('ux11.03.seen', '1'); } catch (e) {}
  newGame();

  // 冒烟：本地 AI 按"扫死亡时段 + 自动标矛盾"打完一局
  window.__smoke = async function () {
    var prev = AI.settings.mode; if (prev === 'cloud') AI.setMode('local');
    newGame(20261211);
    var order = [];
    [1, 2, 0, 3].forEach(function (t) { [0, 1, 2].forEach(function (p) { order.push({ p: p, kind: 'slot', t: t }); }); });
    while (G.qLeft > 0 && order.length) {
      var a = order.shift(); cur = a.p;
      await ask(a, questionText(a));
      var es = G.entries, done = false;
      for (var i = 0; i < es.length && !done; i++) for (var j = i + 1; j < es.length && !done; j++) {
        var k = [es[i].id, es[j].id].sort().join('~');
        if (!G.marks.some(function (m) { return m.key === k; }) && L.contradicts(es[i], es[j])) { sel = [es[i].id, es[j].id]; doMark(); done = true; }
      }
      var s = L.solveVisible(G); if (s.culprits.length === 1 && s.slots.length === 1) break;
    }
    var sv = L.solveVisible(G), c = sv.culprits[0] != null ? sv.culprits[0] : 0;
    var hy = sv.best.filter(function (h) { return h.c === c; })[0];
    acc = { c: c, s: hy ? hy.s : 1, l: G.cs.cl }; renderAccuse(); $('#acc').click();
    var out = { q: G.qUsed, marks: G.goodMarks, win: G.result.win, total: G.result.total, grade: G.result.grade, again: !!$('#again') };
    if (prev === 'cloud') AI.setMode('cloud');
    newGame(20261211);
    return out;
  };
})();
