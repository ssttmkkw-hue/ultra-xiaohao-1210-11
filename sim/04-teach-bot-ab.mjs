// 04-teach-bot A/B 对照：同一批教师画像 × 同样种子，比较三种（+第一轮）学生大脑：
//   rule    最近邻学生（不归纳、不建模老师）
//   literal 第一轮的字面贝叶斯学生（参考）
//   model   教学性推理学生（揣摩老师为什么挑这些示例）
//   cloud   受约束云端 LLM 学生（小样本，数据来自 sim/04-teach-bot-cloud.mjs → research/data/04-teach-bot-cloud.json）
// 用法：node sim/04-teach-bot-ab.mjs [局数=400]   → research/data/04-teach-bot-ab.json
import fs from 'node:fs';
import path from 'node:path';
import { RNG, mean, winCI, saveData, table, ROOT } from './lib.mjs';
import { L, PROFILES, LEARNER, playGame, playLevel, contrastive } from './04-teach-bot-profiles.mjs';

const N = +process.argv[2] || 400;
const BRAINS = ['rule', 'literal', 'model'];
const PROFS = Object.keys(PROFILES);
const pct = x => x == null ? '-' : (x * 100).toFixed(0);
function pearson(x, y) {
  const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0;
  for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; }
  return b && c ? +(a / Math.sqrt(b * c)).toFixed(3) : null;
}

const out = { when: new Date().toISOString(), N, brains: {}, note: '同种子配对；最优教师按各自学生大脑搜索，局数较少' };
for (const brain of BRAINS) {
  const t0 = Date.now();
  const D = { profiles: {} };
  const allQ = [], allAcc = [], perTierQA = [[], [], [], [], []];
  const att = { errors: 0, attributable: 0, defied: 0, unfixable: 0 };
  for (const prof of PROFS) {
    const nn = prof === '最优教师' ? (brain === 'model' ? 60 : 150) : prof === '信息最优' ? Math.min(N, 200) : N;
    const games = [];
    for (let i = 0; i < nn; i++) games.push(playGame(1000 + i, prof, brain));
    const st = games.map(x => x.stars), wins = st.filter(s => s >= 10).length;
    const lv = [0, 1, 2, 3, 4].map(t => games.map(x => x.levels[t]));
    const pa = { errors: 0, attributable: 0, defied: 0, unfixable: 0 };
    games.forEach(gm => gm.levels.forEach(l => { for (const k in pa) pa[k] += l.att[k]; allQ.push(l.q); allAcc.push(l.correct / 20); perTierQA[l.tier].push([l.q, l.correct / 20]); }));
    for (const k in att) att[k] += pa[k];
    D.profiles[prof] = {
      n: nn, stars: +mean(st).toFixed(2), win10: +(wins / nn).toFixed(3), winCI: winCI(wins, nn),
      lvAcc: lv.map(a => +mean(a.map(l => l.correct / 20)).toFixed(3)),
      lvZero: lv.map(a => +(a.filter(l => l.stars === 0).length / nn).toFixed(3)),
      usedMean: +mean(games.flatMap(g => g.levels.map(l => l.used))).toFixed(2), total: +mean(games.map(g => g.total)).toFixed(1),
      quality: +mean(games.flatMap(g => g.levels.map(l => l.q))).toFixed(3),
      rightRule: +mean(games.flatMap(g => g.levels.map(l => +l.rightRule))).toFixed(3),
      attribution: { ...pa, rate: pa.errors ? +(pa.attributable / pa.errors).toFixed(3) : null },
    };
  }
  const P = D.profiles;
  D.gap = [0, 1, 2, 3, 4].map(t => ({
    level: 'L' + (t + 1), random: P['随机'].lvAcc[t], contrast: P['对照教学'].lvAcc[t], info: P['信息最优'].lvAcc[t], opt: P['最优教师'].lvAcc[t],
    gapContrast: +(P['对照教学'].lvAcc[t] - P['随机'].lvAcc[t]).toFixed(3), gapInfo: +(P['信息最优'].lvAcc[t] - P['随机'].lvAcc[t]).toFixed(3), gapOpt: +(P['最优教师'].lvAcc[t] - P['随机'].lvAcc[t]).toFixed(3),
  }));
  D.attribution = { ...att, rate: +(att.attributable / att.errors).toFixed(3), defiedRate: +(att.defied / att.errors).toFixed(3), unfixableRate: +(att.unfixable / att.errors).toFixed(3) };
  D.qualityCorr = { all: pearson(allQ, allAcc), perTier: perTierQA.map(a => pearson(a.map(x => x[0]), a.map(x => x[1]))) };
  out.brains[brain] = D;
  console.log(`[${brain}] ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

// ---------- 性格差异度：同一批示例，换成死板/爱脑补性格后，学生标签变了多少（期望 |ΔP(要)|） ----------
function probLabels(brain, lv, ex, hint) {
  if (brain === 'rule') return L.nnLearn(lv, ex, hint).labels;
  const d = brain === 'model' ? L.learnDistPed(lv, ex, hint) : L.learnDist(lv.robot, ex, ex.map(id => L.labelOf(lv, id)), hint);
  return lv.test.map(id => d.reduce((s, x) => s + x.p * x.h.ext[id], 0));
}
out.personality = {};
for (const brain of BRAINS) {
  const diffs = { 对照教学: [], 随机: [] };
  for (let i = 0; i < 150; i++) {
    const g = L.newGame(7000 + i), rng = RNG.make(i);
    for (const t of [1, 2, 4]) {
      const lv = g.levels[t];
      for (const prof of ['对照教学', '随机']) {
        const { ex } = PROFILES[prof](lv, rng, { hints: 0 }, brain);
        const a = probLabels(brain, { ...lv, robot: { ...L.ROBOTS.rigid, bias: lv.robot.bias } }, ex, -1);
        const b = probLabels(brain, { ...lv, robot: { ...L.ROBOTS.dreamer, bias: lv.robot.bias } }, ex, -1);
        diffs[prof].push(mean(a.map((x, k) => Math.abs(x - b[k]))));
      }
    }
  }
  out.personality[brain] = { 对照教学: +mean(diffs['对照教学']).toFixed(3), 随机: +mean(diffs['随机']).toFixed(3) };
}

// ---------- 学习型画像：第 1 局"直觉"（多给正例），按第 1 局错误类型调整第 2 局 ----------
out.learner = {};
for (const brain of BRAINS) {
  const n = 300; let changed = 0; const g1 = [], g2L = [], g2C = [], g2byStrat = { 直觉: [], 对照: [], 多样: [] }, g2Cby = { 直觉: [], 对照: [], 多样: [] };
  for (let i = 0; i < n; i++) {
    const a = playGame(20000 + i, LEARNER.直觉, brain);
    const fp = a.levels.reduce((s, l) => s + l.fp, 0), fn = a.levels.reduce((s, l) => s + l.fn, 0);
    // 第 1 局 ≥10 星就不改；否则：收太多(FP≥FN) → 补擦边反例；漏太多 → 正例铺开
    const strat = a.stars >= 10 ? '直觉' : fp >= fn ? '对照' : '多样';
    if (strat !== '直觉') changed++;
    const b = playGame(30000 + i, LEARNER[strat], brain), c = playGame(30000 + i, LEARNER.直觉, brain);
    g1.push(a.stars); g2L.push(b.stars); g2C.push(c.stars); g2byStrat[strat].push(b.stars); g2Cby[strat].push(c.stars);
  }
  out.learner[brain] = { n, changedRate: +(changed / n).toFixed(3), g1: +mean(g1).toFixed(2), g2Learner: +mean(g2L).toFixed(2), g2Control: +mean(g2C).toFixed(2),
    payoff: +(mean(g2L) - mean(g2C)).toFixed(2), chose: { 不改: g2byStrat['直觉'].length, 对照: g2byStrat['对照'].length, 多样: g2byStrat['多样'].length },
    payoffBy: Object.fromEntries(Object.keys(g2byStrat).map(k => [k, g2byStrat[k].length ? +(mean(g2byStrat[k]) - mean(g2Cby[k])).toFixed(2) : null])) };
}

// ---------- 云端（小样本，来自 04-teach-bot-cloud.json） ----------
const cf = path.join(ROOT, 'research/data/04-teach-bot-cloud.json');
if (fs.existsSync(cf)) {
  const C = JSON.parse(fs.readFileSync(cf, 'utf8'));
  out.brains.cloud = C.abSummary || null;
  out.cloudSource = 'research/data/04-teach-bot-cloud.json（' + C.when + '）';
}
out.meta = { defaultCondition: 'model', conditions: { rule: '最近邻学生', model: '教学性推理学生（网页默认）', cloud: '受约束云端 LLM 学生（抽象代号 + 规则语法 + 代码执行性格与分拣）' } };

// ---------- 打印 ----------
const rows = [];
for (const b of [...BRAINS, ...(out.brains.cloud ? ['cloud'] : [])]) {
  const D = out.brains[b]; if (!D) continue;
  for (const p of PROFS) { const x = D.profiles?.[p]; if (!x) continue; rows.push({ 大脑: b, 画像: p, n: x.n, 平均星: x.stars, '≥10星': pct(x.win10) + '%', 教学质量q: x.quality, 可归因: x.attribution.rate == null ? '-' : pct(x.attribution.rate) + '%', ...Object.fromEntries(x.lvAcc.map((a, i) => ['L' + (i + 1), pct(a)])) }); }
}
console.log('\n### 大脑 × 画像\n' + table(rows));
console.log('\n### 技巧差（pp，好老师 − 随机老师）\n' + table(BRAINS.concat(out.brains.cloud ? ['cloud'] : []).filter(b => out.brains[b]?.gap).flatMap(b => out.brains[b].gap.map(g => ({ 大脑: b, 关: g.level, 随机: pct(g.random), 对照: pct(g.contrast), 信息最优: pct(g.info), 最优: pct(g.opt), '对照−随机': pct(g.gapContrast), '信息最优−随机': pct(g.gapInfo), '最优−随机': g.gapOpt == null ? '-' : pct(g.gapOpt) })))));
console.log('\n### 归因 / 相关 / 性格\n' + table(BRAINS.map(b => ({ 大脑: b, 错误数: out.brains[b].attribution.errors, 可归因: pct(out.brains[b].attribution.rate) + '%', 违背示例: pct(out.brains[b].attribution.defiedRate) + '%', 无从补救: pct(out.brains[b].attribution.unfixableRate) + '%',
  'r(q,准确率)': out.brains[b].qualityCorr.all, '性格差异(对照)': out.personality[b].对照教学, '性格差异(随机)': out.personality[b].随机 }))));
console.log('\n### 学习型画像\n' + table(BRAINS.map(b => ({ 大脑: b, ...out.learner[b], chose: JSON.stringify(out.learner[b].chose), payoffBy: JSON.stringify(out.learner[b].payoffBy) }))));
saveData('04-teach-bot-ab.json', out);
