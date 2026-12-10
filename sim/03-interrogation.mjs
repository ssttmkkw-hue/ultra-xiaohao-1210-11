// 审讯室：十二问 —— 无头模拟
// 用法：node sim/03-interrogation.mjs [--before]   （--before 用平衡调整前的参数跑，便于对比）
import { RNG, summary, winCI, entropy, counts, hist, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/03-interrogation/logic.js');

const BEFORE = { Q: 12, shoeAllProb: 0.5, secretProb: 0.55, secretWindowProb: 0.5, herringCamProb: 0.65, emptyAlibi: null };
const argBefore = process.argv.includes('--before');
const N = +(process.env.N || 600);
const OVR = argBefore ? BEFORE : (process.env.OVR ? JSON.parse(process.env.OVR) : null);

// ---------- 玩家推理 ----------
function tellsOf(G) {
  const t = [0, 0, 0], ts = [{}, {}, {}];
  for (const e of G.log) if (e.tell || /拒绝|无可奉告|换个话题|不想说/.test(e.text || '')) { t[e.who]++; }
  for (const e of G.log) if (e.tell && e.kind === 'slot') { const en = G.entries.find(x => x.id === e.entries[0]); if (en) ts[e.who][en.t] = (ts[e.who][en.t] || 0) + 1; }
  return { t, ts };
}
function solverAccuse(G, rng) {
  const s = L.solveVisible(G); const { t, ts } = tellsOf(G);
  let cands = s.culprits.length ? s.culprits : L.DEFAULTS && G.cs.evidence[0].matches;
  // 并列时：看压力条 + 神态
  const score = p => G.pressure[p] + 8 * t[p] + rng() * 3;
  const c = cands.slice().sort((a, b) => score(b) - score(a))[0];
  let slots = s.best.filter(h => h.c === c).map(h => h.s);
  if (!slots.length) slots = L.WINDOW;
  const sl = slots.slice().sort((a, b) => ((ts[c][b] || 0) - (ts[c][a] || 0)) || (rng() - 0.5))[0];
  return { c, s: sl, ambiguous: s.culprits.length > 1 };
}
function heuristicAccuse(G, rng) {
  const { t } = tellsOf(G); const m = G.cs.evidence[0].matches;
  const c = m.slice().sort((a, b) => (G.pressure[b] + 6 * t[b] + rng() * 10) - (G.pressure[a] + 6 * t[a] + rng() * 10))[0];
  return { c, s: rng.pick(L.WINDOW), ambiguous: true };
}

// ---------- 画像 ----------
function act(G, a) { const pl = L.prepare(G, a); if (!pl) return false; L.commit(G, pl, L.localSay(G, pl), 'local'); return true; }
function randomMarks(G, rng, p) {
  if (!rng.chance(p) || G.entries.length < 2) return;
  const a = rng.pick(G.entries), b = rng.pick(G.entries); if (a.id !== b.id) L.mark(G, a.id, b.id);
}
function solved(G) { const s = L.solveVisible(G); return s.culprits.length === 1 && s.slots.length === 1; }

const allActions = (G) => {
  const r = [];
  for (let p = 0; p < 3; p++) {
    for (let t = 0; t < 4; t++) r.push({ p, kind: 'slot', t });
    r.push({ p, kind: 'rel' });
    for (let q = 0; q < 3; q++) if (q !== p) r.push({ p, kind: 'op', q });
    for (const e of G.cs.evidence) if (!G.usedEv[e.id]) r.push({ p, kind: 'ev', e: e.id });
  }
  return r;
};

const PROFILES = {
  // 随机提问，偶尔乱标矛盾，凭感觉指认
  random(G, rng) {
    while (G.qLeft > 0) { act(G, rng.pick(allActions(G))); randomMarks(G, rng, 0.25); }
    return heuristicAccuse(G, rng);
  },
  // 系统排查：按时段扫（先死亡时段），每问后标出看得见的矛盾，问满或确定即结案
  sweep(G, rng) {
    const order = [];
    for (const t of [1, 2, 0, 3]) for (let p = 0; p < 3; p++) order.push({ p, kind: 'slot', t });
    while (G.qLeft > 0 && order.length) { act(G, order.shift()); L.autoMark(G); if (solved(G)) break; }
    return solverAccuse(G, rng);
  },
  // 证据优先：先把每件证据出示给最相关的人，再问死亡时段
  evidence(G, rng) {
    const ev = G.cs.evidence;
    for (const e of ev) {
      const p = e.type === 'shoe' ? rng.pick(e.matches) : e.p != null ? e.p : rng.pick(ev[0].matches);
      act(G, { p, kind: 'ev', e: e.id }); L.autoMark(G);
    }
    const order = []; for (const t of [1, 2]) for (let p = 0; p < 3; p++) order.push({ p, kind: 'slot', t });
    for (const t of [0, 3]) for (let p = 0; p < 3; p++) order.push({ p, kind: 'slot', t });
    while (G.qLeft > 0 && order.length) { act(G, order.shift()); L.autoMark(G); if (solved(G)) break; }
    return solverAccuse(G, rng);
  },
  // 只审一人：盯着脚印嫌疑人之一问到底
  single(G, rng) {
    const p = rng.pick(G.cs.evidence[0].matches);
    const order = [1, 2, 0, 3].map(t => ({ p, kind: 'slot', t })).concat([{ p, kind: 'rel' }], G.cs.evidence.map(e => ({ p, kind: 'ev', e: e.id })), [0, 1, 2].filter(q => q !== p).map(q => ({ p, kind: 'op', q })));
    while (G.qLeft > 0) { if (order.length) act(G, order.shift()); else act(G, { p, kind: 'slot', t: rng.pick([1, 2]) }); L.autoMark(G); }
    return solverAccuse(G, rng);
  },
  // 上来就猜：看完脚印直接指认
  guess(G, rng) { return { c: rng.pick(G.cs.evidence[0].matches), s: rng.pick(L.WINDOW), ambiguous: true }; },
  // 探索型：先聊关系、互评，再问时段，乱标少量
  explorer(G, rng) {
    const order = [];
    for (let p = 0; p < 3; p++) order.push({ p, kind: 'rel' });
    for (let p = 0; p < 3; p++) order.push({ p, kind: 'op', q: (p + 1) % 3 });
    for (const t of [1, 2]) for (let p = 0; p < 3; p++) order.push({ p, kind: 'slot', t });
    while (G.qLeft > 0 && order.length) { act(G, order.shift()); L.autoMark(G); randomMarks(G, rng, 0.1); }
    return solverAccuse(G, rng);
  },
  // 最优求解器：脚印嫌疑人的死亡时段 → 验证不在场 → 用命中证据和矛盾施压 → 一确定就结案
  optimal(G, rng) {
    const m = G.cs.evidence[0].matches;
    const asked = new Set();
    const pickNext = () => {
      // 候选：所有未问过的时段问题；评分 = 能让多少假设出局（一步前瞻，用"该人说法任意"近似：优先嫌疑人的死亡时段，再问其不在场地点的同时段他人）
      const s = L.solveVisible(G);
      const live = new Set(s.best.map(h => h.c));
      const cand = [];
      for (const t of [1, 2]) for (const p of [0, 1, 2]) if (!asked.has(p + '|' + t)) cand.push({ p, t, w: (live.has(p) ? 3 : 1) + (m.includes(p) ? 1 : 0) });
      for (const t of [0, 3]) for (const p of [0, 1, 2]) if (!asked.has(p + '|' + t)) cand.push({ p, t, w: 0.2 });
      cand.sort((a, b) => b.w - a.w || rng() - 0.5);
      return cand[0];
    };
    while (G.qLeft > 0) {
      if (solved(G)) break;
      const n = pickNext(); if (!n) break; asked.add(n.p + '|' + n.t);
      act(G, { p: n.p, kind: 'slot', t: n.t }); L.autoMark(G);
    }
    // 还有余量且仍有歧义时，用证据对压力最高者施压
    for (const e of G.cs.evidence) {
      if (G.qLeft <= 0 || solved(G)) break;
      const s = L.solveVisible(G); const p = s.culprits.slice().sort((a, b) => G.pressure[b] - G.pressure[a])[0];
      if (p != null && !G.usedEv[e.id]) { act(G, { p, kind: 'ev', e: e.id }); L.autoMark(G); }
    }
    return solverAccuse(G, rng);
  },
  // 漏洞测试：对同一人反复问同一句
  spam(G, rng) {
    const p = rng.pick(G.cs.evidence[0].matches), t = rng.pick([1, 2]);
    while (G.qLeft > 0) { act(G, { p, kind: 'slot', t }); L.autoMark(G); }
    return solverAccuse(G, rng);
  }
};

// ---------- 案件层面：难度 ----------
function minQuestions(cs) {
  // 只用 12 个时段问题 + 全部证据，最少几问能唯一锁定凶手（不靠施压/口误）
  const ev = L.evidenceItems(cs.evidence), shoe = cs.evidence[0].matches;
  const qs = []; for (let p = 0; p < 3; p++) for (let t = 0; t < 4; t++) qs.push({ k: 'claim', p, t, loc: cs.story[p][t].loc, saw: cs.story[p][t].saw });
  if (L.solve(ev, cs.cl, shoe).culprits.length === 1) return 0;
  const n = qs.length;
  for (let k = 1; k <= n; k++) {
    const idx = [...Array(k).keys()];
    while (true) {
      const s = L.solve(ev.concat(idx.map(i => qs[i])), cs.cl, shoe);
      if (s.culprits.length === 1 && s.culprits[0] === cs.culprit) return k;
      let i = k - 1; while (i >= 0 && idx[i] === n - k + i) i--;
      if (i < 0) break; idx[i]++; for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
  }
  return 99;
}

function run() {
  const out = { params: argBefore ? 'before' : 'after', N, profiles: {}, cases: {} };
  const rows = [];
  const lines = [], outcomes = [];
  for (const [name, fn] of Object.entries(PROFILES)) {
    const rng = RNG.make(name.length * 9973 + 7);
    const R = { win: 0, slot: 0, scores: [], q: [], good: [], bad: [], breaks: 0, cBreaks: 0, herring: 0, losses: 0, ambiguous: 0, secs: [] };
    for (let i = 0; i < N; i++) {
      const G = L.newGame(100000 + i, OVR);
      const a = fn(G, rng);
      const r = L.accuse(G, a.c, a.s, G.cs.cl);
      if (r.win) R.win++; else { R.losses++; if (G.cs.secret[a.c]) R.herring++; }
      if (r.okS) R.slot++;
      if (a.ambiguous) R.ambiguous++;
      R.scores.push(r.total); R.q.push(G.qUsed); R.good.push(G.goodMarks); R.bad.push(G.badMarks);
      R.breaks += G.broken.filter(Boolean).length; if (G.broken[G.cs.culprit]) R.cBreaks++;
      // 估时：读案卷 60s + 每问 22s + 每次标记 12s + 结案 30s
      R.secs.push(60 + G.qUsed * 22 + (G.goodMarks + G.badMarks) * 12 + 30);
      if (name === 'sweep' || name === 'explorer') for (const e of G.log) { if (e.kind !== 'break') lines.push(e.text); }
      if (name === 'random') for (const e of G.log) outcomes.push(e.kind + ':' + (e.tell ? 'tell' : '') + (/口误|不，|——我是说|不对/.test(e.text) ? 'slip' : ''));
    }
    const ci = winCI(R.win, N);
    out.profiles[name] = { winRate: +(R.win / N).toFixed(3), ci, slotAcc: +(R.slot / N).toFixed(3), score: summary(R.scores), questions: summary(R.q),
      goodMarks: +mean(R.good).toFixed(2), badMarks: +mean(R.bad).toFixed(2), breakdownsPerGame: +(R.breaks / N).toFixed(2), culpritBroke: +(R.cBreaks / N).toFixed(3),
      herringOfLosses: R.losses ? +(R.herring / R.losses).toFixed(3) : 0, ambiguousAccuse: +(R.ambiguous / N).toFixed(3), minutes: +(mean(R.secs) / 60).toFixed(1) };
    const P = out.profiles[name];
    rows.push({ 画像: name, 胜率: P.winRate, '95%CI': ci.join('~'), 时段对: P.slotAcc, 均分: P.score.mean, 用问: P.questions.mean, 对标: P.goodMarks, 错标: P.badMarks, 凶手崩溃: P.culpritBroke, 败因红鲱鱼: P.herringOfLosses, 分钟: P.minutes });
  }
  // 案件难度
  const mq = [], secrets = [], secretsWin = [], alibiType = [], att = [];
  const NC = Math.min(N, 300);
  for (let i = 0; i < NC; i++) {
    const cs = L.genCase(100000 + i, L.DEFAULTS && OVR ? Object.assign({}, L.DEFAULTS, OVR) : undefined);
    mq.push(minQuestions(cs)); att.push(cs.attempts);
    secrets.push(cs.secret.filter(Boolean).length);
    secretsWin.push(cs.secret.filter(s => s && L.WINDOW.includes(s.t)).length);
    alibiType.push(cs.evidence.some(e => e.type === 'empty') ? 'empty-cam' : 'testimony');
  }
  out.cases = { n: NC, minQuestions: summary(mq), minQHist: counts(mq), secretsPerCase: counts(secrets), windowSecrets: counts(secretsWin), alibiBreaker: counts(alibiType), genAttempts: summary(att) };
  out.diversity = { lineEntropy: entropy(lines), distinctLines: new Set(lines).size, totalLines: lines.length, outcomeEntropy: entropy(outcomes), outcomes: counts(outcomes) };
  console.log('\n### 画像对比（' + (argBefore ? '调整前' : '调整后') + '，每画像 ' + N + ' 局）\n');
  console.log(table(rows));
  console.log('\n### 案件难度（最少几个时段问题能唯一锁定凶手，不含施压）\n');
  console.log(table(Object.entries(out.cases.minQHist).map(([k, v]) => ({ 最少问题数: k, 案件数: v }))));
  console.log('\nminQ', JSON.stringify(out.cases.minQuestions), 'alibi破解方式', JSON.stringify(out.cases.alibiBreaker), '窗口内红鲱鱼数', JSON.stringify(out.cases.windowSecrets));
  console.log('台词：', out.diversity.distinctLines, '/', out.diversity.totalLines, '种，熵', out.diversity.lineEntropy, 'bit；行为熵', out.diversity.outcomeEntropy);
  return out;
}

const res = run();
if (argBefore) saveData('03-interrogation-before.json', res);
else {
  // 把调整前的数据一并存档（若已跑过）
  try { res.before = JSON.parse((await import('node:fs')).readFileSync(new URL('../research/data/03-interrogation-before.json', import.meta.url))); } catch (e) {}
  saveData('03-interrogation.json', res);
}
