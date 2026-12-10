/* 夜市砍价 · 界面层：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var SRC = { local: '本地', cloud: '云端', fallback: '回退本地', 'cloud+rule': '云端·规则改写' };

  var st, ui;
  function reset(seed) {
    st = L.newGame(seed);
    ui = { tactic: 'fault', offer: null, busy: false, sys: [] };
    $('#endModal').classList.add('hidden');
    render();
  }

  // ---------- 渲染 ----------
  function render() { renderHud(); renderStreet(); renderStall(); renderLog(); renderControls(); }

  function renderHud() {
    var inv = st.stalls.filter(function (s) { return s.status === 'bought'; });
    $('#hud').innerHTML =
      cell('钱袋', st.cash + '文') + cell('货', inv.length ? inv.map(function (s) { return s.icon; }).join('') : '—') +
      cell('更漏', Math.max(0, st.time) + '刻') + '<div><div class="k">风声</div><div class="v rumor">' + (st.rumor ? '🔥'.repeat(st.rumor) : '<span class="dim">平静</span>') + '</div></div>';
    function cell(k, v) { return '<div><div class="k">' + k + '</div><div class="v">' + v + '</div></div>'; }
  }
  function renderStreet() {
    var lab = { bought: '已买', walked: '翻脸', closeup: '收摊', skipped: '跳过', closed: '收摊' };
    $('#street').innerHTML = st.stalls.map(function (s, i) {
      var cls = 'st-chip' + (i === st.idx && !st.over ? ' now' : '') + (s.status === 'bought' ? ' bought' : s.status === 'walked' ? ' walked' : (lab[s.status] ? ' done' : ''));
      var t = s.status === 'bought' ? s.price + '文' : (lab[s.status] || (i === st.idx ? '眼前' : '第' + (i + 1) + '摊'));
      return '<div class="' + cls + '"><span class="ic">' + s.icon + '</span><span class="nm">' + t + '</span></div>';
    }).join('');
  }
  function renderStall() {
    var el = $('#stall');
    if (st.over) { el.innerHTML = '<div class="tip">夜深了，收货客在街口等你。</div>'; return; }
    var m = L.current(st), active = st.phase === 'haggle';
    var trail = m.log.filter(function (e) { return e.who === 'm' && e.ask != null; }).map(function (e) { return e.ask; });
    var uniq = trail.filter(function (x, i) { return i === 0 || x !== trail[i - 1]; });
    el.innerHTML =
      '<div class="stall-head"><div class="avatar">' + m.avatar + '</div><div><div class="stall-name">' + esc(m.name) + ' 的摊子 <span class="tag">第 ' + (st.idx + 1) + '/6 摊</span></div>' +
      '<div class="look">「' + esc(m.look) + '」</div></div></div>' +
      '<div class="goods"><span class="gi">' + m.icon + '</span><div><div class="gn">' + esc(m.good) + '</div><div class="gv">收货客行情（估）：' + m.lo + '~' + m.hi + ' 文</div></div></div>' +
      (active ?
        '<div class="ask-row"><div><div class="ask">' + m.A + '<small> 文 要价</small></div><div class="ask-trail">' +
        uniq.slice(0, -1).map(function (x) { return '<s>' + x + '</s>'; }).join('→') + '</div></div>' +
        '<div class="mood">他的底价、耐心、面子、心情<br>都写在他的话和动作里</div></div>' +
        dropNotes(m) +
        (m.wkRevealed ? '<div class="wk-badge">软肋已看穿：' + L.WEAK[m.weakness].name + '</div>' : '')
        :
        '<p class="dim" style="margin:6px 0">摊主正在吆喝。你钱袋里还有 <b class="acc">' + st.cash + '</b> 文，更漏剩 ' + st.time + ' 刻。' +
        (st.rumor ? '<br><span class="bad">风声在外：这条街的人对你更警惕了。</span>' : '') + '</p>' +
        '<div class="preview-actions"><button class="primary" id="btnEnter">上前砍价</button><button class="ghost" id="btnPass">不看了，下一摊</button></div>');
    if (!active) {
      $('#btnEnter').onclick = function () { L.enterStall(st); ui.offer = null; render(); };
      $('#btnPass').onclick = function () { L.leaveStall(st); afterStall(); };
    }
  }
  // 让步记录：每招让了几文（读人的原始素材）
  function dropNotes(m) {
    var out = [], prev = null, tac = null;
    m.log.forEach(function (e) {
      if (e.who === 'me') tac = e.tactic;
      else if (e.ask != null) { if (prev != null && tac) out.push(L.TAC[tac].icon + L.TAC[tac].name + ' <b>−' + (prev - e.ask) + '</b>'); prev = e.ask; }
    });
    return out.length ? '<div class="notes"><span class="dim">让步记录：</span>' + out.map(function (x) { return '<span class="note">' + x + '</span>'; }).join('') + '</div>' : '';
  }
  function renderLog() {
    var el = $('#log'), m = L.current(st), html = '';
    var logs = (m && st.phase === 'haggle') ? m.log : [];
    html += ui.sys.map(function (t) { return '<div class="bubble sys">' + t + '</div>'; }).join('');
    logs.forEach(function (e) {
      if (e.who === 'me') {
        html += '<div class="bubble me"><div class="who">你' + (e.offer ? ' · 出价 <b>' + e.offer + '</b> 文 · ' + L.TAC[e.tactic].icon + L.TAC[e.tactic].name : '') + '</div>' + esc(e.text || (e.accept ? '' : '（' + L.TAC[e.tactic].desc + '）')) + '</div>';
      } else {
        html += '<div class="bubble m"><div class="who">' + esc(m.name) + (e.hit ? '<span class="hit">戳中软肋</span>' : '') +
          '<span class="src ' + (e.src || '') + '">' + (SRC[e.src] || '本地') + '</span></div>' + esc(e.text) + '</div>';
      }
    });
    if (!html) html = '<div class="bubble sys">' + (st.over ? '一夜过去了。' : '走到摊前看看货，再决定砍不砍。') + '</div>';
    el.innerHTML = html;
    el.scrollTop = el.scrollHeight;
  }
  function renderControls() {
    var el = $('#controls');
    if (st.phase !== 'haggle' || st.over) { el.innerHTML = ''; return; }
    var m = L.current(st), maxO = Math.max(1, Math.min(st.cash, m.A));
    if (ui.offer == null) ui.offer = Math.max(1, Math.min(maxO, Math.round(m.A * 0.55)));
    ui.offer = Math.max(1, Math.min(maxO, ui.offer));
    el.innerHTML =
      '<div class="ctl">' +
      '<div class="offer-row"><button data-d="-5">−5</button><button data-d="-1">−1</button>' +
      '<input class="offer-num" id="offerNum" type="number" inputmode="numeric" min="1" max="' + maxO + '" value="' + ui.offer + '" aria-label="出价">' +
      '<button data-d="1">+1</button><button data-d="5">+5</button></div>' +
      '<input type="range" id="offerRange" min="1" max="' + maxO + '" value="' + ui.offer + '" aria-label="出价滑块">' +
      '<div class="presets">' + L.PRESETS.map(function (p) {
        var v = L.presetOffer(st, p.id);
        return '<button class="preset" data-p="' + p.id + '"' + (v > st.cash ? ' disabled title="钱不够"' : '') + '>' + p.name + '<b>' + v + '</b></button>';
      }).join('') + '</div>' +
      '<div class="tactics">' + L.TACTICS.map(function (t) {
        return '<button class="tac' + (t.id === ui.tactic ? ' sel' : '') + '" data-t="' + t.id + '"><span class="ti">' + t.icon + '</span>' + t.name + '</button>';
      }).join('') + '</div>' +
      '<div class="tac-desc">' + L.TAC[ui.tactic].icon + ' ' + L.TAC[ui.tactic].desc + '</div>' +
      '<input type="text" class="say" id="say" maxlength="60" placeholder="也可以自己说一句（可选）：如 这漆都掉了，还值这么多？">' +
      '<div class="act-row"><button class="primary" id="btnOffer">出价 ' + ui.offer + ' 文</button>' +
      '<button id="btnAccept"' + (st.cash < m.A ? ' disabled' : '') + '>按要价买</button><button class="ghost" id="btnLeave">不买了</button></div>' +
      '<div class="thinking" id="thinking"></div></div>';
    var num = $('#offerNum'), rng = $('#offerRange'), btn = $('#btnOffer');
    function setO(v) { ui.offer = Math.max(1, Math.min(maxO, Math.round(+v || 1))); num.value = rng.value = ui.offer; btn.textContent = '出价 ' + ui.offer + ' 文'; }
    el.querySelectorAll('[data-d]').forEach(function (b) { b.onclick = function () { setO(ui.offer + (+b.dataset.d)); }; });
    num.oninput = function () { setO(num.value); }; rng.oninput = function () { setO(rng.value); };
    el.querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { ui.tactic = b.dataset.t; renderControls(); }; });
    btn.onclick = function () { doOffer(ui.offer, ui.tactic, $('#say').value.trim()); };
    el.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { var v = L.presetOffer(st, b.dataset.p); setO(v); doOffer(v, ui.tactic, $('#say').value.trim()); }; });
    $('#say').onkeydown = function (e) { if (e.key === 'Enter') btn.onclick(); };
    $('#btnAccept').onclick = doAccept;
    $('#btnLeave').onclick = function () { L.leaveStall(st); ui.sys = ['你摆摆手离开了 ' + esc(m.name) + ' 的摊子。']; afterStall(); };
  }
  function setBusy(b) {
    ui.busy = b;
    document.querySelectorAll('#controls button, #controls input').forEach(function (x) { x.disabled = b; });
    var t = $('#thinking'); if (t) { t.textContent = b ? '商贩琢磨中' : ''; t.className = 'thinking' + (b ? ' on' : ''); }
  }

  // ---------- 动作 ----------
  function doOffer(offer, chip, text, forceLocal) {
    if (ui.busy) return Promise.resolve();
    var err = L.validateOffer(st, offer, chip);
    if (err) { ui.sys = [err]; renderLog(); return Promise.resolve(); }
    var tactic = L.classifyText(text, chip);
    ui.sys = [];
    var m = L.current(st);
    setBusy(true);
    var p = forceLocal ? Promise.resolve({ value: L.localRespond(st, offer, tactic), source: 'local' }) :
      AI.decide({
        messages: L.buildPrompt(st, offer, tactic, text),
        parse: function (raw) { return L.parseCloud(st, offer, tactic, text, raw); },
        local: function () { return L.localRespond(st, offer, tactic); },
        temperature: 0.8, max_tokens: 220, timeoutMs: 12000
      });
    return p.then(function (r) {
      var d = r.value; d.src = r.source; d.playerText = text;
      if (d.issues && d.issues.length && window.console) console.info('[校验]', d.issues.join('；'));
      var res = L.applyDecision(st, offer, d);
      ui.busy = false;
      if (res.outcome === 'counter') { ui.offer = offer; render(); return; }
      var msg = { deal: '成交！' + res.price + ' 文买下 ' + m.icon + m.good + '。', walkout: m.name + ' 翻脸关门了。<span class="bad">风声传开——后面的摊主会更警惕。</span>', closeup: m.name + ' 没耐心了，收摊走人。', timeout: '更漏尽了，摊子都收了。' }[res.outcome];
      ui.sys = ['<b>' + esc(m.name) + '：</b>' + esc(res.line) + ' <span class="src ' + res.src + '">' + SRC[res.src] + '</span>', msg];
      afterStall();
    }).catch(function (e) { ui.busy = false; ui.sys = ['出错了：' + esc(e.message)]; render(); });
  }
  function doAccept() {
    var m = L.current(st), r = L.acceptAsk(st);
    if (r.error) { ui.sys = [r.error]; renderLog(); return; }
    ui.sys = ['<b>' + esc(m.name) + '：</b>' + esc(r.line), '按要价 ' + r.price + ' 文买下 ' + m.icon + m.good + '。'];
    afterStall();
  }
  function afterStall() { ui.offer = null; render(); if (st.over) showEnd(); }

  function showEnd() {
    var f = L.settle(st), R = f.rating;
    var lab = { bought: '买下', walked: '翻脸关门', closeup: '耐心耗尽收摊', skipped: '没买', closed: '已收摊', pending: '没去' };
    var rows = st.stalls.map(function (s) {
      var P = L.PERSONAS[s.persona], W = L.WEAK[s.weakness];
      return '<tr><td>' + s.icon + esc(s.good) + '<br><span class="dim">' + esc(s.name) + '</span></td><td>' + P.name + (s.pad ? '·<b class="bad">宰客</b>' : '·实价') + '<br><span class="dim">' + W.name + '</span></td>' +
        '<td>' + (s.A0 != null ? s.A0 : '—') + ' / <b>' + s.F + '</b></td><td>' + (s.status === 'bought' ? s.price + ' → ' + s.resale : lab[s.status] || s.status) + '</td></tr>';
    }).join('');
    var tip = f.overpay == null ? '一件没买，钱是保住了，可倒爷不就是靠买卖吗？' :
      f.overpay < 0.12 ? '你几乎每件都砍到了底价附近——真会读人。' :
      f.overpay < 0.3 ? '砍得不错，不过看看上表：有几摊比底价多付了不少。' : '你付的价比底价高出一截。留意报价时的神态（"眼珠一转"多半是宰客），和他对你出价的反应。';
    if (st.stats.insults) tip += ' 你有 ' + st.stats.insults + ' 次出价让人觉得受辱——实价摊经不起狠砍。';
    $('#endBody').innerHTML =
      '<div class="end-title">' + R.name + '</div><p class="end-total">夜末资产 <b class="acc">' + f.total + '</b> 文（现钱 ' + f.cash + ' + 收货客 ' + f.resale + '）· 利润 ' + (f.profit >= 0 ? '+' : '') + f.profit + '</p>' +
      '<p class="dim" style="text-align:center;margin:0">' + R.desc + '</p>' +
      '<table class="reveal"><tr><th>货 / 摊主</th><th>性格 / 软肋</th><th>开价 / 底价</th><th>你的结果（买价→收货价）</th></tr>' + rows + '</table>' +
      '<p class="tip">' + tip + ' 看穿软肋 ' + st.stats.hits + ' 次，翻脸 ' + st.stats.walkouts + ' 次，交涉 ' + st.stats.rounds + ' 轮。</p>' +
      '<div class="end-actions"><button class="primary" id="btnAgain">再来一局</button><button class="ghost" id="btnSame">同一条街再来</button></div>';
    $('#endModal').classList.remove('hidden');
    $('#btnAgain').onclick = function () { reset(); };
    var seed = st.seed; $('#btnSame').onclick = function () { reset(seed); };
  }

  // ---------- 冒烟：本地 AI 自动打完整局（走真实 UI 动作路径） ----------
  window.__smoke = async function () {
    reset(20261211);
    var botRng = window.RNG.make(7), mem = {}, last = null, guard = 0;
    while (!st.over && guard++ < 300) {
      if (st.phase === 'street') { L.enterStall(st); mem.stall = {}; last = null; render(); continue; }
      var a = L.botSimple(L.observe(st), mem, botRng, last);
      if (a.act === 'accept' && st.cash >= L.current(st).A) doAccept();
      else if (a.act === 'offer') {
        var o = Math.max(1, Math.min(st.cash, Math.round(a.offer)));
        if (L.validateOffer(st, o, a.tactic)) { L.leaveStall(st); afterStall(); }
        else await doOffer(o, a.tactic, guard % 4 === 0 ? '这漆都掉了，再便宜点' : '', true);
      } else { L.leaveStall(st); afterStall(); }
    }
    var f = L.settle(st);
    var out = { over: st.over, total: f.total, rating: f.rating.name, rounds: st.stats.rounds, bought: f.bought, steps: guard };
    // 留一局在进行中的画面给截图
    reset(20261212); L.enterStall(st); render();
    await doOffer(Math.round(L.current(st).A * 0.6), 'praise', '', true);
    return out;
  };

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  var det = $('#rules');
  try { if (!localStorage.getItem('bazaar.seen')) { det.open = true; localStorage.setItem('bazaar.seen', '1'); } } catch (e) { det.open = true; }
  reset();
})();
