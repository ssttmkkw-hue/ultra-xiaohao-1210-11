/* 05-undercover UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var SRC = { local: '本地', cloud: '云端', fallback: '云端失败→本地', human: '' };
  var st = null, log = [], busy = false, instant = false, gen = 0, lastVotes = null, err = '';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function P(id) { return st.players[id]; }
  function nm(id) { return id === 0 ? '你' : P(id).name; }
  function srcTag(s) { return s && SRC[s] ? '<span class="src">' + SRC[s] + '</span>' : ''; }
  function wait(ms) { return instant ? Promise.resolve() : new Promise(function (r) { setTimeout(r, ms); }); }

  function newGame(opts) {
    gen++; running = null; st = L.newGame(opts || {}); log = []; busy = false; lastVotes = null; err = '';
    log.push({ t: 'rd', text: '第 1 轮 · 描述（试探轮：投票只亮票不淘汰）' });
    render(); advance();
  }

  // ---------- 渲染 ----------
  function renderMe() {
    var me = P(0);
    $('#me').innerHTML = '<div class="row"><div class="grow"><div class="small dim">你的词</div><div class="myword">' + esc(me.word) + '</div></div>' +
      '<div><span class="role ' + me.role + '">' + (me.role === 'spy' ? '🕵️ 你是卧底' : '🙂 你是平民') + '</span>' +
      '<div class="small dim" style="margin-top:4px">' + (me.role === 'spy' ? '别人的词和你相近但不同——先听再说，往两边都沾的说。撑过第 2 轮的投票才有翻盘猜词权。' : '找出那个词不一样的人。别说太直白，卧底在偷听。') + '</div></div></div>' +
      '<div class="small dim">第 ' + st.round + ' / ' + st.maxRounds + ' 轮 · 存活 ' + L.alive(st).length + ' 人' + (me.alive ? '' : ' · <b class="bad">你已出局（旁观）</b>') + '</div>';
  }
  function renderSeats() {
    var r = L.cur(st), turn = st.phase === 'describe' ? L.pendingDescriber(st) : st.phase === 'discuss' ? L.pendingTalker(st) : -1;
    var tally = {}; if (lastVotes) Object.keys(lastVotes).forEach(function (k) { var v = lastVotes[k]; tally[v] = (tally[v] || 0) + 1; });
    $('#seats').innerHTML = st.players.map(function (p) {
      var d = r.descs.filter(function (x) { return x.pid === p.id; })[0];
      var reveal = st.phase === 'over';
      return '<div class="seat' + (p.id === turn ? ' turn' : '') + (p.alive ? '' : ' dead') + '">' +
        (tally[p.id] ? '<span class="votes">' + tally[p.id] + '</span>' : '') +
        '<div class="av" style="background:' + p.color + '">' + esc(p.name.slice(-1)) + '</div>' +
        '<div class="nm">' + esc(p.name) + '</div><div class="tg">' + (p.human ? '玩家' : esc(p.persona.tag)) + (reveal ? ' · ' + (p.role === 'spy' ? '🕵️' : '') + esc(p.word) : '') + '</div>' +
        (d ? '<div class="said">「' + esc(d.text) + '」</div>' : '') + '</div>';
    }).join('');
  }
  function renderLog() {
    var el = $('#log');
    el.innerHTML = log.map(function (e) {
      if (e.t === 'rd') return '<div class="ev rd">' + esc(e.text) + '</div>';
      if (e.t === 'sys') return '<div class="ev sys">' + esc(e.text) + '</div>';
      if (e.t === 'out') return '<div class="ev out">' + esc(e.text) + '</div>';
      return '<div class="ev"><span class="n" style="color:' + P(e.pid).color + '">' + esc(nm(e.pid)) + '</span>' + esc(e.text) + srcTag(e.src) + '</div>';
    }).join('');
    el.scrollTop = el.scrollHeight;
  }
  function renderAct() {
    var el = $('#act'), me = P(0);
    if (st.phase === 'over') return renderOver();
    if (busy) { el.innerHTML = '<div class="thinking">🤔 ' + esc(busy) + '</div>'; return; }
    if (st.phase === 'describe' && L.pendingDescriber(st) === 0) {
      var cards = L.playerCards(st);
      el.innerHTML = '<h3>轮到你描述「' + esc(me.word) + '」</h3><div class="small dim">选一张卡，或自己写一句。卡片不一定都适合你的词——自己判断。</div><div class="cards">' +
        cards.map(function (c, i) { return '<button data-i="' + i + '">' + (c.echo ? '<span class="b">↩ 附和别人说过的</span>' : c.bold ? '<span class="b">🎲 大胆推测平民词</span>' : '') + esc(c.text) + '</button>'; }).join('') +
        '</div><div class="freed"><input type="text" id="free" maxlength="15" placeholder="自己写（≤15 字，不能出现词本身）"><button class="primary" id="sendf">说</button></div><div class="err">' + esc(err) + '</div>';
      el.querySelectorAll('[data-i]').forEach(function (b) { b.onclick = function () { var c = cards[+b.dataset.i]; humanDescribe({ attrId: c.attrId, text: c.text }); }; });
      $('#sendf').onclick = function () { humanFree($('#free').value); };
      $('#free').onkeydown = function (e) { if (e.key === 'Enter') humanFree($('#free').value); };
      return;
    }
    if (st.phase === 'discuss' && L.pendingTalker(st) === 0) {
      var cs = L.alive(st).filter(function (p) { return p.id !== 0; });
      el.innerHTML = '<h3>讨论：你最怀疑谁？</h3><div class="small dim">你的表态会影响 AI 的判断——也会让被你点名的人记仇。</div><div class="pick">' +
        cs.map(function (p) { return '<button data-s="' + p.id + '">' + esc(p.name) + '</button>'; }).join('') + '<button data-s="-1" class="ghost">先不表态</button></div>';
      el.querySelectorAll('[data-s]').forEach(function (b) { b.onclick = function () { humanTalk(+b.dataset.s); }; });
      return;
    }
    if (st.phase === 'vote' && me.alive && L.voters(st).indexOf(0) >= 0) {
      var r = L.cur(st), vc = L.voteCandidates(st, 0);
      el.innerHTML = '<h3>' + (r.pk ? '平票加赛：在 ' + r.pk.map(nm).join('、') + ' 中再投一次' : '投票：投出你认为的卧底') + (st.round === 1 && !r.pk ? '（试探票，不淘汰）' : '') + '</h3><div class="pick">' +
        vc.map(function (id) { return '<button class="danger" data-v="' + id + '">' + esc(nm(id)) + '</button>'; }).join('') + '</div>';
      el.querySelectorAll('[data-v]').forEach(function (b) { b.onclick = function () { doVote(+b.dataset.v); }; });
      return;
    }
    if (st.phase === 'guess' && st.spyId === 0) {
      el.innerHTML = '<h3>你被投出了——猜平民词翻盘！</h3><div class="pick">' + st.guessOptions.map(function (w) { return '<button class="primary" data-w="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '</div>';
      el.querySelectorAll('[data-w]').forEach(function (b) { b.onclick = function () { L.commitGuess(st, b.dataset.w, 'human'); afterGuess(); advance(); }; });
      return;
    }
    el.innerHTML = '<div class="dim">……</div>';
  }
  function renderOver() {
    var me = P(0), win = (st.winner === 'spy') === (me.role === 'spy');
    var rv = L.reveal(st);
    $('#act').innerHTML = '<div class="reveal"><div class="big-res ' + (win ? 'good' : 'bad') + '">' + (win ? '🎉 你赢了' : '💀 你输了') + '</div>' +
      '<p class="center">' + esc(st.endReason) + '</p><p>平民词 <b class="acc">' + esc(st.civWord) + '</b> · 卧底词 <b class="bad">' + esc(st.spyWord) + '</b> · 卧底是 <b>' + esc(nm(st.spyId)) + '</b></p>' +
      '<h3>AI 们的心里话</h3>' + rv.map(function (a) {
        return '<div class="who"><b style="color:' + P(a.id).color + '">' + esc(a.name) + '</b><span>' + esc(a.tag) + ' · ' + (a.role === 'spy' ? '🕵️ 卧底' : '平民') + '（' + esc(a.word) + '）</span>' +
          (a.onYou ? '<span class="dim">对你</span><span>' + esc(a.onYou) + '</span>' : '') +
          (a.spyNote ? '<span class="dim">卧底心思</span><span>' + esc(a.spyNote) + '</span>' : '') +
          (a.rank.length ? '<span class="dim">怀疑排行</span><span>' + a.rank.map(function (x) { return esc(x.name) + ' ' + x.v; }).join(' › ') + '</span>' : '') +
          (a.thoughts.length ? '<span class="dim">念头</span><span>' + a.thoughts.map(esc).join('<br>') + '</span>' : '') + '</div>';
      }).join('') + '<div class="pick"><button class="primary" id="again">再来一局 🔄</button><button id="asspy">指定我当卧底</button></div></div>';
    $('#again').onclick = function () { newGame(); window.scrollTo(0, 0); };
    $('#asspy').onclick = function () { newGame({ role: 'spy' }); window.scrollTo(0, 0); };
  }
  function render() { renderMe(); renderSeats(); renderLog(); renderAct(); }

  // ---------- 玩家动作 ----------
  function humanDescribe(d) {
    if (busy || L.pendingDescriber(st) !== 0) return;
    err = '';
    var rec = L.commitDescribe(st, 0, d, 'human');
    log.push({ pid: 0, text: '「' + rec.text + '」', src: 'human' });
    advance();
  }
  function humanFree(text) {
    if (busy) return;
    var c = L.classifyText(st, 0, text);
    if (!c.ok) { err = c.err; renderAct(); return; }
    if (!AI.isCloud() || c.side !== 'X') return humanDescribe({ attrId: c.attrId, text: c.text, side: c.side, c: c.c });
    // 词库匹配不上 → 云端裁判判断这句话更像哪个词
    busy = '裁判在判断你这句话……'; renderAct();
    var g = gen;
    AI.decide({
      messages: L.buildJudgePrompt(st, c.text), parse: function (t) { return L.parseJudge(st, t, c.text); },
      local: function () { return { attrId: c.attrId, text: c.text, side: c.side, c: c.c }; }, temperature: 0.2, max_tokens: 60, timeoutMs: 12000
    }).then(function (r) { if (g !== gen) return; busy = false; humanDescribe(r.value); });
  }
  function humanTalk(s) {
    if (busy || L.pendingTalker(st) !== 0) return;
    var rec = L.commitTalk(st, 0, { suspect: s >= 0 ? s : null, line: s >= 0 ? '我怀疑' + nm(s) + '。' : '我先听听。' }, 'human');
    log.push({ pid: 0, text: rec.line, src: 'human' });
    advance();
  }
  function doVote(v) {
    var res = L.castVotes(st, v);
    lastVotes = res.votes;
    var txt = Object.keys(res.votes).map(function (k) { return nm(+k) + '→' + nm(res.votes[k]); }).join('，');
    log.push({ t: 'sys', text: (res.pk ? '加赛票：' : '投票：') + txt });
    if (res.warmup) log.push({ t: 'sys', text: '试探票结束：票最多的是 ' + res.top.map(nm).join('、') + '。本轮不淘汰。' });
    else if (res.eliminated != null) log.push({ t: 'out', text: nm(res.eliminated) + ' 被投出局。' + (res.eliminated === st.spyId ? '——TA 就是卧底！' : 'TA 不是卧底。') });
    else if (res.pkList) log.push({ t: 'sys', text: '平票！' + res.pkList.map(nm).join(' 和 ') + ' 进入加赛。' });
    else if (res.noOne) log.push({ t: 'sys', text: '再次平票，本轮无人出局。' });
    roundBanner();
    advance();
  }
  function afterGuess() {
    log.push({ t: 'sys', text: nm(st.spyId) + ' 猜平民词：「' + st.guess.word + '」' + (st.guess.correct ? '——猜中了！' : '——猜错了。') });
  }
  var bannerRound = 1;
  function roundBanner() {
    if (st.phase === 'describe' && st.round !== bannerRound) { bannerRound = st.round; lastVotes = null; log.push({ t: 'rd', text: '第 ' + st.round + ' 轮 · 描述' }); }
  }

  // ---------- AI 推进 ----------
  var running = null;
  function advance() {
    if (running) return running;
    var g = gen;
    render();
    var me = step().then(function () { if (running === me) running = null; }, function (e) { if (running === me) running = null; console.error(e); });
    running = me;
    return running;
    function step() {
      if (g !== gen) return Promise.resolve();
      roundBanner();
      if (st.phase === 'over') { busy = false; render(); return Promise.resolve(); }
      if (st.phase === 'describe') {
        var d = L.pendingDescriber(st);
        if (d === 0) { busy = false; render(); return Promise.resolve(); }
        if (d < 0) return Promise.resolve();
        busy = nm(d) + ' 在想怎么描述……'; render();
        return wait(450).then(function () {
          return AI.decide({ messages: AI.isCloud() ? L.buildDescribePrompt(st, d) : null, parse: function (t) { return L.parseDescribe(st, d, t); },
            local: function () { return L.localDescribe(st, d); }, temperature: 0.9, max_tokens: 120, timeoutMs: 12000 });
        }).then(function (r) {
          if (g !== gen) return;
          var rec = L.commitDescribe(st, d, r.value, r.source);
          log.push({ pid: d, text: rec.line || rec.text, src: r.source });
          if (st.phase === 'discuss') log.push({ t: 'rd', text: '讨论' });
          return step();
        });
      }
      if (st.phase === 'discuss') {
        var t = L.pendingTalker(st);
        if (t === 0) { busy = false; render(); return Promise.resolve(); }
        busy = nm(t) + ' 在组织语言……'; render();
        // 指认谁、为什么由本地语义层决定（plan）；云端只把它说成一句符合性格的话（泄词/改指别人 → 回退本地模板）
        var plan = L.localTalk(st, t);
        return wait(450).then(function () {
          return AI.decide({ messages: AI.isCloud() ? L.buildTalkPrompt(st, t, plan) : null, parse: function (x) { return L.parseTalk(st, t, x, plan); },
            local: function () { return plan; }, temperature: 0.9, max_tokens: 150, timeoutMs: 12000 });
        }).then(function (r) {
          if (g !== gen) return;
          var rec = L.commitTalk(st, t, r.value, r.source);
          log.push({ pid: t, text: rec.line + (rec.suspect != null ? '（指认 ' + nm(rec.suspect) + '）' : ''), src: r.source });
          return step();
        });
      }
      if (st.phase === 'vote') {
        if (P(0).alive && L.voters(st).indexOf(0) >= 0) { busy = false; render(); return Promise.resolve(); }
        busy = '大家在投票……'; render();
        return wait(500).then(function () { if (g !== gen) return; busy = false; doVoteNoHuman(); return step(); });
      }
      if (st.phase === 'guess') {
        if (st.spyId === 0) { busy = false; render(); return Promise.resolve(); }
        busy = nm(st.spyId) + ' 是卧底，正在猜平民词翻盘……'; render();
        return wait(500).then(function () {
          return AI.decide({ messages: AI.isCloud() ? L.buildGuessPrompt(st) : null, parse: function (x) { return L.parseGuess(st, x); },
            local: function () { return L.localGuess(st); }, temperature: 0.5, max_tokens: 60, timeoutMs: 12000 });
        }).then(function (r) { if (g !== gen) return; L.commitGuess(st, r.value, r.source); busy = false; afterGuess(); return step(); });
      }
      return Promise.resolve();
    }
  }
  function doVoteNoHuman() {
    // 玩家已出局或不在加赛投票人中
    var res = L.castVotes(st, null);
    lastVotes = res.votes;
    log.push({ t: 'sys', text: (res.pk ? '加赛票：' : '投票：') + Object.keys(res.votes).map(function (k) { return nm(+k) + '→' + nm(res.votes[k]); }).join('，') });
    if (res.warmup) log.push({ t: 'sys', text: '试探票结束：票最多的是 ' + res.top.map(nm).join('、') + '。' });
    else if (res.eliminated != null) log.push({ t: 'out', text: nm(res.eliminated) + ' 被投出局。' + (res.eliminated === st.spyId ? '——TA 就是卧底！' : 'TA 不是卧底。') });
    else if (res.pkList) log.push({ t: 'sys', text: '平票！' + res.pkList.map(nm).join(' 和 ') + ' 进入加赛。' });
    else if (res.noOne) log.push({ t: 'sys', text: '再次平票，本轮无人出局。' });
    roundBanner();
  }

  // ---------- 启动 ----------
  // 第三轮（评审 A5）：05 不再投入；云端模式在本页默认关闭（试玩者评分更低：fun 2.9 vs 3.6）。只改本页内存中的设置，不影响其他原型的开关。
  AI.settings.mode = 'local';
  AI.mountToggle('#ai-toggle');
  try { if (localStorage.getItem('ux11.05.seen')) $('#help').open = false; localStorage.setItem('ux11.05.seen', '1'); } catch (e) {}
  bannerRound = 1;
  newGame();

  // 冒烟：本地 AI + 玩家随机策略打完整局
  window.__smoke = async function () {
    var prev = AI.settings.mode; if (prev === 'cloud') AI.setMode('local');
    instant = true; bannerRound = 1; newGame({ seed: 20261211, role: 'civ' });
    var rng = window.RNG.make(5), guard = 0;
    while (st.phase !== 'over' && guard++ < 200) {
      await advance();
      if (st.phase === 'over') break;
      if (st.phase === 'describe' && L.pendingDescriber(st) === 0) { var c = rng.pick(L.playerCards(st)); humanDescribe({ attrId: c.attrId, text: c.text }); }
      else if (st.phase === 'discuss' && L.pendingTalker(st) === 0) { var cs = L.alive(st).filter(function (p) { return p.id !== 0; }); humanTalk(rng.pick(cs).id); }
      else if (st.phase === 'vote') doVote(rng.pick(L.voteCandidates(st, 0)));
      else if (st.phase === 'guess' && st.spyId === 0) { L.commitGuess(st, st.guessOptions[0], 'human'); afterGuess(); advance(); }
      await new Promise(function (r) { setTimeout(r, 0); });
    }
    var out = { over: st.phase === 'over', winner: st.winner, rounds: st.round, logLines: log.length, again: !!$('#again') };
    instant = false; if (prev === 'cloud') AI.setMode('cloud');
    bannerRound = 1; newGame({ seed: 7 });
    return out;
  };
})();
