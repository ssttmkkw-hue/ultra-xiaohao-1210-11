/* 一盏灯下 · UI。只调用 GameLogic 的 API。 */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (id) { return document.getElementById(id); };
  var S = null, busy = false, fast = false;
  var SRC = { local: '本地 GM', cloud: '云端 GM', fallback: '云端失败·回退本地' };
  var TIER = { full: '全成功', partial: '有代价的成功', fail: '失败' };

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function src(s) { return '<span class="src">[' + (SRC[s] || s) + ']</span>'; }
  function wait(ms) { return fast ? Promise.resolve() : new Promise(function (r) { setTimeout(r, ms); }); }

  function newGame() {
    S = L.newGame((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    $('log').innerHTML = '';
    $('result').classList.add('hidden');
    $('endModal').classList.add('hidden');
    logEntry('', '今晚掌灯的 GM 是<b>「' + L.PERSONAS[S.persona].name + '」</b>。你提着一盏油灯，走下了第一级台阶。');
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
    $('items').innerHTML = S.items.length ? S.items.map(function (i) { return '<span class="tag" title="' + L.tagNames(L.ITEMS[i].tags).join('/') + '">' + L.ITEMS[i].name + '</span>'; }).join('') : '<span class="dim">空</span>';
    var d = '';
    for (var n = 1; n <= L.CFG.floors; n++) d += '<span class="' + (n < S.depth ? 'done' : n === S.depth ? 'cur' : '') + (n === L.CFG.floors ? ' relicf' : '') + '"></span>';
    $('depth').innerHTML = d + '<em>第 ' + S.depth + '/' + L.CFG.floors + ' 层</em>';

    $('floor').textContent = r.relic ? '最底层' : '第 ' + S.depth + ' 层';
    $('roomName').textContent = r.name;
    $('gmName').textContent = 'GM：' + L.PERSONAS[S.persona].name;
    $('roomDesc').textContent = r.desc;
    var chips = r.revealed.map(function (t) { return '<span class="chip">弱点：' + L.TAGS[t] + '</span>'; });
    (r.observedResist || []).forEach(function (t) { chips.push('<span class="chip no">忌：' + L.TAGS[t] + '</span>'); });
    r.settings.forEach(function (t) { chips.push('<span class="chip set">设定：' + esc(t) + '</span>'); });
    $('chips').innerHTML = chips.join('');

    var inRoom = S.phase === 'room' && !S.over, between = S.phase === 'between' && !S.over;
    $('actRoom').classList.toggle('hidden', !inRoom);
    $('actBetween').classList.toggle('hidden', !between);
    if (inRoom) {
      $('dc').textContent = L.dcOf(S) + (S.observedHere ? '（观察 +2）' : '');
      $('darkWarn').classList.toggle('hidden', !L.isDark(S));
      $('cards').innerHTML = S.cards.map(function (c, i) {
        var k = c.item ? '用' + L.ITEMS[c.item].name + (L.ITEMS[c.item].consumable ? '（会用掉）' : '') : '通用动作';
        return '<button class="card" data-i="' + i + '"><span class="t">' + esc(c.text) + '</span><span class="k">' + k + '</span></button>';
      }).join('');
      $('btnObserve').disabled = S.observedHere;
      $('btnSet').disabled = !L.canSet(S);
      $('btnSet').textContent = '立设定（灵感 ' + S.insight + '）';
      $('btnRefill').classList.toggle('hidden', S.items.indexOf('oil') < 0);
      $('btnRelicLeave').classList.toggle('hidden', !(r.relic && S.history.some(function (h) { return h.depth === S.depth; })));
    }
    if (between) {
      var rc = L.returnCost(S);
      $('btnDown').textContent = S.depth + 1 >= L.CFG.floors ? '下到最底层：遗物厅' : '继续下行（第 ' + (S.depth + 1) + ' 层）';
      $('btnUp').textContent = '带着 ' + S.treasure + ' 财宝回地面';
      $('betweenHint').innerHTML = '现在回程要烧 <b>' + rc + '</b> 油（每 3 层 1 油），你有 ' + S.oil + ' 油。' +
        (S.oil < rc ? '<span class="bad"> 油不够，回程会在黑暗里摸索受伤。</span>' : '') +
        ' 越往下，回程越远；死在下面一无所有。';
    }
    setBusy(busy);
  }
  function setBusy(b) {
    busy = b;
    $('thinking').classList.toggle('hidden', !b);
    Array.prototype.forEach.call(document.querySelectorAll('#roomPanel button, #setModal button'), function (x) { if (b) x.disabled = true; });
    if (!b && S && !S.over) {
      Array.prototype.forEach.call(document.querySelectorAll('#roomPanel button, #setModal button'), function (x) { x.disabled = false; });
      if (S.phase === 'room') { $('btnObserve').disabled = S.observedHere; $('btnSet').disabled = !L.canSet(S); }
    }
    $('freeText').disabled = b;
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
    try {
      r = await AI.decide({
        messages: L.buildJudgePrompt(S, plan),
        parse: function (t) { return L.parseJudge(t, S, plan); },
        local: function () { return L.localJudge(S, plan); },
        temperature: 0.7, max_tokens: 420
      });
    } catch (e) { r = { value: L.localJudge(S, plan), source: 'fallback' }; }
    var j = r.value, roomName = S.room.name, depth = S.depth;
    var res = L.resolve(S, j, plan);
    var box = $('result');
    box.classList.remove('hidden');
    box.innerHTML = '<div class="judge"><span class="clev">巧妙度 ' + j.cleverness + '/3</span>' + esc(j.comment) + src(r.source) + '</div>' +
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

  function openSet() {
    if (!L.canSet(S) || busy) return;
    $('setCards').innerHTML = L.settingCards(S).map(function (c) {
      return '<button data-id="' + c.id + '">「' + esc(c.name) + '」</button>';
    }).join('');
    $('setText').value = '';
    $('setModal').classList.remove('hidden');
  }
  async function doSet(input, isCard) {
    if (!L.canSet(S) || busy) return;
    var text = isCard ? L.SETTINGS.filter(function (x) { return x.id === input; })[0].name : input;
    setBusy(true);
    var r;
    try {
      r = await AI.decide({
        messages: L.buildSettingPrompt(S, text),
        parse: function (t) {
          var v = L.parseSetting(t, S, text);
          if (v && isCard && v.effect !== input) v.effect = input; // 选卡时效果以卡为准，云端只负责转折与叙述
          return v;
        },
        local: function () { return L.localSetting(S, isCard ? input : text); },
        temperature: 0.8, max_tokens: 260
      });
    } catch (e) { r = { value: L.localSetting(S, isCard ? input : text), source: 'fallback' }; }
    $('setModal').classList.add('hidden');
    var res = L.applySetting(S, r.value);
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<p class="narr">' + esc(r.value.narration) + src(r.source) + '</p><div class="fx">' + esc(res.effects.join('；')) + '</div>';
    logEntry('set', '<b>立设定</b>　「' + esc(text) + '」<br>' + esc(r.value.narration) + src(r.source) + '<br><span class="dim">' + esc(res.effects.join('；')) + '</span>');
    setBusy(false);
    render();
    if (res.ended) end();
  }

  function onDown() { if (busy) return; L.descend(S); $('result').classList.add('hidden'); render(); window.scrollTo({ top: $('roomPanel').offsetTop - 8, behavior: fast ? 'auto' : 'smooth' }); }
  function onUp() { if (busy) return; var trip = L.retreat(S); render(); end(trip); }

  function end(trip) {
    render();
    var t = $('endTitle'), x = $('endText');
    var tripText = trip ? '回程烧掉 ' + trip.need + ' 油' + (trip.short ? '，其中 ' + trip.short + ' 段路在黑暗里摸索（每段 -1 生命' + (trip.lostTreasure ? '，掉了 ' + trip.lostTreasure + ' 财宝' : '') + '）' : '') + '。' : '';
    if (S.outcome === 'dead') { t.textContent = '灯灭了'; x.textContent = tripText + '你倒在第 ' + S.depth + ' 层的黑暗里。地窖收下了你的 ' + S.treasure + ' 财宝。'; }
    else if (S.relic) { t.textContent = '遗物重见天日'; x.textContent = tripText + '你捧着遗物走出地窖，天快亮了。'; }
    else { t.textContent = '活着回来了'; x.textContent = tripText + '你在第 ' + S.depth + ' 层转身，带着 ' + S.treasure + ' 财宝回到地面。'; }
    $('endScore').textContent = S.score;
    var hs = S.history.filter(function (h) { return h.cleverness != null; });
    var avg = hs.length ? (hs.reduce(function (a, h) { return a + h.cleverness; }, 0) / hs.length).toFixed(1) : '-';
    $('endStats').textContent = '深度 ' + S.depth + ' 层 · 平均巧妙度 ' + avg + ' · 全成功 ' + hs.filter(function (h) { return h.tier === 'full'; }).length + ' 次 · GM：' + L.PERSONAS[S.persona].name;
    logEntry(S.alive ? 'full' : 'fail', '<b>结局：' + t.textContent + '</b>　得分 ' + S.score);
    $('endModal').classList.remove('hidden');
  }

  // ---------- 绑定 ----------
  $('cards').addEventListener('click', function (e) { var b = e.target.closest('.card'); if (b) play(S.cards[+b.dataset.i]); });
  $('freeGo').onclick = onFree;
  $('freeText').addEventListener('keydown', function (e) { if (e.key === 'Enter') onFree(); });
  $('btnObserve').onclick = onObserve;
  $('btnSet').onclick = openSet;
  $('btnRefill').onclick = function () { if (L.refill(S)) { logEntry('', '你把油瓶倒进了灯里，灯焰重新明亮起来（灯油 +3）。'); render(); } };
  $('btnRelicLeave').onclick = onUp;
  $('setCards').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) doSet(b.dataset.id, true); });
  $('setGo').onclick = function () { var t = $('setText').value.trim(); if (t) doSet(t, false); };
  $('setCancel').onclick = function () { $('setModal').classList.add('hidden'); };
  $('btnDown').onclick = onDown;
  $('btnUp').onclick = onUp;
  $('btnAgain').onclick = newGame;
  $('btnClose').onclick = function () { $('endModal').classList.add('hidden'); };

  AI.mountToggle('#ai-toggle');
  try { if (!localStorage.getItem('ux11.lantern.seen')) { $('help').open = true; localStorage.setItem('ux11.lantern.seen', '1'); } } catch (e) { $('help').open = true; }
  newGame();

  // ---------- 冒烟 ----------
  window.__smoke = async function () {
    fast = true;
    var steps = 0, sets = 0;
    while (!S.over && steps < 20) {
      steps++;
      if (S.phase === 'between') { if (S.hp <= 3) onUp(); else onDown(); continue; }
      if (L.canSet(S) && S.depth === 2) { openSet(); await doSet(L.settingCards(S)[0].id, true); sets++; if (S.over || S.phase !== 'room') continue; }
      if (S.depth === 3 && !S.observedHere) onObserve();
      if (steps === 1) { $('freeText').value = '我掏出一把加特林扫射'; await onFree(); continue; }
      await play(L.bestCard(S, S.room.revealed, S.room.observedResist || []));
    }
    var out = { over: S.over, outcome: S.outcome, depth: S.depth, hp: S.hp, oil: S.oil, score: S.score, steps: steps, sets: sets, persona: S.persona };
    fast = false;
    return out;
  };
})();
