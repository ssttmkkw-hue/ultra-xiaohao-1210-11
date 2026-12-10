/* 04-teach-bot UI：只调用 GameLogic 的 API */
(function () {
  'use strict';
  var L = window.GameLogic, AI = window.AI;
  var $ = function (s) { return document.querySelector(s); };
  var stage = $('#stage'), hud = $('#hud');
  var COLORS = ['#e5534b', '#4c8df0', '#45b866', '#f2c230'];
  var DARK = ['#8f2a24', '#23508f', '#23703b', '#9a7710'];
  
  var G = null;      // 整局
  var S = null;      // 当前关状态 {lv, sel:[], hint, retaught, learned, ev}
  var busy = false;
  // 第三轮（A3）：学生能力三档 = 可调难度（全部本地，会举一反三）；云端只当"嘴"。"LLM 当学生"已从界面移除。
  var BRAIN = 'model';
  var TIER_KEYS = L.TIERS.map(function (t) { return t.brain; });
  try { var sb = localStorage.getItem('ux11.04.tier'); if (TIER_KEYS.indexOf(sb) >= 0) BRAIN = sb; } catch (e) {}
  function tierOf(k) { return L.TIERS.filter(function (t) { return t.brain === k; })[0] || L.TIERS[0]; }
  var instant = false; // __smoke 用：跳过动画
  // 第四轮（评审 C）：默认「推荐 4 个」视图；可切「看全部候选」（记住选择）
  var VIEW = 'batch';
  try { if (localStorage.getItem('ux11.04.view') === 'all') VIEW = 'all'; } catch (e) {}

  // ---------- 绘制物件 ----------
  function starPts(cx, cy, R, r) {
    var p = [];
    for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; p.push((cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1)); }
    return p.join(' ');
  }
  function shapeEl(shape, s, extra) {
    if (shape === 0) return '<circle cx="50" cy="50" r="' + 40 * s + '" ' + extra + '/>';
    if (shape === 1) { var w = 72 * s; return '<rect x="' + (50 - w / 2) + '" y="' + (50 - w / 2) + '" width="' + w + '" height="' + w + '" rx="' + 7 * s + '" ' + extra + '/>'; }
    if (shape === 2) { var h = 82 * s, b = 88 * s, y0 = 50 - h * 0.55; return '<polygon points="50,' + y0 + ' ' + (50 + b / 2) + ',' + (y0 + h) + ' ' + (50 - b / 2) + ',' + (y0 + h) + '" stroke-linejoin="round" ' + extra + '/>'; }
    return '<polygon points="' + starPts(50, 53, 46 * s, 20 * s) + '" stroke-linejoin="round" ' + extra + '/>';
  }
  function itemSVG(id) {
    var o = L.obj(id), c = o.f[0], s = o.f[2] === 0 ? 1 : 0.6;
    var out = '<svg viewBox="0 0 100 100" class="item" role="img" aria-label="' + L.objText(o) + '">' + shapeEl(o.f[1], s, 'fill="' + COLORS[c] + '" stroke="' + DARK[c] + '" stroke-width="4"');
    if (o.f[3] === 1) out += shapeEl(o.f[1], s, 'fill="url(#pt-stripe)"');
    if (o.f[3] === 2) out += shapeEl(o.f[1], s, 'fill="url(#pt-dot)"');
    return out + '</svg>';
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function starsStr(n) { return '★★★'.slice(0, n) + '<span class="dim">' + '☆☆☆'.slice(0, 3 - n) + '</span>'; }

  // ---------- HUD ----------
  function renderHud() {
    if (!G) { hud.innerHTML = ''; return; }
    var st = G.results.reduce(function (a, r) { return a + r.stars; }, 0), sc = G.results.reduce(function (a, r) { return a + r.score; }, 0);
    var dots = G.levels.map(function (lv, i) {
      var r = G.results[i]; var cls = i === G.cur && !r ? 'cur' : r ? 'done s' + r.stars : '';
      return '<span class="lvdot ' + cls + '" title="' + esc(lv.title) + '">' + (r ? r.stars + '★' : i + 1) + '</span>';
    }).join('');
    hud.innerHTML = '<div class="row"><div class="lvdots">' + dots + '</div><div class="grow"></div>' +
      '<span class="tag">⭐ ' + st + '/15</span><span class="tag">💯 ' + sc + '</span><span class="tag">🃏 提示卡 ' + G.hints + '</span></div>' +
      (G.cur === 0 && !G.results.length ? '' : '<div class="row brains"><span class="small dim">学生能力：</span>' + L.TIERS.map(function (t) {
        return '<button class="brain ' + (BRAIN === t.brain ? 'on' : '') + '" data-b="' + t.brain + '" title="' + esc(t.desc) + '">' + t.name + '（' + t.level + '）</button>';
      }).join('') + '</div><div class="small dim brain-desc">' + esc(tierOf(BRAIN).desc) + (AI.isCloud() ? ' · 云端 AI 只负责它说话的台词' : '') + '</div>');
    hud.querySelectorAll('.brain').forEach(function (b) { b.onclick = function () { setBrain(b.dataset.b); }; });
  }

  function setBrain(k) {
    if (busy || !L.BRAINS[k]) return;
    BRAIN = k; try { if (TIER_KEYS.indexOf(k) >= 0) localStorage.setItem('ux11.04.tier', k); } catch (e) {}
    renderHud();
  }
  AI.onChange(function () { if (G) renderHud(); });

  // ---------- 流程 ----------
  function newGame(seed) {
    G = L.newGame(seed);
    startLevel();
  }
  function startLevel() {
    var lv = G.levels[G.cur];
    S = { lv: lv, sel: [], hint: -1, retaught: false, learned: null, ev: null, src: null, mode: VIEW, shown: [], batch: null };
    renderHud(); renderTeach();
  }

  function robotCard(lv) {
    var r = lv.robot;
    return '<div class="robot panel2"><div class="avatar">' + r.emoji + '</div><div><b>' + esc(r.name) + '</b> <span class="tag">' + r.title + '</span>' +
      '<div class="dim small">' + esc(r.kind === 'forgetful' ? '只记得最后选的 ' + r.memory + ' 个示例——顺序很重要！' : r.desc) + '</div>' +
      '<div class="small">天生偏爱看：<b class="acc">' + L.FEATURES[r.bias].name + '</b></div></div></div>';
  }

  function renderTeach() {
    var lv = S.lv, K = lv.K, mem = lv.robot.memory;
    var html = '<section class="panel">' +
      '<div class="row"><h2 class="grow">' + esc(lv.title) + ' <span class="tag">' + lv.tierName + '</span></h2></div>' +
      '<div class="order"><span class="lock">🔒 只有你看得见</span><div class="otext">订单：' + esc(lv.orderText) + '</div></div>' +
      robotCard(lv) + '</section>';
    if (S.mode === 'batch') {
      if (!S.batch) { S.batch = L.suggestBatch(lv, BRAIN, S.sel, S.hint, { exclude: S.shown }); S.batch.forEach(function (c) { if (S.shown.indexOf(c.id) < 0) S.shown.push(c.id); }); }
      html += '<section class="panel"><div class="row"><h3 class="grow">① 挑示例 <span class="dim small">（每次推荐 4 个，标出它能教什么；最多选 ' + K + ' 个）</span></h3>' +
        '<span class="tag ' + (S.sel.length === K ? 'full' : '') + '">' + S.sel.length + ' / ' + K + '</span></div>';
      if (S.sel.length) html += '<div class="chosen">已选（点一下取消）：' + S.sel.map(function (id, i) {
        var forgotten = S.sel.length - i > mem;
        return '<button class="tile sm on' + (forgotten ? ' forgot' : '') + '" data-id="' + id + '" title="' + L.objText(L.obj(id)) + '">' + itemSVG(id) + '<span class="lab ' + (L.labelOf(lv, id) ? 'yes' : 'no') + '">' + (L.labelOf(lv, id) ? '✔' : '✘') + '</span><span class="ord">' + (i + 1) + '</span></button>';
      }).join('') + '</div>';
      html += '<div class="batch">' + S.batch.map(function (c) {
        return '<button class="cand" data-add="' + c.id + '"' + (S.sel.length >= K ? ' disabled' : '') + '><span class="tile">' + itemSVG(c.id) + '<span class="lab ' + (c.yes ? 'yes' : 'no') + '">' + (c.yes ? '✔' : '✘') + '</span></span>' +
          '<span class="ct"><b>' + esc(c.text) + '</b> ' + (c.yes ? '<span class="good">要</span>' : '<span class="bad">不要</span>') + '<br><span class="small">' + esc(c.teach) + '</span>' + (c.cmp ? '<br><span class="small acc">' + esc(c.cmp) + '</span>' : '') + '</span></button>';
      }).join('') + '</div><div class="row"><button class="ghost" id="more">换一批 🔄</button><button class="ghost" id="all">看全部 ' + lv.pool.length + ' 个候选</button></div>';
    } else {
      html += '<section class="panel"><div class="row"><h3 class="grow">① 挑示例 <span class="dim small">（点选，最多 ' + K + ' 个；数字 = 教的顺序）</span></h3>' +
        '<span class="tag ' + (S.sel.length === K ? 'full' : '') + '">' + S.sel.length + ' / ' + K + '</span></div><div class="pool">';
      lv.pool.forEach(function (id) {
        var i = S.sel.indexOf(id), y = L.labelOf(lv, id);
        var forgotten = i >= 0 && S.sel.length - i > mem;
        html += '<button class="tile ' + (i >= 0 ? 'on' : '') + (forgotten ? ' forgot' : '') + '" data-id="' + id + '" title="' + L.objText(L.obj(id)) + '">' +
          itemSVG(id) + '<span class="lab ' + (y ? 'yes' : 'no') + '">' + (y ? '✔' : '✘') + '</span>' + (i >= 0 ? '<span class="ord">' + (i + 1) + '</span>' : '') + '</button>';
      });
      html += '</div><div class="row"><button class="ghost" id="bview">只看推荐的 4 个</button></div>';
    }
    if (lv.robot.kind === 'forgetful' && S.sel.length > mem) html += '<p class="small acc">⚠ ' + lv.robot.name + ' 已经忘了前 ' + (S.sel.length - mem) + ' 个（变灰的那些）。</p>';
    html += '</section>' + previewHtml(lv);
    if (G.cur === 0) html += '<div class="coach">💡 ' + (S.mode === 'batch' ? '从推荐里挑一个加进去（✔ = 订单要的，✘ = 不要的），每个下面写着它能教什么。挑够了点「交给它学习」，它会去分 20 件没见过的货。' : '点几个示例（✔ = 订单要的，✘ = 不要的），再点「交给它学习」。它会自己总结规律，去分 20 件没见过的货。') + '</div>';
    if (G.cur > 0) html += '<section class="panel"><h3>② 提示卡 <span class="dim small">（可选，整局剩 ' + G.hints + ' 张；用了让它更「注意」该特征）</span></h3><div class="row hints">';
    L.FEATURES.forEach(function (f, fi) {
      var dis = S.hint !== fi && G.hints <= 0;
      if (G.cur > 0) html += '<button class="hint ' + (S.hint === fi ? 'on' : '') + '" data-h="' + fi + '"' + (dis ? ' disabled' : '') + '>注意' + f.name + '</button>';
    });
    if (G.cur > 0) html += '</div></section>';
    html += '<div class="actions"><button class="primary big" id="go"' + (S.sel.length ? '' : ' disabled') + '>交给 ' + esc(lv.robot.name) + ' 学习 →</button>' +
      (S.retaught ? '<span class="small dim">补课中（本关 -15 分）</span>' : '') + '</div>';
    stage.innerHTML = html;
    stage.querySelectorAll('button.tile').forEach(function (b) { b.onclick = function () { toggleSel(+b.dataset.id); }; });
    stage.querySelectorAll('.cand').forEach(function (b) { b.onclick = function () { toggleSel(+b.dataset.add); }; });
    var mo = $('#more'); if (mo) mo.onclick = function () { S.batch = null; renderTeach(); };
    var al = $('#all'); if (al) al.onclick = function () { setView('all'); };
    var bv = $('#bview'); if (bv) bv.onclick = function () { setView('batch'); };
    stage.querySelectorAll('.hint').forEach(function (b) { b.onclick = function () { toggleHint(+b.dataset.h); }; });
    $('#go').onclick = learn;
  }
  // 第五轮：实时预览「它现在会怎么分」——6 件样例货（不在考题里），对照订单标对错；6 件都有把握分对 → 可以交了
  function previewHtml(lv) {
    var pv = L.previewSort(lv, BRAIN, S.sel, S.hint);
    var head = '<h3>👀 它现在会怎么分 <span class="dim small">（6 件样例货，不在考题里；随你挑的示例实时变化）</span></h3>';
    if (!S.sel.length) return '<section class="panel preview">' + head + '<p class="small dim">还没教，它只能瞎猜。挑一个示例试试，看这里怎么变。</p></section>';
    return '<section class="panel preview' + (pv.ready ? ' ready' : '') + '">' + head + '<div class="pvrow">' + pv.items.map(function (x) {
      return '<div class="pv ' + (x.ok ? 'ok' : x.verdict < 0 ? 'unsure' : 'bad') + '" title="' + esc(x.text) + '"><span class="tile sm">' + itemSVG(x.id) + '</span><span class="small">' + x.verdictText + '<br>' + (x.ok ? '✔对' : x.verdict < 0 ? '？' : '✘错') + '</span></div>';
    }).join('') + '</div><p class="small' + (pv.ready ? ' good' : '') + '">' + esc(L.previewSummary(pv)) + '</p></section>';
  }
  function setView(v) { VIEW = S.mode = v; S.batch = null; try { localStorage.setItem('ux11.04.view', v); } catch (e) {} renderTeach(); }
  function toggleSel(id) {
    S.batch = null; // 选择变了，推荐要重算
    var i = S.sel.indexOf(id);
    if (i >= 0) S.sel.splice(i, 1); else if (S.sel.length < S.lv.K) S.sel.push(id); else return;
    renderTeach();
  }
  function toggleHint(h) {
    S.batch = null;
    if (S.hint === h) { S.hint = -1; G.hints++; }
    else { if (S.hint < 0) { if (G.hints <= 0) return; G.hints--; } S.hint = h; }
    renderHud(); renderTeach();
  }

  function learn() {
    if (busy || !S.sel.length) return;
    busy = true;
    var btn = $('#go'); if (btn) { btn.disabled = true; btn.textContent = '🤔 ' + S.lv.robot.name + ' 思考中…'; }
    var lv = S.lv, ex = S.sel.slice(), hint = S.hint, brain = BRAIN;
    S.brain = brain; S.mouthSrc = null;
    var p;
    {
      // 本地大脑；开了云端时 LLM 只当"嘴"：给本地结论配台词，代码校验它没改规则
      var learned = L.studentLearn(brain, lv, ex, hint, G.rng);
      p = !(AI.isCloud() && learned.hyp) ? Promise.resolve({ value: learned, source: 'local' }) : AI.decide({
        messages: L.buildMouthMessages(lv, learned),
        parse: function (t) { return L.parseMouth(lv, learned, t); },
        local: function () { return null; },
        temperature: 0.9, max_tokens: 120, timeoutMs: 12000
      }).then(function (r) { S.mouthSrc = r.source; if (r.value) learned.speech = r.value; return { value: learned, source: 'local' }; });
    }
    return p.then(function (r) {
      busy = false;
      S.learned = r.value; S.src = r.source;
      renderLearned();
    }, function () { busy = false; renderTeach(); });
  }

  function brainSrc() {
    var t = '学生：' + tierOf(S.brain).name + ' · 本地';
    if (S.mouthSrc) t += ' · 台词：' + (S.mouthSrc === 'cloud' ? '云端 LLM' : '云端失败→模板');
    return t;
  }
  function renderLearned() {
    var lv = S.lv, R = S.learned;
    var html = '<section class="panel">' + robotCard(lv) +
      '<div class="speech"><div class="who">' + lv.robot.emoji + ' ' + esc(lv.robot.name) + ' 说：<span class="src">' + brainSrc() + '</span></div><div class="say">' + esc(R.speech) + '</div>' +
      (R.note ? '<div class="small note">💭 ' + esc(R.note) + '</div>' : '') +
      (R.alts && R.alts.length ? '<div class="small dim">（也犹豫过：' + R.alts.map(function (a) { return esc(a.text) + ' ' + a.p + '%'; }).join('；') + '）</div>' : '') + '</div>' +
      '<div class="order mini"><span class="lock">🔒 真正的订单</span><div class="otext">' + esc(lv.orderText) + '</div></div>' +
      '<div class="small dim">它学了 ' + (lv.robot.kind === 'forgetful' ? Math.min(S.sel.length, lv.robot.memory) + '（共给了 ' + S.sel.length + '）' : S.sel.length) + ' 个示例' + (S.hint >= 0 ? '，提示卡：注意' + L.FEATURES[S.hint].name : '') + '。</div>' +
      '</section><div class="actions"><button class="primary big" id="run">上岗分拣！🏭</button>' +
      (S.retaught ? '' : '<button class="ghost" id="redo">补课：改示例（-15 分，仅一次）</button>') + '</div>';
    stage.innerHTML = html;
    $('#run').onclick = function () { runBelt(); };
    var rd = $('#redo'); if (rd) rd.onclick = function () { S.retaught = true; S.learned = null; renderTeach(); };
  }

  function runBelt() {
    var lv = S.lv, R = S.learned;
    S.ev = L.evaluate(lv, R.labels, S.sel.length, S.retaught);
    var html = '<section class="panel"><div class="row"><h3 class="grow">🏭 传送带 · ' + esc(lv.robot.name) + ' 独立上岗</h3><button class="ghost" id="skip">快进 ⏩</button></div>' +
      '<div class="belt"><div class="beltline"></div><div class="beltcur" id="cur"></div></div>' +
      '<div class="bins"><div class="bin yes"><div class="bh">✔ 要</div><div class="bi" id="bin1"></div></div><div class="bin no"><div class="bh">✘ 不要</div><div class="bi" id="bin0"></div></div></div>' +
      '<div class="small dim" id="tally">0 / 20</div></section>';
    stage.innerHTML = html;
    var i = 0, ok = 0, timer = null, done = false;
    function place(k) {
      var r = S.ev.res[k]; if (r.got === r.truth) ok++;
      var el = document.createElement('div');
      el.className = 'mini-item ' + (r.got === r.truth ? 'right' : 'wrong');
      el.innerHTML = itemSVG(r.id) + '<span class="mk">' + (r.got === r.truth ? '✓' : '✗') + '</span>';
      $('#bin' + r.got).appendChild(el);
      $('#tally').textContent = (k + 1) + ' / 20 · 分对 ' + ok;
    }
    function step() {
      if (done) return;
      if (i >= S.ev.res.length) { done = true; setTimeout(finishLevel, instant ? 0 : 500); return; }
      var r = S.ev.res[i];
      var cur = $('#cur'); cur.innerHTML = itemSVG(r.id); cur.className = 'beltcur in';
      setTimeout(function () { if (done) return; cur.className = 'beltcur out ' + (r.got ? 'to-yes' : 'to-no'); place(i); i++; timer = setTimeout(step, 120); }, 220);
    }
    $('#skip').onclick = function () { if (done) return; done = true; clearTimeout(timer); while (i < S.ev.res.length) { place(i); i++; } finishLevel(); };
    if (instant) { $('#skip').onclick(); return; }
    step();
  }

  function finishLevel() {
    var lv = S.lv, ev = S.ev, R = S.learned;
    G.results[G.cur] = ev;
    renderHud();
    var wrong = ev.res.filter(function (r) { return r.got !== r.truth; });
    var html = '<section class="panel result"><div class="bigstars">' + starsStr(ev.stars) + '</div>' +
      '<div class="center"><b>' + ev.correct + ' / 20</b> 分对 · 本关 <b class="acc">' + ev.score + '</b> 分</div>' +
      '<div class="center small dim">准确 ' + ev.correct + '×5' + (ev.spare ? ' + 省 ' + ev.spare + ' 格×4' : '') + (S.retaught ? ' − 补课 15' : '') + '</div>' +
      '<div class="speech"><div class="who">' + lv.robot.emoji + ' ' + esc(lv.robot.name) + '<span class="src">' + brainSrc() + '</span></div><div class="say">' + esc(R.ruleText) + '<br>' + esc(ev.react) + '</div></div>' +
      '<div class="small">真正的订单：<b>' + esc(lv.orderText) + '</b></div>';
    var why = L.explainText(lv, S.sel, R), credit = L.creditText(lv, S.sel, R);
    if (credit && ev.correct >= 14) html += '<div class="why"><b>✨ 为什么对？</b> ' + esc(credit) + '</div>';
    if (G.cur === 0) html += '<div class="coach">💡 下一单起可以用「提示卡」，也能在上方切换学生能力（机灵＝简单，迷糊＝困难）。</div>';
    if (why.text) {
      html += '<div class="why"><b>🔍 为什么错？</b> ' + esc(why.text) +
        (why.e.fix != null && why.e.kind !== 'defied' ? '<div class="fix">' + itemSVG(why.e.fix) + '<span class="small">' + (L.labelOf(lv, why.e.fix) ? '✔ 要' : '✘ 不要') + '</span></div>' : '') + '</div>';
    }
    if (wrong.length) {
      html += '<h3>分错的 ' + wrong.length + ' 件</h3><div class="wrongs">' + wrong.map(function (r) {
        return '<div class="mini-item wrong" title="' + L.objText(L.obj(r.id)) + '">' + itemSVG(r.id) + '<span class="mk">' + (r.truth ? '该要' : '不该要') + '</span></div>';
      }).join('') + '</div>';
    }
    html += '</section><div class="actions"><button class="primary big" id="next">' + (G.cur < G.levels.length - 1 ? '下一单 →' : '看总成绩 🏁') + '</button></div>';
    stage.innerHTML = html;
    $('#next').onclick = function () { G.cur++; if (G.cur < G.levels.length) startLevel(); else renderEnd(); };
  }

  function renderEnd() {
    var f = L.finalScore(G);
    renderHud();
    if (window.Playtest && !instant) Playtest.gameEnd({ win: f.stars >= 10, score: f.stars });
    var rows = G.levels.map(function (lv, i) { var r = G.results[i]; return '<tr><td>' + esc(lv.title) + '</td><td>' + lv.robot.emoji + lv.robot.title + '</td><td>' + r.correct + '/20</td><td>' + starsStr(r.stars) + '</td><td>' + r.score + '</td></tr>'; }).join('');
    stage.innerHTML = '<section class="panel result"><h2 class="center">🏁 ' + esc(f.grade) + '</h2><div class="bigstars center">⭐ ' + f.stars + ' / 15</div>' +
      '<div class="center">总分 <b class="acc">' + f.total + '</b>' + (G.hints ? '（含剩余提示卡 ' + G.hints + '×5）' : '') + '</div>' +
      '<table class="sum"><tr><th>订单</th><th>机器人</th><th>分对</th><th>星</th><th>分</th></tr>' + rows + '</table>' +
      '<p class="small dim center">每局的规则、候选池、机器人偏好都会重新随机。局号 ' + G.seed + '</p></section>' +
      '<div class="actions"><button class="primary big" id="again">再来一局 🔄</button></div>';
    $('#again').onclick = function () { newGame(); window.scrollTo(0, 0); };
  }

  // ---------- 启动 ----------
  AI.mountToggle('#ai-toggle');
  $('#help').open = false; // 第三轮：规则默认折叠，界面里渐进披露
  newGame();
  if (window.Onboard) Onboard.start({ goal: '你知道订单规则，机器人不知道。挑几个示例，把它教会。', button: '开始第一单 →' });

  // 冒烟：本地 AI 自动打完整局（对照式挑示例），返回摘要
  window.__smoke = async function () {
    var prevMode = AI.settings.mode; instant = true;
    if (prevMode === 'cloud') AI.setMode('local');
    var prevBrain = BRAIN, brainsSeen = [];
    newGame(20261211);
    for (var k = 0; k < 5; k++) {
      setBrain(TIER_KEYS[k % 3]);
      brainsSeen.push(BRAIN);
      var lv = S.lv, pos = lv.pool.filter(function (id) { return L.labelOf(lv, id); }), neg = lv.pool.filter(function (id) { return !L.labelOf(lv, id); });
      for (var j = 0; S.sel.length < lv.K && (j < pos.length || j < neg.length); j++) {
        if (j < pos.length && S.sel.length < lv.K) toggleSel(pos[j]);
        if (j < neg.length && S.sel.length < lv.K) toggleSel(neg[j]);
      }
      if (k === 2) toggleHint(lv.rule.feats[0]);
      await new Promise(function (r) { setTimeout(r, 0); });
      await learn();
      $('#run').click();
      $('#next').click();
    }
    var f = L.finalScore(G);
    var out = { levels: G.results.length, stars: f.stars, total: f.total, grade: f.grade, endScreen: !!$('#again'), brains: brainsSeen.join(',') };
    setBrain(prevBrain);
    instant = false;
    if (prevMode === 'cloud') AI.setMode('cloud');
    newGame(20261211); // 留一个新局的第一关画面供截图
    toggleSel(S.lv.pool[0]); toggleSel(S.lv.pool[1]);
    return out;
  };
})();
