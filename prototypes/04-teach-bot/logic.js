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

  // =====================================================================
  // 第二轮：三种"学生大脑" + 受约束的云端学生 + LLM 只当"嘴" + 错误归因
  // =====================================================================
  var BRAINS = {
    rule: { key: 'rule', name: '照猫画虎', tag: '规则 AI', desc: '不总结规律：新货最像你给的哪个示例，就跟它分到一边（最近邻）。' },
    literal: { key: 'literal', name: '字面学生', tag: '第一轮', desc: '在规则空间里找最能解释示例的规律，但不揣摩你为什么挑这些示例。' },
    model: { key: 'model', name: '揣摩型', tag: '建模 AI', desc: '会揣摩"师傅为什么偏偏挑这个示例给我看"，把你的挑选本身当成线索（教学性推理）。' },
    cloud: { key: 'cloud', name: '云端受限', tag: '云端 LLM', desc: 'LLM 只看到抽象代号（看不出颜色形状，用不上常识），只能用规定语法说规则；分拣由代码按它说的规则执行。' },
    fuzzy: { key: 'fuzzy', name: '普通', tag: '第三轮', desc: '会举一反三，但不太果断：几种说得通的规律它都可能挑（后验被"压平"，p^0.5）。' },
    fuzzy2: { key: 'fuzzy2', name: '迷糊', tag: '第三轮', desc: '也会举一反三，但很拿不定主意（后验 p^0.25）。' }
  };
  // 第三轮（评审 A3）：放弃"LLM 当学生"（cloud 只留作第二轮存档，不再出现在界面/试玩里）。
  // 学生能力 = 可调难度，三档都是会"举一反三"的本地学生：机灵（揣摩型 model）/ 普通（fuzzy）/ 迷糊（fuzzy2）。LLM 只负责台词。
  // （原计划的"老实 = 字面归纳 literal"与机灵在模拟里只差 0.2 星，拉不开难度，见 research/04-teach-bot.md 第三轮）
  var TIERS = [
    { brain: 'model', name: '机灵', level: '简单', desc: '会举一反三，还会琢磨你为什么偏偏挑这几个示例。' },
    { brain: 'fuzzy', name: '普通', level: '普通', desc: '会举一反三，但不太果断：几种说得通的规律它都可能挑。' },
    { brain: 'fuzzy2', name: '迷糊', level: '困难', desc: '也会举一反三，但很拿不定主意——示例得把错误想法排除得很干净才行。' }
  ];
  var FUZZ = 0.5, FUZZ2 = 0.25; // 后验取 p^FUZZ 再归一化（越小越拿不定主意）
  var PED = { M: 24, alpha: 1.0 };

  function memOf(robot, exIds) { return exIds.slice(-robot.memory); }
  function attVec(robot, hint) {
    var att = [0, 0, 0, 0];
    att[robot.bias] += 0.6;
    if (hint != null && hint >= 0) { for (var f = 0; f < NF; f++) att[f] += (f === hint ? 2.2 : -0.6); }
    return att;
  }
  /** 与 learnDist 相同的字面打分（单个假设），labs 为示例标签 */
  function litScore(robot, att, h, ids, labs) {
    var err = 0, nPos = 0;
    for (var e = 0; e < ids.length; e++) { if (h.ext[ids[e]] !== labs[e]) err++; nPos += labs[e]; }
    var s = -robot.lam * h.cost - 7 * err;
    for (var q = 0; q < h.feats.length; q++) s += att[h.feats[q]];
    if (h.n > 0) s += robot.gamma * nPos * Math.log(N_OBJ / h.n) * 0.5;
    return s / robot.temp;
  }

  // ---- rule：最近邻学生（不建模老师，也不归纳规则） ----
  function nnWeights(robot, hint) {
    var w = [1, 1, 1, 1]; w[robot.bias] += 0.5;
    if (hint != null && hint >= 0) w[hint] += 1.5;
    return w;
  }
  function nnLabel(t, mem, memL, w) {
    var best = Infinity, near = [];
    for (var e = 0; e < mem.length; e++) {
      var d = 0, a = OBJS[t].f, b = OBJS[mem[e]].f;
      for (var f = 0; f < NF; f++) if (a[f] !== b[f]) d += w[f];
      if (d < best - 1e-9) { best = d; near = [e]; } else if (Math.abs(d - best) < 1e-9) near.push(e);
    }
    var yes = 0; near.forEach(function (e) { yes += memL[e]; });
    return { label: yes * 2 > near.length ? 1 : 0, near: near }; // 平票 → 不要（拿不准就不收）
  }
  function nnLearn(level, exIds, hint) {
    var mem = memOf(level.robot, exIds), memL = mem.map(function (id) { return labelOf(level, id); });
    var w = nnWeights(level.robot, hint);
    var res = level.test.map(function (t) { return nnLabel(t, mem, memL, w); });
    return {
      brain: 'rule', hyp: null, ruleText: '（我不总结规律，照最像的示例分）',
      speech: '规律？不懂。新货长得最像你给的哪个示例，我就跟它分到一边。' + (hint >= 0 ? '你说注意' + FEATURES[hint].name + '，那我比像不像时就多看' + FEATURES[hint].name + '。' : ''),
      alts: [], conf: null, labels: res.map(function (r) { return r.label; }), near: res.map(function (r) { return r.near.map(function (e) { return mem[e]; }); }),
      mem: mem.length
    };
  }

  // ---- model：教学性推理（pedagogical inference）----
  /** 学生假设老师从候选池里"挑最能让我学会 h 的示例"：P(老师挑 x_i | h) ∝ P_字面(h | 已给示例 + x_i)^alpha。
   *  后验 ∝ P_字面(h | D) × Π_i P(老师挑 x_i | h)。候选假设取字面后验前 M 个。 */
  function learnDistPed(level, exIds, hint) {
    var robot = level.robot, pool = level.pool;
    var mem = memOf(robot, exIds), labels = mem.map(function (id) { return labelOf(level, id); });
    var lit = learnDist(robot, mem, labels, hint);
    var C = lit.slice(0, PED.M);
    if (C.length <= 1 || !mem.length) return lit;
    var att = attVec(robot, hint), H = C.map(function (x) { return x.h; });
    var logT = new Float64Array(H.length);
    var sc = new Float64Array(H.length);
    for (var ci = 0; ci < H.length; ci++) {
      var h = H[ci];
      for (var i = 0; i < mem.length; i++) {
        var prefix = mem.slice(0, i), num = 0, den = 0;
        for (var pi = 0; pi < pool.length; pi++) {
          var x = pool[pi];
          if (prefix.indexOf(x) >= 0) continue;
          var D = prefix.concat([x]), labs = D.map(function (id) { return h.ext[id]; });
          var mx = -Infinity;
          for (var cj = 0; cj < H.length; cj++) { sc[cj] = litScore(robot, att, H[cj], D, labs); if (sc[cj] > mx) mx = sc[cj]; }
          var z = 0; for (cj = 0; cj < H.length; cj++) z += Math.exp(sc[cj] - mx);
          var v = Math.pow(Math.exp(sc[ci] - mx) / z, PED.alpha);
          den += v; if (x === mem[i]) num = v;
        }
        logT[ci] += Math.log(Math.max(num, 1e-300) / Math.max(den, 1e-300));
      }
    }
    var best = -Infinity, lp = C.map(function (x, k) { var v = Math.log(x.p) + logT[k]; if (v > best) best = v; return v; });
    var tot = 0, ps = lp.map(function (v) { var e = Math.exp(v - best); tot += e; return e; });
    var out = C.map(function (x, k) { return { h: x.h, p: ps[k] / tot }; }).filter(function (x) { return x.p > 1e-4; });
    out.sort(function (a, b) { return b.p - a.p; });
    return out;
  }
  /** 揣摩型的"读心"旁白：找一对只差一个特征的正/反例，说出它从你的挑选里读到的意图 */
  function pedNote(level, exIds) {
    var mem = memOf(level.robot, exIds), best = null;
    for (var i = 0; i < mem.length; i++) for (var j = 0; j < mem.length; j++) {
      if (!labelOf(level, mem[i]) || labelOf(level, mem[j])) continue;
      var a = OBJS[mem[i]].f, b = OBJS[mem[j]].f, diff = [];
      for (var f = 0; f < NF; f++) if (a[f] !== b[f]) diff.push(f);
      if (diff.length === 1 && !best) best = { p: mem[i], n: mem[j], f: diff[0] };
    }
    if (best) return '你特意把「' + objText(OBJS[best.p]) + '」✔和「' + objText(OBJS[best.n]) + '」✘放在一起，它们只差' + FEATURES[best.f].name + '——你是想告诉我' + FEATURES[best.f].name + '是关键吧？';
    var pos = mem.filter(function (id) { return labelOf(level, id); });
    if (pos.length >= 2) {
      var same = [];
      for (var g = 0; g < NF; g++) if (pos.every(function (id) { return OBJS[id].f[g] === OBJS[pos[0]].f[g]; })) same.push(FEATURES[g].name);
      if (same.length) return '你给的✔示例' + same.join('、') + '都一样，别的都换着来——我猜你是故意的。';
    }
    if (!mem.some(function (id) { return !labelOf(level, id); })) return '你一个✘都没给我看……边界在哪，我只能凭感觉猜了。';
    return '';
  }

  /** 本地学生学习：brain ∈ rule / literal / model。返回统一结构 */
  function studentLearn(brain, level, exIds, hint, rng) {
    if (brain === 'rule') return nnLearn(level, exIds, hint);
    var d = brain === 'model' ? learnDistPed(level, exIds, hint)
      : learnDist(level.robot, memOf(level.robot, exIds), memOf(level.robot, exIds).map(function (id) { return labelOf(level, id); }), hint);
    if (brain === 'fuzzy' || brain === 'fuzzy2') d = flatten(d, brain === 'fuzzy2' ? FUZZ2 : FUZZ);
    var pick = rng.weighted(d, function (x) { return x.p; }), h = pick.h;
    var speech = rng.pick(SPEECH[level.robot.kind]).replace('{r}', h.text);
    var note = brain === 'model' ? pedNote(level, exIds) : '';
    return {
      brain: brain, hyp: h, ruleText: '我觉得：' + h.text, speech: speech, note: note,
      alts: d.filter(function (x) { return x.h !== h; }).slice(0, 2).map(function (x) { return { text: x.h.text, p: Math.round(x.p * 100) }; }),
      conf: Math.round(pick.p * 100), labels: level.test.map(function (id) { return h.ext[id]; }),
      mem: Math.min(exIds.length, level.robot.memory)
    };
  }
  function flatten(d, z) {
    var t = 0, o = d.map(function (x) { var p = Math.pow(x.p, z == null ? FUZZ : z); t += p; return { h: x.h, p: p }; });
    o.forEach(function (x) { x.p /= t; }); return o.sort(function (a, b) { return b.p - a.p; });
  }
  /** 第三轮：成功也归因——"是你的第 k 个示例让它排除了「某错误想法」"（回应"成功常被归给运气"） */
  function creditText(level, exIds, learned) {
    var mem = memOf(level.robot, exIds); if (!learned.hyp || mem.length < 2) return '';
    var truth = level.rule.ext, best = null;
    var wrong = [];
    for (var k = 0; k < HYPS.length && wrong.length < 80; k++) if (accOn(HYPS[k], level) < 0.85) wrong.push(HYPS[k]);
    mem.forEach(function (id) {
      var others = mem.filter(function (x) { return x !== id; });
      var killed = wrong.filter(function (h) { return h.ext[id] !== truth[id] && others.every(function (x) { return h.ext[x] === truth[x]; }); });
      if (killed.length && (!best || killed.length > best.n)) best = { id: id, h: killed[0], n: killed.length };
    });
    if (!best) return '';
    return '是你的第 ' + (exIds.indexOf(best.id) + 1) + ' 个示例「' + objText(OBJS[best.id]) + '」' + (truth[best.id] ? '✔' : '✘') + '让它排除了「' + best.h.text + '」' + (best.n > 1 ? '等 ' + best.n + ' 种错误想法' : '这种错误想法') + '——少了它，它很可能那样想。';
  }
  /** 各大脑的期望准确率（rule 是确定性的） */
  function expectedAccFor(brain, level, exIds, hint) {
    if (brain === 'rule') {
      var r = nnLearn(level, exIds, hint), c = 0;
      level.test.forEach(function (id, i) { if (r.labels[i] === level.rule.ext[id]) c++; });
      return c / level.test.length;
    }
    if (brain === 'literal') return expectedAcc(level, memOf(level.robot, exIds), hint);
    if (brain === 'fuzzy' || brain === 'fuzzy2') {
      var m = memOf(level.robot, exIds), dd = flatten(learnDist(level.robot, m, m.map(function (id) { return labelOf(level, id); }), hint), brain === 'fuzzy2' ? FUZZ2 : FUZZ), ss = 0;
      for (var q = 0; q < dd.length; q++) ss += dd[q].p * accOn(dd[q].h, level);
      return ss;
    }
    var d = learnDistPed(level, exIds, hint), s = 0;
    for (var i = 0; i < d.length; i++) s += d[i].p * accOn(d[i].h, level);
    return s;
  }

  /** 与学生无关的"教学质量"指数：在学生记得住的示例下，与示例一致的全部假设（版本空间）的平均准确率 */
  function teachQuality(level, exIds) {
    var mem = memOf(level.robot, exIds), s = 0, n = 0;
    for (var k = 0; k < HYPS.length; k++) {
      var h = HYPS[k], ok = true;
      for (var e = 0; e < mem.length; e++) if (h.ext[mem[e]] !== level.rule.ext[mem[e]]) { ok = false; break; }
      if (ok) { s += accOn(h, level); n++; }
    }
    return n ? s / n : 0;
  }

  /** 错误归因：学生的每个错误能否追溯到"你给（或没给）的示例"。
   *  可归因 = 学生没有违背它记得的示例，且候选池里存在一个示例，给了就能纠正它（假设型：能推翻它的规则；最近邻：能改变这件货的判定）。
   *  违背示例 = 学生的规则与它记得的示例矛盾（"不听话"，玩家无从归因）。 */
  function explainErrors(level, exIds, learned) {
    var mem = memOf(level.robot, exIds), forgotten = exIds.slice(0, Math.max(0, exIds.length - mem.length));
    var errs = [];
    level.test.forEach(function (id, i) { if ((learned.labels[i] ? 1 : 0) !== level.rule.ext[id]) errs.push(i); });
    var out = { errors: errs.length, attributable: 0, defied: 0, unfixable: 0, fix: null, forgotFix: null, kind: '' , items: [] };
    if (!errs.length) return out;
    var spare = level.pool.filter(function (x) { return mem.indexOf(x) < 0; });
    if (learned.hyp) {
      var h = learned.hyp;
      var defy = mem.filter(function (x) { return h.ext[x] !== level.rule.ext[x]; });
      if (defy.length) { out.defied = errs.length; out.kind = 'defied'; out.defyId = defy[0]; return out; }
      var refute = spare.filter(function (x) { return h.ext[x] !== level.rule.ext[x]; });
      if (!refute.length) { out.unfixable = errs.length; out.kind = 'unfixable'; return out; }
      // 优先推荐"你给过但它忘了"的，否则推荐与第一件错货最像的那个
      var fg = refute.filter(function (x) { return forgotten.indexOf(x) >= 0; });
      var t0 = level.test[errs[0]];
      var ham = function (a, b) { var d = 0; for (var f = 0; f < NF; f++) if (OBJS[a].f[f] !== OBJS[b].f[f]) d++; return d; };
      out.fix = (fg.length ? fg : refute).slice().sort(function (a, b) { return ham(a, t0) - ham(b, t0); })[0];
      out.forgotFix = fg.length ? fg[0] : null;
      out.attributable = errs.length; out.kind = fg.length ? 'forgot' : 'missing';
      return out;
    }
    // 最近邻：逐件检查"补一个示例能否改判"
    var memL = mem.map(function (id) { return labelOf(level, id); }), w = nnWeights(level.robot, null);
    errs.forEach(function (i) {
      var t = level.test[i], fixBy = null;
      for (var k = 0; k < spare.length && fixBy == null; k++) {
        var m2 = mem.concat([spare[k]]).slice(-level.robot.memory), l2 = m2.map(function (id) { return labelOf(level, id); });
        if (nnLabel(t, m2, l2, w).label === level.rule.ext[t]) fixBy = spare[k];
      }
      if (fixBy != null) { out.attributable++; if (out.fix == null) out.fix = fixBy; } else out.unfixable++;
      out.items.push({ i: i, near: learned.near ? learned.near[i] : [], fixBy: fixBy });
    });
    out.kind = out.attributable ? 'nn' : 'unfixable';
    return out;
  }
  /** 给玩家看的一句话归因 */
  function explainText(level, ex, learned) {
    var e = explainErrors(level, ex, learned);
    if (!e.errors) return { e: e, text: '' };
    var lab = function (id) { return '「' + objText(OBJS[id]) + '」' + (labelOf(level, id) ? '✔' : '✘'); };
    var t;
    if (e.kind === 'defied') t = '它的想法和你给的示例' + lab(e.defyId) + '对不上——这次是它没听进去，不怪你。';
    else if (e.kind === 'unfixable') t = '候选池里找不到能纠正它的示例，这次是运气不好。';
    else if (e.kind === 'forgot') t = '你其实给过' + lab(e.forgotFix) + '，能推翻它的想法——可惜它已经忘了。把它往后放就好。';
    else if (e.kind === 'missing') t = '它的想法和你的示例都不矛盾——你的示例没能排除它。候选池里的' + lab(e.fix) + '就能推翻它。';
    else {
      var it = e.items.find(function (x) { return x.near.length; });
      t = (it ? '比如它觉得「' + objText(OBJS[level.test[it.i]]) + '」最像你给的' + lab(it.near[0]) + '，就照着分了。' : '') +
        (e.fix != null ? '多给一个' + lab(e.fix) + '就能把' + e.attributable + '件里的至少一件改对。' : '');
    }
    return { e: e, text: t };
  }

  // ---- cloud：受约束的云端学生 ----
  var LETTERS = ['A', 'B', 'C', 'D'];
  /** 每关一套随机代号：属性→字母、取值→数字，都打乱；与关卡绑定，可复现 */
  function codebook(level) {
    if (level._code) return level._code;
    var r = RNG.make((level.ruleIdx * 7919 + level.test[0] * 131 + level.pool[0] * 17 + level.idx) >>> 0);
    var letterOf = r.shuffle([0, 1, 2, 3]); // letterOf[f] = 字母序号
    var valOf = FEATURES.map(function (F) { return r.shuffle(F.values.map(function (_, i) { return i; })); }); // valOf[f][v] = 代号-1
    var featOfLetter = []; letterOf.forEach(function (L, f) { featOfLetter[L] = f; });
    level._code = { letterOf: letterOf, valOf: valOf, featOfLetter: featOfLetter };
    return level._code;
  }
  function codeItem(level, id) {
    var cb = codebook(level), o = OBJS[id], parts = [];
    for (var L = 0; L < NF; L++) { var f = cb.featOfLetter[L]; parts.push(LETTERS[L] + (cb.valOf[f][o.f[f]] + 1)); }
    return parts.join(' ');
  }
  var CLOUD_PERSONA2 = {
    rigid: '你的性格：死板。最简单的规则最可信。',
    dreamer: '你的性格：爱脑补。你总觉得规则比表面更具体，爱给规则多加一个条件。',
    forgetful: '你的性格：健忘。下面只是你还记得的最后几个示例。'
  };
  function buildCloudStudentMessages(level, exIds, hint) {
    var r = level.robot, cb = codebook(level), mem = memOf(r, exIds);
    var nv = []; for (var L = 0; L < NF; L++) nv.push(LETTERS[L] + '1~' + LETTERS[L] + FEATURES[cb.featOfLetter[L]].values.length);
    var ex = mem.map(function (id, i) { return (i + 1) + '. ' + codeItem(level, id) + ' → ' + (labelOf(level, id) ? '要' : '不要'); }).join('\n');
    var sys = '你是分拣机器人「' + r.name + '」，只能从示例里归纳规则。每个物件有4个属性 A、B、C、D，取值用数字代号（' + nv.join('，') + '）。' +
      '代号是随机分配的，没有任何含义，不要猜它们代表什么，也不要用常识。' + CLOUD_PERSONA2[r.kind] +
      '你天生比较在意属性' + LETTERS[cb.letterOf[r.bias]] + '。\n规则只能用以下语法写：单条件「A=2」或「A!=2」；两个条件「A=2 AND B!=1」；两个肯定条件「A=2 OR B=3」；或「ALL」「NONE」。' +
      '只输出一个 JSON，不要解释、不要代码块。';
    var user = (hint != null && hint >= 0 ? '师傅递来一张提示卡：「注意属性' + LETTERS[cb.letterOf[hint]] + '」。\n' : '') +
      '示例（共' + mem.length + '个）：\n' + ex + '\n\n请给出最多5条候选规则，按你的信心从高到低排。每条都要逐个示例核对：标「要」的必须符合规则，标「不要」的必须不符合，有一个对不上就删掉。输出：' +
      '{"rules":["规则1","规则2","..."],"why":"30字内，用代号说说你为什么这么想（符合你的性格）"}';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  /** 解析一条 DSL 规则为假设对象；不合法返回 null */
  function parseRuleDSL(level, s) {
    if (typeof s !== 'string') return null;
    var cb = codebook(level), t = s.toUpperCase().replace(/\s+/g, ' ').trim();
    if (/^(ALL|全部|全要)$/.test(t)) return HYPS[0];
    if (/^(NONE|全不要)$/.test(t)) return HYPS[1];
    var type = /\bOR\b|或|\|\|/.test(t) ? 'or' : /\bAND\b|且|&/.test(t) ? 'and' : 'lit';
    var parts = t.split(/\bOR\b|\bAND\b|或|且|\|\||&&|&/).map(function (x) { return x.trim(); }).filter(Boolean);
    if ((type === 'lit' && parts.length !== 1) || (type !== 'lit' && parts.length !== 2)) return null;
    var lits = [];
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i].match(/^\(?\s*(NOT\s+)?([ABCD])\s*(!=|≠|<>|=|==)\s*(\d)\s*\)?$/);
      if (!m) return null;
      var f = cb.featOfLetter[LETTERS.indexOf(m[2])], code = +m[4] - 1;
      var v = cb.valOf[f].indexOf(code);
      if (v < 0) return null;
      var neg = (m[3] !== '=' && m[3] !== '==') !== !!m[1];
      lits.push({ f: f, v: v, neg: neg });
    }
    if (type === 'and' && lits[0].f === lits[1].f && lits[0].v === lits[1].v) return null;
    var h = mkHyp(type, lits);
    var key = Array.prototype.join.call(h.ext, '');
    return EXT_INDEX[key] || h; // 尽量映射回假设空间里的标准写法
  }
  var EXT_INDEX = {};
  HYPS.forEach(function (h) { EXT_INDEX[Array.prototype.join.call(h.ext, '')] = h; });
  /** 把 LLM 用代号写的理由翻译回真实特征名 */
  function decodeText(level, s) {
    var cb = codebook(level);
    var lab = function (L, n, neg) { var f = cb.featOfLetter[LETTERS.indexOf(L)], v = cb.valOf[f].indexOf(+n - 1); return v < 0 ? L + n : (neg ? '不是' : '') + FEATURES[f].label[v]; };
    return String(s || '')
      .replace(/([ABCD])\s*(!=|≠|=)\s*(\d)/g, function (_, L, op, n) { return lab(L, n, op !== '='); })
      .replace(/([ABCD])(\d)/g, function (_, L, n) { return lab(L, n, false); })
      .replace(/属性\s*([ABCD])/g, function (_, L) { return FEATURES[cb.featOfLetter[LETTERS.indexOf(L)]].name; })
      .replace(/(^|[^A-Za-z])([ABCD])(?![A-Za-z0-9])/g, function (_, p, L) { return p + FEATURES[cb.featOfLetter[LETTERS.indexOf(L)]].name; })
      .replace(/\bAND\b/g, '而且').replace(/\bOR\b/g, '或者');
  }
  /** 性格由代码执行：死板取最简单、爱脑补取条件最多/最窄、健忘取第一条 */
  function personalityPick(kind, hs) {
    if (!hs.length) return null;
    if (kind === 'rigid') return hs.slice().sort(function (a, b) { return a.cost - b.cost; })[0];
    if (kind === 'dreamer') return hs.slice().sort(function (a, b) { return (a.n - b.n) || (b.lits.length - a.lits.length); })[0];
    return hs[0];
  }
  /** 校验云端学生回复：规则必须可解析、且与它记得的示例不矛盾；分拣由代码按它选中的规则执行（自述与分拣必然一致）。不合法 → null（回退本地） */
  function parseCloudStudent(level, exIds, text) {
    var j = lenientJSON(text);
    if (!j || !Array.isArray(j.rules) || !j.rules.length) return null;
    var mem = memOf(level.robot, exIds), parsed = [], bad = 0, contra = 0;
    j.rules.slice(0, 5).forEach(function (s) {
      var h = parseRuleDSL(level, s);
      if (!h) { bad++; return; }
      if (mem.some(function (x) { return h.ext[x] !== level.rule.ext[x]; })) { contra++; return; }
      if (parsed.indexOf(h) < 0) parsed.push(h);
    });
    if (!parsed.length) return null;
    var h = personalityPick(level.robot.kind, parsed);
    var why = decodeText(level, typeof j.why === 'string' ? j.why.slice(0, 60) : '');
    var picks = {}; ['rigid', 'dreamer', 'forgetful'].forEach(function (k) { picks[k] = personalityPick(k, parsed).text; });
    return {
      brain: 'cloud', hyp: h, ruleText: '我觉得：' + h.text, speech: '我觉得：' + h.text + '。' + (why ? '（' + why + '）' : ''),
      note: '', alts: parsed.filter(function (x) { return x !== h; }).map(function (x) { return { text: x.text, p: null }; }),
      conf: null, labels: level.test.map(function (id) { return h.ext[id]; }), mem: mem.length,
      cloudMeta: { raw: j.rules.slice(0, 5), parsed: parsed.length, badSyntax: bad, contradicts: contra, picks: picks }
    };
  }

  // ---- B：LLM 只当"嘴"（大脑仍是本地学生） ----
  function buildMouthMessages(level, learned) {
    var r = level.robot;
    var sys = '你在一个小游戏里给分拣机器人「' + r.name + '」配台词。' + r.title + '：' + r.desc + '它刚学完，已经得出了结论（结论不能改）。只输出 JSON。';
    var user = '它得出的规则：「' + learned.hyp.text + '」。' + (learned.note ? '它的推理：' + learned.note : '') +
      '\n请用它的性格说一句话（40字内，口语、有个性），必须把这条规则原样意思说清楚，不得改动或增加条件。输出 {"say":"……"}';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  /** 校验台词：必须提到规则里每个特征取值（允许省略"色/形/号"），否定条件必须有否定词；否则 null */
  function parseMouth(level, learned, text) {
    var j = lenientJSON(text);
    if (!j || typeof j.say !== 'string') return null;
    var s = j.say.trim(); if (!s || s.length > 70) return null;
    var h = learned.hyp;
    for (var i = 0; i < h.lits.length; i++) {
      var l = h.lits[i], lab = FEATURES[l.f].label[l.v], core = lab.replace(/[色形号]$/, '').replace(/^纯$/, '纯色');
      if (s.indexOf(core) < 0) return null;
      if (l.neg && !/不|除|非|没|别/.test(s)) return null;
    }
    // 不得提到规则以外的同类取值作为条件（粗检：规则里只有 1 个颜色时不能再出现别的颜色）
    for (var f = 0; f < NF; f++) {
      var inRule = h.lits.filter(function (l) { return l.f === f; }).map(function (l) { return l.v; });
      if (!inRule.length) continue;
      for (var v = 0; v < FEATURES[f].label.length; v++) if (inRule.indexOf(v) < 0 && f !== 3 && s.indexOf(FEATURES[f].label[v]) >= 0) return null;
    }
    return s;
  }

  // ---------- 整局 ----------
  // ---------------- 第四轮（评审 C）：小批量推荐 + 对比 ----------------
  // 新手的卡点是"14 个候选不知道挑哪几个"。改成每次只看 4 个候选，每个标出"它能教什么"：
  //   ① 能排除它现在的哪个错误想法（按学生当前的字面后验，取概率最高、且和订单不符的想法）；② 和已选示例的对比（只差一个特征时点明）。
  // 4 个候选按"选了之后学生的期望准确率"排序后取 最好/次好/中间/最差 混在一起（含一个教不了新东西的），决策仍然要玩家自己做；
  // 标签只陈述事实（它会排除什么），不显示分数。排序用独立随机源，不影响学生的抽样。
  function hamming(a, b) { var d = 0, fd = -1; for (var f = 0; f < NF; f++) if (OBJS[a].f[f] !== OBJS[b].f[f]) { d++; fd = f; } return { d: d, f: fd }; }
  function teachNote(level, sel, x, hint, gain) {
    var mem = memOf(level.robot, sel), labs = mem.map(function (id) { return labelOf(level, id); });
    var d = learnDist(level.robot, mem, labs, hint), truth = level.rule.ext[x];
    var wrong = d.filter(function (e) { return e.p > 0.003 && accOn(e.h, level) < 0.95; }).slice(0, 15);
    var kill = wrong.filter(function (e) { return e.h.ext[x] !== truth; })[0];
    var teach = kill ? '能排除它现在的想法「' + kill.h.text + '」' : gain != null && gain > 0.03 ? '排除不了新想法，但会让它更相信对的那条' : '它现在的几种想法都符合这个——教不了新东西';
    var cmp = '', best = null;
    sel.forEach(function (y, i) { var h = hamming(x, y); if (h.d === 1 && (!best || (labelOf(level, y) !== truth && labelOf(level, best.y) === truth))) best = { y: y, i: i, f: h.f }; });
    if (best) cmp = labelOf(level, best.y) !== truth ? '和你选的第 ' + (best.i + 1) + ' 个只差' + FEATURES[best.f].name + '、结果相反 → 告诉它' + FEATURES[best.f].name + '要紧'
      : '和你选的第 ' + (best.i + 1) + ' 个只差' + FEATURES[best.f].name + '、结果一样 → 告诉它' + FEATURES[best.f].name + '无所谓';
    return { teach: teach, kills: !!kill, cmp: cmp };
  }
  function suggestBatch(level, brain, sel, hint, opt) {
    opt = opt || {};
    var n = opt.n || 4, excl = opt.exclude || [];
    var rest = level.pool.filter(function (x) { return sel.indexOf(x) < 0; });
    var fresh = rest.filter(function (x) { return excl.indexOf(x) < 0; });
    if (fresh.length < n) fresh = rest; // 看完一轮就从头再来
    var base = expectedAccFor(brain === 'rule' ? 'rule' : brain, level, sel, hint);
    var sc = fresh.map(function (x) { return { id: x, gain: expectedAccFor(brain === 'rule' ? 'rule' : brain, level, sel.concat([x]), hint) - base }; })
      .sort(function (a, b) { return b.gain - a.gain || a.id - b.id; });
    var pickIdx = sc.length <= n ? sc.map(function (_, i) { return i; }) : [0, 1, Math.floor(sc.length / 2), sc.length - 1];
    var out = pickIdx.map(function (i) { return sc[i]; });
    // 尽量 ✔✘ 都有
    var hasY = out.some(function (c) { return labelOf(level, c.id); }), hasN = out.some(function (c) { return !labelOf(level, c.id); });
    if ((!hasY || !hasN) && sc.length > n) {
      var want = hasY ? 0 : 1, alt = sc.filter(function (c) { return labelOf(level, c.id) === want && out.indexOf(c) < 0; })[0];
      if (alt) out[2] = alt;
    }
    var r = RNG.make(((level.ruleIdx + 1) * 7919 + sel.length * 131 + excl.length * 17 + (hint + 2)) >>> 0);
    return r.shuffle(out).map(function (c) { var t = teachNote(level, sel, c.id, hint, c.gain); return { id: c.id, yes: labelOf(level, c.id), text: objText(OBJS[c.id]), teach: t.teach, cmp: t.cmp, kills: t.kills, gain: c.gain }; });
  }

  // ---------------- 第五轮（round-4 评审待办 A）：实时预览「它现在会怎么分」 ----------------
  // 新手的卡点是"不知道什么时候算教完"。教学时一直显示：按它现在学到的，它会怎么分 6 件样例货（不在 20 件考题里；3 件该要、3 件不该要，不该要的优先放"擦边"的）。
  // 每件给出：它会「要 / 不要 / 拿不准」（它心里各种想法加权后 ≥75% 才算有把握），并对照订单标出对错（订单本来就只有玩家看得见）。
  // 6 件都有把握分对 → 「可以交了」。这是玩家自己也能核对的信号，不显示任何隐藏的分数。
  function previewItems(level, n) {
    n = n || 6;
    if (level._preview && level._preview.length) return level._preview;
    var r = RNG.make(((level.ruleIdx + 1) * 104729 + level.idx * 7 + 3) >>> 0);
    var used = {}; level.test.forEach(function (x) { used[x] = 1; });
    var fresh = [], spare = [];
    for (var i = 0; i < N_OBJ; i++) if (!used[i]) (level.pool.indexOf(i) < 0 ? fresh : spare).push(i);
    function take(want, k) {
      var c = r.shuffle(fresh.filter(function (x) { return level.rule.ext[x] === want; }));
      if (!want) c = c.filter(function (x) { return isNearMiss(level.rule, x); }).concat(c.filter(function (x) { return !isNearMiss(level.rule, x); }));
      if (c.length < k) c = c.concat(r.shuffle(spare.filter(function (x) { return level.rule.ext[x] === want; })));
      return c.slice(0, k);
    }
    var half = Math.floor(n / 2), out = r.shuffle(take(1, half).concat(take(0, n - half)));
    level._preview = out;
    return out;
  }
  /** 学生（某档大脑）在当前示例下，对若干物件判「要」的概率 */
  function pYesFor(brain, level, exIds, hint, ids) {
    if (brain === 'rule') {
      var mem = memOf(level.robot, exIds), memL = mem.map(function (id) { return labelOf(level, id); }), w = nnWeights(level.robot, hint);
      return ids.map(function (id) { return mem.length ? nnLabel(id, mem, memL, w).label : 0.5; });
    }
    var d;
    if (brain === 'literal') { var m = memOf(level.robot, exIds); d = learnDist(level.robot, m, m.map(function (id) { return labelOf(level, id); }), hint); }
    else if (brain === 'fuzzy' || brain === 'fuzzy2') { var m2 = memOf(level.robot, exIds); d = flatten(learnDist(level.robot, m2, m2.map(function (id) { return labelOf(level, id); }), hint), brain === 'fuzzy2' ? FUZZ2 : FUZZ); }
    else d = learnDistPed(level, exIds, hint);
    return ids.map(function (id) { var p = 0; for (var k = 0; k < d.length; k++) if (d[k].h.ext[id]) p += d[k].p; return p; });
  }
  function previewSort(level, brain, exIds, hint) {
    var ids = previewItems(level), ps = pYesFor(brain, level, exIds, hint, ids);
    var items = ids.map(function (id, i) {
      var p = ps[i], v = p >= 0.75 ? 1 : p <= 0.25 ? 0 : -1, truth = labelOf(level, id);
      return { id: id, text: objText(OBJS[id]), truth: truth, p: Math.round(p * 100), verdict: v, verdictText: v === 1 ? '要' : v === 0 ? '不要' : '拿不准', ok: v === truth };
    });
    var sure = items.filter(function (x) { return x.ok; }).length, unsure = items.filter(function (x) { return x.verdict < 0; }).length;
    return { items: items, sure: sure, unsure: unsure, wrong: items.length - sure - unsure, n: items.length, ready: exIds.length > 0 && sure === items.length };
  }
  function previewSummary(pv) {
    return pv.ready ? '✅ ' + pv.n + ' 件它都有把握分对——可以交了（再加示例只是保险）。'
      : '有把握分对 ' + pv.sure + '/' + pv.n + (pv.unsure ? '，拿不准 ' + pv.unsure : '') + (pv.wrong ? '，会分错 ' + pv.wrong : '') + ' → 再挑能纠正它的示例';
  }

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
    // 第二轮：三种大脑 + 归因 + 云端学生/嘴的校验
    var lv = g.levels[1], ex = lv.pool.slice(0, lv.K), brainsOk = true;
    ['rule', 'literal', 'model', 'fuzzy'].forEach(function (b) {
      var r = studentLearn(b, lv, ex, -1, g.rng), e = explainErrors(lv, ex, r);
      if (r.labels.length !== 20 || e.errors !== e.attributable + e.defied + e.unfixable) brainsOk = false;
    });
    var cb = codebook(lv), L0 = LETTERS[cb.letterOf[lv.rule.lits[0].f]], V0 = cb.valOf[lv.rule.lits[0].f][lv.rule.lits[0].v] + 1;
    var cs = parseCloudStudent(lv, ex, '{"rules":["' + L0 + '=' + V0 + '","Z=9"],"why":"' + L0 + V0 + '"}');
    var mouthBad = parseMouth(lv, { hyp: lv.rule }, '{"say":"随便说说"}') === null;
    return { ok: bad && good && g.results.length === 5 && brainsOk && mouthBad && (cs === null || cs.labels.length === 20), hyps: HYPS.length, stars: f.stars, total: f.total, cloudParse: !!cs };
  }

  return {
    CONFIG: CONFIG, FEATURES: FEATURES, OBJS: OBJS, HYPS: HYPS, ROBOTS: ROBOTS, LEVELS: LEVELS, TIER_NAMES: TIER_NAMES, HINTS_PER_GAME: HINTS_PER_GAME,
    obj: obj, objText: objText, makeLevel: makeLevel, labelOf: labelOf, ruleCandidates: ruleCandidates,
    learnDist: learnDist, expectedAcc: expectedAcc, accOn: accOn, robotLearn: robotLearn,
    evaluate: evaluate, stars: stars, buildCloudMessages: buildCloudMessages, parseCloudReply: parseCloudReply,
    newGame: newGame, finalScore: finalScore, selfTest: selfTest,
    BRAINS: BRAINS, PED: PED, TIERS: TIERS, creditText: creditText, flatten: flatten, studentLearn: studentLearn, expectedAccFor: expectedAccFor, learnDistPed: learnDistPed, nnLearn: nnLearn,
    teachQuality: teachQuality, explainErrors: explainErrors, explainText: explainText, codebook: codebook, codeItem: codeItem,
    buildCloudStudentMessages: buildCloudStudentMessages, parseCloudStudent: parseCloudStudent, parseRuleDSL: parseRuleDSL, decodeText: decodeText,
    personalityPick: personalityPick, suggestBatch: suggestBatch, previewItems: previewItems, pYesFor: pYesFor, previewSort: previewSort, previewSummary: previewSummary, teachNote: teachNote, buildMouthMessages: buildMouthMessages, parseMouth: parseMouth, memOf: memOf
  };
});
