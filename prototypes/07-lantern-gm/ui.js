/* 一盏灯下 · UI（v2：设定=受限规则效果；规则 GM / 会记人的 GM / 云端 GM）。只调用 GameLogic 的 API。 */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (id) { return document.getElementById(id); };
  var S = null, busy = false, fast = false, pending = null;
  var SRC = { local: '本地 GM', cloud: '云端 GM', fallback: '云端失败·回退本地' };
  var TIER = { full: '全成功', partial: '有代价的成功', fail: '失败' };
  var MEM_KEY = 'ux11.lantern.mem', MODE_KEY = 'ux11.lantern.gm';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var TAGNAMES = Object.keys(L.TAGS).map(function (t) { return L.TAGS[t]; });
  function tagMark(h) { return h.replace(/「([^」]{1,3})」/g, function (m, w) { return TAGNAMES.indexOf(w) >= 0 ? '<b class="tagw">' + w + '</b>' : m; }); }
  function src(s) { return '<span class="src">[' + (SRC[s] || s) + ']</span>'; }
  function wait(ms) { return fast ? Promise.resolve() : new Promise(function (r) { setTimeout(r, ms); }); }
  function loadMem() { try { return JSON.parse(localStorage.getItem(MEM_KEY) || 'null'); } catch (e) { return null; } }
  function saveMem(m) { try { localStorage.setItem(MEM_KEY, JSON.stringify(m)); } catch (e) {} }
  function gmMode() { return $('gmMode').value; }
  function cloudOn() { return AI.settings && AI.settings.mode === 'cloud'; }
  function gmLabel() { return (gmMode() === 'model' ? '会记人的' : '规则') + (cloudOn() ? '·云端' : '') + ' GM'; }

  function newGame() {
    var mode = gmMode();
    S = L.newGame((Date.now() ^ (Math.random() * 1e9)) >>> 0, { gm: mode === 'model' ? (cloudOn() ? 'cloud' : 'model') : 'rule', memory: mode === 'model' ? loadMem() : null });
    S._memSaved = false;
    $('log').innerHTML = '';
    $('result').classList.add('hidden');
    $('endModal').classList.add('hidden');
    logEntry('', '今晚掌灯的是<b>「' + L.PERSONAS[S.persona].name + '」</b>（' + gmLabel() + '）。你提着一盏油灯，走下了第一级台阶。' +
      (S.dcAdj ? ' <span class="dim">GM 根据你前几局的表现，把这局的难度调了 ' + (S.dcAdj > 0 ? '+' : '') + S.dcAdj + '。</span>' : ''));
    render();
  }

  // ---------- 渲染 ----------
  function render() {
    var r = S.room;
    $('oilNum').textContent = S.oil;
    var f = $('flame');
    f.classList.toggle('out', S.oil <= 0);
    f.style.setProperty('--s', Math.max(0.35, Math.min(1.15, 0.35 + S.oil / 10)).toFixed(2));
    document.body.classList.toggle('dark', S.oil <= 0 && !S.over);
    document.body.classList.toggle('low', S.oil > 0 && S.oil <= 2 && !S.over);
    var hp = ''; for (var i = 0; i < L.CFG.maxHp; i++) hp += i < S.hp ? '♥' : '<span class="dim">♡</span>';
    $('hp').innerHTML = hp;
    var ins = ''; for (var k = 0; k < L.CFG.maxInsight; k++) ins += k < S.insight ? '✦' : '<span class="dim">✧</span>';
    $('insight').innerHTML = ins;
    $('treasure').textContent = S.treasure;
    $('relicMark').classList.toggle('hidden', !S.relic);
    $('items').innerHTML = S.items.length ? S.items.map(function (i) { return '<span class="tag" title="' + L.tagNames(L.ITEMS[i].tags).join('/') + '">' + L.ITEMS[i].name + '<span class="dim small">·' + L.tagNames(L.ITEMS[i].tags).join('/') + '</span></span>'; }).join('') : '<span class="dim">空</span>';
    var d = '';
    for (var n = 1; n <= L.CFG.floors; n++) d += '<span class="' + (n < S.depth ? 'done' : n === S.depth ? 'cur' : '') + (n === L.CFG.floors ? ' relicf' : '') + '"></span>';
    $('depth').innerHTML = d + '<em>第 ' + S.depth + '/' + L.CFG.floors + ' 层</em>';
    var buffs = [];
    if (S.foreshadow) buffs.push('<span class="chip buff">伏笔：遗物厅怕' + L.TAGS[S.foreshadow.tag] + '（卡 ' + S.foreshadow.clev + '）</span>');
    if (S.ward) buffs.push('<span class="chip buff">护身：下次失败不掉血</span>');
    if (S.routeCost != null) buffs.push('<span class="chip buff">退路：回程 ' + S.routeCost + ' 油</span>');
    if (S.returnExtra) buffs.push('<span class="chip no">密道单向：回程 +' + S.returnExtra + ' 油</span>');
    if (S.dcAdj) buffs.push('<span class="chip gm">GM 难度 ' + (S.dcAdj > 0 ? '+' : '') + S.dcAdj + '</span>');
    $('buffs').innerHTML = buffs.join('');
    renderNotebook();

    $('floor').textContent = r.relic ? '最底层' : '第 ' + S.depth + ' 层';
    $('roomName').textContent = r.name;
    $('gmName').textContent = 'GM：' + L.PERSONAS[S.persona].name + ' · ' + gmLabel();
    $('roomDesc').innerHTML = tagMark(esc(r.desc)); // 第五轮：线索里的「做法名」与方案卡上的同一个词用同一个样式标出（所见即所用）
    var chips = r.revealed.map(function (t) { return '<span class="chip">弱点：' + L.TAGS[t] + '</span>'; });
    (r.observedResist || []).forEach(function (t) { chips.push('<span class="chip no">忌：' + L.TAGS[t] + '</span>'); });
    r.settings.forEach(function (t) { chips.push('<span class="chip set">设定：' + esc(t) + '</span>'); });
    (r.gmNotes || []).forEach(function (t) { chips.push('<span class="chip gm">GM ' + esc(t) + '</span>'); });
    if (r.gotInsight) chips.push('<span class="chip set">走到半程：灵感 +1</span>');
    $('chips').innerHTML = chips.join('');

    var inRoom = S.phase === 'room' && !S.over, between = S.phase === 'between' && !S.over;
    var fh = inRoom ? L.firstHint(S) : null;
    if (fh) { logEntry('', '💡 ' + esc(fh)); render(); return; }
    $('actRoom').classList.toggle('hidden', !inRoom);
    $('actBetween').classList.toggle('hidden', !between);
    if (inRoom) {
      $('dc').textContent = L.dcOf(S) + (S.observedHere ? '（观察 +2）' : '');
      $('darkWarn').classList.toggle('hidden', !L.isDark(S));
      $('cards').innerHTML = S.cards.map(function (c, i) {
        var k = c.setting ? '设定卡 · 巧妙度固定 ' + c.fixedClev : (c.item ? '用' + L.ITEMS[c.item].name + (L.ITEMS[c.item].consumable ? '（会用掉）' : '') + ' · ' : '') + '做法：' + L.tagStatus(S, c.tags || []);
        return '<button class="card' + (c.setting ? ' setcard' : '') + '" data-i="' + i + '"><span class="t">' + esc(c.text) + '</span><span class="k">' + tagMark(esc(k)) + '</span></button>';
      }).join('');
      $('btnObserve').disabled = S.observedHere;
      $('btnSet').disabled = !L.canSet(S);
      $('btnSet').textContent = '立设定（灵感 ' + S.insight + '）';
      // 第三轮（A4）：第一局第 1 层只看卡和自己写；立设定从第 2 层出现，并配一句话引导
      var firstFloor = S.depth === 1 && S.turns === 0 && !(S.mem && S.mem.games);
      $('btnSet').classList.toggle('hidden', firstFloor);
      $('rubric').innerHTML = '📏 ' + esc(L.RUBRIC) + (S.turns === 0 && !(S.mem && S.mem.games) ? '<br><span class="dim">' + esc(L.RUBRIC_EX) + '</span>' : '');
      $('coach').classList.toggle('hidden', !(S.turns === 0 && !(S.mem && S.mem.games)) && !(S.depth === 2 && L.canSet(S) && !S.settingLog.length && !(S.mem && S.mem.games)));
      $('coach').textContent = S.depth === 1 ? '💡 读描述猜这层怕什么，点一张方案卡（或自己写）。下面的公式就是 GM 的判分标准。' : '💡 新玩法：「立设定」——花 1 点灵感写一句关于地窖的事实，GM 会把它变成一条真规则（先给你看效果）。';
      $('btnRefill').classList.toggle('hidden', S.items.indexOf('oil') < 0);
      $('btnRelicLeave').classList.toggle('hidden', !(r.relic && S.history.some(function (h) { return h.depth === S.depth; })));
    }
    if (between) {
      var rc = L.returnCost(S);
      $('btnDown').textContent = S.depth + 1 >= L.CFG.floors ? '下到最底层：遗物厅' : '继续下行（第 ' + (S.depth + 1) + ' 层）';
      $('btnUp').textContent = '带着 ' + S.treasure + ' 财宝回地面';
      $('betweenHint').innerHTML = '现在回程要烧 <b>' + rc + '</b> 油' + (S.routeCost != null ? '（有退路）' : '（每 3 层 1 油' + (S.returnExtra ? '，密道 +' + S.returnExtra : '') + '）') + '，你有 ' + S.oil + ' 油。' +
        (S.oil < rc ? '<span class="bad"> 油不够，回程会在黑暗里摸索受伤。</span>' : '') +
        ' 越往下，回程越远；死在下面一无所有。';
    }
    setBusy(busy);
  }
  function renderNotebook() {
    var nb = $('notebook');
    if (S.gm === 'rule') { $('nbSum').textContent = '（规则 GM 不记人）'; $('nbLines').innerHTML = '<li>规则 GM 只按这一局的规则判，不看你以前怎么玩。</li>'; return; }
    var lines = L.memoryLines(S.mem, S);
    var ev = S.gmEvents.map(function (e) { var p = e.split(':'); return (p[0] === 'echo' ? '本局呼应了你以前的设定：' : '本局提防了你的老套路：') + L.TAGS[p[1]]; });
    $('nbSum').textContent = S.mem && S.mem.games ? '（已记住 ' + S.mem.games + ' 局）' : '（新玩家）';
    $('nbLines').innerHTML = lines.concat(ev).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    nb.classList.remove('hidden');
  }
  function setBusy(b) {
    busy = b;
    $('thinking').classList.toggle('hidden', !b);
    Array.prototype.forEach.call(document.querySelectorAll('#roomPanel button, #setModal button'), function (x) { if (b) x.disabled = true; });
    if (!b && S && !S.over) {
      Array.prototype.forEach.call(document.querySelectorAll('#roomPanel button, #setModal button'), function (x) { x.disabled = false; });
      if (S.phase === 'room') { $('btnObserve').disabled = S.observedHere; $('btnSet').disabled = !L.canSet(S); }
    }
    $('freeText').disabled = b; $('setText').disabled = b;
  }
  function logEntry(cls, html) {
    var p = document.createElement('div');
    p.className = 'entry ' + cls; p.innerHTML = html;
    $('log').insertBefore(p, $('log').firstChild);
  }

  // ---------- 行动 ----------
  async function play(plan) {
    if (busy || S.over || S.phase !== 'room') return;
    setBusy(true);
    var r;
    if (plan.fixedClev != null) r = { value: L.localJudge(S, plan), source: 'local' }; // 设定卡巧妙度由规则固定，不问 LLM
    else {
      try {
        r = await AI.decide({
          messages: L.buildJudgePrompt(S, plan),
          parse: function (t) { return L.parseJudge(t, S, plan); },
          local: function () { return L.localJudge(S, plan); },
          temperature: 0.7, max_tokens: 420
        });
      } catch (e) { r = { value: L.localJudge(S, plan), source: 'fallback' }; }
    }
    var j = r.value, roomName = S.room.name, depth = S.depth;
    var res = L.resolve(S, j, plan);
    var box = $('result');
    box.classList.remove('hidden');
    box.innerHTML = '<div class="judge"><span class="clev">巧妙度 ' + j.cleverness + '/3 → ' + L.bonusText(j.cleverness) + '</span>' + esc(j.comment) + src(r.source) + '</div>' +
      '<ul class="bd">' + (j.breakdown || []).map(function (b) { return '<li class="' + (b.d > 0 ? 'p' : b.d < 0 ? 'm' : 'z') + '">' + (b.d == null ? '' : b.d > 0 ? '+' + b.d : b.d < 0 ? '−' + (-b.d) : '±0') + ' ' + esc(b.t) + '</li>'; }).join('') + '</ul>' +
      '<div class="dice"><div class="die roll" id="die">?</div><span>d20 ' + (res.bonus >= 0 ? '+' : '') + res.bonus + ' 对比难度 ' + res.dc + '</span></div>';
    await wait(450);
    $('die').textContent = res.roll;
    box.querySelector('.dice').insertAdjacentHTML('beforeend', '<span>= ' + res.total + '</span><span class="tier ' + res.tier + '">' + TIER[res.tier] + '</span>');
    box.insertAdjacentHTML('beforeend', '<p class="narr">' + esc(res.narration) + '</p><div class="fx">' + esc(res.summary || '') + (res.dark ? ' · 黑暗中摸索 -1 生命' : '') + '</div>');
    logEntry(res.tier, '<b>第' + depth + '层 · ' + esc(roomName) + '</b>　你：' + esc(plan.text) + '<br>' + esc(j.comment) + '（巧妙度 ' + j.cleverness + '，d20=' + res.roll + '，' + TIER[res.tier] + '）' + src(r.source) + '<br>' + esc(res.narration) + ' <span class="dim">' + esc(res.summary) + '</span>');
    setBusy(false);
    render();
    if (res.ended) end(res.returnTrip);
    return res;
  }

  function onFree() {
    var t = $('freeText').value.trim();
    if (!t) { $('freeText').focus(); return; }
    $('freeText').value = '';
    return play(L.parseFreePlan(S, t));
  }

  function onObserve() {
    if (busy) return;
    var o = L.observe(S);
    if (o) logEntry('', '<b>观察</b>　' + esc(o.text) + src('local'));
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<p class="narr">' + esc(o ? o.text : '') + '</p>';
    render();
  }

  // ---------- 立设定：写一句 → GM 收编（预览）→ 确认 ----------
  function openSet() {
    if (!L.canSet(S) || busy) return;
    pending = null;
    $('setCards').innerHTML = L.settingCards(S).map(function (c) { return '<button data-t="' + esc(c.name) + '">「' + esc(c.name) + '」</button>'; }).join('');
    $('setText').value = '';
    $('setPreview').classList.add('hidden');
    $('setConfirm').classList.add('hidden');
    $('setModal').classList.remove('hidden');
  }
  async function compileSet(text) {
    if (!L.canSet(S) || busy) return null;
    setBusy(true);
    var r;
    try {
      r = await AI.decide({
        messages: L.buildSettingPrompt(S, text),
        parse: function (t) { return L.parseSetting(t, S, text); },
        local: function () { return L.localSetting(S, text); },
        temperature: 0.7, max_tokens: 260
      });
    } catch (e) { r = { value: L.localSetting(S, text), source: 'fallback' }; }
    setBusy(false);
    pending = { text: text, eff: r.value, source: r.source };
    var e = r.value;
    $('setPreview').classList.remove('hidden');
    $('setPreview').innerHTML = '<div><span class="kind">' + esc(L.KINDS[e.kind].name) + (e.tag ? '·' + L.TAGS[e.tag] : '') + '</span>' + src(r.source) + '</div>' +
      '<p class="narr">' + esc(e.narration) + '</p><ul class="preview-lines">' + e.lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    $('setConfirm').classList.remove('hidden');
    return pending;
  }
  function confirmSet() {
    if (!pending || !L.canSet(S) || busy) return null;
    var p = pending; pending = null;
    $('setModal').classList.add('hidden');
    var depth0 = S.depth;
    var res = L.applySetting(S, p.eff);
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<p class="narr">' + esc(p.eff.narration) + src(p.source) + '</p><div class="fx">' + esc(res.effects.join('；')) + '</div>';
    logEntry('set', '<b>第' + depth0 + '层 · 立设定</b>　「' + esc(p.text) + '」→ ' + esc(L.KINDS[p.eff.kind].name) + '<br>' + esc(p.eff.narration) + src(p.source) + '<br><span class="dim">' + esc(res.effects.join('；')) + '</span>');
    render();
    if (res.ended) end();
    return res;
  }

  function onDown() { if (busy) return; L.descend(S); $('result').classList.add('hidden'); render(); window.scrollTo({ top: $('roomPanel').offsetTop - 8, behavior: fast ? 'auto' : 'smooth' }); }
  function onUp() { if (busy) return; var trip = L.retreat(S); render(); end(trip); }

  function end(trip) {
    if (S.gm !== 'rule' && !S._memSaved) { S._memSaved = true; saveMem(L.updateMemory(S.mem, S)); }
    render();
    var t = $('endTitle'), x = $('endText');
    var tripText = trip ? '回程烧掉 ' + trip.need + ' 油' + (trip.short ? '，其中 ' + trip.short + ' 段路在黑暗里摸索（每段 -1 生命' + (trip.lostTreasure ? '，掉了 ' + trip.lostTreasure + ' 财宝' : '') + '）' : '') + '。' : '';
    if (S.outcome === 'dead') { t.textContent = '灯灭了'; x.textContent = tripText + '你倒在第 ' + S.depth + ' 层的黑暗里。地窖收下了你的 ' + S.treasure + ' 财宝。'; }
    else if (S.relic) { t.textContent = '遗物重见天日'; x.textContent = tripText + '你捧着遗物走出地窖，天快亮了。'; }
    else { t.textContent = '活着回来了'; x.textContent = tripText + '你在第 ' + S.depth + ' 层转身，带着 ' + S.treasure + ' 财宝回到地面。'; }
    $('endScore').textContent = S.score;
    var hs = S.history.filter(function (h) { return h.cleverness != null; });
    var avg = hs.length ? (hs.reduce(function (a, h) { return a + h.cleverness; }, 0) / hs.length).toFixed(1) : '-';
    var sets = S.settingLog.map(function (x) { return L.keyName(x.key); }).join('、');
    $('endStats').textContent = '深度 ' + S.depth + ' 层 · 平均巧妙度 ' + avg + ' · 设定 ' + (sets || '无') + ' · ' + gmLabel() + (S.gm !== 'rule' ? '（已记进笔记本）' : '');
    $('endReview').innerHTML = '<summary>复盘：GM 为什么这样判</summary><ul>' + L.reviewLines(S).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    logEntry(S.alive ? 'full' : 'fail', '<b>结局：' + t.textContent + '</b>　得分 ' + S.score);
    $('endModal').classList.remove('hidden');
    if (window.Playtest) Playtest.gameEnd({ win: !!(S.alive && (S.relic || S.score >= 15)), score: S.score });
  }

  // ---------- 绑定 ----------
  $('cards').addEventListener('click', function (e) { var b = e.target.closest('.card'); if (b) play(S.cards[+b.dataset.i]); });
  $('freeGo').onclick = onFree;
  $('freeText').addEventListener('keydown', function (e) { if (e.key === 'Enter') onFree(); });
  $('btnObserve').onclick = onObserve;
  $('btnSet').onclick = openSet;
  $('btnRefill').onclick = function () { if (L.refill(S)) { logEntry('', '你把油瓶倒进了灯里，灯焰重新明亮起来（灯油 +3）。'); render(); } };
  $('btnRelicLeave').onclick = onUp;
  $('setCards').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { $('setText').value = b.dataset.t; compileSet(b.dataset.t); } });
  $('setGo').onclick = function () { var t = $('setText').value.trim(); if (t) compileSet(t); };
  $('setText').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var t = $('setText').value.trim(); if (t) compileSet(t); } });
  $('setConfirm').onclick = confirmSet;
  $('setCancel').onclick = function () { pending = null; $('setModal').classList.add('hidden'); };
  $('btnDown').onclick = onDown;
  $('btnUp').onclick = onUp;
  $('btnAgain').onclick = newGame;
  $('btnClose').onclick = function () { $('endModal').classList.add('hidden'); };
  $('btnForget').onclick = function () { try { localStorage.removeItem(MEM_KEY); } catch (e) {} if (S && S.gm !== 'rule') { S.mem = L.newMemory(); S.dcAdj = 0; } render(); logEntry('', 'GM 合上了笔记本：「……你是谁来着？」'); };
  try { var m0 = localStorage.getItem(MODE_KEY); if (m0) $('gmMode').value = m0; } catch (e) {}
  $('gmMode').onchange = function () { try { localStorage.setItem(MODE_KEY, gmMode()); } catch (e) {} newGame(); };

  AI.mountToggle('#ai-toggle');
  $('help').open = false; // 第三轮：规则默认折叠，界面里渐进披露
  newGame();
  if (window.Onboard) Onboard.start({ goal: '提着油灯下七层地窖，拿到最底层的遗物，并活着回来。', button: '提灯下第 1 层 →' });

  // ---------- 冒烟 ----------
  window.__smoke = async function () {
    fast = true;
    var steps = 0, sets = 0, kinds = [];
    while (!S.over && steps < 24) {
      steps++;
      if (S.phase === 'between') { if (S.hp <= 3) onUp(); else onDown(); continue; }
      if (L.canSet(S) && (S.depth === 1 || S.depth === 2)) {
        openSet();
        await compileSet(S.depth === 1 ? '传说遗物厅的守护者怕光' : L.settingCards(S)[0].name);
        var res = confirmSet(); if (res) { sets++; kinds.push(res.kind); }
        if (S.over || S.phase !== 'room') continue;
      }
      if (S.depth === 3 && !S.observedHere) onObserve();
      if (steps === 1) { $('freeText').value = '我掏出一把加特林扫射'; await onFree(); continue; }
      await play(L.bestCard(S, S.room.revealed, S.room.observedResist || []));
    }
    var out = { over: S.over, outcome: S.outcome, depth: S.depth, hp: S.hp, oil: S.oil, score: S.score, steps: steps, sets: sets, kinds: kinds.join(','), gm: S.gm, persona: S.persona };
    fast = false;
    return out;
  };
})();
