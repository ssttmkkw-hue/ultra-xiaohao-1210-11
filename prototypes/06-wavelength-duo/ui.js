/* 06-wavelength-duo UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var SRC = { local: '本地 AI', cloud: '云端 AI', fallback: '云端失败→本地回退' };
  var LS = 'ux11.06.model.';
  var G = null, persona = null, U = null, busy = false, gen = 0;
  // U：本轮 UI 状态 {phase, val, sel:[], free:'', rec, clueSrc, line, thought, err}

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function loadModel(p) { try { var s = localStorage.getItem(LS + p); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function saveModel() { try { localStorage.setItem(LS + persona, JSON.stringify(G.M)); } catch (e) {} }
  function stars(n) { return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n); }

  // ---------- HUD ----------
  function renderHud() {
    if (!G) { $('#hud').innerHTML = ''; return; }
    var P = G.P, sync = G.M.sync;
    $('#hud').innerHTML = '<div class="row"><span style="font-size:22px;color:var(--acc2)">' + P.icon + '</span><b>' + esc(P.name) + '</b><span class="tag">第 ' + G.M.games + ' 局搭档</span><div class="grow"></div>' +
      '<span class="tag">第 ' + Math.min(G.round + 1, G.cfg.rounds) + '/' + G.cfg.rounds + ' 轮</span><span class="tag">得分 <b class="acc">' + G.score + '</b> / 目标 ' + G.cfg.goal + '</span></div>' +
      '<div class="row small" style="margin-top:4px"><span class="card-chip' + (G.cards.ask ? '' : ' used') + '">🃏 追问</span><span class="card-chip' + (G.cards.band ? '' : ' used') + '">🎚️ 对表</span><div class="grow"></div>' +
      '<span class="card-chip" title="已确立的暗号">🔐 暗号 ' + L.codeBook(G.M).filter(function (c) { return c.ok; }).length + '</span>' +
      (G.M.trust < 1 ? '<span class="card-chip bad" title="你出尔反尔会降低它对暗号的信任">信任 ' + Math.round(G.M.trust * 100) + '%</span>' : '') +
      '<span class="dim">默契度 ' + sync + '</span></div><div class="sync"><i style="width:' + sync + '%"></i></div>';
  }
  function codeBanner() {
    var cs = G.cur && G.cur.codes; if (!cs || !cs.length) return '';
    return '<div class="codebar">🔐 老刻度 · 你们在这条刻度上的暗号：' + cs.map(function (c) {
      return '<b>「' + esc(c.w) + '」=' + c.pos + '</b>' + (c.ok ? (c.fresh ? ' <small>+' + c.fresh + '</small>' : ' <small>用烂了</small>') : ' <small>候选 ' + c.n + '/' + G.cfg.codeNeed + '</small>');
    }).join('、') + '</div>';
  }

  // ---------- 刻度条 ----------
  function dial(spec, opt) {
    opt = opt || {};
    var h = '<div class="spec"><span class="l">← ' + esc(spec.l) + '</span><span class="r">' + esc(spec.r) + ' →</span></div><div class="dial">';
    if (opt.target != null) {
      [[20, 'z2'], [12, 'z3'], [5, 'z4']].forEach(function (z) {
        var a = Math.max(0, opt.target - z[0]), b = Math.min(100, opt.target + z[0]);
        h += '<div class="zone ' + z[1] + '" style="left:' + a + '%;width:' + (b - a) + '%"></div>';
      });
      h += '<div class="mk t" style="left:' + opt.target + '%"><b>🎯' + opt.target + '</b></div>';
    }
    if (opt.guess != null) h += '<div class="mk g" style="left:' + opt.guess + '%"><b>' + (opt.gLabel || '') + opt.guess + '</b></div>';
    return h + '</div><div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>';
  }

  // ---------- 开始界面 ----------
  function renderStart() {
    G = null; renderHud();
    var h = '<section class="panel"><h2>选一个 AI 队友</h2><div class="personas">';
    Object.keys(L.PERSONAS).forEach(function (k) {
      var P = L.PERSONAS[k], M = loadModel(k);
      h += '<button class="pers' + (persona === k ? ' on' : '') + '" data-p="' + k + '"><div class="ic">' + P.icon + '</div><div class="nm">' + esc(P.name) + '</div><div class="tg">' + esc(P.tag) + '</div><div class="lt">' + esc(P.learnTag) + '</div>' +
        '<div class="small dim">' + (M ? '已搭档 ' + M.games + ' 局 · 默契度 ' + M.sync + ' · 暗号 ' + L.codeBook(M).filter(function (c) { return c.ok; }).length : '新搭档') + '</div></button>';
    });
    h += '</div><div class="actions"><button class="primary big" id="go"' + (persona ? '' : ' disabled') + '>开始 8 轮 →</button>' +
      (persona && loadModel(persona) ? '<button class="ghost" id="forget">让 ' + esc(L.PERSONAS[persona].name) + ' 忘掉我</button>' : '') + '</div></section>';
    $('#stage').innerHTML = h;
    document.querySelectorAll('.pers').forEach(function (b) { b.onclick = function () { persona = b.dataset.p; try { localStorage.setItem('ux11.06.persona', persona); } catch (e) {} renderStart(); }; });
    $('#go').onclick = function () { startGame(); };
    var f = $('#forget'); if (f) f.onclick = function () { try { localStorage.removeItem(LS + persona); } catch (e) {} renderStart(); };
  }
  function startGame(seed) {
    gen++;
    G = L.newGame({ seed: seed, persona: persona, model: loadModel(persona) });
    beginRound();
  }

  // ---------- 回合 ----------
  function beginRound() {
    U = { phase: G.cur.type === 'ai' ? 'aiClue' : 'pick', val: 50, sel: [], free: '', err: '' };
    renderHud();
    if (G.cur.type === 'ai') aiGiveClue(); else renderPlayerPick();
  }
  function aiGiveClue() {
    var g = gen; busy = true;
    $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec) + '<div class="thinking">' + G.P.icon + ' ' + esc(G.P.name) + ' 在想线索词……</div></section>';
    return AI.decide({
      messages: AI.isCloud() ? L.buildCluePrompt(G) : null,
      parse: function (t) { return L.parseClue(G, t); },
      local: function () { return L.aiClueLocal(G); },
      temperature: 0.8, max_tokens: 150, timeoutMs: 15000
    }).then(function (r) {
      if (g !== gen) return;
      busy = false;
      L.setAIClue(G, r.value, r.source);
      U.line = r.value.line; U.clueSrc = r.source; U.phase = 'guess';
      renderAIGuess();
    });
  }
  function renderAIGuess() {
    var cur = G.cur, spec = cur.spec;
    var h = '<section class="panel"><div class="small dim">第 ' + cur.n + ' 轮 · ' + esc(G.P.name) + ' 出题，你来猜</div>' +
      '<div class="clue">' + cur.clues.map(function (c) { return '「' + esc(c.word) + '」'; }).join(' <small>和</small> ') + '</div>' +
      (cur.clues.length > 1 ? '<div class="small dim center">目标大致在两个词之间</div>' : '') +
      cur.clues.filter(function (c) { return c.isCode || c.test; }).map(function (c) { return '<div class="small center acc">' + (c.isCode ? '🔐 这是你们的暗号：「' + esc(c.word) + '」= ' + c.codePos : '🔐 它在试用你教的暗号候选「' + esc(c.word) + '」（你教的是 ' + c.codePos + '）') + '</div>'; }).join('') +
      '<div class="say"><span class="src">' + SRC[U.clueSrc] + '</span>' + G.P.icon + ' ' + esc(U.line || '') + '</div>' + codeBanner() +
      (cur.band ? '<div class="say">🎚️ ' + esc(L.bandText(G)) + '</div>' : '') +
      dial(spec, { guess: U.val, gLabel: '你 ' }) +
      '<input type="range" min="0" max="100" value="' + U.val + '" id="rg"></section>' +
      '<div class="actions"><button class="ghost" id="ask"' + (G.cards.ask && cur.clues.length === 1 ? '' : ' disabled') + '>🃏 追问：再给一个词</button>' +
      '<button class="ghost" id="band"' + (G.cards.band && !cur.band ? '' : ' disabled') + '>🎚️ 对表：问它的把握</button></div>' +
      '<div class="actions"><button class="primary big" id="lock">锁定 ' + U.val + ' ✔</button></div>';
    $('#stage').innerHTML = h;
    var rg = $('#rg');
    rg.oninput = function () { U.val = +rg.value; var m = document.querySelector('.mk.g'); if (m) { m.style.left = U.val + '%'; m.querySelector('b').textContent = '你 ' + U.val; } $('#lock').textContent = '锁定 ' + U.val + ' ✔'; };
    $('#ask').onclick = function () { L.askSecond(G); renderHud(); renderAIGuess(); };
    $('#band').onclick = function () { L.useBand(G); renderHud(); renderAIGuess(); };
    $('#lock').onclick = function () { finish(U.val); };
  }

  function renderPlayerPick() {
    var cur = G.cur, spec = cur.spec, max = cur.cardsUsed.indexOf('ask') >= 0 ? 2 : 1;
    var h = '<section class="panel"><div class="small dim">第 ' + cur.n + ' 轮 · 你出题，' + esc(G.P.name) + ' 来猜</div>' + dial(spec, { target: cur.target }) +
      '<h3>挑 ' + max + ' 个词' + (max > 1 ? '（目标大致在两个词之间）' : '') + '，让它拨到 🎯' + cur.target + '</h3><div class="hand">';
    cur.hand.forEach(function (c, i) {
      h += '<button data-i="' + i + '" class="' + (U.sel.indexOf(c.w) >= 0 ? 'on' : '') + '"><span class="w">' + esc(c.w) + '</span><span class="f" title="AI 对这个词在你嘴里是什么位置的把握">' + stars(c.fam) + (c.known ? ' 记得' : '') + '</span>' +
        (c.code != null ? '<span class="f">🔐暗号=' + c.code + '</span>' : c.taught != null ? '<span class="f dim">' + esc(G.P.name) + '的尺子≈' + c.taught + '</span>' : '') + '</button>';
    });
    h += '</div>' + codeBanner();
    var okCodes = (cur.codes || []).filter(function (c) { return !cur.hand.some(function (x) { return x.w === c.w; }); });
    if (okCodes.length) h += '<div class="hand codes">' + okCodes.map(function (c) {
      return '<button data-code="' + esc(c.w) + '" class="' + (U.sel.indexOf(c.w) >= 0 ? 'on' : '') + '"><span class="w">' + esc(c.w) + '</span><span class="f">' + (c.ok ? '🔐 暗号=' + c.pos : '候选=' + c.pos) + '</span></button>';
    }).join('') + '</div>';
    h += '<div class="small dim">💡 教暗号：自己写一个新词。用「追问」时可以「认识的词 + 新词」一起给——它按认识的词猜，同时把新词记下（释义）。</div><div class="freew"><input type="text" id="fw" maxlength="10" placeholder="或自己写一个词（AI 可能没学过）" value="' + esc(U.free) + '"><button id="fwb">用这个</button></div>' +
      (U.err ? '<div class="small bad">' + esc(U.err) + '</div>' : '') +
      '<div class="small dim">已选：' + (U.sel.length ? U.sel.map(esc).join(' + ') : '（无）') + '</div></section>' +
      '<div class="actions"><button class="ghost" id="ask"' + (G.cards.ask && max === 1 ? '' : ' disabled') + '>🃏 追问：我要给两个词</button>' +
      '<button class="primary big" id="send"' + (U.sel.length ? '' : ' disabled') + '>发给 ' + esc(G.P.name) + ' →</button></div>';
    $('#stage').innerHTML = h;
    function toggle(w) {
      var i = U.sel.indexOf(w);
      if (i >= 0) U.sel.splice(i, 1); else { if (U.sel.length >= max) U.sel.shift(); U.sel.push(w); }
      U.err = ''; renderPlayerPick();
    }
    document.querySelectorAll('.hand button').forEach(function (b) { b.onclick = function () { toggle(b.dataset.code || cur.hand[+b.dataset.i].w); }; });
    $('#fwb').onclick = function () {
      var w = $('#fw').value.trim(); U.free = w;
      if (!w) return;
      if (w === spec.l || w === spec.r) { U.err = '不能直接用刻度两端的词。'; return renderPlayerPick(); }
      if (/\d/.test(w)) { U.err = '不能用数字。'; return renderPlayerPick(); }
      toggle(w);
    };
    $('#ask').onclick = function () { L.askSecond(G); renderHud(); renderPlayerPick(); };
    $('#send').onclick = sendClue;
  }
  function sendClue() {
    if (busy || !U.sel.length) return Promise.resolve();
    var cl = L.playerGiveClue(G, U.sel.slice());
    if (!cl) { U.err = '这个词用不了。'; renderPlayerPick(); return Promise.resolve(); }
    busy = true; var g = gen;
    $('#stage').innerHTML = '<section class="panel">' + dial(G.cur.spec, { target: G.cur.target }) + '<div class="clue">' + cl.map(function (c) { return '「' + esc(c.word) + '」'; }).join(' + ') + '</div><div class="thinking">' + G.P.icon + ' ' + esc(G.P.name) + ' 在琢磨你的意思……</div></section>';
    var local = L.aiGuessLocal(G);
    return AI.decide({
      messages: AI.isCloud() ? L.buildGuessPrompt(G) : null,
      parse: function (t) { return L.parseGuess(G, t, local); },
      local: function () { return local; },
      temperature: 0.6, max_tokens: 120, timeoutMs: 15000
    }).then(function (r) {
      if (g !== gen) return;
      busy = false;
      L.setAIGuess(G, r.value.guess, r.source, r.value);
      U.thought = r.value.thought; U.guessSrc = r.source;
      renderAIGuessed();
    });
  }
  function renderAIGuessed() {
    var cur = G.cur, b = cur.band;
    var h = '<section class="panel">' + dial(cur.spec, { target: cur.target, guess: b && b.guess != null ? cur.guess : null, gLabel: G.P.name + ' ' }) +
      '<div class="clue">' + cur.clues.map(function (c) { return '「' + esc(c.word) + '」'; }).join(' + ') + '</div>' +
      cur.clues.filter(function (c) { return c.note; }).map(function (c) { return '<div class="small dim center">' + esc(c.note) + '</div>'; }).join('') +
      '<div class="say"><span class="src">' + SRC[U.guessSrc] + '</span>' + G.P.icon + ' ' + esc(U.thought || '') + '</div>';
    if (b && b.guess != null) {
      h += '<div class="say">🎚️ ' + esc(L.bandText(G)) + '</div></section><div class="actions">' +
        (b.nudged ? '' : '<button id="nl">← 往' + esc(cur.spec.l) + '挪</button><button id="nr">往' + esc(cur.spec.r) + '挪 →</button>') +
        '<button class="primary big" id="rv">揭晓</button></div>';
    } else {
      h += '<div class="center dim">它已经拨好了指针（未揭晓）。</div></section><div class="actions">' +
        '<button class="ghost" id="bd"' + (G.cards.band ? '' : ' disabled') + '>🎚️ 对表：先看它的猜测，帮它挪一次</button><button class="primary big" id="rv">揭晓</button></div>';
    }
    $('#stage').innerHTML = h;
    var nl = $('#nl'), nr = $('#nr'), bd = $('#bd');
    if (nl) nl.onclick = function () { L.nudge(G, -1); renderAIGuessed(); };
    if (nr) nr.onclick = function () { L.nudge(G, 1); renderAIGuessed(); };
    if (bd) bd.onclick = function () { L.useBand(G); renderHud(); renderAIGuessed(); };
    $('#rv').onclick = function () { finish(); };
  }

  function finish(guess) {
    var rec = L.finishRound(G, guess);
    saveModel(); renderHud();
    var cur = G.cur, cls = 'pts' + rec.pts;
    $('#stage').innerHTML = '<section class="panel">' + dial(cur.spec, { target: rec.target, guess: rec.guess, gLabel: rec.type === 'ai' ? '你 ' : G.P.name + ' ' }) +
      '<div class="res ' + cls + '">' + (rec.pts === 4 ? '🎯 正中！' : rec.pts === 3 ? '很接近！' : rec.pts === 2 ? '沾边' : '没对上') + ' +' + rec.pts + (rec.bonus ? ' <span class="acc">🔐+' + rec.bonus + '</span>' : '') + '</div>' +
      '<div class="center small dim">目标 ' + rec.target + ' · ' + (rec.type === 'ai' ? '你猜' : G.P.name + '猜') + ' ' + rec.guess + ' · 误差 ' + rec.d + '</div>' +
      '<div class="say">' + G.P.icon + ' ' + esc(rec.refl) + '</div>' +
      '<div class="small dim">' + esc(L.describeModel(G.M, G.cfg, cur.spec, '你')) + '</div></section>' +
      '<div class="actions"><button class="primary big" id="nx">' + (G.round + 1 < G.cfg.rounds ? '下一轮 →' : '看结果 🏁') + '</button></div>';
    $('#nx').onclick = function () { L.nextRound(G); if (G.over) renderEnd(); else beginRound(); };
  }

  function codeBookHtml() {
    var cb = L.codeBook(G.M); if (!cb.length) return '';
    return '<h3>🔐 暗号本（' + esc(G.P.name) + '记住的私有语言）</h3><table class="hist"><tr><th>词</th><th>刻度</th><th>位置</th><th>状态</th></tr>' + cb.map(function (c) {
      return '<tr><td>「' + esc(c.w) + '」</td><td>' + esc(c.l + '↔' + c.r) + '</td><td>' + c.pos + '</td><td>' + (c.ok ? '暗号' : '候选 ' + c.n + '/' + G.cfg.codeNeed) + '</td></tr>';
    }).join('') + '</table>';
  }
  function renderEnd() {
    var r = G.result; renderHud(); saveModel();
    var rows = G.history.map(function (h) {
      return '<tr><td>' + h.n + '</td><td>' + (h.type === 'ai' ? G.P.icon + '出' : '你出') + '</td><td>' + esc(h.l + '↔' + h.r) + '</td><td>' + h.clues.map(esc).join('+') + '</td><td>' + h.target + ' / ' + h.guess + '</td><td class="pts' + h.pts + '">+' + h.pts + (h.bonus ? '🔐+' + h.bonus : '') + '</td></tr>';
    }).join('');
    $('#stage').innerHTML = '<section class="panel"><div class="grade">' + r.grade + '</div><div class="center"><b>' + esc(r.title) + '</b> · ' + r.score + ' / ' + r.max + ' 分（目标 ' + r.goal + '）' + (r.win ? ' ✅' : ' ❌') + '</div>' +
      '<div class="center small dim">默契度 ' + G.syncStart + ' → <b class="acc">' + G.M.sync + '</b></div>' +
      '<div class="say">' + G.P.icon + ' ' + esc(L.describeModel(G.M, G.cfg, null, '你')) + '（它会记住这些，下局继续用）</div>' +
      '<table class="hist"><tr><th>#</th><th>谁出</th><th>刻度</th><th>线索</th><th>目标/猜</th><th>分</th></tr>' + rows + '</table>' + codeBookHtml() + '</section>' +
      '<div class="actions"><button class="primary big" id="again">和 ' + esc(G.P.name) + ' 再来一局 🔄</button><button class="ghost" id="swap">换队友</button></div>';
    $('#again').onclick = function () { startGame(); window.scrollTo(0, 0); };
    $('#swap').onclick = function () { renderStart(); window.scrollTo(0, 0); };
  }

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  try { if (localStorage.getItem('ux11.06.seen')) $('#help').open = false; localStorage.setItem('ux11.06.seen', '1'); persona = localStorage.getItem('ux11.06.persona'); } catch (e) {}
  if (!L.PERSONAS[persona]) persona = null;
  renderStart();

  // 冒烟：本地 AI 打完整局（不污染玩家存档）
  window.__smoke = async function () {
    var prev = AI.settings.mode; if (prev === 'cloud') AI.setMode('local');
    var keep = persona; persona = 'smoke-wen';
    L.PERSONAS['smoke-wen'] = L.PERSONAS.yan;
    gen++; G = L.newGame({ seed: 20261211, persona: 'yan' }); beginRound();
    var guard = 0;
    while (!G.over && guard++ < 40) {
      await new Promise(function (r) { setTimeout(r, 0); });
      if (busy) continue;
      var cur = G.cur;
      if (cur.type === 'ai' && $('#lock')) {
        if (cur.n === 3) $('#ask').click();
        if (cur.n === 5) $('#band').click();
        var g = cur.clues.reduce(function (s, c) { return s + c.c; }, 0) / cur.clues.length;
        U.val = Math.round(g + (cur.band ? cur.band.hint : 0)); $('#lock').click(); $('#nx').click();
      } else if (cur.type === 'player' && $('#send')) {
        var best = cur.hand.slice().sort(function (a, b) { return Math.abs(a.c - cur.target) - Math.abs(b.c - cur.target); })[0];
        if (cur.n === 2) { $('#fw').value = '咕噜'; $('#fwb').click(); } // 教一个自创暗号（小焰轻信：一次即成）
        else U.sel = [best.w];
        await sendClue();
        if ($('#bd') && !$('#bd').disabled) $('#bd').click();
        if ($('#nr')) $('#nr').click();
        $('#rv').click(); $('#nx').click();
      }
    }
    var out = { over: G.over, score: G.score, grade: G.result && G.result.grade, rounds: G.history.length, sync: G.M.sync, end: !!$('#again'),
      codes: L.codeBook(G.M).length, codeBook: document.body.textContent.indexOf('暗号本') >= 0 };
    try { localStorage.removeItem(LS + 'smoke-wen'); } catch (e) {}
    delete L.PERSONAS['smoke-wen'];
    persona = keep; if (prev === 'cloud') AI.setMode('cloud');
    renderStart();
    return out;
  };
})();
