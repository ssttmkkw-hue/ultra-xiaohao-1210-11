// 审讯室 v2 —— 无头模拟（第二轮大改）
// 用法：node sim/03-interrogation.mjs            （开发种子 + 留出种子，输出 research/data/03-interrogation.json）
//       N=300 OVR='{"Q":12}' node sim/03-interrogation.mjs --dev   （只跑开发种子，调参用，不落盘）
//
// ===== 事先登记的淘汰标准（写于跑任何 v2 数据之前，判定只用留出种子）=====
//  若大改后满足任一条，则判定「砍掉」：
//   (1) 朴素的"系统扫描"画像（sweep：固定顺序问满预算、不送检、不对质，但用完整求解器推理）胜率 ≥ 85%
//   (2) 最优画像（胜率最高的非作弊画像）平均用问 < 6
//   (3) 好策略（胜率最高的非作弊画像）与 sweep 的胜率差 < 15pp
//  调参规则：最多 4 轮参数调整，只在开发种子（100000+）上看；最终判定在留出种子（500000+）上跑一次。
import { RNG, summary, winCI, entropy, counts, saveData, table, require, mean } from './lib.mjs';
import fs from 'node:fs';
const L = require('../prototypes/03-interrogation/logic.js');

const DEV = process.argv.includes('--dev');
const N = +(process.env.N || 500);
const OVR = process.env.OVR ? JSON.parse(process.env.OVR) : null;
const DEV_SEED = 100000, HOLD_SEED = 500000;

// ---------- 通用 ----------
const act = (G, a) => L.doAct(G, a);
const live = G => [0, 1, 2, 3].filter(p => L.fatState(G, p) !== 'lawyer');
function tellsOf(G) {
  const t = [0, 0, 0, 0];
  for (const e of G.log) if (e.who != null && (e.tell || e.outcome === 'refuse' && !e.tired)) t[e.who]++;
  return t;
}
function solverAccuse(G, rng, trust) {
  const s = trust ? L.solve(L.itemsFromEntries(G, G.entries), G.cs.cl, G.cs.evidence[0].matches, { forgeable: [], forgedKnown: true }) : L.solveVisible(G);
  const t = tellsOf(G);
  let cands = s.culprits.length ? s.culprits : G.cs.evidence[0].matches;
  const c = cands.slice().sort((a, b) => (t[b] - t[a]) || (rng() - 0.5))[0];
  let slots = s.best.filter(h => h.c === c).map(h => h.s);
  if (!slots.length) slots = L.WINDOW;
  const w = G.cs.evidence.find(e => e.type === 'watch');
  const sl = slots.includes(w.s) && G.lab[w.id] !== 'forged' ? w.s : rng.pick(slots);
  return { c, s: sl, ambiguous: s.culprits.length > 1 };
}
function heuristicAccuse(G, rng) {
  const t = tellsOf(G), m = G.cs.evidence[0].matches;
  const c = m.slice().sort((a, b) => (t[b] - t[a]) || (rng() - 0.5))[0];
  const w = G.cs.evidence.find(e => e.type === 'watch');
  return { c, s: rng.chance(0.6) ? w.s : rng.pick(L.WINDOW), ambiguous: true };
}
function validPairsFor(G, p) {
  // 已标为矛盾、且包含 p 仍有效的证词、且还没拿去对质过的
  const used = G._confronted || (G._confronted = new Set());
  const out = [];
  for (const m of G.marks) if (m.valid) {
    const a = G.entries.find(e => e.id === m.a), b = G.entries.find(e => e.id === m.b);
    for (const en of [a, b]) if (en.kind === 'claim' && en.p === p && !en.retracted && !en.garbled && !en.persisted && !used.has(p + '|' + m.key)) out.push({ m, en });
  }
  return out;
}
function confront(G, p, m) {
  G._confronted = G._confronted || new Set(); G._confronted.add(p + '|' + m.key);
  return act(G, { p, kind: 'confront', pair: [m.a, m.b] });
}
function loadBearing(G) {
  // 承重证据：把它当作伪造剔除后，求解出的凶手集合会变 → 值得花 2 问送检（只用玩家可见信息）
  if (G.cs.evidence.some(e => G.lab[e.id] === 'forged')) return null;
  const s0 = L.solveVisible(G);
  const items = L.itemsFromEntries(G, G.entries), shoe = G.cs.evidence[0].matches;
  const ids = L.forgeableIds(G.cs.evidence).filter(id => !G.lab[id]);
  let best = null;
  for (const id of ids) {
    const r = L.solve(items.filter(x => x.eid !== id), G.cs.cl, shoe, { forgeable: [], forgedKnown: true });
    const differs = r.culprits.join() !== s0.culprits.join() || (s0.best.some(h => h.forged === id));
    if (differs) { const w = s0.best.some(h => h.forged === id) ? 2 : 1; if (!best || w > best.w) best = { id, w }; }
  }
  return best && best.id;
}

const SWEEP_ORDER = [1, 2, 3, 0, 4];
const PROFILES = {
  // 随机：随机问/随机标/偶尔对质送检，凭神态猜
  random(G, rng) {
    let guard = 0;
    while (G.qLeft > 0 && guard++ < 40) {
      const r = rng();
      const ps = live(G); if (!ps.length) break;
      if (r < 0.08) act(G, { kind: 'lab', e: rng.pick(L.forgeableIds(G.cs.evidence)) });
      else if (r < 0.18) act(G, { p: rng.pick(ps), kind: 'rel' });
      else if (r < 0.25) { const p = rng.pick(ps), v = validPairsFor(G, p); if (v.length) confront(G, p, rng.pick(v).m); }
      else act(G, { p: rng.pick(ps), kind: 'slot', t: rng.int(5) });
      if (rng.chance(0.3) && G.entries.length > 2) { const a = rng.pick(G.entries), b = rng.pick(G.entries); if (a.id !== b.id) L.mark(G, a.id, b.id); }
    }
    return heuristicAccuse(G, rng);
  },
  guess(G, rng) { return heuristicAccuse(G, rng); },
  // 系统扫描（朴素，事先登记）：固定顺序问满预算，自动标矛盾，不送检不对质，用完整求解器推理（假设最多一件伪证）
  sweep(G, rng) {
    const order = []; for (const t of SWEEP_ORDER) for (let p = 0; p < 4; p++) order.push({ p, kind: 'slot', t });
    while (G.qLeft > 0 && order.length) { const a = order.shift(); if (L.fatState(G, a.p) === 'lawyer') continue; act(G, a); L.autoMark(G); }
    return solverAccuse(G, rng);
  },
  // 扫描 + 全信证据（不考虑伪证）
  sweepTrust(G, rng) {
    const order = []; for (const t of SWEEP_ORDER) for (let p = 0; p < 4; p++) order.push({ p, kind: 'slot', t });
    while (G.qLeft > 0 && order.length) { const a = order.shift(); if (L.fatState(G, a.p) === 'lawyer') continue; act(G, a); L.autoMark(G); }
    return solverAccuse(G, rng, true);
  },
  // 只审一人：盯一个脚印嫌疑人问到他要律师，剩下的问其他人死亡时段
  single(G, rng) {
    const p = rng.pick(G.cs.evidence[0].matches);
    for (const t of [1, 2, 3, 0, 4, 2]) { if (G.qLeft <= 0) break; act(G, { p, kind: 'slot', t }); L.autoMark(G); }
    for (const q of [0, 1, 2, 3]) if (q !== p && G.qLeft > 0) { act(G, { p: q, kind: 'slot', t: 2 }); L.autoMark(G); }
    return solverAccuse(G, rng);
  },
  // 剧情党：先问每人和死者的关系，再挑神态最可疑的人问几个时段，靠神态指认
  story(G, rng) {
    for (let p = 0; p < 4; p++) act(G, { p, kind: 'rel' });
    const t = tellsOf(G); const order = [0, 1, 2, 3].sort((a, b) => t[b] - t[a]);
    for (const tt of [2, 1, 3]) for (const p of order.slice(0, 2)) if (G.qLeft > 0) { act(G, { p, kind: 'slot', t: tt }); L.autoMark(G); }
    return heuristicAccuse(G, rng);
  },
  // 好策略（侦探）：看证据定方向 → 问"活着的假设"相关的人和时段 → 标矛盾后对质 → 承重证据送检 → 控制疲劳 → 有把握就收手
  detective(G, rng, o = {}) { return detective(G, rng, o); },
  // 作弊参照（不参与判定）：知道每个问题的答案，贪心选让求解器最快收敛的问题
  oracle(G, rng) {
    let guard = 0;
    while (G.qLeft > 0 && guard++ < 30) {
      const s = L.solveVisible(G);
      if (s.culprits.length === 1 && s.culprits[0] === G.cs.culprit && s.margin >= 1) break;
      let best = null;
      for (let p = 0; p < 4; p++) for (let t = 0; t < 5; t++) {
        if (G.asked[p + '|s|' + t] || L.fatState(G, p) === 'lawyer') continue;
        const st = G.cs.story[p][t];
        const items = L.itemsFromEntries(G, G.entries).concat([{ k: 'claim', p, t, loc: st.loc, saw: st.saw }]);
        const r = L.solve(items, G.cs.cl, G.cs.evidence[0].matches, (() => { const f = { forgeable: L.forgeableIds(G.cs.evidence).filter(id => !G.lab[id]), forgedKnown: G.cs.evidence.some(e => G.lab[e.id] === 'forged') }; if (f.forgedKnown) f.forgeable = []; return f; })());
        const okC = r.culprits.includes(G.cs.culprit);
        const sc = (okC ? 10 : 0) - r.culprits.length * 3 + (r.culprits.length === 1 && okC ? r.margin * 2 : 0) + rng() * 0.1;
        if (!best || sc > best.sc) best = { p, t, sc };
      }
      const lb = L.forgeableIds(G.cs.evidence).find(id => !G.lab[id] && G.cs.evidence.find(e => e.id === id).forged);
      if (lb && G.qLeft >= 2 && (!best || best.sc < 8)) { act(G, { kind: 'lab', e: lb }); continue; }
      if (!best) break;
      act(G, { p: best.p, kind: 'slot', t: best.t }); L.autoMark(G);
    }
    return solverAccuse(G, rng);
  },
};

function detective(G, rng, o) {
  const conf = o.noConfront ? false : true, lab = o.noLab ? false : true, stopMargin = o.stopMargin ?? 2;
  let guard = 0;
  const w = G.cs.evidence.find(e => e.type === 'watch');
  while (G.qLeft > 0 && guard++ < 40) {
    const s = L.solveVisible(G);
    if (s.culprits.length === 1 && s.margin >= stopMargin) break;
    // 1) 对质：矛盾里有活着的嫌疑人 → 拿去质问（说谎的无辜者会招，凶手会死扛）
    if (conf) {
      let did = false;
      const cand = s.culprits.length ? s.culprits : [0, 1, 2, 3];
      const order = [0, 1, 2, 3].sort((a, b) => (cand.includes(b) - cand.includes(a)) || (G.fat[a] - G.fat[b]));
      for (const p of order) {
        if (L.fatState(G, p) === 'lawyer' || G.fat[p] >= G.cfg.maxPer - 1) continue;
        const v = validPairsFor(G, p);
        if (v.length) { confront(G, p, v[0].m); L.autoMark(G); did = true; break; }
      }
      if (did) continue;
    }
    // 2) 送检承重证据
    if (lab && G.qLeft >= G.cfg.labCost + 1) {
      const id = loadBearing(G);
      if (id) { act(G, { kind: 'lab', e: id }); continue; }
    }
    // 3) 问一个时段：活着的死亡时段 > 其相邻时段；活着的嫌疑人和可能的目击者；避开疲惫
    const liveS = new Set(s.best.map(h => h.s).concat(s.best.length ? [] : L.WINDOW));
    const liveC = new Set(s.culprits);
    let best = null;
    for (let p = 0; p < 4; p++) {
      if (L.fatState(G, p) !== 'ok') continue;
      for (let t = 0; t < 5; t++) {
        if (G.asked[p + '|s|' + t]) continue;
        let sc = 0;
        if (liveS.has(t)) sc += 3; else if (liveS.has(t - 1) || liveS.has(t + 1)) sc += 1.2;
        if (liveC.has(p)) sc += 1.5;
        const others = G.entries.filter(e => e.kind === 'claim' && e.t === t && e.p !== p).length;
        sc += Math.min(2, others) * 0.6;
        if (G.entries.some(e => e.kind === 'claim' && e.p === p && Math.abs(e.t - t) === 1)) sc += 0.5; // 能检验路线是否走得通
        sc -= G.fat[p] * 0.4;
        sc += rng() * 0.3;
        if (!best || sc > best.sc) best = { p, t, sc };
      }
    }
    if (!best) { // 都累了：问还能问的
      const ps = live(G).filter(p => G.fat[p] < G.cfg.maxPer);
      if (!ps.length) break;
      const p = ps.sort((a, b) => G.fat[a] - G.fat[b])[0];
      const t = [2, 1, 3, 0, 4].find(t => !G.asked[p + '|s|' + t]); if (t == null) break;
      best = { p, t };
    }
    act(G, { p: best.p, kind: 'slot', t: best.t }); L.autoMark(G);
  }
  return solverAccuse(G, rng);
}

// ---------- 跑一个画像 ----------
function runProfile(name, fn, seed0, n, ovr) {
  const rng = RNG.make(name.length * 9973 + 7 + seed0);
  const R = { win: 0, slot: 0, scores: [], q: [], good: [], bad: [], labs: 0, confronts: 0, confess: 0, breaks: 0, tired: 0, garbled: 0, refused: 0,
    losses: 0, lossHerring: 0, lossForged: 0, secs: [], lies: [] };
  for (let i = 0; i < n; i++) {
    const G = L.newGame(seed0 + i, ovr);
    const a = fn(G, rng);
    const r = L.accuse(G, a.c, a.s);
    if (r.win) R.win++; else { R.losses++; if (G.cs.secret[a.c]) R.lossHerring++; if (G.cs.forged && !G.lab[G.cs.evidence.find(e => e.forged).id]) R.lossForged++; }
    if (r.okS) R.slot++;
    R.scores.push(r.total); R.q.push(G.qUsed); R.good.push(G.goodMarks); R.bad.push(G.badMarks);
    R.labs += Object.keys(G.lab).length; R.confronts += G.log.filter(e => e.kind === 'confront').length;
    R.confess += G.confessed.filter(Boolean).length; R.breaks += G.broken[G.cs.culprit] ? 1 : 0;
    R.tired += G.log.filter(e => e.tired).length; R.garbled += G.log.filter(e => e.outcome === 'garble').length; R.refused += G.log.filter(e => e.outcome === 'refuse').length;
    // 估时：读案卷 70s + 每问 25s + 每次标记 12s + 送检 15s + 结案 30s
    R.secs.push(70 + G.qUsed * 25 + (G.goodMarks + G.badMarks) * 12 + Object.keys(G.lab).length * 15 + 30);
    if (process.env.DEBUG_LOSS && name === 'detective' && !r.win) {
      const sv = L.solveVisible(G); const acc = a.c;
      const confAcc = G.log.filter(e => e.kind === 'confront' && e.who === acc).length;
      const vp = G.marks.filter(m => m.valid && [m.a, m.b].some(id => { const en = G.entries.find(e => e.id === id); return en.kind === 'claim' && en.p === acc; })).length;
      const vpc = G.marks.filter(m => m.valid && [m.a, m.b].some(id => { const en = G.entries.find(e => e.id === id); return en.kind === 'claim' && en.p === G.cs.culprit; })).length;
      console.log('LOSS', i, 'cands', sv.culprits.join(','), 'margin', sv.margin, 'acc', acc, 'herring', !!G.cs.secret[acc], 'qLeft', G.qLeft, 'confAcc', confAcc, 'pairsAcc', vp, 'pairsCulprit', vpc, 'askedCulprit', G.fat[G.cs.culprit], 'fat', G.fat.join(''), 'forged', G.cs.forged, 'lab', JSON.stringify(G.lab));
    }
    if (name === 'detective') for (const e of G.log) if (e.who != null) R.lies.push(e.kind + ':' + (e.outcome || '') + (e.tell ? ':tell' : ''));
  }
  const ci = winCI(R.win, n);
  return { winRate: +(R.win / n).toFixed(3), ci, slotAcc: +(R.slot / n).toFixed(3), score: summary(R.scores), questions: summary(R.q),
    goodMarks: +mean(R.good).toFixed(2), badMarks: +mean(R.bad).toFixed(2), labsPerGame: +(R.labs / n).toFixed(2), confrontsPerGame: +(R.confronts / n).toFixed(2),
    confessPerGame: +(R.confess / n).toFixed(2), culpritBroke: +(R.breaks / n).toFixed(3), tiredAnswersPerGame: +(R.tired / n).toFixed(2), garbledPerGame: +(R.garbled / n).toFixed(2), refusedPerGame: +(R.refused / n).toFixed(2),
    lossFromHerring: R.losses ? +(R.lossHerring / R.losses).toFixed(3) : 0, lossWithUntestedForgery: R.losses ? +(R.lossForged / R.losses).toFixed(3) : 0,
    minutes: +(mean(R.secs) / 60).toFixed(1), outcomeEntropy: R.lies.length ? entropy(R.lies) : null };
}

// ---------- 学习型画像：跨 2 局 ----------
function runLearner(seed0, n, ovr) {
  // 第 1 局：凭直觉的"扫描型"（不送检、不对质）。局后看真相复盘：
  //   若输了且（有伪证没送检 或 指认了撒小谎的无辜者）→ 第 2 局改成侦探打法（对质 + 送检），否则照旧。
  const rng = RNG.make(4242 + seed0);
  const out = { n, changed: 0, g1Win: 0, g2Win: 0, g2WinChanged: 0, g2WinUnchanged: 0, nChanged: 0, nUnchanged: 0, cfChangedIfKept: 0 };
  for (let i = 0; i < n; i++) {
    const G1 = L.newGame(seed0 + 2 * i, ovr);
    const a1 = PROFILES.sweep(G1, rng); const r1 = L.accuse(G1, a1.c, a1.s);
    if (r1.win) out.g1Win++;
    const forgedMissed = G1.cs.forged && !G1.lab[G1.cs.evidence.find(e => e.forged).id];
    const herring = !!G1.cs.secret[a1.c];
    const change = !r1.win; if (change) { out.reasonForged = (out.reasonForged || 0) + (forgedMissed ? 1 : 0); out.reasonHerring = (out.reasonHerring || 0) + (herring ? 1 : 0); }
    const G2 = L.newGame(seed0 + 2 * i + 1, ovr);
    const a2 = change ? detective(G2, rng, {}) : PROFILES.sweep(G2, rng);
    const r2 = L.accuse(G2, a2.c, a2.s);
    if (r2.win) out.g2Win++;
    if (change) {
      out.changed++; out.nChanged++; if (r2.win) out.g2WinChanged++;
      const G2b = L.newGame(seed0 + 2 * i + 1, ovr); const ab = PROFILES.sweep(G2b, rng); if (L.accuse(G2b, ab.c, ab.s).win) out.cfChangedIfKept++;
    } else { out.nUnchanged++; if (r2.win) out.g2WinUnchanged++; }
  }
  return { games: n, changedRate: +(out.changed / n).toFixed(3), g1WinRate: +(out.g1Win / n).toFixed(3), g2WinRate: +(out.g2Win / n).toFixed(3),
    g2WinIfChanged: out.nChanged ? +(out.g2WinChanged / out.nChanged).toFixed(3) : null,
    g2WinIfChangedButKeptSweep_counterfactual: out.nChanged ? +(out.cfChangedIfKept / out.nChanged).toFixed(3) : null,
    g2WinIfUnchanged: out.nUnchanged ? +(out.g2WinUnchanged / out.nUnchanged).toFixed(3) : null };
}

// ---------- 案件层面 ----------
function caseStats(seed0, n, ovr) {
  const cfg = Object.assign({}, L.DEFAULTS, ovr || {});
  const seg = [], forged = [], secrets = [], secW = [], sloppy = [], mis = [], att = [], slotU = [];
  for (let i = 0; i < n; i++) {
    const cs = L.genCase(seed0 + i, cfg);
    seg.push(cs.lies[cs.culprit].length); forged.push(cs.forged || 'none'); secrets.push(cs.secret.filter(Boolean).length);
    secW.push(cs.secret.filter(s => s && L.WINDOW.includes(s.t)).length); sloppy.push(cs.sloppy ? 1 : 0); mis.push(cs.misdirect != null ? 1 : 0); att.push(cs.attempts); slotU.push(cs.slotUnique ? 1 : 0);
  }
  return { n, culpritLieSlots: counts(seg), forged: counts(forged), secretsPerCase: counts(secrets), windowSecrets: counts(secW), sloppyLiar: mean(sloppy), misdirect: mean(mis), deathSlotUniqueWithFullInfo: mean(slotU), genAttempts: summary(att) };
}

function runAll(seed0, n, ovr, label) {
  const res = { label, seed0, n, profiles: {} };
  const rows = [];
  for (const [name, fn] of Object.entries(PROFILES)) {
    const P = runProfile(name, fn, seed0, n, ovr); res.profiles[name] = P;
    rows.push({ 画像: name, 胜率: P.winRate, '95%CI': P.ci.join('~'), 时段对: P.slotAcc, 均分: P.score.mean, 用问: P.questions.mean, 对标: P.goodMarks, 送检: P.labsPerGame, 对质: P.confrontsPerGame, 招认: P.confessPerGame, 凶手崩溃: P.culpritBroke, 疲惫答: P.tiredAnswersPerGame, 败因红鲱鱼: P.lossFromHerring, 败局有未检伪证: P.lossWithUntestedForgery, 分钟: P.minutes });
  }
  res.learner = runLearner(seed0 + 50000, Math.min(n, 400), ovr);
  res.table = table(rows);
  // 判定
  const nonCheat = Object.entries(res.profiles).filter(([k]) => k !== 'oracle');
  const [bestName, best] = nonCheat.sort((a, b) => b[1].winRate - a[1].winRate)[0];
  const sw = res.profiles.sweep;
  res.criteria = {
    c1_sweepWin: sw.winRate, c1_fail: sw.winRate >= 0.85,
    c2_bestProfile: bestName, c2_bestQ: best.questions.mean, c2_fail: best.questions.mean < 6,
    c3_gapPP: +((best.winRate - sw.winRate) * 100).toFixed(1), c3_fail: (best.winRate - sw.winRate) < 0.15,
  };
  res.criteria.verdict = (res.criteria.c1_fail || res.criteria.c2_fail || res.criteria.c3_fail) ? '砍掉' : '保留';
  return res;
}

const t0 = Date.now();
const dev = runAll(DEV_SEED, N, OVR, 'dev');
console.log('\n### 开发种子（' + DEV_SEED + '+，每画像 ' + N + ' 局）' + (OVR ? ' OVR=' + JSON.stringify(OVR) : '') + '\n');
console.log(dev.table);
console.log('学习型：', JSON.stringify(dev.learner));
console.log('判定（开发种子，仅参考）：', JSON.stringify(dev.criteria));
if (!DEV) {
  const hold = runAll(HOLD_SEED, N, OVR, 'holdout');
  console.log('\n### 留出种子（' + HOLD_SEED + '+，每画像 ' + N + ' 局）——正式判定\n');
  console.log(hold.table);
  console.log('学习型：', JSON.stringify(hold.learner));
  console.log('判定（留出种子）：', JSON.stringify(hold.criteria));
  const cases = caseStats(HOLD_SEED, 300, OVR);
  console.log('案件：', JSON.stringify(cases));
  let r1 = null; try { r1 = JSON.parse(fs.readFileSync(new URL('../research/data/03-interrogation-r1.json', import.meta.url))); } catch (e) {}
  const r1c = r1 && { sweepWin: r1.profiles.sweep.winRate, optimalQ: r1.profiles.optimal.questions.mean, bestNonCheat: Math.max(...Object.values(r1.profiles).map(p => p.winRate)), gapPP: +((Math.max(...Object.values(r1.profiles).map(p => p.winRate)) - r1.profiles.sweep.winRate) * 100).toFixed(1) };
  console.log('第一轮对照：', JSON.stringify(r1c));
  saveData('03-interrogation.json', { version: 'v2', params: Object.assign({}, L.DEFAULTS, OVR || {}), criteriaPreRegistered: '(1) sweep 胜率 ≥85% 或 (2) 最优非作弊画像平均用问 <6 或 (3) 最优非作弊画像 − sweep <15pp ⇒ 砍掉；判定用留出种子', dev, holdout: hold, cases, r1Comparison: r1c, secs: Math.round((Date.now() - t0) / 1000) });
}
console.log('用时', Math.round((Date.now() - t0) / 1000), 's');
