// 04-teach-bot 教师画像（供 sim/04-teach-bot.mjs、sim/04-teach-bot-ab.mjs、sim/04-teach-bot-cloud.mjs 共用）
// 每个画像: (lv, rng, g, brain) => { ex:[ids 按顺序], hint }
import { RNG, require } from './lib.mjs';
export const L = require('../prototypes/04-teach-bot/logic.js');

export const lab = (lv, id) => L.labelOf(lv, id);
export const ham = (a, b) => L.obj(a).f.reduce((s, v, i) => s + (v !== L.obj(b).f[i]), 0);

export function contrastive(lv) {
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
  return ex;
}
function greedyDiverse(lv) {
  const ex = [], cov = new Set();
  while (ex.length < lv.K) {
    let best = null, bs = -1;
    const nPos = ex.filter(id => lab(lv, id)).length;
    for (const id of lv.pool) {
      if (ex.includes(id)) continue;
      let s = L.obj(id).f.reduce((t, v, f) => t + (cov.has(f + ':' + v) ? 0 : 1), 0);
      if ((lab(lv, id) === 1) === (nPos * 2 < ex.length + 1)) s += 0.5;
      if (s > bs) { bs = s; best = id; }
    }
    ex.push(best); L.obj(best).f.forEach((v, f) => cov.add(f + ':' + v));
  }
  return ex;
}
/** 通用贪心搜索：最大化 value(ex, hint)，含一轮交换与缩短 */
function search(lv, value, hints) {
  let best = null;
  for (const hint of hints) {
    let ex = [];
    for (let step = 0; step < lv.K; step++) {
      let bi = null, bv = -1;
      for (const id of lv.pool) { if (ex.includes(id)) continue; const v = value([...ex, id], hint); if (v > bv) { bv = v; bi = id; } }
      ex.push(bi);
      if (bv >= 0.999) break;
    }
    let cur = value(ex, hint);
    for (let i = 0; i < ex.length && cur < 0.999; i++) for (const id of lv.pool) {
      if (ex.includes(id)) continue; const t = ex.slice(); t[i] = id; const v = value(t, hint);
      if (v > cur + 1e-9) { cur = v; ex = t; }
    }
    while (ex.length > 1) { const t = ex.slice(1); const v = value(t, hint); if (v >= cur - 1e-9) { ex = t; cur = v; } else break; }
    if (!best || cur > best.v + 0.01) best = { ex, hint, v: cur };
  }
  return best;
}

export const PROFILES = {
  摆烂: (lv) => ({ ex: lv.pool.slice(0, lv.K), hint: -1 }),
  随机: (lv, rng, g) => {
    const k = rng.range(Math.max(2, lv.K - 2), lv.K);
    const hint = g.hints > 0 && rng.chance(0.3) ? rng.int(4) : -1;
    return { ex: rng.shuffle(lv.pool).slice(0, k), hint };
  },
  只给正例: (lv) => ({ ex: lv.pool.filter(id => lab(lv, id)).slice(0, lv.K), hint: -1 }),
  贪心多样: (lv) => ({ ex: greedyDiverse(lv), hint: -1 }),
  对照教学: (lv, rng, g) => {
    let hint = -1;
    if (g.hints > 0 && lv.tier >= 2 && lv.rule.feats.length) hint = lv.rule.feats[0];
    return { ex: contrastive(lv), hint };
  },
  // 与学生无关的"信息最优"老师：最大化版本空间平均准确率（不知道学生怎么想）
  信息最优: (lv, rng, g) => {
    const b = search(lv, (ex) => L.teachQuality(lv, ex), [-1]);
    let hint = -1;
    if (g.hints > 0 && lv.tier >= 2 && lv.rule.feats.length) hint = lv.rule.feats[0];
    return { ex: b.ex, hint };
  },
  // 针对具体学生大脑的近似最优（上限）：知道学生的算法
  最优教师: (lv, rng, g, brain) => {
    const b = search(lv, (ex, hint) => L.expectedAccFor(brain, lv, ex, hint), [-1, 0, 1, 2, 3]);
    return { ex: b.ex, hint: b.hint };
  },
};

/** 学习型画像的两种策略：直觉（多给正例，随机挑）→ 根据第 1 局的错误类型调整 */
export const LEARNER = {
  直觉: (lv, rng) => {
    const P = rng.shuffle(lv.pool.filter(id => lab(lv, id))), N = rng.shuffle(lv.pool.filter(id => !lab(lv, id)));
    const nNeg = Math.max(1, Math.round(lv.K * 0.25));
    return { ex: rng.shuffle(P.slice(0, lv.K - nNeg).concat(N.slice(0, nNeg))).slice(0, lv.K), hint: -1 };
  },
  对照: (lv, rng, g) => PROFILES.对照教学(lv, rng, g),
  多样: (lv) => PROFILES.贪心多样(lv),
};

export function playLevel(lv, rng, g, brain, ex, hint) {
  if (hint >= 0) { if (g.hints > 0) g.hints--; else hint = -1; }
  const r = L.studentLearn(brain, lv, ex, hint, rng);
  const ev = L.evaluate(lv, r.labels, ex.length, false);
  const exp = L.expectedAccFor(brain, lv, ex, hint);
  const q = L.teachQuality(lv, ex);
  const att = L.explainErrors(lv, ex, r);
  let fp = 0, fn = 0;
  ev.res.forEach(x => { if (x.got && !x.truth) fp++; if (!x.got && x.truth) fn++; });
  return { tier: lv.tier, robot: lv.robot.kind, used: ex.length, hint, exp, q, correct: ev.correct, stars: ev.stars, score: ev.score,
    said: r.hyp ? r.hyp.text : '(NN)', rightRule: r.hyp === lv.rule, fp, fn, att };
}
export function playGame(seed, prof, brain) {
  const g = L.newGame(seed);
  const rng = RNG.make(seed ^ 0x9e3779b9);
  const levels = [];
  for (const lv of g.levels) {
    const { ex, hint } = (typeof prof === 'function' ? prof : PROFILES[prof])(lv, rng, g, brain);
    const r = playLevel(lv, rng, g, brain, ex, hint);
    g.results.push({ stars: r.stars, score: r.score });
    levels.push(r);
  }
  const f = L.finalScore(g);
  return { levels, stars: f.stars, total: f.total };
}
