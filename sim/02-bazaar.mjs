// 夜市砍价 · 无头模拟：多种玩家画像 × N 局 → research/data/02-bazaar.json
// 用法：node sim/02-bazaar.mjs [局数=1000]
import { RNG, summary, winCI, entropy, counts, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/02-bazaar/logic.js');

const N = +(process.argv[2] || 1000);
const TIDS = L.TACTICS.map(t => t.id);
// 每轮真人耗时估计：读台词 + 选话术 + 调价 ≈ 9s；每摊进出/看货 ≈ 10s；结算 ≈ 20s
const SEC_ROUND = 9, SEC_STALL = 10, SEC_END = 20;

const mid = o => (o.lo + o.hi) / 2;
const cap = o => Math.min(o.cash, Math.floor(mid(o) * 0.85)); // 理性玩家不付超过行情 85%
const BEST = { // "读心型"学到的 性格→最佳话术（来自规则表的常识，真人玩几局也能摸到）
  hearty: ['cash', 'walk', 'fault'], shrewd: ['fault', 'cash', 'walk'], moody: ['praise', 'rapport', 'story'],
  nostalgic: ['story', 'rapport', 'praise'], hurry: ['walk', 'cash', 'fault']
};
const WK2T = Object.fromEntries(L.WEAK_IDS.map(w => [w, L.WEAK[w].tactic]));

// ---- 玩家画像：bot(obs, mem, rng, last) ----
const P = {
  随机: (o, m, r) => {
    if (r.chance(0.08)) return { act: o.ask <= o.cash ? 'accept' : 'skip' };
    if (r.chance(0.04)) return { act: 'skip' };
    return { act: 'offer', offer: Math.round(o.ask * (0.3 + 0.7 * r())), tactic: r.pick(TIDS) };
  },
  摆烂: (o) => ({ act: o.ask <= o.cash ? 'accept' : 'skip' }),
  狠压: (o, m, r, last) => {
    if (last && last.counter && last.counter <= cap(o) && o.mood <= 0) return { act: 'accept' };
    const off = Math.round(o.A0 * (0.3 + 0.05 * o.round));
    if (off > cap(o)) return { act: 'skip' };
    return { act: 'offer', offer: off, tactic: r.chance(0.7) ? 'fault' : 'walk' };
  },
  对半砍: (o, m, r, last) => {
    const st = m.stall;
    if (!st.off) st.off = Math.round(o.ask / 2);
    else st.off = Math.round((st.off + o.ask) / 2);
    if (o.ask - st.off <= 2 && o.ask <= cap(o)) return { act: 'accept' };
    if (st.off > cap(o)) return o.ask <= cap(o) ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: st.off, tactic: r.pick(TIDS) };
  },
  贪心等让步: (o, m, r, last) => {
    const st = m.stall;
    const drop = last && last.counter != null ? (st.prev - last.counter) : 99;
    st.prev = o.ask;
    if (last && (drop <= 1 || o.mood <= 1) && o.ask <= cap(o)) return { act: 'accept' };
    if (o.mood <= 0) return { act: 'skip' };
    return { act: 'offer', offer: Math.min(cap(o), Math.round(o.A0 * 0.5)), tactic: ['fault', 'cash', 'praise'][o.round % 3] };
  },
  探索型: (o, m, r, last) => {
    const st = m.stall; st.drops = st.drops || {};
    if (last && last.counter != null) st.drops[st.lastTac] = (st.prev - last.counter) / Math.max(1, st.prev);
    st.prev = o.ask;
    if (!st.off) st.off = Math.round(o.ask * 0.5); else st.off = Math.round(st.off + (o.ask - st.off) * 0.3);
    if ((o.ask - st.off <= 2 || o.mood <= 1) && o.ask <= cap(o)) return { act: 'accept' };
    if (o.mood <= 0 || st.off > cap(o)) return { act: 'skip' };
    let tac;
    if (o.round < 3) tac = r.shuffle(TIDS.filter(t => !(t in st.drops)))[0] || 'fault';
    else tac = Object.entries(st.drops).sort((a, b) => b[1] - a[1])[o.round % 2][0];
    st.lastTac = tac;
    return { act: 'offer', offer: st.off, tactic: tac };
  },
  读心型: mkReader(false),
  读心型_蒙眼: mkReader(true), // 消融：看不到台词线索（tell/暗示被随机化），只剩外貌与心情
};
for (const t of TIDS) P['只用' + L.TAC[t].name] = (o, m, r, last) => {
  const st = m.stall;
  if (!st.off) st.off = Math.round(o.ask * 0.5); else st.off = Math.round(st.off + (o.ask - st.off) * 0.3);
  if ((o.ask - st.off <= 2 || o.mood <= 1) && o.ask <= cap(o)) return { act: 'accept' };
  if (o.mood <= 0 || st.off > cap(o)) return { act: 'skip' };
  return { act: 'offer', offer: st.off, tactic: t };
};

function mkReader(blind) {
  return (o, m, r, last) => {
    const st = m.stall;
    if (!st.init) { st.init = 1; st.lo = Math.round(mid(o) * 0.4); st.hi = o.ask; st.used = []; st.trust = o.lookPersona === 'shrewd' ? 0.5 : 1; }
    let tell = last && last.tell, hint = last && last.hint;
    if (blind && last) { tell = r.pick(['insult', 'below', 'close']); hint = r.chance(0.3) ? r.pick(L.WEAK_IDS) : null; }
    if (hint) st.wk = hint;
    if (last && last.hit) st.wk = st.wkConfirmed = WK2T[o.wkRevealed] ? o.wkRevealed : st.wk;
    if (last && last.offer) {
      const off = last.offer;
      if (tell === 'insult') st.lo = Math.max(st.lo, Math.round(off / 0.75));
      else if (tell === 'below') { if (r.chance(st.trust)) st.lo = Math.max(st.lo, off + 1); }
      else if (tell === 'close') st.hi = Math.min(st.hi, off);
      if (last.floorClaim) st.hi = Math.min(st.hi, o.ask);
      if (st.lo > st.hi) st.lo = Math.max(1, st.hi - 2);
    }
    st.hi = Math.min(st.hi, o.ask);
    const target = Math.round(st.lo + (st.hi - st.lo) * 0.35);
    if (o.ask <= cap(o) && (o.ask - st.lo <= Math.max(2, 0.08 * o.ask) || o.mood <= 1)) return { act: 'accept' };
    if (o.mood <= 0 || target > cap(o)) return o.ask <= cap(o) ? { act: 'accept' } : { act: 'skip' };
    // 话术：已知软肋 > 外貌推断的性格最佳 > 轮换，避免连续重复
    const prev = st.used.slice(-1)[0];
    let cands = [];
    if (st.wk) cands.push(WK2T[st.wk]);
    cands.push(...BEST[o.lookPersona]);
    let tac = cands.find(t => t !== prev) || 'fault';
    if (st.wk && WK2T[st.wk] !== prev) tac = WK2T[st.wk];
    st.used.push(tac);
    return { act: 'offer', offer: Math.max(1, Math.min(cap(o), target)), tactic: tac };
  };
}

// ---- 跑局（自写循环以记录细节：线索、台词、让步） ----
function runGame(seed, bot, cfg) {
  const st = L.newGame(seed, { cfg });
  const br = RNG.make(seed ^ 0x5bd1e995);
  const mem = {}; let last = null, steps = 0;
  const lines = [], tellLog = [], tacUse = [], conc = [];
  while (!st.over && steps++ < 500) {
    if (st.phase === 'street') { const ev = L.enterStall(st); lines.push(ev.text); mem.stall = {}; last = null; continue; }
    const o = L.observe(st), m = L.current(st);
    const a = bot(o, mem, br, last);
    if (a.act === 'accept' && st.cash >= m.A) { last = L.acceptAsk(st); }
    else if (a.act === 'offer') {
      const off = Math.max(1, Math.min(st.cash, Math.round(a.offer)));
      const A = m.A, gap = m.A - m.F;
      const d = L.localRespond(st, off, a.tactic); d.src = 'local';
      const res = L.applyDecision(st, off, d);
      if (res.error) { L.leaveStall(st); last = null; continue; }
      res.floorClaim = d.floorClaim; res.counter = res.counter;
      lines.push(d.line); tacUse.push(a.tactic);
      if (res.outcome === 'counter') { tellLog.push(`${m.persona}:${d.tell}:${off < m.F ? 'lt' : 'ge'}`); conc.push({ t: a.tactic, p: m.persona, hit: d.hit, frac: gap > 0 ? (A - res.counter) / gap : 0 }); }
      last = res;
    } else { L.leaveStall(st); last = null; }
  }
  const f = L.settle(st);
  return { f, st, stuck: !st.over, lines, tellLog, tacUse, conc };
}

function runProfile(name, bot, cfg, n = N, seed0 = 1000) {
  const tot = [], rounds = [], mins = [], effs = [], rate = [], ws = [], lg = [], hits = [], bought = [], timeouts = [];
  let stuck = 0; const lines = [], tells = [], tacs = [], conc = [];
  for (let i = 0; i < n; i++) {
    const g = runGame(seed0 + i, bot, cfg);
    tot.push(g.f.total); rounds.push(g.st.stats.rounds); rate.push(g.f.rating.id);
    const visited = g.st.stalls.filter(s => s.status !== 'closed' && s.status !== 'pending').length;
    mins.push((g.st.stats.rounds * SEC_ROUND + visited * SEC_STALL + SEC_END) / 60);
    if (g.f.effMean != null) effs.push(g.f.effMean);
    ws.push(g.st.stats.walkouts); lg.push(g.st.stats.letgos); hits.push(g.st.stats.hits); bought.push(g.f.bought);
    timeouts.push(g.st.stalls.some(s => s.status === 'closed') ? 1 : 0);
    if (g.stuck) stuck++;
    if (i < 300) { lines.push(...g.lines); tells.push(...g.tellLog); tacs.push(...g.tacUse); }
    conc.push(...g.conc);
  }
  const good = tot.filter(x => x >= 125).length, great = tot.filter(x => x >= 145).length, master = tot.filter(x => x >= 165).length, loss = tot.filter(x => x < 100).length;
  return {
    name, n, total: summary(tot), good: +(good / n).toFixed(3), goodCI: winCI(good, n), great: +(great / n).toFixed(3), master: +(master / n).toFixed(3), loss: +(loss / n).toFixed(3),
    ratings: counts(rate), rounds: summary(rounds), minutes: +mean(mins).toFixed(2), minutesP90: +[...mins].sort((a, b) => a - b)[Math.floor(n * 0.9)].toFixed(2),
    priceEff: +mean(effs).toFixed(3), walkouts: +mean(ws).toFixed(2), letgos: +mean(lg).toFixed(2), hits: +mean(hits).toFixed(2), bought: +mean(bought).toFixed(2),
    timeoutRate: +mean(timeouts).toFixed(3), stuck, lineEntropy: entropy(lines), uniqueLines: new Set(lines).size, tacticEntropy: tacs.length ? entropy(tacs) : 0,
    _conc: conc, _tells: tells
  };
}

function runAll(cfg, label) {
  const res = Object.entries(P).map(([k, b]) => runProfile(k, b, cfg));
  console.log(`\n### ${label}（每画像 ${N} 局）\n`);
  console.log(table(res.map(r => ({
    画像: r.name, 均资产: r.total.mean, 中位: r.total.p50, '≥125小赚': r.good, '95%CI': r.goodCI.join('~'), '≥145好手': r.great, '≥165大师': r.master, 亏本率: r.loss,
    成交数: r.bought, 价位: r.priceEff, 翻脸: r.walkouts, 被放走: r.letgos, 软肋: r.hits, 轮数: r.rounds.mean, 分钟: r.minutes, 超时: r.timeoutRate, 卡死: r.stuck
  }))));
  return res;
}

// 话术效果：各性格下，每种话术平均缩小差距的比例（只计还价轮）
function tacticMatrix(res) {
  const all = res.flatMap(r => r._conc);
  const rows = L.PERSONA_IDS.map(p => {
    const row = { 性格: L.PERSONAS[p].name };
    for (const t of TIDS) { const xs = all.filter(c => c.p === p && c.t === t); row[L.TAC[t].name] = xs.length ? +mean(xs.map(c => c.frac)).toFixed(2) : '-'; }
    return row;
  });
  const hitRow = { 性格: '戳中软肋(全体)' };
  for (const t of TIDS) { const xs = all.filter(c => c.t === t && c.hit); hitRow[L.TAC[t].name] = xs.length ? +mean(xs.map(c => c.frac)).toFixed(2) : '-'; }
  rows.push(hitRow);
  return rows;
}
// 线索可信度：商贩说"below/进货都不止"时，出价真的低于底价的比例（按性格）
function tellReliability(res) {
  const all = res.flatMap(r => r._tells);
  return L.PERSONA_IDS.map(p => {
    const xs = all.filter(s => s.startsWith(p + ':'));
    const f = tag => { const ys = xs.filter(s => s.split(':')[1] === tag); return ys.length ? +(ys.filter(s => s.endsWith(':lt')).length / ys.length).toFixed(2) : '-'; };
    return { 性格: L.PERSONAS[p].name, '说"亏本"时真低于底价': f('below'), '说"差一点"时真低于底价': f('close'), '说"侮辱"时真低于底价': f('insult'), 样本: xs.length };
  });
}

// ---- 平衡：调整前（v0）与调整后（当前 CFG） ----
// v0 = 首版参数（"现钱爽快"对所有性格都好用、更漏宽松、底价区间窄、软肋收益低）
const V0 = JSON.parse(process.env.BAZAAR_V0 || 'null') || {
  nightTime: 30, hitMul: 1.9, rateMul: 1.0, floorLo: 0.45, floorHi: 0.75,
  tacPatch: { hearty: { cash: [1.4, -4] }, shrewd: { cash: [1.1, 0] }, moody: { cash: [0.8, 2] }, nostalgic: { cash: [0.8, 2] }, hurry: { cash: [1.6, -5] } }
};
const before = runAll(V0, '调整前 v0 ' + JSON.stringify(V0));
const after = runAll({}, '调整后（当前 CFG）');

const tm = tacticMatrix(after), tr = tellReliability(after);
console.log('\n### 话术 × 性格：平均让步比例（缩小 要价-底价 差距的比例，调整后）\n'); console.log(table(tm));
console.log('\n### 线索可信度（调整后）\n'); console.log(table(tr));
console.log('\n### AI 行为多样性（调整后，各画像前 300 局）\n');
console.log(table(after.map(r => ({ 画像: r.name, 台词熵bit: r.lineEntropy, 不同台词数: r.uniqueLines, 玩家话术熵: r.tacticEntropy, 轮数p50: r.rounds.p50, 轮数max: r.rounds.max, 分钟P90: r.minutesP90 }))));
const strip = r => { const { _conc, _tells, ...rest } = r; return rest; };
const allLines = after.reduce((a, r) => a + r.uniqueLines, 0);
saveData('02-bazaar.json', {
  when: new Date().toISOString(), gamesPerProfile: N, secPerRound: SEC_ROUND,
  cfgBefore: V0, cfgAfter: L.CFG, before: before.map(strip), after: after.map(strip), tacticMatrix: tm, tellReliability: tr,
  infoValue: (() => { const a = after.find(r => r.name === '读心型'), b = after.find(r => r.name === '读心型_蒙眼'); return { reader: a.total.mean, blind: b.total.mean, diff: +(a.total.mean - b.total.mean).toFixed(2) }; })()
});
