// 夜话吹牛骰 无头模拟：多种玩家画像 × 本地 AI（三性格随机），并做"AI 建模开/关"消融。
// 用法：node sim/01-bluff-dice.mjs [N=1000]
import { RNG, summary, winCI, entropy, counts, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/01-bluff-dice/logic.js');
const N = +process.argv[2] || 1000;
const T = L.TONES;

// ---- 平衡调整前的参数（v0，首轮模拟用；当前 logic.js 默认即调整后的 v1）----
const V0 = {
  honest: { bluff: 0.14, chBias: 0.02, model: 0.6, jump: 0.1 },
  fox: { bluff: 0.30, chBias: 0.0, model: 1.0, jump: 0.2 },
  crazy: { bluff: 0.46, chBias: -0.03, model: 0.35, jump: 0.45 },
  betaPrior: [2, 4]
};

// ---------- 工具 ----------
const lb = s => L.lastBid(s);
function cands(s, maxQ) {
  return L.legalBids(s, maxQ).map(b => ({ q: b.q, f: b.f, p: L.bidSupport(s.hands.p, s.dice.a, b, s.wild) }));
}
function bestBid(s, rng, maxQ) {
  const c = cands(s, maxQ); if (!c.length) return null;
  const top = Math.max(...c.map(x => x.p));
  const pool = c.filter(x => x.p >= top - 0.05);
  // 开局时在高把握的里挑一个更大的数
  if (!lb(s)) { const ok = c.filter(x => x.p >= 0.6); if (ok.length) return rng.pick(ok.slice(-Math.min(6, ok.length))); }
  return rng.pick(pool);
}
function toneFor(policy, bluff, rng) {
  if (policy === 'random') return rng.pick(T);
  if (policy === 'poker') return '沉默';
  if (policy === 'naive') return bluff ? (rng.chance(0.6) ? '示弱' : rng.pick(T)) : (rng.chance(0.6) ? '自信' : rng.pick(T));
  if (policy === 'confident') return '自信';
  return rng.pick(T);
}
function bidAct(s, b, policy, rng) {
  const bl = L.isBluff(s.hands.p, s.dice.a, b, s.wild);
  return { type: 'bid', q: b.q, f: b.f, tone: toneFor(policy, bl, rng) };
}
const CH = { type: 'challenge', tone: '挑衅' };
// 概率派核心：用后验估计 AI 叫价成立概率，比较"开赢概率"与"最好加注的成立概率"
function probCore(s, rng, beta, { chTh = 0, policy = 'naive', bluffRate = 0, maxStep = 1 } = {}) {
  const b0 = lb(s);
  const c = cands(s, b0 ? b0.q + maxStep : L.total(s));
  if (b0) {
    const pt = L.posteriorTrue(s.hands.p, s.dice.a, b0, beta, s.wild);
    const best = c.length ? Math.max(...c.map(x => x.p)) : 0;
    if ((1 - pt) > L.raiseValue(best) + chTh) return CH;
  }
  if (!c.length) return CH;
  if (bluffRate && rng.chance(bluffRate)) {
    const bp = c.filter(x => x.p >= 0.12 && x.p < L.BLUFF_CUT);
    if (bp.length) return bidAct(s, rng.pick(bp), policy, rng);
  }
  return bidAct(s, bestBid(s, rng, b0 ? b0.q + maxStep : L.total(s)), policy, rng);
}

// ---------- 画像 ----------
// 每个画像：(s, mem, rng) => action；mem 为单局记忆
const PROFILES = {
  random: { label: '随机', fn: (s, m, rng) => {
    const b0 = lb(s);
    if (b0 && rng.chance(0.3)) return CH;
    const c = L.legalBids(s, b0 ? b0.q + 1 : 3); if (!c.length) return CH;
    const b = rng.pick(c); return { type: 'bid', q: b.q, f: b.f, tone: rng.pick(T) };
  } },
  prob: { label: '概率派(不诈唬)', fn: (s, m, rng) => probCore(s, rng, 0.35) },
  bluffer: { label: '总诈唬', fn: (s, m, rng) => probCore(s, rng, 0.35, { bluffRate: 0.9 }) },
  conservative: { label: '保守(早开)', fn: (s, m, rng) => probCore(s, rng, 0.35, { chTh: -0.15 }) },
  aggressive: { label: '激进(跳叫)', fn: (s, m, rng) => probCore(s, rng, 0.35, { chTh: 0.2, maxStep: 3, bluffRate: 0.3 }) },
  alwaysCh: { label: '永远开', fn: (s, m, rng) => lb(s) ? CH : bidAct(s, bestBid(s, rng), 'random', rng) },
  neverCh: { label: '从不开', fn: (s, m, rng) => { const b = bestBid(s, rng, lb(s) ? lb(s).q + 1 : L.total(s)); return b ? bidAct(s, b, 'random', rng) : CH; } },
  tellReader: { label: '读台词(局内学习)', fn: (s, m, rng) => {
    const b0 = lb(s); let beta = 0.33;
    if (b0) { const t = m.tone[b0.tone]; beta = (1 + t.b) / (3 + t.n); }
    return probCore(s, rng, beta);
  } },
  oracle: { label: '读台词(上帝视角)', fn: (s, m, rng) => {
    const b0 = lb(s); const beta = b0 ? ORACLE[s.persona.id][b0.tone] : 0.33;
    return probCore(s, rng, beta);
  } },
  mindReader: { label: '读心上限(知AI真假)', fn: (s, m, rng) => {
    const b0 = lb(s); const beta = b0 ? (b0.bluff ? 0.95 : 0.05) : 0.33;
    return probCore(s, rng, beta);
  } },
  antiModel: { label: '反建模(先实后虚)', fn: (s, m, rng) => {
    const late = s.round > 3;
    return probCore(s, rng, 0.35, { policy: 'confident', bluffRate: late ? 0.7 : 0 });
  } },
  mixed: { label: '概率+30%诈唬(扑克脸)', fn: (s, m, rng) => probCore(s, rng, 0.35, { policy: 'random', bluffRate: 0.3 }) }
};

// 上帝视角表：P(AI 诈唬 | 语气, 性格) —— 先用概率派跑一批统计出来
let ORACLE = { honest: {}, fox: {}, crazy: {} };

function play(seed, prof, opts) {
  const s = L.newGame(Object.assign({ seed }, opts));
  const rng = RNG.make(seed * 31 + 17);
  const mem = { tone: Object.fromEntries(T.map(t => [t, { b: 0, n: 0 }])) };
  let guard = 0, hist = s.history.length, aiActs = [];
  while (!s.over && guard++ < 400) {
    if (s.turn === 'p') {
      let r = L.act(s, 'p', prof.fn(s, mem, rng));
      if (!r.ok) r = L.act(s, 'p', lb(s) ? CH : { type: 'bid', q: 1, f: 2, tone: '沉默' });
    } else {
      const d = L.aiDecide(s); aiActs.push(d.type === 'challenge' ? 'ch' : d.f + '');
      const r = L.act(s, 'a', d); if (!r.ok) throw new Error('AI illegal');
    }
    // 揭骰后：读台词者学习 AI 叫价真假
    while (hist < s.history.length) {
      for (const b of s.history[hist].bids) if (b.who === 'a') { mem.tone[b.tone].n++; if (b.bluff) mem.tone[b.tone].b++; }
      hist++;
    }
  }
  return { s, capped: !s.over, aiActs };
}

function runProfile(key, opts, n = N, seed0 = 1000) {
  const prof = PROFILES[key];
  let wins = 0, capped = 0; const rounds = [], turns = [], mins = [], pBl = [], trustEnd = [], aiChAcc = [], aiBl = [], diceLeft = [];
  const byP = { honest: [0, 0], fox: [0, 0], crazy: [0, 0] };
  const tone = { honest: {}, fox: {}, crazy: {} }; const lines = [], acts = [];
  for (let i = 0; i < n; i++) {
    const { s, capped: c, aiActs } = play(seed0 + i, prof, opts);
    if (c) { capped++; continue; }
    const w = s.winner === 'p'; wins += w;
    byP[s.persona.id][0] += w; byP[s.persona.id][1]++;
    rounds.push(s.round); turns.push(s.stats.turns);
    const pT = s.history.reduce((a, r) => a + r.bids.filter(b => b.who === 'p').length + (r.challenger === 'p'), 0);
    const aT = s.stats.turns - pT;
    mins.push(+((pT * 10 + aT * 3 + s.history.length * 8) / 60).toFixed(2));
    pBl.push(s.stats.pBids ? s.stats.pBluffs / s.stats.pBids : 0);
    aiBl.push(s.stats.aiBids ? s.stats.aiBluffs / s.stats.aiBids : 0);
    trustEnd.push(L.trust(s));
    diceLeft.push(w ? s.dice.p : -s.dice.a);
    const aiCh = s.history.filter(r => r.challenger === 'a'); if (aiCh.length) aiChAcc.push(aiCh.filter(r => !r.bidTrue).length / aiCh.length);
    for (const t of T) { const x = s.stats.aiTone[t], o = tone[s.persona.id][t] || (tone[s.persona.id][t] = { n: 0, bluff: 0 }); o.n += x.n; o.bluff += x.bluff; }
    for (const r of s.history) for (const b of r.bids) if (b.who === 'a') lines.push(b.line);
    acts.push(...aiActs);
  }
  const g = n - capped;
  return {
    key, label: prof.label, n: g, capped, win: +(wins / g).toFixed(3), ci: winCI(wins, g),
    byPersona: Object.fromEntries(Object.entries(byP).map(([k, [w, m]]) => [k, m ? +(w / m).toFixed(3) : null])),
    rounds: summary(rounds), turns: summary(turns), minutes: summary(mins),
    playerBluff: +mean(pBl).toFixed(3), aiBluff: +mean(aiBl).toFixed(3), trustEnd: +mean(trustEnd).toFixed(3),
    aiChallengeAcc: +mean(aiChAcc).toFixed(3), margin: summary(diceLeft),
    toneTable: tone, lineEntropy: entropy(lines), distinctLines: new Set(lines).size, actEntropy: entropy(acts)
  };
}

function oracleFrom(res) {
  const o = {};
  for (const p of Object.keys(res.toneTable)) { o[p] = {}; for (const t of T) { const x = res.toneTable[p][t] || { n: 0, bluff: 0 }; o[p][t] = +((x.bluff + 1) / (x.n + 3)).toFixed(3); } }
  return o;
}
const fmtRow = r => ({ 画像: r.label, 胜率: r.win, '95%CI': `[${r.ci.join(', ')}]`, 老实人: r.byPersona.honest, 老狐狸: r.byPersona.fox, 疯子: r.byPersona.crazy, 轮数: r.rounds.mean, 回合: r.turns.mean, '估计分钟': r.minutes.mean, 'p90分钟': r.minutes.p75 + '~' + r.minutes.max, 你的诈唬率: r.playerBluff, 终局信任: r.trustEnd, AI开准率: r.aiChallengeAcc, 超限: r.capped });

function runAll(opts, tag) {
  ORACLE = oracleFrom(runProfile('prob', opts, 400, 99000));
  const rows = Object.keys(PROFILES).map(k => runProfile(k, opts));
  console.log(`\n### ${tag}\n` + table(rows.map(fmtRow)));
  return rows;
}

const t0 = Date.now();
if (process.env.TUNE) { // 调参用：node sim/01-bluff-dice.mjs 600 with TUNE='{"crazy":{"bluff":0.3}}'
  const rows = runAll({ params: JSON.parse(process.env.TUNE) }, 'TUNE ' + process.env.TUNE);
  process.exit(0);
}
const before = runAll({ params: V0 }, 'v0（调整前）AI 建模开');
const after = runAll({}, 'v1（当前）AI 建模开');
const ablation = runAll({ aiModel: false }, 'v1 消融：AI 建模关');

// 读台词价值 & 建模效果
const get = (rows, k) => rows.find(r => r.key === k);
const cmp = ['prob', 'tellReader', 'oracle', 'bluffer', 'antiModel', 'mixed', 'alwaysCh', 'conservative'].map(k => ({
  画像: get(after, k).label, 建模开: get(after, k).win, 建模关: get(ablation, k).win, 差值: +(get(after, k).win - get(ablation, k).win).toFixed(3)
}));
console.log('\n### AI 建模对各画像的影响（玩家胜率）\n' + table(cmp));

// 语气-诈唬相关表（来自概率派对局）
const pr = get(after, 'prob');
const toneRows = [];
for (const p of ['honest', 'fox', 'crazy']) {
  const row = { 性格: L.PERSONAS[p].name };
  let tot = 0, bl = 0;
  for (const t of T) { const x = pr.toneTable[p][t] || { n: 0, bluff: 0 }; tot += x.n; bl += x.bluff; row[t] = x.n ? `${(x.bluff / x.n * 100).toFixed(0)}% (n=${x.n})` : '-'; }
  row['整体诈唬率'] = (bl / tot * 100).toFixed(0) + '%';
  toneRows.push(row);
}
console.log('\n### P(AI 诈唬 | 语气)（v1，概率派对局）\n' + table(toneRows));
console.log('\nAI 台词熵 ' + pr.lineEntropy + ' bit，出现过的不同台词 ' + pr.distinctLines + ' 句；AI 动作熵 ' + pr.actEntropy + ' bit');
console.log('用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');

saveData('01-bluff-dice.json', { N, when: new Date().toISOString(), paramsV0: V0, paramsV1: Object.fromEntries(L.PERSONA_IDS.map(p => [p, { bluff: L.PERSONAS[p].bluff, chBias: L.PERSONAS[p].chBias, model: L.PERSONAS[p].model, jump: L.PERSONAS[p].jump }])), before, after, ablation, modelEffect: cmp, toneTable: toneRows, oracle: ORACLE });
