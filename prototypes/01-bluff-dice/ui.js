/* 夜话吹牛骰 UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (id) { return document.getElementById(id); };
  var G = null;           // 游戏状态
  var ui = { q: 1, f: 2, card: null, cards: [], busy: false, fast: false, lastFree: null, uiRng: RNG.make() };
  var SRC = { local: '本地', cloud: '云端', fallback: '回退' };
  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function dieHTML(v, cls) {
    var on = PIPS[v] || [], h = '';
    for (var i = 0; i < 9; i++) h += '<i class="' + (on.indexOf(i) >= 0 ? 'on' : '') + '"></i>';
    return '<span class="die ' + (v === 1 || v === 4 ? 'red ' : '') + (cls || '') + '" aria-label="' + v + '点">' + h + '</span>';
  }
  function toneTag(t) { return '<span class="tone t-' + t + '">' + t + '</span>'; }
  function srcTag(src) { return src ? '<span class="src">' + (SRC[src] || src) + '</span>' : ''; }
  function wait(ms) { return ui.fast ? Promise.resolve() : new Promise(function (r) { setTimeout(r, ms); }); }

  // ---------- 渲染 ----------
  function render() {
    var s = G, P = s.persona, lb = L.lastBid(s);
    $('round-info').textContent = '第 ' + s.round + ' 轮 · ' + (s.over ? '结束' : (s.turn === 'p' ? '轮到你' : '对手思考'));
    $('dice-info').textContent = '你 ' + s.dice.p + ' 颗 · 对手 ' + s.dice.a + ' 颗 · 场上 ' + L.total(s) + ' 颗';
    // 对手骰盅
    var cups = '';
    for (var i = 0; i < 5; i++) {
      if (i >= s.dice.a) { cups += '<span class="cup lost"></span>'; continue; }
      if (s.peeked && s.peeked.round === s.round && s.peeked.idx === i) cups += dieHTML(s.peeked.val, 'sm');
      else cups += '<span class="cup">?</span>';
    }
    $('opp-cups').innerHTML = cups;
    // 信任度（模糊）
    var tv = L.trustView(s, ui.uiRng);
    $('trust-label').textContent = tv.label;
    $('trust-fill').style.width = Math.round(tv.fuzzy * 100) + '%';
    $('opp-notes').innerHTML = s.model.notes.slice(-3).map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('');
    // 当前叫价
    $('cur-bid').innerHTML = lb ? '<span class="who">' + (lb.who === 'p' ? '你叫' : '对手叫') + '</span>' + lb.q + ' 个 ' + dieHTML(lb.f) : '<span class="who">' + (s.turn === 'p' ? '你先叫' : '对手先叫') + '</span>还没人叫';
    // 日志
    $('log').innerHTML = s.bids.map(function (b) {
      return '<div class="ln"><span class="w">' + (b.who === 'p' ? '你' : '对手') + '</span><span class="t">' + esc(b.line || '（不说话）') + toneTag(b.tone) +
        (b.who === 'a' ? srcTag(b.src) : '') + '</span><b>' + b.q + '×' + b.f + '</b></div>';
    }).reverse().join('');
    // 我的骰子
    var hit = lb ? lb.f : ui.f;
    $('my-dice').innerHTML = s.hands.p.map(function (v) { return dieHTML(v, (v === hit || (s.wild && hit !== 1 && v === 1)) ? 'hit' : ''); }).join('');
    $('me-hint').textContent = '高亮 = 算作 ' + hit + ' 点的骰子（含万能 1）';
    renderCtrl();
  }
  function clampSel() {
    var s = G, T = L.total(s);
    if (L.isLegalBid(s, { q: ui.q, f: ui.f })) return;
    var lb = L.lastBid(s);
    if (!lb) { ui.q = Math.max(1, Math.min(ui.q, T)); return; }
    var q = L.minQForFace(s, ui.f);
    if (q <= T) { ui.q = Math.max(q, ui.q); if (!L.isLegalBid(s, { q: ui.q, f: ui.f })) ui.q = q; return; }
    var lg = L.legalBids(s); if (lg.length) { ui.q = lg[0].q; ui.f = lg[0].f; }
  }
  function renderCtrl() {
    var s = G, my = s.turn === 'p' && !s.over && !ui.busy, lb = L.lastBid(s), T = L.total(s);
    clampSel();
    $('q-val').textContent = ui.q;
    $('q-minus').disabled = !my || ui.q <= 1 || !L.isLegalBid(s, { q: ui.q - 1, f: ui.f }) && !anyFaceLegal(ui.q - 1);
    $('q-plus').disabled = !my || ui.q >= T;
    var fh = '';
    for (var f = 1; f <= 6; f++) fh += '<button data-f="' + f + '" class="' + (f === ui.f ? 'sel' : '') + '"' + (!my || !L.isLegalBid(s, { q: ui.q, f: f }) ? ' disabled' : '') + ' aria-label="' + f + '点">' + dieHTML(f) + '</button>';
    $('faces').innerHTML = fh;
    $('cards').innerHTML = ui.cards.map(function (c, i) {
      return '<button class="card' + (ui.card === i ? ' sel' : '') + '" data-i="' + i + '"' + (my ? '' : ' disabled') + '>' + toneTag(c.tone) + '<br>' + esc(c.text) + '</button>';
    }).join('');
    $('free-wrap').classList.toggle('hidden', !AI.isCloud());
    $('free-text').disabled = !my;
    var legal = L.isLegalBid(s, { q: ui.q, f: ui.f });
    $('btn-bid').disabled = !my || !legal;
    $('btn-bid').textContent = legal ? '叫 ' + ui.q + ' 个 ' + ui.f : '叫！';
    $('btn-ch').disabled = !my || !lb;
    $('btn-peek').disabled = !my || s.peekUsed;
    $('btn-peek').textContent = s.peekUsed ? '盯眼 ×0' : '盯眼 ×1';
  }
  function anyFaceLegal(q) { for (var f = 1; f <= 6; f++) if (L.isLegalBid(G, { q: q, f: f })) return true; return false; }
  function setStatus(t) { $('status').textContent = t || ''; }
  function say(html) { $('opp-say').innerHTML = html; }

  function newCards() {
    ui.cards = L.drawCards(G, ui.uiRng);
    ui.cards.push({ tone: '沉默', text: L.PLAYER_CARDS['沉默'][ui.uiRng.int(L.PLAYER_CARDS['沉默'].length)] });
    if (ui.cards.filter(function (c) { return c.tone === '沉默'; }).length > 1) ui.cards.pop();
    ui.card = null;
  }

  // ---------- 流程 ----------
  function newGame(seed) {
    G = L.newGame({ seed: seed == null ? (Date.now() & 0x7fffffff) : seed });
    ui.busy = false; ui.lastFree = null; $('opp-avatar').classList.remove('think');
    $('opp-avatar').textContent = '?'; $('opp-name').textContent = '对面的陌生人'; $('opp-persona').textContent = '性格：？？？';
    say('<span class="dim">（陌生人把骰盅往桌上一扣，示意你坐下）</span>');
    startRoundUI();
  }
  function startRoundUI() {
    newCards(); ui.q = Math.min(2, L.total(G)); ui.f = 2;
    render();
    if (G.turn === 'a') return aiTurn();
    setStatus('第 ' + G.round + ' 轮，你先叫。');
  }
  function playerLine() {
    var free = $('free-text').value.trim();
    if (AI.isCloud() && free) { ui.lastFree = free; $('free-text').value = ''; return { tone: L.classifyLocal(free), line: free, free: true }; }
    ui.lastFree = null;
    var c = ui.cards[ui.card == null ? ui.cards.length - 1 : ui.card];
    return { tone: c.tone, line: c.text };
  }
  function playerBid() {
    if (ui.busy || G.turn !== 'p') return;
    var pl = playerLine();
    var r = L.act(G, 'p', { type: 'bid', q: ui.q, f: ui.f, tone: pl.tone, line: pl.line });
    if (!r.ok) { setStatus(r.error); return; }
    newCards(); render(); aiTurn();
  }
  function playerChallenge() {
    if (ui.busy || G.turn !== 'p') return;
    var pl = playerLine();
    var r = L.act(G, 'p', { type: 'challenge', tone: pl.tone, line: pl.line });
    if (!r.ok) { setStatus(r.error); return; }
    showReveal(r.result);
  }
  function playerPeek() {
    var pk = L.peek(G); if (!pk) return;
    setStatus('你盯着它的手……瞥见一颗 ' + pk.val + ' 点。');
    render();
  }

  function aiTurn() {
    if (G.over || G.turn !== 'a') return Promise.resolve();
    ui.busy = true; $('opp-avatar').classList.add('think');
    setStatus(AI.isCloud() ? 'AI 思考中…（云端 ' + AI.settings.model + '）' : 'AI 思考中…');
    say('<span class="dim">（它盯着你看了一会儿……）</span>');
    render();
    var g0 = G, dec = L.aiDecide(G);
    var lastP = L.lastBid(G), freeText = lastP && lastP.who === 'p' ? ui.lastFree : null;
    var p = AI.decide({
      messages: L.buildLinePrompt(G, dec, freeText),
      parse: function (x) { return L.parseLineReply(x, dec); },
      local: function () { return { line: dec.line, playerTone: null }; },
      temperature: 0.9, max_tokens: 120, timeoutMs: 12000
    });
    return Promise.all([p, wait(ui.fast ? 0 : 500 + ui.uiRng.int(700))]).then(function (arr) {
      var res = arr[0];
      if (G !== g0) return; // 期间已开新局：丢弃过期的 AI 行动
      // 云端给玩家自由台词判了语气：修正记录（只影响 AI 建模，已做枚举校验）
      if (res.value.playerTone && freeText && lastP) lastP.tone = res.value.playerTone;
      var line = res.value.line;
      ui.busy = false; $('opp-avatar').classList.remove('think');
      var r = L.act(G, 'a', { type: dec.type, q: dec.q, f: dec.f, tone: dec.tone, line: line, src: res.source });
      if (!r.ok) { setStatus('AI 出错：' + r.error); return; }
      if (dec.type === 'challenge') {
        say(esc(line) + ' ' + toneTag('开') + srcTag(res.source) + '<br><span class="bidtxt">开！</span>');
        return showReveal(r.result);
      }
      say(esc(line) + ' ' + toneTag(dec.tone) + srcTag(res.source) + '<br><span class="bidtxt">「' + dec.q + ' 个 ' + dec.f + '」</span>');
      ui.q = dec.q; ui.f = dec.f; clampSel();
      setStatus('轮到你：加注，还是开？');
      render();
    });
  }

  function showReveal(r) {
    var s = G, P = s.persona, b = r.bid;
    var aiWon = r.loser === 'p';
    var react = L.reactLine(s, aiWon);
    function hand(arr) { return arr.map(function (v) { return dieHTML(v, (v === b.f || (s.wild && b.f !== 1 && v === 1)) ? 'hit' : 'dim'); }).join(''); }
    var who = function (w) { return w === 'p' ? '你' : '对手'; };
    var aiBids = r.bids.filter(function (x) { return x.who === 'a'; });
    var h = '<div class="reveal"><h2>开骰！</h2>' +
      '<p>' + who(r.challenger) + '开了' + who(b.who) + '的「' + b.q + ' 个 ' + b.f + '」</p>' +
      '<div class="rv-row"><span class="rv-lab">你的骰子</span>' + hand(r.hands.p) + '</div>' +
      '<div class="rv-row"><span class="rv-lab">对手的骰子</span>' + hand(r.hands.a) + '</div>' +
      '<p>场上共有 <b class="acc">' + r.count + '</b> 个 ' + b.f + (s.wild && b.f !== 1 ? '（含万能 1）' : '') + '，叫的是 ' + b.q + ' 个 → ' + (r.bidTrue ? '叫价成立' : '叫价不成立') + '</p>' +
      '<div class="verdict ' + (aiWon ? 'bad' : 'good') + '">' + (aiWon ? '你掉了 1 颗骰子' : '对手掉了 1 颗骰子') + '</div>' +
      '<div class="bubble"><span class="who">对手</span><br>' + esc(react) + '</div>' +
      (aiBids.length ? '<div class="bidlist"><b class="small">这轮它说过的话（揭骰后真相）：</b>' + aiBids.map(function (x) {
        return '<p>「' + esc(x.line) + '」' + toneTag(x.tone) + ' → ' + x.q + '×' + x.f + '<span class="flag ' + (x.bluff ? 'b' : 'h') + '">' + (x.bluff ? '它在吹' : '有底气') + '</span></p>';
      }).join('') + '</div>' : '') +
      (r.notes && r.notes.length ? '<div class="notes">' + r.notes.map(function (n) { return '<p>它在小本本上记了一笔：' + esc(n) + '</p>'; }).join('') + '</div>' : '') +
      '<div class="acts"><button class="primary" id="rv-next">' + (r.gameOver ? '看结局' : '下一轮') + '</button></div></div>';
    openModal(h);
    var done = new Promise(function (res) {
      $('rv-next').onclick = function () { closeModal(); if (r.gameOver) showEnd(); else startRoundUI(); res(); };
    });
    render();
    if (ui.fast) $('rv-next').click();
    return done;
  }

  function showEnd() {
    var s = G, P = s.persona, win = s.winner === 'p';
    $('opp-avatar').textContent = P.avatar; $('opp-name').textContent = P.who; $('opp-persona').textContent = '性格：' + P.name;
    var rows = L.TONES.map(function (t) {
      var x = s.stats.aiTone[t]; return '<tr><td>' + toneTag(t) + '</td><td>' + x.n + '</td><td>' + (x.n ? Math.round(x.bluff / x.n * 100) + '%' : '-') + '</td><td>' + Math.round(L.toneBluffRate(s, t) * 100) + '%</td></tr>';
    }).join('');
    var pbr = s.stats.pBids ? Math.round(s.stats.pBluffs / s.stats.pBids * 100) : 0;
    var h = '<h2>' + (win ? '你赢了！' : '你输了。') + '</h2>' +
      '<div class="persona-card"><b>对手是「' + P.who + '」——' + P.name + '</b><br><span class="small">' + esc(P.desc) + '</span></div>' +
      '<p class="small">它这局叫了 ' + s.stats.aiBids + ' 次，其中 ' + s.stats.aiBluffs + ' 次是在吹（' + (s.stats.aiBids ? Math.round(s.stats.aiBluffs / s.stats.aiBids * 100) : 0) + '%）。你叫了 ' + s.stats.pBids + ' 次，吹了 ' + s.stats.pBluffs + ' 次（' + pbr + '%）；它估计你的吹牛率约 ' + Math.round(L.playerBluffRate(s) * 100) + '%。</p>' +
      '<table class="stat-tbl"><tr><th>语气</th><th>它说了</th><th>其中它在吹</th><th>它认为你此语气时在吹</th></tr>' + rows + '</table>' +
      (s.model.notes.length ? '<div class="notes">' + s.model.notes.map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('') + '</div>' : '') +
      '<div class="acts"><button class="primary" id="again">再来一局</button></div>';
    openModal(h);
    $('again').onclick = function () { closeModal(); newGame(); };
    render();
  }
  function openModal(h) { $('modal-body').innerHTML = h; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }

  // ---------- 事件 ----------
  function bind() {
    $('q-minus').onclick = function () { if (ui.q > 1) { ui.q--; if (!L.isLegalBid(G, { q: ui.q, f: ui.f })) { for (var f = 1; f <= 6; f++) if (L.isLegalBid(G, { q: ui.q, f: f })) { ui.f = f; break; } } renderCtrl(); render(); } };
    $('q-plus').onclick = function () { if (ui.q < L.total(G)) { ui.q++; render(); } };
    $('faces').onclick = function (e) { var b = e.target.closest('button[data-f]'); if (!b || b.disabled) return; ui.f = +b.dataset.f; render(); };
    $('cards').onclick = function (e) { var b = e.target.closest('button[data-i]'); if (!b) return; var i = +b.dataset.i; ui.card = ui.card === i ? null : i; renderCtrl(); };
    $('btn-bid').onclick = playerBid;
    $('btn-ch').onclick = playerChallenge;
    $('btn-peek').onclick = playerPeek;
    $('free-text').onkeydown = function (e) { if (e.key === 'Enter') playerBid(); };
    var how = $('howto');
    try { if (!localStorage.getItem('ux11.01.seen')) { how.open = true; localStorage.setItem('ux11.01.seen', '1'); } } catch (e) { how.open = true; }
    AI.mountToggle('#ai-toggle');
    AI.onChange(function () { if (G) renderCtrl(); });
  }

  // 冒烟：用本地 AI + 简单概率玩家自动打完一整局
  window.__smoke = async function () {
    var prevMode = AI.settings.mode; if (prevMode !== 'local') AI.setMode('local');
    ui.fast = true;
    newGame(12345);
    var prng = RNG.make(99), steps = 0;
    while (!G.over && steps++ < 400) {
      if (G.turn === 'p') {
        var a = L.simplePlayer(G, prng);
        if (a.type === 'challenge') { ui.card = 0; await playerChallenge(); }
        else { ui.q = a.q; ui.f = a.f; ui.card = prng.int(ui.cards.length); playerBid(); await Promise.resolve(); }
      }
      await new Promise(function (r) { setTimeout(r, 0); });
      await aiTurnIdle();
    }
    var out = { over: G.over, winner: G.winner, rounds: G.round, turns: G.stats.turns, persona: G.persona.id, notes: G.model.notes.length };
    ui.fast = false; closeModal(); if (prevMode !== 'local') AI.setMode(prevMode);
    newGame(); // 留一个干净新局给截图/玩家
    return out;
  };
  function aiTurnIdle() { return new Promise(function (r) { (function chk() { if (!ui.busy) r(); else setTimeout(chk, 5); })(); }); }

  bind();
  newGame();
})();
