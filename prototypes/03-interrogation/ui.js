/* 03-interrogation v2 UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var SRC = { local: '本地 AI', cloud: '云端 AI', fallback: '云端失败→本地回退' };
  var FAT = { ok: '', tired: '😩 疲惫', lawyer: '⚖️ 要律师' };
  var G = null, cur = 0, sel = [], busy = false, filter = 'all', acc = { c: null, s: null }, lastMsg = '';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pname(p) { return L.sName(G, p); }
  function entry(id) { return G.entries.filter(function (e) { return e.id === id; })[0]; }

  function newGame(seed) {
    G = L.newGame(seed);
    cur = 0; sel = []; busy = false; filter = 'all'; acc = { c: null, s: null }; lastMsg = '';
    G.ui = [{ sys: true, text: '案件已立。' + G.cs.victim.title + G.cs.victim.name + ' 的尸体在【' + G.cs.locs[G.cs.cl] + '】被发现。法医：死于 20:00~23:00 之间。四名嫌疑人已带到。' }];
    renderAll();
  }

  // ---------- 渲染 ----------
  function renderCase() {
    var cs = G.cs;
    var map = '<div class="map">' + L.GRID.map(function (row) {
      return row.map(function (l) { return '<div class="room' + (l === cs.cl ? ' scene' : '') + '">' + esc(cs.locs[l]) + (l === cs.cl ? ' ⚠' : '') + '</div>'; }).join('');
    }).join('') + '</div>';
    $('#case').innerHTML = '<div class="row"><div class="grow"><b>死者：</b>' + esc(cs.victim.title + ' ' + cs.victim.name) + '</div>' +
      '<span class="tag">剩余 <b class="acc">' + G.qLeft + '</b> / ' + G.cfg.Q + ' 问</span>' +
      '<span class="tag">矛盾 ✓' + G.goodMarks + ' ✗' + G.badMarks + '</span></div>' + map +
      '<div class="small dim">平面图：一小时只能走到上下左右相邻的房间，或待在原地。⚠ = 现场。</div>';
  }
  function renderSuspects() {
    $('#suspects').innerHTML = G.cs.suspects.map(function (S, p) {
      var f = G.fat[p], st = L.fatState(G, p), pips = '';
      for (var i = 0; i < G.cfg.maxPer; i++) pips += '<i class="' + (i < f ? (i >= G.cfg.tiredAt ? 'on t' : 'on') : '') + '"></i>';
      return '<button class="sus ' + (p === cur ? 'on' : '') + (st !== 'ok' ? ' ' + st : '') + '" data-p="' + p + '">' +
        '<div class="nm">' + esc(S.name) + (G.confessed[p] ? ' 🗣️' : '') + (G.broken[p] ? ' 💥' : '') + '</div><div class="rl">' + esc(S.role) + ' · ' + L.PERS[S.pers].label + '</div>' +
        '<div class="pips">' + pips + '</div><div class="st">' + (FAT[st] || '已答 ' + f + ' 问') + '</div></button>';
    }).join('');
    document.querySelectorAll('.sus').forEach(function (b) { b.onclick = function () { cur = +b.dataset.p; renderSuspects(); renderAsk(); }; });
  }
  function renderAsk() {
    var cs = G.cs, S = cs.suspects[cur], st = L.fatState(G, cur);
    var dis = (busy || G.over || G.qLeft <= 0 || st === 'lawyer') ? ' disabled' : '';
    var h = '<div class="row"><h3 class="grow">问 ' + esc(S.name) + '（' + esc(S.role) + '，' + esc(S.rel) + '）</h3>' + (busy ? '<span class="busy small">🤔 ' + esc(S.name) + ' 思考中…</span>' : '') + '</div>';
    if (st === 'tired') h += '<div class="small bad">TA 已经很疲惫了：可能拒答，或含糊乱说（会标注"不可靠"）。</div>';
    if (st === 'lawyer') h += '<div class="small bad">TA 要求律师到场，不再回答任何问题。</div>';
    h += '<div class="small dim">你几点在哪？见到了谁？</div><div class="qs">' + L.SLOTS.map(function (s, t) {
      return '<button data-a="slot" data-t="' + t + '" class="' + (G.asked[cur + '|s|' + t] ? 'asked' : '') + '"' + dis + '>' + s + '</button>';
    }).join('') + '</div>';
    h += '<div class="qs2"><button data-a="rel" class="' + (G.asked[cur + '|rel'] ? 'asked' : '') + '"' + dis + '>和死者有过节吗？</button></div>';
    h += '<div class="freeq"><input type="text" id="fq" maxlength="60" placeholder="自由提问（云端 AI 更会接话）"' + dis + '><button id="fqb"' + dis + '>问</button></div>';
    if (lastMsg) h += '<div class="small acc">' + esc(lastMsg) + '</div>';
    $('#askp').innerHTML = h;
    document.querySelectorAll('#askp [data-a]').forEach(function (b) {
      b.onclick = function () { var a = { p: cur, kind: b.dataset.a }; if (a.kind === 'slot') a.t = +b.dataset.t; ask(a, questionText(a)); };
    });
    var fq = $('#fq'), fqb = $('#fqb');
    fqb.onclick = function () { var t = fq.value.trim(); if (!t) return; ask(null, t); };
    fq.onkeydown = function (e) { if (e.key === 'Enter') fqb.onclick(); };
  }
  function questionText(a) {
    if (a.kind === 'slot') return L.SLOTS[a.t] + ' 你在哪里？和谁在一起？';
    if (a.kind === 'rel') return '你和死者是什么关系？你们之间有没有矛盾？';
    if (a.kind === 'confront') return '（拿出 ' + a.pair.join(' × ') + ' 对质）这两条不可能同时为真，你怎么解释？';
    return '';
  }
  function renderLog() {
    var el = $('#log');
    el.innerHTML = G.ui.map(function (u) {
      if (u.sys) return '<div class="turn sys">' + esc(u.text) + '</div>';
      if (u.lab) return '<div class="turn sys">🔬 ' + esc(u.text) + '</div>';
      return '<div class="turn' + (u.big ? ' brk' : '') + '"><div class="q">第 ' + u.n + ' 问 · 你问 ' + esc(pname(u.p)) + '：' + esc(u.q) + '</div><div class="a">' + esc(u.text) + '<span class="src">' + SRC[u.src] + '</span></div></div>';
    }).join('');
    el.scrollTop = el.scrollHeight;
  }
  function renderBook() {
    var pairKey = sel.length === 2 ? sel.slice().sort().join('~') : null;
    var mk = pairKey && G.marks.filter(function (m) { return m.key === pairKey; })[0];
    var h = '<div class="row"><h3 class="grow">📒 证词簿</h3></div><div class="bookacts">';
    h += '<button class="primary" id="mk"' + (sel.length === 2 && !mk && !G.over ? '' : ' disabled') + '>标记矛盾（' + sel.length + '/2）</button>';
    if (mk && mk.valid && !G.over) {
      var owners = [];
      sel.forEach(function (id) { var en = entry(id); if (en.kind === 'claim' && !en.retracted && !en.garbled && owners.indexOf(en.p) < 0) owners.push(en.p); });
      owners.forEach(function (p) { h += '<button class="cf" data-p="' + p + '"' + (busy || G.qLeft <= 0 || L.fatState(G, p) === 'lawyer' ? ' disabled' : '') + '>对质 ' + esc(pname(p)) + '（1 问）</button>'; });
    }
    if (sel.length === 1) {
      var en0 = entry(sel[0]);
      if (en0.kind === 'evidence' && en0.ev.type !== 'scene' && !G.lab[en0.id]) h += '<button id="lab"' + (G.qLeft >= G.cfg.labCost && !busy && !G.over ? '' : ' disabled') + '>🔬 送检 ' + en0.id + '（' + G.cfg.labCost + ' 问）</button>';
    }
    h += '</div>';
    if (mk) h += '<div class="small ' + (mk.valid ? 'good' : 'bad') + '">' + (mk.valid ? '这对已标为矛盾，可以拿去对质。' : '这对已经标过：不矛盾。') + '</div>';
    h += '<div class="filter"><button data-f="all" class="' + (filter === 'all' ? 'on' : '') + '">全部</button><button data-f="ev" class="' + (filter === 'ev' ? 'on' : '') + '">证据</button>' +
      G.cs.suspects.map(function (S, p) { return '<button data-f="' + p + '" class="' + (filter === String(p) ? 'on' : '') + '">' + esc(S.name) + '</button>'; }).join('') +
      L.SLOTS.map(function (s, t) { return '<button data-f="t' + t + '" class="' + (filter === 't' + t ? 'on' : '') + '">' + s.slice(0, 2) + '点</button>'; }).join('') + '</div>';
    h += '<div class="entries">';
    G.entries.forEach(function (en) {
      var o = en.kind === 'evidence' ? null : en.p;
      var tt = en.t != null ? en.t : en.ev && en.ev.t != null ? en.ev.t : null;
      if (sel.indexOf(en.id) < 0) {
        if (filter === 'ev' && en.kind !== 'evidence') return;
        if (/^\d$/.test(filter) && String(o) !== filter) return;
        if (filter[0] === 't' && filter !== 'all' && String(tt) !== filter.slice(1)) return;
      }
      var marked = G.marks.some(function (m) { return m.valid && (m.a === en.id || m.b === en.id); });
      var cls = 'ent' + (en.kind === 'evidence' ? ' evi' : '') + (en.kind === 'fact' ? ' fact' : '') + (en.garbled || en.retracted ? ' weak' : '') + (G.lab[en.id] === 'forged' ? ' forged' : '') + (sel.indexOf(en.id) >= 0 ? ' sel' : '') + (marked ? ' hl' : '');
      h += '<button class="' + cls + '" data-id="' + en.id + '"><span class="who">' + en.id + ' ' + (en.kind === 'evidence' ? '证据' : esc(pname(o))) + '</span>' + esc(L.entryText(G, en)) + '</button>';
    });
    h += '</div><div class="small dim">点两条记录：它们不可能同时为真（包括同一个人前后两小时走不到）就是矛盾。点一条证据可以送检。</div>';
    $('#book').innerHTML = h;
    document.querySelectorAll('.ent').forEach(function (b) {
      b.onclick = function () { var id = b.dataset.id, i = sel.indexOf(id); if (i >= 0) sel.splice(i, 1); else { if (sel.length >= 2) sel.shift(); sel.push(id); } renderBook(); };
    });
    document.querySelectorAll('.filter button').forEach(function (b) { b.onclick = function () { filter = b.dataset.f; renderBook(); }; });
    $('#mk').onclick = doMark;
    document.querySelectorAll('.cf').forEach(function (b) { b.onclick = function () { var a = { p: +b.dataset.p, kind: 'confront', pair: sel.slice() }; cur = a.p; ask(a, questionText(a)); }; });
    var lb = $('#lab'); if (lb) lb.onclick = function () { doLab(sel[0]); };
  }
  function renderAccuse() {
    var cs = G.cs, el = $('#accuse');
    if (G.over) { renderResult(); return; }
    var opt = function (k, v, label) { return '<button data-k="' + k + '" data-v="' + v + '" class="' + (acc[k] === v ? 'on' : '') + '">' + esc(label) + '</button>'; };
    el.innerHTML = '<h3>⚖️ 结案</h3><div class="acc-grid">' +
      '<div>凶手：<div class="opts">' + cs.suspects.map(function (S, p) { return opt('c', p, S.name); }).join('') + '</div></div>' +
      '<div>死亡时段：<div class="opts">' + L.WINDOW.map(function (t) { return opt('s', t, L.SLOTS[t]); }).join('') + '</div></div>' +
      '<button class="primary" id="acc"' + (acc.c != null && acc.s != null ? '' : ' disabled') + '>就是 TA！结案</button></div>' +
      '<div class="small dim">计分：凶手 50 · 时段 20 · 剩余每问 3（需凶手正确）· 有效矛盾每条 3（最多 5 条）· 错标 −5</div>';
    el.querySelectorAll('[data-k]').forEach(function (b) { b.onclick = function () { acc[b.dataset.k] = +b.dataset.v; renderAccuse(); }; });
    $('#acc').onclick = function () { L.accuse(G, acc.c, acc.s); renderAll(); $('#accuse').scrollIntoView({ behavior: 'smooth' }); };
  }
  function renderResult() {
    var r = G.result, rv = L.reveal(G), p = r.pts;
    $('#accuse').innerHTML = '<div class="result"><div class="grade">' + r.grade + '</div><div>' + (r.win ? '✅ 抓对了凶手！' : '❌ 抓错人了。') + ' 总分 <b class="acc">' + r.total + '</b></div>' +
      '<div class="small dim">凶手 ' + p.culprit + ' · 时段 ' + p.slot + ' · 剩余问题 ' + p.questions + ' · 矛盾 ' + p.marks + ' · 错标 ' + p.wrong + '</div></div>' +
      '<h3>真相</h3>' + rv.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
      '<div class="gridwrap"><table class="grid"><tr><th></th>' + L.SLOTS.map(function (s) { return '<th>' + s.slice(0, 2) + '</th>'; }).join('') + '</tr>' +
      rv.grid.map(function (g) { return '<tr><td>' + esc(g.name) + '</td>' + g.truth.map(function (l, t) { return '<td class="' + (g.lies.indexOf(t) >= 0 ? 'lie' : '') + '">' + esc(l) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>' +
      '<p class="small dim">红字 = 该时段 TA 撒了谎（表里是真实位置）。案件编号 ' + G.seed + '</p><button class="primary" id="again" style="width:100%">再审一案 🔄</button>';
    $('#again').onclick = function () { newGame(); window.scrollTo(0, 0); };
  }
  function renderAll() { renderCase(); renderSuspects(); renderAsk(); renderLog(); renderBook(); renderAccuse(); }

  // ---------- 动作 ----------
  function ask(a, text) {
    if (busy || G.over) return Promise.resolve();
    if (!a) a = L.parseQuestion(G, cur, text) || { p: cur, kind: 'free' };
    a.text = text;
    var plan = L.prepare(G, a);
    if (!plan || plan.error) { lastMsg = plan ? plan.error : '这个问题现在问不了。'; renderAsk(); return Promise.resolve(); }
    busy = true; lastMsg = ''; renderAsk(); renderBook();
    return AI.decide({
      messages: AI.isCloud() ? L.buildMessages(G, plan) : null,
      parse: function (t) { return L.parseCloud(G, plan, t, AI.parseJSON); },
      local: function () { return { text: L.localSay(G, plan), claims: plan.claims || [] }; },
      temperature: 0.8, max_tokens: 220, timeoutMs: 15000
    }).then(function (r) {
      var v = r.value || { text: '……', claims: [] };
      var res = L.commit(G, plan, v.text, r.source, { claims: plan.kind === 'free' ? v.claims : null });
      G.ui.push({ n: G.qUsed, p: plan.p, q: text, text: v.text, src: r.source, big: plan.outcome === 'confess' || plan.outcome === 'break' });
      if (res.added.length) lastMsg = '证词簿 +' + res.added.length + ' 条';
      if (plan.kind === 'confront') { sel = []; G.ui.push({ sys: true, text: plan.outcome === 'confess' ? '🗣️ ' + pname(plan.p) + ' 改口招认了（证词簿已更新，旧说法标为"已改口"）。' : plan.outcome === 'break' ? '💥 ' + pname(plan.p) + ' 崩溃了，交代了真实行踪。' : pname(plan.p) + ' 坚持原来的说法。' }); }
      if (res.fat === 'tired' && G.fat[plan.p] === G.cfg.tiredAt) G.ui.push({ sys: true, text: pname(plan.p) + ' 开始疲惫了：之后可能拒答或乱说。' });
      if (res.fat === 'lawyer') G.ui.push({ sys: true, text: pname(plan.p) + ' 要求律师到场，不再开口。' });
      if (G.qLeft <= 0) G.ui.push({ sys: true, text: '十问已用完。整理证词簿，然后结案吧。' });
      busy = false; renderAll();
    }, function () { busy = false; renderAll(); });
  }
  function doLab(id) {
    var plan = L.prepare(G, { kind: 'lab', e: id });
    if (!plan || plan.error) { G.ui.push({ sys: true, text: plan ? plan.error : '不能送检' }); renderAll(); return; }
    var text = L.localSay(G, plan); L.commit(G, plan, text, 'local');
    G.ui.push({ lab: true, text: text + '（消耗 ' + plan.cost + ' 问）' }); sel = []; renderAll();
  }
  function doMark() {
    if (sel.length !== 2) return;
    var r = L.mark(G, sel[0], sel[1]);
    if (!r.ok) G.ui.push({ sys: true, text: r.reason });
    else if (r.valid) G.ui.push({ sys: true, text: '✔ 矛盾成立（' + sel.join(' × ') + '）：两条里至少一条是假的。可以拿去对质。' });
    else { G.ui.push({ sys: true, text: '✘ 这两条并不矛盾（' + sel.join(' × ') + '），−5 分。' }); sel = []; }
    renderAll();
  }

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  try { if (localStorage.getItem('ux11.03v2.seen')) $('#help').open = false; localStorage.setItem('ux11.03v2.seen', '1'); } catch (e) {}
  newGame();

  // 冒烟：本地 AI 按"侦探"打法打完一局（扫窗口 + 自动标矛盾 + 对质 + 送检）
  window.__smoke = async function () {
    var prev = AI.settings.mode; if (prev === 'cloud') AI.setMode('local');
    newGame(20261211);
    var order = [];
    [2, 1, 3, 0, 4].forEach(function (t) { [0, 1, 2, 3].forEach(function (p) { order.push({ p: p, kind: 'slot', t: t }); }); });
    var confronted = {}, labbed = false, guard = 0;
    while (G.qLeft > 0 && order.length && guard++ < 40) {
      // 自动标矛盾
      var es = G.entries;
      for (var i = 0; i < es.length; i++) for (var j = i + 1; j < es.length; j++) {
        var k = [es[i].id, es[j].id].sort().join('~');
        if (es[i].kind !== 'rel' && es[j].kind !== 'rel' && !G.marks.some(function (m) { return m.key === k; }) && L.contradicts(G, es[i], es[j])) { sel = [es[i].id, es[j].id]; doMark(); }
      }
      // 对质一次
      var vm = G.marks.filter(function (m) { return m.valid && !confronted[m.key]; })[0];
      if (vm) {
        var en = [entry(vm.a), entry(vm.b)].filter(function (x) { return x.kind === 'claim' && !x.retracted && !x.garbled; })[0];
        confronted[vm.key] = 1;
        if (en && L.fatState(G, en.p) !== 'lawyer') { sel = [vm.a, vm.b]; renderBook(); await ask({ p: en.p, kind: 'confront', pair: sel.slice() }, '对质'); continue; }
      }
      if (!labbed && G.qLeft >= 4) { labbed = true; var w = G.cs.evidence.filter(function (e) { return e.type === 'watch'; })[0]; sel = [w.id]; renderBook(); var lb = $('#lab'); if (lb) lb.click(); continue; }
      var a = order.shift(); if (L.fatState(G, a.p) !== 'ok') continue; cur = a.p;
      await ask(a, questionText(a));
    }
    var sv = L.solveVisible(G), c = sv.culprits[0] != null ? sv.culprits[0] : 0;
    var hy = sv.best.filter(function (h) { return h.c === c; })[0];
    acc = { c: c, s: hy ? hy.s : 2 }; renderAccuse(); $('#acc').click();
    var out = { q: G.qUsed, marks: G.goodMarks, confronts: G.log.filter(function (e) { return e.kind === 'confront'; }).length, labs: Object.keys(G.lab).length, win: G.result.win, total: G.result.total, grade: G.result.grade, again: !!$('#again') };
    if (prev === 'cloud') AI.setMode('cloud');
    newGame(20261211);
    return out;
  };
})();
