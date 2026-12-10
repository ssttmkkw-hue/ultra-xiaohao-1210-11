// 夜市砍价 v2 · 无头模拟：玩家画像 × N 局 → research/data/02-bazaar.json
// 用法：node sim/02-bazaar.mjs [局数=1000]
// 核心问题（第一轮评审）："对半砍无脑强，读话术只多赚 7.6 文"。本模拟检查 v2 定价机制下：
//   ① 读话术画像 vs 各种固定比例 / 先试探再砍 / 网格搜出来的最优"不读台词"脚本 的差距；
//   ② 是否出现新的无脑最优；③ 学习型画像第二局是否改变策略、有无回报。
import { RNG, summary, winCI, entropy, counts, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/02-bazaar/logic.js');

const N = +(process.argv[2] || 1000);
const CX = JSON.parse(process.env.BZ_CFG || '{}'); // 探索用：覆盖 CFG
const TIDS = L.TACTICS.map(t => t.id);
const SEC_ROUND = 10, SEC_STALL = 10, SEC_END = 20; // 每次出价读台词+决定 ≈10s

// ---------- 读台词：只看界面上的文字（台词 + 动作描写 + 外貌），不碰隐藏数值 ----------
const has = (s, arr) => arr.some(x => s.includes(x));
const POOLS = {};
for (const k of ['insult', 'far', 'near', 'grudge', 'floor']) POOLS[k] = L.PERSONA_IDS.flatMap(p => L.PERSONAS[p][k]);
const LOOK2P = Object.fromEntries(L.PERSONA_IDS.flatMap(p => L.PERSONAS[p].looks.map(l => [l, p])));
const HINT2W = L.WEAK_IDS.flatMap(w => L.WEAK[w].hints.map(h => [h, w]));
function readLine(s) {
  const tell = ['insult', 'far', 'near', 'grudge'].find(k => has(s, POOLS[k])) || null;
  return {
    tell, floor: has(s, POOLS.floor),
    faceHit: has(s, L.CUES.faceHit), faceLow: has(s, L.CUES.faceLow),
    patMid: has(s, L.CUES.patMid), patLow: has(s, L.CUES.patLow),
    moodUp: has(s, L.CUES.moodUp), moodDown: has(s, L.CUES.moodDown),
    hint: (HINT2W.find(([h]) => s.includes(h)) || [])[1] || null,
    react: TIDS.find(t => has(s, L.REACT[t][0])) ? 'good' : TIDS.find(t => has(s, L.REACT[t][1])) ? 'bad' : null,
  };
}
const BEST = { // 性格 → 对路话术（玩家从"夸也没用/你这话我爱听"这类反应里能摸出来；这里直接给读者画像）
  hearty: ['cash', 'walk', 'fault'], shrewd: ['fault', 'walk', 'cash'], moody: ['praise', 'rapport', 'story'],
  nostalgic: ['story', 'rapport', 'praise'], hurry: ['walk', 'cash', 'fault'],
};
const mid = o => (o.lo + o.hi) / 2;
const cap = o => Math.min(o.cash, Math.floor(mid(o) * 0.88)); // 理性玩家不付超过行情 88%
const rot = (m, r) => { const u = m.used || (m.used = []); const t = r.shuffle(TIDS.filter(x => x !== u[u.length - 1]))[0]; u.push(t); return t; };

// ---------- 读话术画像（参数化：misread=读错概率，blind=完全不读台词但其余逻辑相同） ----------
function mkReader({ misread = 0, blind = false, noTells = false, noGreet = false, noEmo = false } = {}) {
  return (o, mem, r, last) => {
    const st = mem.stall;
    let rd = blind || !last ? null : readLine(o.line);
    if (rd && noTells) rd = { ...rd, tell: null, floor: false };
    if (rd && noEmo) rd = { ...rd, faceHit: false, faceLow: false, patMid: false, patLow: false, moodUp: false, moodDown: false };
    if (rd && misread && r.chance(misread)) rd = { ...rd, tell: r.pick(['far', 'near', 'grudge', null]), patLow: r.chance(0.2), faceLow: false };
    if (blind && last) rd = { tell: r.pick(['far', 'near', 'grudge']), patLow: r.chance(0.2) };
    if (!st.init) {
      st.init = 1;
      const p = blind ? r.pick(L.PERSONA_IDS) : LOOK2P[o.look];
      st.p = p; const P = L.PERSONAS[p];
      // 开场神态 → 是不是宰客摊（精明的永远装实价，只能靠性格先验）
      const padHigh = blind ? r.chance(0.5) : has(o.greet, L.CUES.padHigh), T = L.CFG.padCueTruth;
      let pp = P.padP;
      if (p !== 'shrewd' && !noGreet) pp = padHigh ? T * pp / (T * pp + (1 - T) * (1 - pp)) : (1 - T) * pp / ((1 - T) * pp + T * (1 - pp));
      st.pp = pp;
      // 底价区间：按"是不是宰客摊"取虚高倍率区间反推（行情估计只用于封顶）
      const cx = { ...L.CFG, ...CX };
      if (cx.askMode === 'v') { const [a, b] = cx.floorMode === 'type' ? (pp > 0.5 ? cx.floorPad : cx.floorHon) : [cx.floorLo, cx.floorHi]; st.lo = a * mid(o) / 1.2; st.hi = Math.min(b * mid(o) * 1.2, o.A0 / 1.12); }
      else { const [a, b] = pp > 0.5 ? cx.mkPad : cx.mkHonest; const A = o.A0 / (1 + cx.rumorAsk * o.rumor); st.lo = A / b; st.hi = A / a; } st.mood = 0; st.like = {}; st.insT = pp > 0.5 ? P.insT - L.CFG.padIns : P.insT; st.used = [];
      st.trust = p === 'shrewd' || p === 'moody' ? 0.6 : 1;
    }
    if (rd) {
      if (rd.hint) st.wk = rd.hint;
      const lt = st.used[st.used.length - 1];
      if (lt && !noEmo) { // 读他对上一句话术的反应（"你这话我爱听"/"少来这套"、笑/皱眉）
        if (rd.react === 'good' || rd.moodUp) st.like[lt] = (st.like[lt] || 0) + 1;
        if (rd.react === 'bad' || rd.moodDown) st.like[lt] = (st.like[lt] || 0) - 1;
      }
      if (last && last.hit) st.wk = o.wkRevealed;
      if (rd.moodUp) st.mood = Math.min(2, st.mood + 1);
      if (rd.moodDown) st.mood = Math.max(-2, st.mood - 1);
      if (rd.faceLow || rd.faceHit) st.angry = true;
      const off = last && last.offer;
      if (off && last.outcome === 'counter') {
        const t = rd.tell, sure = r.chance(st.trust);
        if (last.raised) st.lo = Math.max(st.lo, off / st.insT);
        else if (t === 'far') { if (sure) st.lo = Math.max(st.lo, off / L.CFG.nearT); else st.lo = Math.max(st.lo, off); st.hi = Math.min(st.hi, off / st.insT); }
        else if (t === 'near') { st.lo = Math.max(st.lo, off); if (sure) st.hi = Math.min(st.hi, off / L.CFG.nearT); }
        else if (t === 'grudge') { if (sure) st.hi = Math.min(st.hi, off); st.grudge = (st.grudge || 0) + 1; }
        if (st.lo > st.hi) { const x = st.lo; st.lo = st.hi * 0.97; st.hi = x; }
      }
    }
    st.hi = Math.min(st.hi, o.ask);
    if (st.lo > st.hi) st.lo = st.hi * 0.9;
    // 估计成交线：底价 × (1 + 0.08 − 0.04×心情 + 怒气)
    const g = 0.08 - 0.04 * st.mood + (st.angry ? 0.12 : 0) + 0.03 * o.rumor;
    const tight = st.hi / st.lo < 1.1;
    let target = tight ? st.hi * (1 + g) : (st.lo + (st.hi - st.lo) * 0.45) * (1 + Math.max(0, g) * 0.5);
    target = Math.max(target, st.hi * (st.insT + 0.04)); // 不出侮辱价
    target = Math.round(target);
    // 心理上限：行情估计的 88%；若台词已把底价框得很紧，则知道"底价总低于收货价"，可放宽到 底价上界×1.25
    const c = Math.min(o.cash, Math.max(cap(o), st.hi / st.lo < 1.2 && rd ? Math.floor(st.hi * 1.25) : 0));
    const lowPat = rd && rd.patLow;
    if (st.lo > c * 1.02) return { act: 'skip' }; // 底价都比行情高，不值得
    if (o.ask <= c && (o.ask <= target * 1.04 || lowPat || o.time <= 1)) return { act: 'accept' };
    if (lowPat) return o.ask <= c ? { act: 'accept' } : { act: 'offer', offer: Math.min(c, Math.round(st.hi * (1 + g + 0.04))), tactic: pickTac(st) };
    if (target > c) return o.ask <= c ? { act: 'accept' } : { act: 'offer', offer: c, tactic: pickTac(st) };
    return { act: 'offer', offer: target, tactic: pickTac(st) };
  };
}
function pickTac(st) {
  const prev = st.used[st.used.length - 1];
  const wkT = st.wk && L.WEAK[st.wk].tactic;
  // 已知软肋 > 读出来"他吃这套"的 > 性格先验里还没被否定的 > 其余没试过的
  const liked = TIDS.filter(t => (st.like[t] || 0) > 0).sort((a, b) => st.like[b] - st.like[a]);
  const prior = (BEST[st.p] || TIDS).filter(t => !((st.like[t] || 0) < 0));
  const rest = TIDS.filter(t => !(t in st.like));
  const cands = (wkT ? [wkT] : []).concat(liked, prior, rest, TIDS);
  const t = cands.find(x => x !== prev) || 'fault';
  st.used.push(t); return t;
}

// ---------- 不读台词的固定脚本 ----------
// 固定比例 k：首次出 k×开价，之后每轮 +step×开价；到第 maxR 轮或差距很小就按要价买
function mkFixed(k, step = 0.07, maxR = 4) {
  return (o, mem, r, last) => {
    const st = mem.stall, c = cap(o);
    st.off = st.off == null ? o.A0 * k : st.off + o.A0 * step;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= maxR)) return { act: 'accept' };
    if (st.off > c) { if (o.ask <= c) return { act: 'accept' }; if (st.capTried || c < o.ask * 0.6) return { act: 'skip' }; st.capTried = 1; st.off = c; } // 出到心理上限试最后一次
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  };
}
// 纯数字规则：开价/行情估计 > th ⇒ 判为宰客，首价 kPad×开价；否则 kHon×开价；之后每轮 +5%
function mkRatio(th, kPad, kHon, step = 0.05, maxR = 4) {
  return (o, m, r) => {
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? o.A0 * (o.A0 / mid(o) > th ? kPad : kHon) : st.off + o.A0 * step;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= maxR)) return { act: 'accept' };
    if (st.off > c) { if (o.ask <= c) return { act: 'accept' }; if (st.capTried || c < o.ask * 0.6) return { act: 'skip' }; st.capTried = 1; st.off = c; }
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  };
}
// 纯数字：按行情估计的固定比例出价（完全无视开价）
function mkE(kE, step = 0.05, maxR = 4) {
  return (o, m, r) => {
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? Math.min(o.ask, mid(o) * kE) : st.off + mid(o) * step;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= maxR)) return { act: 'accept' };
    if (st.off > c) { if (o.ask <= c) return { act: 'accept' }; if (st.capTried || c < o.ask * 0.6) return { act: 'skip' }; st.capTried = 1; st.off = c; }
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  };
}
const P = {
  随机: (o, m, r) => {
    if (r.chance(0.08)) return { act: o.ask <= o.cash ? 'accept' : 'skip' };
    if (r.chance(0.04)) return { act: 'skip' };
    return { act: 'offer', offer: Math.round(o.ask * (0.3 + 0.7 * r())), tactic: r.pick(TIDS) };
  },
  摆烂: (o) => ({ act: o.ask <= o.cash ? 'accept' : 'skip' }),
  对半砍: (o, m, r) => { // 第一轮同款：出要价一半，之后取"上次出价与要价"的中点
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? o.ask / 2 : (st.off + o.ask) / 2;
    if (o.ask - st.off <= 2 && o.ask <= c) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  },
  '固定五五折': mkFixed(0.55), '固定六五折': mkFixed(0.65), '固定七五折': mkFixed(0.75), '固定八五折': mkFixed(0.85),
  '七折+按外貌选对路话术': (o, m, r) => { // 只读外貌（定性格→选话术），出价仍是固定比例
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? o.A0 * 0.7 : st.off + o.A0 * 0.06;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: BEST[LOOK2P[o.look]][o.round % 2] };
  },
  '看开价/行情比(纯数字)': mkRatio(1.0, 0.42, 0.8), // 不读台词：开价高于行情估计 ⇒ 当宰客摊狠砍，否则当实价摊
  '试探·看降幅': (o, m, r, last) => { // 先出 85% 试探；还价降得多 ⇒ 虚高大 ⇒ 狠砍
    const st = m.stall, c = cap(o);
    if (st.off == null) st.off = o.A0 * 0.85;
    else if (st.n === 1) { const f = (o.A0 - o.ask) / o.A0; st.off = o.ask * (f > 0.12 ? 0.62 : 0.85); }
    else st.off += o.A0 * 0.06;
    st.n = (st.n || 0) + 1;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  },
  '试探·看涨价': (o, m, r, last) => { // 先对半砍试探；他涨价（被冒犯）就退到八五折，否则二分
    const st = m.stall, c = cap(o);
    if (st.off == null) st.off = o.A0 * 0.5;
    else if (last && last.raised) st.off = o.A0 * 0.85;
    else st.off = (st.off + o.ask) / 2;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  },
  '试探·二分': (o, m, r, last) => { // 七成试探，然后在"上次出价"和"要价"之间二分，最多 5 轮
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? o.A0 * 0.7 : (last && last.raised ? st.off * 1.15 : (st.off * 2 + o.ask) / 3);
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 5)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  },
  '上帝视角(知道底价和情绪)': (o, m, r, last) => { // 上限参照：直接读隐藏状态，不是玩家可达的
    const g = globalThis.__st, mm = L.current(g), c = cap(o);
    const wkT = L.WEAK[mm.weakness].tactic;
    const tac = mm.tacHist[mm.tacHist.length - 1] === wkT ? BEST[mm.persona].find(t => t !== wkT) : wkT;
    const d = L.resolve({ ...g, rng: RNG.make(1) }, 1, tac); const R = Math.max(d.R, Math.ceil(mm.F * mm.insT) + 1);
    if (R > c) return { act: 'skip' };
    return { act: 'offer', offer: R, tactic: tac };
  },
  读话术: mkReader(),
  '只读开场神态(简单脚本)': (o, m, r) => { // 一条规则："眼珠一转"就出四成、否则出八成，之后每轮 +5%
    const st = m.stall, c = cap(o);
    st.off = st.off == null ? o.A0 * (has(o.greet, L.CUES.padHigh) || LOOK2P[o.look] === 'shrewd' ? 0.42 : 0.82) : st.off + o.A0 * 0.05;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: rot(st, r) };
  },
  '开场两条规则(神态定比例+外貌定话术)': (o, m, r) => { // 检查"学会两条规则就无脑"的风险
    const st = m.stall, c = cap(o), p = LOOK2P[o.look];
    st.off = st.off == null ? o.A0 * (has(o.greet, L.CUES.padHigh) || p === 'shrewd' ? 0.42 : 0.82) : st.off + o.A0 * 0.05;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: BEST[p][o.round % 2] };
  },
  '读话术·消融:不读还价台词': mkReader({ noTells: true }),
  '读话术·消融:不读开场神态': mkReader({ noGreet: true }),
  '读话术·消融:不读情绪描写': mkReader({ noEmo: true }),
  '读话术·半懂(30%读错)': mkReader({ misread: 0.3 }),
  '读话术·蒙眼(同策略不读台词)': mkReader({ blind: true }),
};

// ---------- 跑局 ----------
function runGame(seed, bot, cfg, mem = {}) {
  const st = L.newGame(seed, { cfg });
  const br = RNG.make(seed ^ 0x5bd1e995);
  let last = null, steps = 0;
  const lines = [], tells = [], tacs = [];
  while (!st.over && steps++ < 500) {
    if (st.phase === 'street') { const ev = L.enterStall(st); lines.push(ev.text); mem.stall = {}; last = null; continue; }
    const o = L.observe(st), m = L.current(st);
    globalThis.__st = st;
    const a = bot(o, mem, br, last);
    if (a.act === 'accept' && st.cash >= m.A) last = L.acceptAsk(st);
    else if (a.act === 'offer') {
      const off = Math.max(1, Math.min(st.cash, Math.round(a.offer)));
      const F = m.F;
      const d = L.localRespond(st, off, a.tactic); d.src = 'local';
      const res = L.applyDecision(st, off, d);
      lines.push(d.line); tacs.push(a.tactic);
      if (d.outcome === 'counter' && !d.insult) { const r = off / F; tells.push({ p: m.persona, tell: d.tell, zone: r < L.CFG.nearT ? 'far' : r < 1 ? 'near' : 'grudge' }); }
      last = res;
    } else { L.leaveStall(st); last = null; }
  }
  return { f: L.settle(st), st, stuck: !st.over, lines, tells, tacs };
}

function stats(name, games) {
  const n = games.length, tot = games.map(g => g.f.total);
  const mins = games.map(g => { const v = g.st.stalls.filter(s => s.A0 != null).length; return (g.st.stats.rounds * SEC_ROUND + v * SEC_STALL + SEC_END) / 60; });
  const good = tot.filter(x => x >= 125).length;
  const S = k => +mean(games.map(g => g.st.stats[k])).toFixed(2);
  return {
    name, n, total: summary(tot), profit: +(mean(tot) - 100).toFixed(1), good: +(good / n).toFixed(3), goodCI: winCI(good, n),
    great: +(tot.filter(x => x >= 145).length / n).toFixed(3), loss: +(tot.filter(x => x < 100).length / n).toFixed(3),
    bought: +mean(games.map(g => g.f.bought)).toFixed(2), overpay: +mean(games.filter(g => g.f.overpay != null).map(g => g.f.overpay)).toFixed(3),
    insults: S('insults'), raises: S('raises'), walkouts: S('walkouts'), closeups: S('closeups'), hits: S('hits'), rounds: S('rounds'),
    minutes: +mean(mins).toFixed(2), minutesP90: +[...mins].sort((a, b) => a - b)[Math.floor(n * 0.9)].toFixed(2),
    stuck: games.filter(g => g.stuck).length,
    lineEntropy: entropy(games.slice(0, 300).flatMap(g => g.lines)), uniqueLines: new Set(games.slice(0, 300).flatMap(g => g.lines)).size,
    _tells: games.slice(0, 300).flatMap(g => g.tells),
  };
}
function runProfile(name, bot, cfg, n = N, seed0 = 1000) {
  const games = []; for (let i = 0; i < n; i++) games.push(runGame(seed0 + i, bot, cfg));
  return stats(name, games);
}
const row = r => ({ 画像: r.name, 均资产: r.total.mean, 中位: r.total.p50, sd: r.total.sd, '≥125': r.good, '≥145': r.great, 亏本率: r.loss, 成交: r.bought,
  溢价: r.overpay, 侮辱: r.insults, 涨价: r.raises, 翻脸: r.walkouts, 收摊: r.closeups, 软肋: r.hits, 轮数: r.rounds, 分钟: r.minutes, 卡死: r.stuck });

// ---------- 1) 主表 ----------
const main = Object.entries(P).map(([k, b]) => runProfile(k, b, CX));
console.log(`\n### v2 主表（每画像 ${N} 局，种子 1000~${1000 + N - 1}）\n`);
console.log(table(main.map(row)));

// ---------- 2) 网格搜索"最强不读台词脚本"：在 300 局上挑最优，再到新种子上复测（防止挑选偏差） ----------
const grid = [];
for (const k of [0.45, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9]) for (const step of [0.03, 0.05, 0.08, 0.12]) for (const maxR of [1, 2, 3, 4, 5]) {
  const r = runProfile(`k${k}/s${step}/r${maxR}`, mkFixed(k, step, maxR), CX, 300, 50000);
  grid.push({ k, step, maxR, mean: r.total.mean });
}
grid.sort((a, b) => b.mean - a.mean);
const topG = grid.slice(0, 5);
// 第二个网格：纯数字"开价/行情比"分档脚本（阈值 × 宰客首价 × 实价首价）
const grid2 = [];
for (const th of [0.7, 0.8, 0.9, 1.0, 1.1, 1.25]) for (const kp of [0.35, 0.42, 0.5, 0.58]) for (const kh of [0.7, 0.78, 0.85, 0.92])
  grid2.push({ th, kp, kh, mean: runProfile('r', mkRatio(th, kp, kh), CX, 300, 50000).total.mean });
for (const kE of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.7]) for (const step of [0.03, 0.06, 0.1])
  grid2.push({ th: '按行情', kp: kE, kh: step, mean: runProfile('e', mkE(kE, step), CX, 300, 50000).total.mean });
grid2.sort((a, b) => b.mean - a.mean);
console.log('\n### 网格搜索：纯数字脚本（"开价/行情比"分档 96 组 + "按行情比例出价" 24 组，× 300 局），前 5\n');
console.log(table(grid2.slice(0, 5)));
const g2 = grid2[0];
const bestRatio = g2.th === '按行情' ? runProfile(`网格最优·按行情比例出价(${g2.kp}×行情/步${g2.kh})`, mkE(g2.kp, g2.kh), CX)
  : runProfile(`网格最优·开价行情比(阈${g2.th}/宰${g2.kp}/实${g2.kh})`, mkRatio(g2.th, g2.kp, g2.kh), CX);
main.push(bestRatio);
console.log('\n### 网格搜索：不读台词的"固定比例+固定步长+第 N 轮认价"脚本（180 组 × 300 局），前 5\n');
console.log(table(topG));
const bestBlind = runProfile(`网格最优盲脚本(k${topG[0].k}/步${topG[0].step}/第${topG[0].maxR}轮认价)`, mkFixed(topG[0].k, topG[0].step, topG[0].maxR), CX);
console.log('\n复测（主表同种子）：' + bestBlind.name + ' 均资产 ' + bestBlind.total.mean);
main.push(bestBlind);

// ---------- 3) 学习型画像：两局，第 1 局对半砍式；局后看结算揭底表（性格/开价/底价），第 2 局按"外貌→性格→底价比例"开价 ----------
function learnerGame1() { return mkFixed(0.5, 0.07, 4); }
function learnerGame2(notes) {
  // notes: {persona: [F/A0 ...]} 来自第 1 局结算揭底表；没见过的性格用全体均值
  const all = Object.values(notes).flat(); const dflt = all.length ? mean(all) : 0.6;
  const kOf = p => notes[p] && notes[p].length ? mean(notes[p]) : dflt;
  return (o, m, r, last) => {
    const st = m.stall, c = cap(o);
    if (st.off == null) { st.p = LOOK2P[o.look]; st.off = o.A0 * kOf(st.p) * 0.98; } // 外貌描述能看出性格
    else st.off += o.A0 * 0.05;
    if (o.ask <= c && (o.ask - st.off <= 2 || o.round >= 4)) return { act: 'accept' };
    if (st.off > c) return o.ask <= c ? { act: 'accept' } : { act: 'skip' };
    return { act: 'offer', offer: Math.round(st.off), tactic: (BEST[st.p] || TIDS)[o.round % 2] };
  };
}
function learnerStudy(n = N) {
  const g1 = [], g2 = [], g2ctl = [], changed = [];
  for (let i = 0; i < n; i++) {
    const a = runGame(70000 + i * 2, learnerGame1(), CX);
    const notes = {};
    a.st.stalls.filter(s => s.A0 != null).forEach(s => (notes[s.persona] = notes[s.persona] || []).push(s.F / s.A0));
    const b = runGame(70001 + i * 2, learnerGame2(notes), CX);
    const ctl = runGame(70001 + i * 2, learnerGame1(), CX);
    g1.push(a); g2.push(b); g2ctl.push(ctl);
    changed.push(Object.values(notes).flat().some(x => Math.abs(x - 0.5) > 0.05) ? 1 : 0);
  }
  return { g1: stats('学习型·第1局(对半起步)', g1), g2: stats('学习型·第2局(按揭底表调整)', g2), ctl: stats('对照·第2局不调整', g2ctl), changedRate: mean(changed) };
}
const learn = learnerStudy();
console.log('\n### 学习型画像（跨 2 局）\n');
console.log(table([learn.g1, learn.ctl, learn.g2].map(row)));
console.log(`第二局改变策略的比例：${(learn.changedRate * 100).toFixed(0)}%；第二局 vs 不调整对照：${(learn.g2.total.mean - learn.ctl.total.mean).toFixed(1)} 文`);

// ---------- 4) 线索可信度：商贩说某类话时，出价真实所在区域 ----------
function tellTable(res) {
  const all = res.flatMap(r => r._tells);
  return L.PERSONA_IDS.map(p => {
    const xs = all.filter(t => t.p === p);
    const f = tag => { const ys = xs.filter(t => t.tell === tag); return ys.length ? +(ys.filter(t => t.zone === tag).length / ys.length).toFixed(2) : '-'; };
    return { 性格: L.PERSONAS[p].name, '说"亏本/差得远"真远': f('far'), '说"差一点"真差一点': f('near'), '说"价行但不痛快"真够底价': f('grudge'), 样本: xs.length };
  });
}
const tt = tellTable(main);
console.log('\n### 线索可信度（台词所说区域 = 真实区域 的比例）\n'); console.log(table(tt));

// ---------- 5) 关键对比 ----------
const get = k => main.find(r => r.name === k);
const reader = get('读话术');
const blindSet = main.filter(r => !r.name.startsWith('读话术') && !r.name.startsWith('上帝') && !r.name.startsWith('只读') && !r.name.includes('外貌') && !['随机', '摆烂'].includes(r.name));
const bestFixed = blindSet.reduce((a, b) => (b.total.mean > a.total.mean ? b : a));
const key = {
  reader: reader.total.mean, half: get('读话术·半懂(30%读错)').total.mean, readerBlind: get('读话术·蒙眼(同策略不读台词)').total.mean,
  halving: get('对半砍').total.mean, bestFixedName: bestFixed.name, bestFixed: bestFixed.total.mean,
  gapVsHalving: +(reader.total.mean - get('对半砍').total.mean).toFixed(1),
  gapVsBestFixed: +(reader.total.mean - bestFixed.total.mean).toFixed(1),
  infoValue: +(reader.total.mean - get('读话术·蒙眼(同策略不读台词)').total.mean).toFixed(1),
  profitRatio: +((reader.total.mean - 100) / Math.max(1, bestFixed.total.mean - 100)).toFixed(2),
};
console.log('\n### 关键对比\n'); console.log(JSON.stringify(key, null, 1));

const strip = r => { const { _tells, ...rest } = r; return rest; };
saveData(process.env.BZ_OUT || '02-bazaar.json', {
  version: 'v2', when: new Date().toISOString(), gamesPerProfile: N, secPerRound: SEC_ROUND, cfg: L.CFG,
  profiles: main.map(strip), grid: grid.slice(0, 20), gridRatio: grid2.slice(0, 20), learner: { g1: strip(learn.g1), g2: strip(learn.g2), control: strip(learn.ctl), changedRate: learn.changedRate },
  tellReliability: tt, key,
  r1: { file: 'research/data/02-bazaar-r1.json', reader: 148.5, blind: 140.9, halving: 140.0, bestFixed: 140.2, infoValue: 7.6 },
});
