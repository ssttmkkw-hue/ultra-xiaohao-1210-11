/* 04-teach-bot「教它分拣」—— 纯逻辑 + 本地学习器 + 云端 prompt 构造/解析。无 DOM。
 * 玩家知道订单规则，机器人不知道；玩家只能挑少量示例（标签自动按真实规则给出）+ 可选提示卡，
 * 机器人据此在有限假设空间里归纳规则，然后在 20 件新货的传送带上独立分拣。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  // ---------- 物件 ----------
  var FEATURES = [
    { key: 'color', name: '颜色', values: ['red', 'blue', 'green', 'yellow'], label: ['红色', '蓝色', '绿色', '黄色'] },
    { key: 'shape', name: '形状', values: ['circle', 'square', 'triangle', 'star'], label: ['圆形', '方形', '三角形', '星形'] },
    { key: 'size', name: '大小', values: ['big', 'small'], label: ['大号', '小号'] },
    { key: 'pattern', name: '花纹', values: ['plain', 'stripe', 'dot'], label: ['纯色', '条纹', '圆点'] }
  ];
  var NF = FEATURES.length;
  var N_OBJ = 4 * 4 * 2 * 3; // 96
  var OBJS = [];
  (function () {
    for (var c = 0; c < 4; c++) for (var s = 0; s < 4; s++) for (var z = 0; z < 2; z++) for (var p = 0; p < 3; p++)
      OBJS.push({ id: OBJS.length, f: [c, s, z, p] });
  })();
  function obj(id) { return OBJS[id]; }
  /** "大号 红色 条纹 圆形" */
  function objText(o) { return [FEATURES[2].label[o.f[2]], FEATURES[0].label[o.f[0]], FEATURES[3].label[o.f[3]], FEATURES[1].label[o.f[1]]].join(' '); }

  // ---------- 假设空间 ----------
  function litTest(l, o) { return (o.f[l.f] === l.v) !== !!l.neg; }
  function litText(l) { return (l.neg ? '不是' : '') + FEATURES[l.f].label[l.v]; }
  function litQuoted(l) { return (l.neg ? '不是' : '') + '「' + FEATURES[l.f].label[l.v] + '」'; }

  function mkHyp(type, lits) {
    var cost, feats = [];
    lits.forEach(function (l) { if (feats.indexOf(l.f) < 0) feats.push(l.f); });
    var litCost = lits.reduce(function (s, l) { return s + (l.neg ? 1.6 : 1); }, 0);
    if (type === 'all' || type === 'none') cost = 0.8;
    else if (type === 'lit') cost = litCost;
    else if (type === 'and') cost = litCost + 0.3;
    else cost = litCost + 0.6; // or
    var h = { type: type, lits: lits, cost: cost, feats: feats };
    h.test = function (o) {
      if (type === 'all') return true;
      if (type === 'none') return false;
      if (type === 'lit') return litTest(lits[0], o);
      if (type === 'and') return litTest(lits[0], o) && litTest(lits[1], o);
      return litTest(lits[0], o) || litTest(lits[1], o);
    };
    h.ext = new Uint8Array(N_OBJ);
    var n = 0;
    for (var i = 0; i < N_OBJ; i++) { if (h.test(OBJS[i])) { h.ext[i] = 1; n++; } }
    h.n = n;
    h.text = hypText(h);
    return h;
  }
  function hypText(h) {
    var L = h.lits;
    if (h.type === 'all') return '全都要';
    if (h.type === 'none') return '全都不要';
    if (h.type === 'lit') return L[0].neg ? '只要' + litText(L[0]) + '的就要' : '只要' + litText(L[0]) + '的';
    if (h.type === 'and') {
      var pos = L.filter(function (l) { return !l.neg; }), neg = L.filter(function (l) { return l.neg; });
      if (neg.length === 1 && pos.length === 1) return litText(pos[0]) + '的要，但' + FEATURES[neg[0].f].label[neg[0].v] + '的不要';
      if (neg.length === 2) return '既不是' + FEATURES[neg[0].f].label[neg[0].v] + '、也不是' + FEATURES[neg[1].f].label[neg[1].v] + '的才要';
      return '要' + litText(L[0]) + '而且' + litText(L[1]) + '的';
    }
    return litText(L[0]) + '或者' + litText(L[1]) + '的都要';
  }

  var HYPS = (function build() {
    var lits = [];
    for (var f = 0; f < NF; f++) for (var v = 0; v < FEATURES[f].values.length; v++) {
      lits.push({ f: f, v: v, neg: false });
      if (FEATURES[f].values.length > 2) lits.push({ f: f, v: v, neg: true });
    }
    var raw = [mkHyp('all', []), mkHyp('none', [])];
    lits.forEach(function (l) { raw.push(mkHyp('lit', [l])); });
    for (var i = 0; i < lits.length; i++) for (var j = i + 1; j < lits.length; j++) {
      var a = lits[i], b = lits[j];
      if (a.f !== b.f) raw.push(mkHyp('and', [a, b]));
      if (!a.neg && !b.neg) raw.push(mkHyp('or', [a, b]));
    }
    // 按外延去重，保留最简单的表述
    raw.sort(function (x, y) { return x.cost - y.cost; });
    var seen = {}, out = [];
    raw.forEach(function (h) {
      if (h.n === 0 && h.type !== 'none') return;
      if (h.n === N_OBJ && h.type !== 'all') return;
      var k = Array.prototype.join.call(h.ext, '');
      if (seen[k]) return;
      seen[k] = 1; h.idx = out.length; out.push(h);
    });
    return out;
  })();

  // ---------- 机器人性格 ----------
  var ROBOTS = {
    rigid: { kind: 'rigid', name: '老方', emoji: '🤖', title: '死板型', desc: '只信最简单的规律，能一条特征说清就绝不用两条。',
      lam: 2.2, gamma: 0.1, temp: 0.35, memory: 99 },
    dreamer: { kind: 'dreamer', name: '小想', emoji: '🦾', title: '爱脑补型', desc: '总觉得事情没那么简单，喜欢把示例的共同点都当成规则。',
      lam: 0.7, gamma: 0.75, temp: 0.75, memory: 99 },
    forgetful: { kind: 'forgetful', name: '阿忘', emoji: '🫠', title: '健忘型', desc: '只记得最后选的 4 个示例——顺序很重要！',
      lam: 1.6, gamma: 0.3, temp: 0.5, memory: 4 }
  };

  // ---------- 关卡 ----------
  // tier: 0 单特征 1 合取 2 析取 3 否定 4 例外
  var LEVELS = [
    { tier: 0, title: '第一单：看一眼就懂', K: 4, robot: 'rigid', pool: 14 },
    { tier: 1, title: '第二单：两个条件', K: 5, robot: 'dreamer', pool: 14 },
    { tier: 2, title: '第三单：这个或那个', K: 6, robot: 'rigid', pool: 16 },
    { tier: 3, title: '第四单：反着来', K: 5, robot: 'forgetful', pool: 16 },
    { tier: 4, title: '第五单：例外条款', K: 6, robot: 'dreamer', pool: 16 }
  ];
  var TIER_NAMES = ['单特征', '合取', '析取', '否定', '例外'];
  var HINTS_PER_GAME = 2;

  function ruleCandidates(tier) {
    return HYPS.filter(function (h) {
      var L = h.lits;
      if (tier === 0) return h.type === 'lit' && !L[0].neg && L[0].f !== 2;
      if (tier === 1) return h.type === 'and' && !L[0].neg && !L[1].neg && h.n >= 8;
      if (tier === 2) return h.type === 'or' && L[0].f !== L[1].f && L[0].f !== 2 && L[1].f !== 2;
      if (tier === 3) return h.type === 'lit' && L[0].neg && L[0].f !== 2;
      if (tier === 4) return h.type === 'and' && L.filter(function (l) { return l.neg; }).length === 1 && h.n >= 12 && h.n <= 40;
      return false;
    });
  }
  function orderText(h) {
    var L = h.lits;
    if (h.type === 'lit') return L[0].neg ? '除了' + '「' + FEATURES[L[0].f].label[L[0].v] + '」的，其他全要' : '所有' + litQuoted(L[0]) + '的';
    if (h.type === 'or') return litQuoted(L[0]) + '或' + litQuoted(L[1]) + '的都要';
    var pos = L.filter(function (l) { return !l.neg; }), neg = L.filter(function (l) { return l.neg; });
    if (neg.length === 1) return litQuoted(pos[0]) + '的都要，但' + '「' + FEATURES[neg[0].f].label[neg[0].v] + '」的除外';
    return '既' + litQuoted(L[0]) + '又' + litQuoted(L[1]) + '的';
  }

  /** 生成关卡：规则、候选池、传送带测试集（均由 rng 决定，可复现） */
  var CONFIG = { nearMiss: 0.5 }; // v0 初版为 0（反例完全随机）
  /** 擦边反例：合取/例外规则下，满足其中一个条件、却因另一个条件被排除的物件 */
  function isNearMiss(rule, id) {
    if (rule.type !== 'and') return false;
    var o = OBJS[id], pos = rule.lits.filter(function (l) { return !l.neg; });
    if (pos.length === 1) return litTest(pos[0], o);          // 例外：「方形但非绿」→ 绿色方形
    return litTest(rule.lits[0], o) || litTest(rule.lits[1], o); // 合取：只满足一半
  }
  function makeLevel(idx, rng, opts) {
    opts = opts || {};
    var cfg = Object.assign({}, LEVELS[idx], opts.override || {});
    var cands = ruleCandidates(cfg.tier);
    var rule = rng.pick(cands);
    var pos = [], neg = [];
    for (var i = 0; i < N_OBJ; i++) (rule.ext[i] ? pos : neg).push(i);
    pos = rng.shuffle(pos); neg = rng.shuffle(neg);
    var poolPos = Math.max(3, Math.min(rng.range(4, 7), pos.length - 5));
    var pool = rng.shuffle(pos.slice(0, poolPos).concat(neg.slice(0, cfg.pool - poolPos)));
    var restPos = pos.slice(poolPos), restNeg = neg.slice(cfg.pool - poolPos);
    var tPos = Math.min(10, restPos.length);
    // 反例里按 CONFIG.nearMiss 比例优先放"擦边"反例（只差一个特征就符合规则），否则例外/合取条款常常根本测不到
    var nNeg = 20 - tPos, nNear = Math.round(nNeg * CONFIG.nearMiss);
    var near = restNeg.filter(function (id) { return isNearMiss(rule, id); }).slice(0, nNear);
    var testNeg = near.concat(restNeg.filter(function (id) { return near.indexOf(id) < 0; })).slice(0, nNeg);
    var test = rng.shuffle(restPos.slice(0, tPos).concat(testNeg));
    var robot = Object.assign({}, ROBOTS[cfg.robot]);
    robot.bias = rng.int(NF); // 每台机器人有一个"偏爱看"的特征，公开给玩家
    return {
      idx: idx, tier: cfg.tier, tierName: TIER_NAMES[cfg.tier], title: cfg.title, K: cfg.K,
      rule: rule, ruleIdx: rule.idx, orderText: orderText(rule), robot: robot,
      pool: pool, test: test
    };
  }
  function labelOf(level, id) { return level.rule.ext[id] ? 1 : 0; }

  // ---------- 本地学习器 ----------
  /** 返回按概率排序的假设分布 [{h,p}]（只保留 p>1e-4） */
  function learnDist(robot, exampleIds, labels, hint) {
    var mem = exampleIds.slice(-robot.memory), memL = labels.slice(-robot.memory);
    var att = [0, 0, 0, 0];
    att[robot.bias] += 0.6;
    if (hint != null && hint >= 0) { for (var f = 0; f < NF; f++) att[f] += (f === hint ? 2.2 : -0.6); }
    var nPos = memL.reduce(function (s, x) { return s + x; }, 0);
    var scores = new Float64Array(HYPS.length), best = -Infinity;
    for (var k = 0; k < HYPS.length; k++) {
      var h = HYPS[k], err = 0;
      for (var e = 0; e < mem.length; e++) if (h.ext[mem[e]] !== memL[e]) err++;
      var s = -robot.lam * h.cost - 7 * err;
      for (var q = 0; q < h.feats.length; q++) s += att[h.feats[q]];
      if (h.n > 0) s += robot.gamma * nPos * Math.log(N_OBJ / h.n) * 0.5; // 尺寸原则：越窄的假设越"巧合地"解释正例
      scores[k] = s / robot.temp;
      if (scores[k] > best) best = scores[k];
    }
    var tot = 0, ps = new Float64Array(HYPS.length);
    for (k = 0; k < HYPS.length; k++) { ps[k] = Math.exp(scores[k] - best); tot += ps[k]; }
    var out = [];
    for (k = 0; k < HYPS.length; k++) { var p = ps[k] / tot; if (p > 1e-4) out.push({ h: HYPS[k], p: p }); }
    out.sort(function (a, b) { return b.p - a.p; });
    return out;
  }
  function accOn(h, level) {
    var c = 0; for (var i = 0; i < level.test.length; i++) if (h.ext[level.test[i]] === level.rule.ext[level.test[i]]) c++;
    return c / level.test.length;
  }
  /** 期望准确率（用于模拟里的"最优教师"搜索） */
  function expectedAcc(level, exampleIds, hint) {
    var labels = exampleIds.map(function (id) { return labelOf(level, id); });
    var d = learnDist(level.robot, exampleIds, labels, hint), s = 0;
    for (var i = 0; i < d.length; i++) s += d[i].p * accOn(d[i].h, level);
    return s;
  }

  var SPEECH = {
    rigid: ['规律只能有一条，越简单越好。我觉得：{r}。', '分析完毕。结论：{r}。不接受反驳。', '按最省事的解释——{r}。', '嗯。{r}。就这么定了。'],
    dreamer: ['我看出门道了！{r}……没错，一定是这样！', '你挑的这些，背后肯定有深意——{r}！', '哇，原来如此：{r}。我是不是很聪明？', '直觉告诉我：{r}。还有更深的规律，但先这样。'],
    forgetful: ['呃……我只记得最后几个。大概是：{r}？', '前面的忘了，后面那几个告诉我：{r}。', '{r}！……吧？刚才还记得更多来着。', '记忆清空中……剩下的线索说：{r}。']
  };
  var REACT = {
    good: { rigid: '符合预期。', dreamer: '我就说我懂了吧！', forgetful: '居然记对了！' },
    mid: { rigid: '偏差在允许范围内。大概。', dreamer: '有几件……是你示例没讲清楚！', forgetful: '有些忘了，抱歉抱歉。' },
    bad: { rigid: '数据不足导致结论错误。不是我的错。', dreamer: '我脑补得太投入了……', forgetful: '我、我刚才学的是啥来着？' }
  };

  /** 机器人学习 + 分拣（本地）。返回 {hyp, ruleText, speech, alts, labels, mem} */
  function robotLearn(level, exampleIds, hint, rng) {
    var labels = exampleIds.map(function (id) { return labelOf(level, id); });
    var d = learnDist(level.robot, exampleIds, labels, hint);
    var pick = rng.weighted(d, function (x) { return x.p; });
    var h = pick.h;
    var ruleText = '我觉得：' + h.text;
    var speech = rng.pick(SPEECH[level.robot.kind]).replace('{r}', h.text);
    var alts = d.filter(function (x) { return x.h !== h; }).slice(0, 2).map(function (x) { return { text: x.h.text, p: Math.round(x.p * 100) }; });
    return {
      hyp: h, ruleText: ruleText, speech: speech, alts: alts, conf: Math.round(pick.p * 100),
      labels: level.test.map(function (id) { return h.ext[id]; }),
      mem: Math.min(exampleIds.length, level.robot.memory)
    };
  }

  // ---------- 评分 ----------
  function stars(correct) { return correct >= 20 ? 3 : correct >= 17 ? 2 : correct >= 14 ? 1 : 0; }
  function evaluate(level, labels, used, retaught) {
    var res = level.test.map(function (id, i) { return { id: id, truth: labelOf(level, id), got: labels[i] ? 1 : 0 }; });
    var correct = res.filter(function (r) { return r.truth === r.got; }).length;
    var spare = Math.max(0, level.K - used);
    var score = correct * 5 + spare * 4 - (retaught ? 15 : 0);
    var st = stars(correct);
    var tone = correct >= 17 ? 'good' : correct >= 14 ? 'mid' : 'bad';
    return { res: res, correct: correct, acc: correct / 20, stars: st, spare: spare, score: score, react: REACT[tone][level.robot.kind] };
  }

  // ---------- 云端 ----------
  var CLOUD_PERSONA = {
    rigid: '你的性格：死板。你只相信最简单的规律，能用一个特征解释就绝不用两个。',
    dreamer: '你的性格：爱脑补。你总觉得规律比表面更具体，喜欢把正例的共同点都当成条件。',
    forgetful: '你的性格：健忘。你只记得下面这几个示例（更早的已经忘了）。'
  };
  /** 构造云端 messages：示例（健忘型只给最后 N 个）+ 20 件测试物件 */
  function buildCloudMessages(level, exampleIds, hint) {
    var r = level.robot;
    var mem = exampleIds.slice(-r.memory);
    var ex = mem.map(function (id, i) { return (i + 1) + '. ' + objText(obj(id)) + ' → ' + (labelOf(level, id) ? '要' : '不要'); }).join('\n');
    var tst = level.test.map(function (id, i) { return (i + 1) + '. ' + objText(obj(id)); }).join('\n');
    var sys = '你是分拣流水线上的机器人「' + r.name + '」。人类师傅心里有一条分拣规则，但不会告诉你，只给你看几个示例。' +
      '物件有4个特征：颜色(红/蓝/绿/黄)、形状(圆/方/三角/星)、大小(大号/小号)、花纹(纯色/条纹/圆点)。' +
      CLOUD_PERSONA[r.kind] + '你天生比较在意「' + FEATURES[r.bias].name + '」。' +
      '只根据示例归纳规则，不要假设示例之外的知识。只输出一个 JSON，不要任何解释或代码块。';
    var user = (hint != null && hint >= 0 ? '师傅递来一张提示卡：「注意' + FEATURES[hint].name + '」。\n' : '') +
      '示例（共' + mem.length + '个）：\n' + ex + '\n\n传送带上来了20件新物件：\n' + tst + '\n\n' +
      '请输出 {"rule_text":"我觉得：……（用一句口语说出你猜的规则，30字内，符合你的性格）","labels":[20个0或1，1表示要]}';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  function lenientJSON(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  /** 校验云端回复：labels 必须恰好 20 个 0/1（容忍 true/false），rule_text 非空字符串。不合法返回 null。 */
  function parseCloudReply(text, n) {
    n = n || 20;
    var j = lenientJSON(text);
    if (!j || !Array.isArray(j.labels) || j.labels.length !== n) return null;
    var labels = [];
    for (var i = 0; i < n; i++) {
      var v = j.labels[i];
      if (v === 1 || v === true || v === '1') labels.push(1);
      else if (v === 0 || v === false || v === '0') labels.push(0);
      else return null;
    }
    var rt = typeof j.rule_text === 'string' ? j.rule_text.trim() : '';
    if (!rt) return null;
    if (rt.length > 60) rt = rt.slice(0, 60) + '…';
    if (!/^我觉得/.test(rt)) rt = '我觉得：' + rt;
    return { ruleText: rt, speech: rt, labels: labels, alts: [], hyp: null };
  }

  // ---------- 整局 ----------
  function newGame(seed) {
    var s = seed == null ? (Math.random() * 4294967296) >>> 0 : seed >>> 0;
    var rng = RNG.make(s);
    var levels = LEVELS.map(function (_, i) { return makeLevel(i, rng); });
    return { seed: s, rng: rng, levels: levels, cur: 0, hints: HINTS_PER_GAME, results: [], total: 0 };
  }
  function finalScore(game) {
    var stars = game.results.reduce(function (s, r) { return s + r.stars; }, 0);
    var total = game.results.reduce(function (s, r) { return s + r.score; }, 0) + game.hints * 5;
    var grade = stars >= 13 ? '金牌分拣主管' : stars >= 10 ? '合格带教师傅' : stars >= 6 ? '见习带教' : '机器人被你教懵了';
    return { stars: stars, total: total, grade: grade };
  }

  function selfTest() {
    var g = newGame(42);
    g.levels.forEach(function (lv) {
      var ex = lv.pool.slice(0, lv.K);
      var r = robotLearn(lv, ex, lv.idx === 0 ? 0 : -1, g.rng);
      var ev = evaluate(lv, r.labels, ex.length, false);
      g.results.push(ev);
    });
    var bad = parseCloudReply('{"rule_text":"x","labels":[1,0]}') === null;
    var good = parseCloudReply('```json\n{"rule_text":"红的都要","labels":[' + new Array(20).fill(1).join(',') + ']}\n```') !== null;
    var f = finalScore(g);
    return { ok: bad && good && g.results.length === 5, hyps: HYPS.length, stars: f.stars, total: f.total };
  }

  return {
    CONFIG: CONFIG, FEATURES: FEATURES, OBJS: OBJS, HYPS: HYPS, ROBOTS: ROBOTS, LEVELS: LEVELS, TIER_NAMES: TIER_NAMES, HINTS_PER_GAME: HINTS_PER_GAME,
    obj: obj, objText: objText, makeLevel: makeLevel, labelOf: labelOf, ruleCandidates: ruleCandidates,
    learnDist: learnDist, expectedAcc: expectedAcc, accOn: accOn, robotLearn: robotLearn,
    evaluate: evaluate, stars: stars, buildCloudMessages: buildCloudMessages, parseCloudReply: parseCloudReply,
    newGame: newGame, finalScore: finalScore, selfTest: selfTest
  };
});
