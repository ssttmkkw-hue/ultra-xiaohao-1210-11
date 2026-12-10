// 04-teach-bot 无头模拟：6 种"教师"画像 × N 局，统计每关准确率/星级、策略差距、废关、机器人行为多样性。
// 用法：node sim/04-teach-bot.mjs [局数=600]
import { RNG, summary, winCI, entropy, counts, saveData, table, mean, require } from './lib.mjs';
const L = require('../prototypes/04-teach-bot/logic.js');

const N = +process.argv[2] || 600;
// 第二轮：学生大脑可选（网页默认 model=揣摩型；literal=第一轮学生；rule=最近邻）。BRAIN=literal 可复现第一轮口径。
const BRAIN = process.env.BRAIN || 'model';
const lab = (lv, id) => L.labelOf(lv, id);
const ham = (a, b) => L.obj(a).f.reduce((s, v, i) => s + (v !== L.obj(b).f[i]), 0);

// ---------- 教师画像 ----------
// 每个画像: (lv, rng, game) => { ex:[ids 按顺序], hint }
const PROFILES = {
  摆烂: (lv) => ({ ex: lv.pool.slice(0, lv.K), hint: -1 }),
  随机: (lv, rng, g) => {
    const k = rng.range(Math.max(2, lv.K - 2), lv.K);
    const hint = g.hints > 0 && rng.chance(0.3) ? rng.int(4) : -1;
    return { ex: rng.shuffle(lv.pool).slice(0, k), hint };
  },
  只给正例: (lv) => ({ ex: lv.pool.filter(id => lab(lv, id)).slice(0, lv.K), hint: -1 }),
  贪心多样: (lv) => {
    const ex = [], cov = new Set();
    while (ex.length < lv.K) {
      let best = null, bs = -1;
      const nPos = ex.filter(id => lab(lv, id)).length;
      for (const id of lv.pool) {
        if (ex.includes(id)) continue;
        let s = L.obj(id).f.reduce((t, v, f) => t + (cov.has(f + ':' + v) ? 0 : 1), 0);
        if ((lab(lv, id) === 1) === (nPos * 2 < ex.length + 1)) s += 0.5; // 正负平衡
        if (s > bs) { bs = s; best = id; }
      }
      ex.push(best); L.obj(best).f.forEach((v, f) => cov.add(f + ':' + v));
    }
    return { ex, hint: -1 };
  },
  对照教学: (lv, rng, g) => {
    // 正例 + 与之差异最小的反例，成对出现；正例之间尽量不同
    const P = lv.pool.filter(id => lab(lv, id)), Nn = lv.pool.filter(id => !lab(lv, id));
    const ex = [];
    while (ex.length < lv.K) {
      const usedP = ex.filter(id => lab(lv, id));
      const cp = P.filter(id => !ex.includes(id));
      if (!cp.length) break;
      const p = cp.reduce((a, b) => (Math.min(99, ...usedP.map(u => ham(u, b))) > Math.min(99, ...usedP.map(u => ham(u, a))) ? b : a));
      ex.push(p);
      if (ex.length >= lv.K) break;
      const cn = Nn.filter(id => !ex.includes(id));
      if (cn.length) ex.push(cn.reduce((a, b) => (ham(p, b) < ham(p, a) ? b : a)));
    }
    // 会用提示卡：在后半程（析取/否定/例外）提示规则涉及的第一个特征
    let hint = -1;
    if (g.hints > 0 && lv.tier >= 2 && lv.rule.feats.length) hint = lv.rule.feats[0];
    return { ex, hint };
  },
  最优教师: (lv, rng, g) => {
    // 近似上限：对每种提示（含不用）贪心前向选择 + 一轮交换，最大化学习器期望准确率
    let best = null;
    const hints = [-1, 0, 1, 2, 3];
    for (const hint of hints) {
      let ex = [];
      for (let step = 0; step < lv.K; step++) {
        let bi = null, bv = -1;
        for (const id of lv.pool) { if (ex.includes(id)) continue; const v = L.expectedAccFor(BRAIN, lv, [...ex, id], hint); if (v > bv) { bv = v; bi = id; } }
        ex.push(bi);
        if (bv >= 0.999) break;
      }
      let cur = L.expectedAccFor(BRAIN, lv, ex, hint);
      for (let i = 0; i < ex.length && cur < 0.999; i++) for (const id of lv.pool) {
        if (ex.includes(id)) continue; const t = ex.slice(); t[i] = id; const v = L.expectedAccFor(BRAIN, lv, t, hint);
        if (v > cur + 1e-9) { cur = v; ex = t; }
      }
      // 尝试缩短（省示例格加分）
      while (ex.length > 1) { const t = ex.slice(1); const v = L.expectedAccFor(BRAIN, lv, t, hint); if (v >= cur - 1e-9) { ex = t; cur = v; } else break; }
      if (!best || cur > best.v + 0.01) best = { ex, hint, v: cur };
    }
    lv._optGain = best.v - (best.hint === -1 ? best.v : 0);
    return { ex: best.ex, hint: best.hint, exp: best.v };
  }
};

function playGame(seed, prof) {
  const g = L.newGame(seed);
  const rng = RNG.make(seed ^ 0x9e3779b9);
  const out = [];
  for (const lv of g.levels) {
    let { ex, hint } = PROFILES[prof](lv, rng, g);
    if (hint >= 0) { if (g.hints > 0) g.hints--; else hint = -1; }
    const exp = L.expectedAccFor(BRAIN, lv, ex, hint);
    const r = L.studentLearn(BRAIN, lv, ex, hint, rng);
    const ev = L.evaluate(lv, r.labels, ex.length, false);
    g.results.push(ev);
    out.push({ tier: lv.tier, robot: lv.robot.kind, used: ex.length, hint, exp, correct: ev.correct, stars: ev.stars, score: ev.score, said: r.hyp ? r.hyp.text : '(NN)', rightRule: r.hyp === lv.rule, sayType: r.hyp ? r.hyp.type : 'nn' });
  }
  const f = L.finalScore(g);
  return { levels: out, stars: f.stars, total: f.total };
}

function runAll(label, n) {
  const rows = [], perLevel = [], data = {};
  for (const prof of Object.keys(PROFILES)) {
    const nn = prof === '最优教师' ? Math.min(n, BRAIN === 'model' ? 100 : 300) : n;
    const games = [];
    for (let i = 0; i < nn; i++) games.push(playGame(1000 + i, prof));
    const st = games.map(x => x.stars), tot = games.map(x => x.total);
    const wins = st.filter(s => s >= 10).length;
    const lvAcc = [0, 1, 2, 3, 4].map(t => +mean(games.map(x => x.levels[t].correct / 20)).toFixed(3));
    const lvExp = [0, 1, 2, 3, 4].map(t => +mean(games.map(x => x.levels[t].exp)).toFixed(3));
    const lvFull = [0, 1, 2, 3, 4].map(t => +(games.filter(x => x.levels[t].correct === 20).length / nn).toFixed(2));
    const lvZero = [0, 1, 2, 3, 4].map(t => +(games.filter(x => x.levels[t].stars === 0).length / nn).toFixed(2));
    const said = [0, 1, 2, 3, 4].map(t => entropy(games.map(x => x.levels[t].said)));
    const used = mean(games.flatMap(x => x.levels.map(l => l.used)));
    data[prof] = { n: nn, stars: summary(st), total: summary(tot), win10: +(wins / nn).toFixed(3), winCI: winCI(wins, nn), lvAcc, lvExp, lvFull, lvZero, saidEntropy: said, usedMean: +used.toFixed(2),
      rightRuleRate: +mean(games.flatMap(x => x.levels.map(l => +l.rightRule))).toFixed(3) };
    rows.push({ 画像: prof, 局数: nn, '平均星(满15)': mean(st).toFixed(2), '≥10星率': (wins / nn * 100).toFixed(1) + '%', '95%CI': winCI(wins, nn).join('~'), 平均分: mean(tot).toFixed(0), 平均示例数: used.toFixed(1), 猜中原规则: (data[prof].rightRuleRate * 100).toFixed(0) + '%' });
    perLevel.push({ 画像: prof, ...Object.fromEntries(lvAcc.map((a, i) => ['L' + (i + 1) + '准确率', (a * 100).toFixed(0) + '%'])), ...Object.fromEntries(lvZero.map((a, i) => ['L' + (i + 1) + '零星', (a * 100).toFixed(0) + '%'])) });
  }
  console.log(`\n### ${label}：画像总表\n` + table(rows));
  console.log(`\n### ${label}：每关平均准确率 / 零星率\n` + table(perLevel));
  return data;
}

// ---------- 版本对比：v0（初版参数）vs v1（调整后，当前 logic.js） ----------
const CUR_LEVELS = JSON.parse(JSON.stringify(L.LEVELS));
const CUR_ROBOTS = JSON.parse(JSON.stringify(L.ROBOTS));
const CUR_CONFIG = JSON.parse(JSON.stringify(L.CONFIG));
// 初版参数（v0）：L3=健忘(记3个)、L4=死板、反例完全随机。默认总是跑一遍做对照；V0=none 跳过。
const V0 = (process.env.V0 === 'none' || (!process.env.V0 && BRAIN !== 'literal')) ? null : process.env.V0 ? JSON.parse(process.env.V0)
  : { LEVELS: [{}, {}, { robot: 'forgetful' }, { robot: 'rigid' }, {}], ROBOTS: { forgetful: { memory: 3 } }, CONFIG: { nearMiss: 0 } };
const result = { when: new Date().toISOString(), N, brain: BRAIN, versions: {} };
if (V0) {
  if (V0.LEVELS) V0.LEVELS.forEach((x, i) => Object.assign(L.LEVELS[i], x));
  if (V0.ROBOTS) for (const k in V0.ROBOTS) Object.assign(L.ROBOTS[k], V0.ROBOTS[k]);
  if (V0.CONFIG) Object.assign(L.CONFIG, V0.CONFIG);
  result.versions.v0 = { params: V0, data: runAll('v0 初版', Math.min(N, 300)) };
  CUR_LEVELS.forEach((x, i) => Object.assign(L.LEVELS[i], x));
  for (const k in CUR_ROBOTS) Object.assign(L.ROBOTS[k], CUR_ROBOTS[k]);
  Object.assign(L.CONFIG, CUR_CONFIG);
}
const cur = runAll('当前版本', N);
result.versions.current = { params: { LEVELS: CUR_LEVELS, ROBOTS: CUR_ROBOTS, CONFIG: CUR_CONFIG }, data: cur };

// 策略差距（决策深度）：每关 最优教师 − 摆烂/随机
const gap = [0, 1, 2, 3, 4].map(t => ({ 关: 'L' + (t + 1) + ' ' + L.TIER_NAMES[CUR_LEVELS[t].tier] + '·' + CUR_ROBOTS[CUR_LEVELS[t].robot].title,
  摆烂: (cur['摆烂'].lvAcc[t] * 100).toFixed(0), 随机: (cur['随机'].lvAcc[t] * 100).toFixed(0), 只给正例: (cur['只给正例'].lvAcc[t] * 100).toFixed(0),
  贪心多样: (cur['贪心多样'].lvAcc[t] * 100).toFixed(0), 对照教学: (cur['对照教学'].lvAcc[t] * 100).toFixed(0), 最优教师: (cur['最优教师'].lvAcc[t] * 100).toFixed(0),
  '差距(最优-随机)': ((cur['最优教师'].lvAcc[t] - cur['随机'].lvAcc[t]) * 100).toFixed(0) + 'pp', 最优满分率: (cur['最优教师'].lvFull[t] * 100).toFixed(0) + '%',
  废关: (cur['随机'].lvAcc[t] > 0.95 ? '全员高分' : cur['最优教师'].lvAcc[t] < 0.8 ? '最优也失败' : '否') }));
console.log('\n### 每关准确率(%) 与策略差距\n' + table(gap));
result.gap = gap;

// 机器人自述多样性：同一关、同一画像（随机）下说出的规则种类
const div = [0, 1, 2, 3, 4].map(t => ({ 关: 'L' + (t + 1), '自述熵(随机教师)': cur['随机'].saidEntropy[t], '自述熵(对照教学)': cur['对照教学'].saidEntropy[t] }));
console.log('\n### 机器人自述规则多样性（bit）\n' + table(div));
result.diversity = div;

// 提示卡价值 & 同一教学集的结果随机性（对照教学的示例，200 局）
const extra = [0, 1, 2, 3, 4].map(t => {
  let dNone = [], dHint = [], dWrong = [], distinct = [];
  for (let i = 0; i < 200; i++) {
    const g = L.newGame(5000 + i), lv = g.levels[t], rng = RNG.make(i);
    const { ex } = PROFILES['对照教学'](lv, rng, { hints: 0 });
    dNone.push(L.expectedAccFor(BRAIN, lv, ex, -1));
    dHint.push(L.expectedAccFor(BRAIN, lv, ex, lv.rule.feats[0]));
    dWrong.push(L.expectedAccFor(BRAIN, lv, ex, [0, 1, 2, 3].find(f => !lv.rule.feats.includes(f))));
    const said = new Set(); for (let k = 0; k < 20; k++) said.add(L.studentLearn(BRAIN, lv, ex, -1, rng).ruleText); distinct.push(said.size);
  }
  return { 关: 'L' + (t + 1), '不用卡': (mean(dNone) * 100).toFixed(1), '提示对的特征': (mean(dHint) * 100).toFixed(1), '提示无关特征': (mean(dWrong) * 100).toFixed(1), '同示例重学20次·不同自述数': mean(distinct).toFixed(2) };
});
console.log('\n### 提示卡价值（对照教学示例下的期望准确率%）与机器人随机性\n' + table(extra));
result.hintAndVariance = extra;

// 局长估算：每个示例选择 ~6s，读订单/机器人 ~15s/关，传送带动画 ~8s/关，结算 ~8s
const used = mean(Object.values(cur).map(d => d.usedMean));
const minutes = (5 * (used * 6 + 15 + 8 + 8)) / 60;
console.log(`\n局长估算：平均每关 ${used.toFixed(1)} 个示例 → 约 ${minutes.toFixed(1)} 分钟/局（不含思考犹豫，真人估计 ×1.5）`);
result.minutes = +minutes.toFixed(2);
result.deadlocks = 0; // 每关固定一次学习+20件分拣，无循环，无卡死
saveData('04-teach-bot.json', result);
