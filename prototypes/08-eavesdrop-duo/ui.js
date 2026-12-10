/* 08-eavesdrop-duo UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var SRC = { local: '本地 AI', cloud: '云端 AI', fallback: '云端失败→本地回退' };
  var NS = 'ux11.08.';
  var save = {}, prefs = { mate: 'wen', eaves: 'ba' }, G = null, U = null, busy = false, gen = 0;

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load() {
    try { save = JSON.parse(localStorage.getItem(NS + 'save') || '{}') || {}; } catch (e) { save = {}; }
    try { Object.assign(prefs, JSON.parse(localStorage.getItem(NS + 'prefs') || '{}')); } catch (e) {}
    if (!L.MATES[prefs.mate]) prefs.mate = 'wen';
    if (!L.EAVES[prefs.eaves]) prefs.eaves = 'ba';
  }
  function persist() { try { localStorage.setItem(NS + 'save', JSON.stringify(save)); localStorage.setItem(NS + 'prefs', JSON.stringify(prefs)); } catch (e) {} }

  // ---------- HUD ----------
  function renderHud() {
    if (!G) { $('#hud').innerHTML = '<div class="small dim">选好队友和窃听者就开始。</div>'; return; }
    var notes = L.eavesNotes(G);
    $('#hud').innerHTML = '<div class="row"><span class="scorebar"><span>' + G.P.icon + ' 我方 <span class="t">' + G.scoreT + '</span></span><span class="dim">:</span><span><span class="e">' + G.scoreE + '</span> ' + G.E.icon + ' ' + esc(G.E.name) + '</span></span>' +
      '<div class="grow"></div><span class="tag">第 ' + Math.min(G.round + 1, G.cfg.rounds) + '/' + G.cfg.rounds + ' 轮</span><span class="tag">目标 ≥' + G.cfg.goal + ' 且领先</span></div>' +
      '<div class="small dim" style="margin-top:4px">与' + esc(G.P.name) + '第 ' + G.gameNo + ' 局 · ' + esc(L.describeMate(G)) + '</div>' +
      (notes.length ? '<div class="notes">' + G.E.icon + ' ' + esc(G.E.name) + '的公开笔记：' + esc(notes.join('；')) + '</div>' : '');
    renderBook();
  }
  function renderBook() {
    var el = $('#book');
    if (!G || !G.cur) { el.classList.add('hidden'); return; }
    var spec = G.cur.spec, bs = L.bookOf(G, spec.id);
    el.classList.remove('hidden');
    var items = bs.map(function (b) {
      var st = L.eStatus(G, spec.id, b.w);
      return '<li>「' + esc(b.w) + '」= <b>' + b.pos + '</b>' + (b.c == null ? ' <span class="dim">自造</span>' : (Math.abs(b.pos - b.c) >= 10 ? ' <span class="acc">非常规用法</span>' : '')) +
        (st.s === 'seen' ? ' <span class="warn">⚠本局已被听过</span>' : st.s === 'dossier' ? ' <span class="warn">⚠在' + esc(G.E.name) + '小本本里</span>' : '') + '</li>';
    }).join('');
    el.innerHTML = '<details open><summary>📒 暗号本 · ' + esc(spec.l + '↔' + spec.r) + '（' + bs.length + ' 条，只有你和' + esc(G.P.name) + '知道）</summary>' +
      (items ? '<ul class="bookl">' + items + '</ul>' : '<div class="small dim">这条刻度上你们还没有共同用过的词。每轮揭晓后，用过的词和位置都会记进来。</div>') + '</details>';
  }

  // ---------- 刻度条 ----------
  function mk(cls, pos, label) { return '<div class="mk ' + cls + (pos > 70 ? ' flip' : '') + '" style="left:' + pos + '%"><b>' + label + '</b></div>'; }
  function dial(spec, o) {
    o = o || {};
    var h = '<div class="spec"><span class="l">← ' + esc(spec.l) + '</span><span class="r">' + esc(spec.r) + ' →</span></div><div class="dial">';
    if (o.target != null) {
      [[20, 'z2'], [12, 'z3'], [5, 'z4']].forEach(function (z) { var a = Math.max(0, o.target - z[0]), b = Math.min(100, o.target + z[0]); h += '<div class="zone ' + z[1] + '" style="left:' + a + '%;width:' + (b - a) + '%"></div>'; });
      h += mk('t', o.target, '🎯' + o.target);
    }
    if (o.e != null) h += mk('e', o.e, G.E.icon + o.e);
    if (o.g != null) h += mk('g', o.g, (o.gl || '') + o.g);
    return h + '</div><div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>';
  }

  // ---------- 开始界面 ----------
  // 第三轮：08 是 06 的进阶模式——06 玩满 3 局解锁（可跳过），第一次必须先过 3 轮教程关
  function games06() {
    var n = 0;
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf('ux11.06.model.') === 0) { var m = JSON.parse(localStorage.getItem(k)); n += (m && m.games) || 0; } } } catch (e) {}
    return n;
  }
  function tutDone() { try { return !!localStorage.getItem(NS + 'tutDone'); } catch (e) { return false; } }
  function renderStart(force) {
    G = null; renderHud(); renderBook();
    if (!force && !tutDone()) {
      var g6 = games06();
      $('#stage').innerHTML = '<section class="panel center"><p class="goal1">06 默契频道的进阶版：墙那边多了一个也在猜的窃听者。</p>' +
        (g6 < 3 ? '<p class="small dim">建议先在 06 和队友玩满 3 局（你已玩 ' + g6 + ' 局）。</p>' : '') +
        '<button class="primary big" id="tut">先玩 3 轮教程关 →</button>' +
        (g6 < 3 ? '<div style="margin-top:8px"><a href="../06-wavelength-duo/index.html">去玩 06</a></div>' : '') + '</section>';
      $('#tut').onclick = function () { startGame(undefined, true); };
      return;
    }
    var h = '<section class="panel"><h2>你的 AI 队友</h2><div class="pick">';
    Object.keys(L.MATES).forEach(function (k) {
      var P = L.MATES[k], c = save[k];
      h += '<button class="pers' + (prefs.mate === k ? ' on' : '') + '" data-m="' + k + '"><div class="ic">' + P.icon + '</div><div class="nm">' + esc(P.name) + '</div><div class="tg">' + esc(P.tag) + '</div>' +
        '<div class="small dim">' + (c ? '已搭档 ' + c.games + ' 局 · 赢 ' + c.stats.won + ' · 暗号本 ' + Object.keys(c.book).length + ' 条' : '新搭档') + '</div></button>';
    });
    h += '</div><h2>墙那边的窃听者</h2><div class="pick two">';
    Object.keys(L.EAVES).forEach(function (k) {
      var E = L.EAVES[k];
      h += '<button class="pers' + (prefs.eaves === k ? ' on' : '') + '" data-e="' + k + '"><div class="ic">' + E.icon + '</div><div class="nm">' + esc(E.name) + '</div><div class="tg">' + esc(E.tag) + '</div></button>';
    });
    var c = save[prefs.mate];
    h += '</div>' + (c && c.games >= 3 && prefs.eaves === 'feng' ? '<div class="small acc">你们的暗号本已经很厚了——试试会记小本本的老八？</div>' : '') +
      '<div class="actions"><button class="primary big" id="go">开始 8 轮 →</button>' +
      (c ? '<button class="ghost" id="forget">让 ' + esc(L.MATES[prefs.mate].name) + ' 忘掉我们</button>' : '') + '</div></section>';
    $('#stage').innerHTML = h;
    document.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { prefs.mate = b.dataset.m; persist(); renderStart(); }; });
    document.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { prefs.eaves = b.dataset.e; persist(); renderStart(); }; });
    $('#go').onclick = function () { startGame(); };
    var f = $('#forget'); if (f) f.onclick = function () { delete save[prefs.mate]; persist(); renderStart(); };
  }
  function startGame(seed, tutorial) {
    gen++;
    G = L.newGame({ seed: tutorial ? 808 : seed, mate: tutorial ? 'wen' : prefs.mate, eaves: tutorial ? 'feng' : prefs.eaves, carry: tutorial ? null : save[prefs.mate] || null, tutorial: !!tutorial });
    beginRound();
  }

  // ---------- 回合 ----------
  function beginRound() {
    U = { val: 50, sel: null, free: '', err: '' };
    renderHud();
    if (G.cur.type === 'mate') mateClue(); else renderPick();
  }
  function eavesTurn() {
    var local = L.eavesGuessLocal(G);
    return AI.decide({
      messages: AI.isCloud() ? L.buildEavesPrompt(G, local) : null,
      parse: function (t) { return L.parseEaves(G, t, local); },
      local: function () { return local; },
      temperature: 0.8, max_tokens: 160, timeoutMs: 15000
    }).then(function (r) { L.setEaves(G, r.value, r.source); U.eSrc = r.source; });
  }
  function mateClue() {
    var g = gen; busy = true;
    $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec) + '<div class="thinking">' + G.P.icon + ' ' + esc(G.P.name) + ' 在想一个窃听者听不懂的词……</div></section>';
    return AI.decide({
      messages: AI.isCloud() ? L.buildMateCluePrompt(G) : null,
      parse: function (t) { return L.parseMateClue(G, t); },
      local: function () { return L.mateClueLocal(G); },
      temperature: 0.8, max_tokens: 160, timeoutMs: 15000
    }).then(function (r) {
      if (g !== gen) return;
      L.setClue(G, r.value, r.source); U.cSrc = r.source;
      $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec) + '<div class="clue">「' + esc(G.cur.clue.word) + '」</div><div class="thinking">' + G.E.icon + ' ' + esc(G.E.name) + ' 在墙那边嘀咕……</div></section>';
      return eavesTurn();
    }).then(function () { if (g !== gen) return; busy = false; renderGuess(); });
  }
  function renderGuess() {
    var cur = G.cur, e = cur.eaves;
    var h = '<section class="panel">' + (G.tutorial ? '<div class="coach">💡 ' + esc(L.TUTORIAL[G.round] || '') + '</div>' : '') + '<div class="small dim">第 ' + cur.n + ' 轮 · ' + esc(G.P.name) + ' 出题，你来猜</div>' +
      '<div class="clue">「' + esc(cur.clue.word) + '」</div>' +
      '<div class="say"><span class="src">' + SRC[U.cSrc] + '</span>' + G.P.icon + ' ' + esc(cur.clue.line || '') + '</div>' +
      '<div class="say eav"><span class="src">' + SRC[U.eSrc] + '</span>' + G.E.icon + ' ' + esc(e.line) + '</div>' +
      dial(cur.spec, { e: e.guess, g: U.val, gl: '你 ' }) +
      '<input type="range" min="0" max="100" value="' + U.val + '" id="rg">' +
      '<div class="small dim">提示：你的猜测必须比 ' + esc(G.E.name) + '（' + e.guess + '）更接近目标才得分，一样近也算它的。</div></section>' +
      '<div class="actions"><button class="primary big" id="lock">锁定 ' + U.val + ' ✔</button></div>';
    $('#stage').innerHTML = h;
    var rg = $('#rg');
    rg.oninput = function () { U.val = +rg.value; var m = document.querySelector('.mk.g'); if (m) { m.style.left = U.val + '%'; m.querySelector('b').textContent = '你 ' + U.val; } $('#lock').textContent = '锁定 ' + U.val + ' ✔'; };
    $('#lock').onclick = function () { finish(U.val); };
  }

  function renderPick() {
    var cur = G.cur, spec = cur.spec;
    var h = '<section class="panel">' + (G.tutorial ? '<div class="coach">💡 ' + esc(L.TUTORIAL[G.round] || '') + '</div>' : '') + '<div class="small dim">第 ' + cur.n + ' 轮 · 你出题，' + esc(G.P.name) + ' 来猜，' + esc(G.E.name) + ' 在偷听</div>' + dial(spec, { target: cur.target }) +
      '<h3>给一个词，让队友拨到 🎯' + cur.target + '，又别让窃听者猜中</h3><div class="small dim">词卡（公认意思，窃听者也懂）</div><div class="hand">';
    cur.hand.forEach(function (w) {
      h += '<button data-w="' + esc(w) + '" class="' + (U.sel === w ? 'on' : '') + '"><span class="w">' + esc(w) + '</span></button>';
    });
    h += '</div>';
    var bo = L.bookOptions(G);
    if (bo.length) {
      h += '<div class="small dim">📒 暗号本里的词（队友记得的位置）</div><div class="hand">';
      bo.forEach(function (o) {
        var warn = o.e.s === 'seen' ? '<span class="f warn">⚠本局已被听过</span>' : o.e.s === 'dossier' ? '<span class="f warn">⚠小本本里有</span>' : '<span class="f">窃听者没听过</span>';
        h += '<button class="bk' + (U.sel === o.w ? ' on' : '') + '" data-w="' + esc(o.w) + '"><span class="w">' + esc(o.w) + '</span><span class="f">= ' + o.pos + (o.coined ? ' · 自造' : '') + '</span>' + warn + '</button>';
      });
      h += '</div>';
    }
    h += '<div class="freew"><input type="text" id="fw" maxlength="8" placeholder="或自造一个词（第一次队友也不懂，揭晓后成暗号）" value="' + esc(U.free) + '"><button id="fwb">用这个</button></div>' +
      (U.err ? '<div class="small bad">' + esc(U.err) + '</div>' : '') +
      '<div class="small dim">已选：' + (U.sel ? '「' + esc(U.sel) + '」' : '（无）') + '</div></section>' +
      '<div class="actions"><button class="primary big" id="send"' + (U.sel ? '' : ' disabled') + '>说出口 →</button></div>';
    $('#stage').innerHTML = h;
    document.querySelectorAll('.hand button').forEach(function (b) { b.onclick = function () { U.sel = b.dataset.w; U.err = ''; renderPick(); }; });
    $('#fwb').onclick = function () {
      var w = $('#fw').value.trim(); U.free = w; if (!w) return;
      var cl = L.resolveClue(G, w, 'you');
      if (cl.error) { U.err = cl.error; U.sel = null; } else { U.sel = cl.word; U.err = cl.kind === 'coin' ? '新词：队友第一次可能也听不懂，但揭晓后它就是你们的暗号。' : ''; }
      renderPick();
    };
    $('#send').onclick = sendClue;
  }
  function sendClue() {
    if (busy || !U.sel) return Promise.resolve();
    var cl = L.resolveClue(G, U.sel, 'you');
    if (cl.error) { U.err = cl.error; renderPick(); return Promise.resolve(); }
    L.setClue(G, cl, 'player');
    busy = true; var g = gen;
    $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec, { target: G.cur.target }) + '<div class="clue">「' + esc(cl.word) + '」</div><div class="thinking">' + G.E.icon + ' ' + esc(G.E.name) + ' 在墙那边嘀咕……</div></section>';
    return eavesTurn().then(function () {
      if (g !== gen) return;
      $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec, { target: G.cur.target, e: G.cur.eaves.guess }) + '<div class="clue">「' + esc(cl.word) + '」</div>' +
        '<div class="say eav">' + G.E.icon + ' ' + esc(G.cur.eaves.line) + '</div><div class="thinking">' + G.P.icon + ' ' + esc(G.P.name) + ' 在琢磨你的意思……</div></section>';
      var local = L.mateGuessLocal(G);
      return AI.decide({
        messages: AI.isCloud() ? L.buildMateGuessPrompt(G) : null,
        parse: function (t) { return L.parseMateGuess(G, t, local); },
        local: function () { return local; },
        temperature: 0.6, max_tokens: 140, timeoutMs: 15000
      });
    }).then(function (r) {
      if (g !== gen || !r) return;
      busy = false;
      L.setMateGuess(G, r.value.guess, r.source, r.value);
      U.thought = r.value.thought; U.gSrc = r.source;
      finish(); // 揭晓直接跟在队友猜测之后（LLM 试玩者反馈：多一次"揭晓"点击像在干等）
    });
  }

  function finish(guess) {
    var rec = L.finishRound(G, guess);
    save[prefs.mate] = L.carryOut(G); persist(); renderHud();
    var cur = G.cur, who = rec.type === 'mate' ? '你' : G.P.name;
    var res = rec.stolen ? '<div class="res bad">被 ' + esc(G.E.name) + ' 抢走 +' + rec.pE + '</div>' : rec.pT ? '<div class="res good">我方 +' + rec.pT + '</div>' : '<div class="res dim">谁都没中</div>';
    $('#stage').innerHTML = '<section class="panel">' + dial(cur.spec, { target: rec.target, e: rec.eGuess, g: rec.guess, gl: rec.type === 'mate' ? '你 ' : G.P.icon }) + res +
      '<div class="center small dim">「' + esc(rec.word) + '」· 目标 ' + rec.target + ' · ' + who + ' ' + rec.guess + '（差 ' + rec.dT + '）· ' + esc(G.E.name) + ' ' + rec.eGuess + '（差 ' + rec.dE + '）</div>' +
      (rec.type === 'you' ? '<div class="say"><span class="src">' + SRC[U.gSrc] + '</span>' + G.P.icon + ' ' + esc(U.thought || '') + ' 我猜 ' + rec.guess + '。</div>' : '') +
      '<div class="say">' + G.P.icon + ' ' + esc(rec.mateLine) + '</div>' +
      '<div class="say eav">' + G.E.icon + ' ' + esc(rec.eLine) + '</div></section>' +
      '<div class="actions"><button class="primary big" id="nx">' + (G.round + 1 < G.cfg.rounds ? '下一轮 →' : '看结果 🏁') + '</button></div>';
    $('#nx').onclick = function () { L.nextRound(G); if (G.over) renderEnd(); else beginRound(); };
  }

  function renderEnd() {
    if (window.Playtest) Playtest.gameEnd({ win: !!(G.result && G.result.win), score: G.scoreT, tutorial: !!G.tutorial });
    if (G.tutorial) {
      try { localStorage.setItem(NS + 'tutDone', '1'); } catch (e) {}
      $('#stage').innerHTML = '<section class="panel center"><h2>教程完成</h2><p>我方 ' + G.scoreT + ' : ' + G.scoreE + ' ' + esc(G.E.name) + '</p>' +
        '<p class="small">记住三件事：① 窃听者先猜，打平算它的；② 暗号本里的词它没听过；③ 同一招一局里用第二次，它已经听过了。</p></section>' +
        '<div class="actions"><button class="primary big" id="real">开始正式局（8 轮）→</button></div>';
      $('#real').onclick = function () { renderStart(true); window.scrollTo(0, 0); };
      return;
    }
    var r = G.result; save[prefs.mate] = L.carryOut(G); persist(); renderHud(); renderBook();
    var rows = G.history.map(function (h) {
      return '<tr><td>' + h.n + '</td><td>' + (h.type === 'mate' ? G.P.icon : '你') + '</td><td>' + esc(h.l + '↔' + h.r) + '</td><td>「' + esc(h.word) + '」' + (h.kind === 'book' ? '📒' : h.kind === 'coin' ? '✨' : '') + '</td><td>' + h.target + '/' + h.guess + '/' + h.eGuess + '</td><td>' + (h.stolen ? '<span class="bad">被抢' + h.pE + '</span>' : '+' + h.pT) + '</td></tr>';
    }).join('');
    var priv = G.history.filter(function (h) { return h.kind !== 'lex'; }).length;
    $('#stage').innerHTML = '<section class="panel"><div class="grade">' + r.grade + '</div><div class="center"><b>' + esc(r.title) + '</b> · 我方 ' + r.scoreT + ' : ' + r.scoreE + ' ' + esc(G.E.name) + (r.win ? ' ✅' : ' ❌') + '</div>' +
      '<div class="center small dim">本局用了 ' + priv + ' 次暗号/自造词 · 暗号本共 ' + Object.keys(G.carry.book).length + ' 条</div>' +
      '<div class="say">' + G.P.icon + ' ' + esc(L.describeMate(G)) + '下局我还记得。</div>' +
      '<div class="say eav">' + G.E.icon + ' ' + esc(G.E.keep ? '这局的词我都抄进小本本了，下局见。' : '下局我又是一张白纸……不过一局之内，同一招别想骗我两次。') + '</div>' +
      '<table class="hist"><tr><th style="width:8%">#</th><th style="width:9%">谁</th><th>刻度</th><th>线索</th><th>目标/猜/听</th><th style="width:16%">分</th></tr>' + rows + '</table></section>' +
      '<div class="actions"><button class="primary big" id="again">再来一局 🔄</button><button class="ghost" id="swap">换搭档/窃听者</button></div>';
    $('#again').onclick = function () { startGame(); window.scrollTo(0, 0); };
    $('#swap').onclick = function () { renderStart(); window.scrollTo(0, 0); };
  }

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  $('#help').open = false; // 第三轮：规则默认折叠
  load(); renderStart();

  // 冒烟：本地 AI 连打 2 局（第 2 局带跨局记忆），不污染玩家存档
  window.__smoke = async function () {
    var prevMode = AI.settings.mode; if (prevMode === 'cloud') AI.setMode('local');
    var keepSave = save, keepPrefs = Object.assign({}, prefs);
    save = {}; prefs = { mate: 'mo', eaves: 'ba' };
    var origPersist = persist; persist = function () {};
    var out = [];
    for (var k = 0; k < 2; k++) {
      gen++; G = L.newGame({ seed: 20261211 + k, mate: 'mo', eaves: 'ba', carry: save.mo || null }); beginRound();
      var guard = 0;
      while (!G.over && guard++ < 60) {
        await new Promise(function (r) { setTimeout(r, 0); });
        if (busy) continue;
        var cur = G.cur;
        if (cur.type === 'mate' && $('#lock')) {
          var bk = G.carry.book[cur.spec.id + '|' + cur.clue.word];
          U.val = bk ? bk.pos : cur.clue.c != null ? cur.clue.c : 50; $('#lock').click(); $('#nx').click();
        } else if (cur.type === 'you' && $('#send')) {
          var bo = L.bookOptions(G).filter(function (o) { return o.e.s === 'fresh' && Math.abs(o.pos - cur.target) <= 6; });
          if (bo.length) U.sel = bo[0].w;
          else if (cur.n === 4 && k === 0) { $('#fw').value = '橘子汽水'; $('#fwb').click(); }
          else U.sel = cur.hand.slice().sort(function (a, b) { return Math.abs(L.lexOf(cur.spec, a).c - cur.target) - Math.abs(L.lexOf(cur.spec, b).c - cur.target); })[0];
          await sendClue();
          if ($('#rv')) $('#rv').click();
          if ($('#nx')) $('#nx').click();
        }
      }
      out.push({ over: G.over, T: G.scoreT, E: G.scoreE, win: G.result && G.result.win, book: Object.keys(G.carry.book).length, end: !!$('#again') });
      save.mo = L.carryOut(G);
    }
    persist = origPersist; save = keepSave; prefs = keepPrefs;
    if (prevMode === 'cloud') AI.setMode('cloud');
    renderStart();
    return out;
  };
})();
