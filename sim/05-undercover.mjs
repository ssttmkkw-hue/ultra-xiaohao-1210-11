// 05-undercover 无头模拟：玩家位置用多种画像，平民/卧底各跑 N 局；第二轮加入"学习型画像"（跨 2 局调整策略）。
// 用法：node sim/05-undercover.mjs [N=1000]    （BAL='{"k":v}' 环境变量可临时覆盖 v2 参数）
// 调整前 = v1（第一轮默认），调整后 = v2（logic.js 当前默认）。第一轮的 v0→v1 数据见 research/data/05-undercover-r1.json。
import { RNG, summary, winCI, entropy, counts, hist, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/05-undercover/logic.js');

const MAIN = import.meta.url === 'file://' + process.argv[1];
const N = +((MAIN && process.argv[2]) || 1000);
const MIN_PER_ROUND = 1.2; // 估算：每轮看 4 条描述+选卡 ~35s，讨论 ~20s，投票 ~15s

function cardInfo(st, c) {
  const me = st.players[0];
  if (c.attrId[0] === 'V') return { kind: 'vague', c: 0 };
  if (c.attrId === 'O') return { kind: 'mismatch', c: 2, bold: true };
  const a = L.pairAttrs(st.pair).find(x => x.id === c.attrId);
  const k = L.kindFor(me.side, a);
  return { kind: k === 'own' ? (a.c === 3 ? 'ownHi' : 'ownLo') : k, c: a.c, echo: !!c.echo, side: a.side };
}

// 玩家自己的怀疑模型（独立判断画像用）
function mySusp(st) {
  const me = st.players[0], s = {};
  st.rounds.forEach((r, ri) => {
    const decay = Math.pow(0.8, st.rounds.length - 1 - ri);
    r.descs.forEach(d => {
      if (d.pid === 0) return;
      const k = L.kindFor(me.side, d);
      let v = k === 'own' ? -0.6 * d.c : k === 'shared' ? 0.35 : k === 'mismatch' ? 1.6 + 0.5 * (d.c || 2) : k === 'vague' ? 1.1 : 0.7;
      if (d.repeat) v += 0.9;
      s[d.pid] = (s[d.pid] || 0) + v * decay;
    });
  });
  return s;
}
function publicHeat(st) {
  const r = L.cur(st), h = {};
  r.talks.forEach(t => { if (t.suspect != null) h[t.suspect] = (h[t.suspect] || 0) + 1; });
  st.players.forEach(p => { h[p.id] = (h[p.id] || 0) + 0.5 * st.pub[p.id]; });
  return h;
}
// 玩家（画像）猜词能力的假设模型：固定为第一轮的 0.12+0.4×把握度，不随 BAL 调整而变（否则就是在调'玩家'而不是调游戏）
const humanGuessP = conf => 0.12 + 0.4 * conf;
function argmax(ids, f) { let b = null, bv = -1e9; for (const id of ids) { const v = f(id); if (v > bv) { bv = v; b = id; } } return b; }

// ── 画像：pickCard / accuse / vote / guess ──
const est = (st, rng, c, acc) => { const i = cardInfo(st, c); return i.kind === 'shared' ? (rng.chance(acc) ? 0.8 : 0.25) : i.kind === 'vague' ? 0.4 : (rng.chance(acc) ? 0.2 : 0.75); };
const PROFILES = {
  random: {
    desc: '随机卡、随机指认、随机投票',
    card: (st, rng, cards) => rng.pick(cards),
    accuse: (st, rng, cs) => rng.chance(0.5) ? rng.pick(cs) : null,
    vote: (st, rng, cs) => rng.pick(cs),
    guessSkill: 0
  },
  specific: {
    desc: '永远出最具体的卡（清晰度最高）',
    card: (st, rng, cards) => argmax(cards, c => { const i = cardInfo(st, c); return i.kind === 'mismatch' && st.players[0].role === 'civ' ? -9 : i.kind === 'vague' ? -5 : i.kind === 'shared' ? 0 : i.c + rng() * 0.1; }),
    accuse: (st, rng, cs) => indep(st, rng, cs), vote: (st, rng, cs) => indep(st, rng, cs), guessSkill: 1
  },
  vague: {
    desc: '永远出模糊卡',
    card: (st, rng, cards) => cards.find(c => c.attrId[0] === 'V') || rng.pick(cards),
    accuse: () => null, vote: (st, rng, cs) => indep(st, rng, cs), guessSkill: 1
  },
  follow: {
    desc: '中等卡；指认/投票跟着场上声音最大的人',
    card: (st, rng, cards) => rng.pick(cards.filter(c => { const i = cardInfo(st, c); return i.kind !== 'vague' && !(i.kind === 'mismatch' && st.players[0].role === 'civ'); })) || cards[0],
    accuse: (st, rng, cs) => { const h = publicHeat(st); const b = argmax(cs, id => (h[id] || 0) + rng() * 0.1); return (h[b] || 0) > 0 ? b : null; },
    vote: (st, rng, cs) => { const h = publicHeat(st); return argmax(cs, id => (h[id] || 0) + rng() * 0.1); }, guessSkill: 1
  },
  independent: {
    desc: '中等卡；按自己听到的描述判断指认/投票',
    card: (st, rng, cards) => rng.pick(cards.filter(c => { const i = cardInfo(st, c); return i.kind !== 'vague' && !(i.kind === 'mismatch' && st.players[0].role === 'civ'); })) || cards[0],
    accuse: (st, rng, cs) => indep(st, rng, cs), vote: (st, rng, cs) => indep(st, rng, cs), guessSkill: 1
  },
  mimic: {
    desc: '模仿型：卧底时复述别人/挑"看起来通用"的卡；平民时偏好共享特征',
    card: (st, rng, cards) => {
      const me = st.players[0];
      if (me.role === 'spy') { const e = cards.find(c => c.echo); if (e) return e; return argmax(cards, c => est(st, rng, c, 0.65) + rng() * 0.05); }
      return argmax(cards, c => { const i = cardInfo(st, c); return i.kind === 'shared' ? 2 + rng() : i.kind === 'ownLo' ? 1 + rng() : i.kind === 'mismatch' ? -5 : 0; });
    },
    accuse: (st, rng, cs) => PROFILES.follow.accuse(st, rng, cs), vote: (st, rng, cs) => PROFILES.follow.vote(st, rng, cs), guessSkill: 1
  },
  smart: {
    desc: '高手：平民出"低清晰度独有特征"，卧底凭直觉(75%)挑共享特征；独立判断+参考舆论',
    card: (st, rng, cards) => {
      const me = st.players[0];
      if (me.role === 'spy') return argmax(cards, c => (c.bold ? 2.2 * L.spyConf(st) : est(st, rng, c, 0.75) * 2) - (c.echo ? 0.6 : 0) + rng() * 0.05);
      return argmax(cards, c => { const i = cardInfo(st, c); return i.kind === 'ownLo' ? 3 + rng() : i.kind === 'shared' ? 2 + rng() : i.kind === 'ownHi' ? 1.5 : i.kind === 'vague' ? 0 : -5; });
    },
    accuse: (st, rng, cs) => blend(st, rng, cs), vote: (st, rng, cs) => blend(st, rng, cs), guessSkill: 1
  }
};
function indep(st, rng, cs) {
  const me = st.players[0];
  if (me.role === 'spy') { const h = publicHeat(st); return argmax(cs, id => (h[id] || 0) + rng() * 0.3); }
  const s = mySusp(st); return argmax(cs, id => (s[id] || 0) + rng() * 0.3);
}
function blend(st, rng, cs) {
  const me = st.players[0], h = publicHeat(st);
  if (me.role === 'spy') return argmax(cs, id => (h[id] || 0) + rng() * 0.3);
  const s = mySusp(st); return argmax(cs, id => (s[id] || 0) + 0.5 * (h[id] || 0) + rng() * 0.3);
}

export function playGame(seed, role, prof, Pover) {
  const st = L.newGame({ seed, role }), rng = RNG.make(seed * 7 + 13), P = Pover || PROFILES[prof];
  const rec = { firstCard: null, cardKinds: [], aiVotes: [], descLines: [], talkLines: [], ties: 0 };
  let guard = 0;
  while (st.phase !== 'over' && guard++ < 400) {
    if (st.phase === 'describe') {
      const d = L.pendingDescriber(st);
      if (d === 0) {
        const cards = L.playerCards(st), c = P.card(st, rng, cards), info = cardInfo(st, c);
        rec.cardKinds.push(info.kind + (c.echo ? '(复述)' : '')); if (!rec.firstCard) rec.firstCard = info.kind;
        L.commitDescribe(st, 0, { attrId: c.attrId, text: c.text }, 'human');
      } else { const o = L.localDescribe(st, d); rec.descLines.push(o.line); L.commitDescribe(st, d, o, 'local'); }
    } else if (st.phase === 'discuss') {
      const t = L.pendingTalker(st);
      if (t === 0) { const cs = L.alive(st).filter(p => p.id !== 0).map(p => p.id); L.commitTalk(st, 0, { suspect: P.accuse(st, rng, cs) }, 'human'); }
      else { const o = L.localTalk(st, t); rec.talkLines.push(o.line); L.commitTalk(st, t, o, 'local'); }
    } else if (st.phase === 'vote') {
      const hv = st.players[0].alive ? P.vote(st, rng, L.voteCandidates(st, 0)) : null;
      const res = L.castVotes(st, hv);
      if (res.tie) rec.ties++;
      for (const [k, v] of Object.entries(res.votes)) if (+k !== 0) rec.aiVotes.push({ voter: +k, target: v, cls: v === st.spyId ? 'spy' : v === 0 ? 'human' : 'civ', voterRole: st.players[k].role });
    } else if (st.phase === 'guess') {
      let g;
      if (st.spyId === 0) g = P.guessSkill && rng.chance(humanGuessP(L.spyConf(st))) ? st.civWord : rng.pick(st.guessOptions);
      else g = L.localGuess(st);
      L.commitGuess(st, g, 'local');
    }
  }
  const stuck = st.phase !== 'over';
  const civElim = st.rounds.filter(r => r.eliminated != null && r.eliminated !== st.spyId).length;
  const spyOutRound = st.rounds.find(r => r.eliminated === st.spyId)?.n ?? null;
  return {
    stuck, win: !stuck && ((role === 'spy') === (st.winner === 'spy')), winner: st.winner, rounds: st.round, civElim, spyOutRound,
    guess: st.guess, humanOut: !st.players[0].alive, humanOutRound: st.rounds.find(r => r.eliminated === 0)?.n ?? null,
    capped: st.endReason.includes('回合用尽'), noElimRounds: st.rounds.filter(r => r.tie).length, ...rec,
    pair: st.pairIndex
  };
}

export function runAll(label, profs = Object.keys(PROFILES), quiet = false) {
const out = { label, bal: { ...L.BAL }, profiles: {} };
const rows = [];
const allAiVotes = [], allDesc = [], allTalk = [];
const cardWin = { civ: {}, spy: {} };
const spyRoundDist = [];
const pairSpyWins = {};
for (const prof of profs) {
  out.profiles[prof] = { desc: PROFILES[prof].desc };
  for (const role of ['civ', 'spy']) {
    const games = [];
    for (let i = 0; i < N; i++) games.push(playGame(100000 + i * 17 + (role === 'spy' ? 5 : 0), role, prof));
    const w = games.filter(g => g.win).length;
    const fin = games.filter(g => !g.stuck);
    for (const g of games) {
      for (const v of g.aiVotes) allAiVotes.push(v);
      if (prof === 'random') { allDesc.push(...g.descLines); allTalk.push(...g.talkLines); }
      const fk = g.firstCard; const bucket = cardWin[role][fk] = cardWin[role][fk] || { n: 0, w: 0 }; bucket.n++; if (g.win) bucket.w++;
      if (role === 'civ') { spyRoundDist.push(g.spyOutRound ?? 'never'); pairSpyWins[g.pair] = pairSpyWins[g.pair] || { n: 0, spy: 0 }; pairSpyWins[g.pair].n++; if (g.winner === 'spy') pairSpyWins[g.pair].spy++; }
    }
    const spyOut = games.filter(g => g.spyOutRound != null);
    const s = {
      n: games.length, winRate: +(w / games.length).toFixed(3), ci: winCI(w, games.length),
      rounds: summary(games.map(g => g.rounds)), minutes: +(mean(games.map(g => g.rounds)) * MIN_PER_ROUND + 0.5).toFixed(1),
      civMisElimAvg: +mean(games.map(g => g.civElim)).toFixed(2),
      humanEliminated: +(games.filter(g => g.humanOut).length / games.length).toFixed(3),
      spyCaught: +(spyOut.length / games.length).toFixed(3),
      spyGuessRate: spyOut.length ? +(spyOut.filter(g => g.guess && g.guess.correct).length / spyOut.length).toFixed(3) : null,
      tieRate: +(games.filter(g => g.ties > 0).length / games.length).toFixed(3),
      capped: games.filter(g => g.capped).length, stuck: games.filter(g => g.stuck).length,
      cardMix: counts(games.flatMap(g => g.cardKinds))
    };
    out.profiles[prof][role] = s;
    rows.push({ 画像: prof, 身份: role === 'civ' ? '平民' : '卧底', 胜率: s.winRate, '95%CI': s.ci.join('~'), 平均轮数: s.rounds.mean, 估算分钟: s.minutes, 你被投出: s.humanEliminated, 卧底被抓: s.spyCaught, 卧底猜中率: s.spyGuessRate, 误杀平民数: s.civMisElimAvg, 平票局: s.tieRate });
  }
}
// 自然身份比例（20% 卧底）下的综合胜率
const natRows = profs.map(p => ({ 画像: p, '自然胜率(80%平民+20%卧底)': +(0.8 * out.profiles[p].civ.winRate + 0.2 * out.profiles[p].spy.winRate).toFixed(3) }));

// AI 投票分析
const aiCivVotes = allAiVotes.filter(v => v.voterRole === 'civ');
const voteAcc = { aiCivVoteOnSpy: +(aiCivVotes.filter(v => v.cls === 'spy').length / aiCivVotes.length).toFixed(3), aiCivVoteOnHuman: +(aiCivVotes.filter(v => v.cls === 'human').length / aiCivVotes.length).toFixed(3), aiCivVoteOnOtherCiv: +(aiCivVotes.filter(v => v.cls === 'civ').length / aiCivVotes.length).toFixed(3) };
const diversity = {
  aiVoteClassEntropy: entropy(aiCivVotes.map(v => v.cls)),
  descLineUnique: new Set(allDesc).size, descLineTotal: allDesc.length, descLineEntropy: entropy(allDesc),
  talkLineUnique: new Set(allTalk).size, talkLineTotal: allTalk.length, talkLineEntropy: entropy(allTalk)
};
const cardRows = [];
for (const role of ['civ', 'spy']) for (const [k, v] of Object.entries(cardWin[role]).sort()) if (v.n >= 30) cardRows.push({ 身份: role === 'civ' ? '平民' : '卧底', 首轮出卡类型: k, 局数: v.n, 胜率: +(v.w / v.n).toFixed(3), '95%CI': winCI(v.w, v.n).join('~') });
const spyDist = counts(spyRoundDist);
const pairRows = Object.entries(pairSpyWins).map(([k, v]) => ({ pair: L.PAIRS[k].a + '/' + L.PAIRS[k].b, n: v.n, spyWin: +(v.spy / v.n).toFixed(2) })).sort((a, b) => b.spyWin - a.spyWin);

Object.assign(out, { natural: natRows, voteAccuracy: voteAcc, diversity, cardStrategy: cardRows, aiSpyCaughtRound: spyDist, pairSpyWin: pairRows });

if (!quiet) {
console.log('\n# ' + label + '  BAL=' + JSON.stringify(L.BAL));
console.log('\n## 画像 × 身份\n' + table(rows));
console.log('\n## 自然身份比例\n' + table(natRows));
console.log('\n## 首轮出卡类型 vs 胜率（所有画像合并）\n' + table(cardRows));
console.log('\n## AI 卧底被抓轮次（玩家为平民的局）\n', JSON.stringify(spyDist));
console.log('\n## AI 平民投票去向\n', JSON.stringify(voteAcc));
console.log('\n## 多样性\n', JSON.stringify(diversity));
console.log('\n## 词对难度（卧底胜率最高/最低 5 个）\n' + table(pairRows.slice(0, 5)) + '\n' + table(pairRows.slice(-5)));
}
out.tables = { rows, natRows };
return out;
}

export { PROFILES, cardInfo, L };

// ── 学习型画像（第二轮）：跨 2 局根据第 1 局的结果调整描述策略 ──
// 初始是"老实人"：平民出最清楚的独有特征、卧底老实描述自己的词。第 1 局输了就按败因换策略：
//   平民输且自己被投出 → 说得太含糊，往具体挪；平民输但自己没出局（卧底撑住/猜中）→ 说得太露，往含糊挪。
//   卧底被抓 → own → shared（凭直觉挑两边都沾的）→ echo（附和别人）。赢了就不改。
const CIV_LADDER = ['shared', 'ownLo', 'ownHi'], SPY_LADDER = ['own', 'shared', 'echo'];
export function learnerProfile(style) {
  return {
    desc: '学习型', guessSkill: 1,
    card: (st, rng, cards) => {
      const me = st.players[0];
      if (me.role === 'civ') return argmax(cards, c => { const i = cardInfo(st, c); return (i.kind === style.civ ? 3 : i.kind === 'mismatch' ? -5 : i.kind === 'vague' ? 0 : 1) + rng(); });
      if (style.spy === 'echo') { const e = cards.find(c => c.echo); if (e) return e; }
      if (style.spy === 'own') return argmax(cards, c => { const i = cardInfo(st, c); return (i.kind === 'ownHi' || i.kind === 'ownLo' ? 2 : 0) + rng(); });
      return argmax(cards, c => est(st, rng, c, 0.75) * 2 + rng() * 0.05);
    },
    accuse: (st, rng, cs) => blend(st, rng, cs), vote: (st, rng, cs) => blend(st, rng, cs)
  };
}
export function learnStep(style, g, role) {
  const s = { ...style };
  if (g.win) return s;
  if (role === 'civ') { const i = CIV_LADDER.indexOf(s.civ); s.civ = g.humanOut ? CIV_LADDER[Math.min(2, i + 1)] : CIV_LADDER[Math.max(0, i - 1)]; }
  else { const i = SPY_LADDER.indexOf(s.spy); s.spy = SPY_LADDER[Math.min(2, i + 1)]; }
  return s;
}
export function learnerExperiment(pairs) {
  const out = {};
  for (const role of ['civ', 'spy']) {
    const init = { civ: 'ownHi', spy: 'own' };
    let changed = 0, g2L = 0, g2F = 0, g1W = 0, chN = 0, chL = 0, chF = 0;
    const transitions = {};
    for (let i = 0; i < pairs; i++) {
      const s1 = 300000 + i * 31 + (role === 'spy' ? 7 : 0), s2 = s1 + 500000;
      const g1 = playGame(s1, role, 'learner', learnerProfile(init));
      if (g1.win) g1W++;
      const st2 = learnStep(init, g1, role);
      const ch = JSON.stringify(st2) !== JSON.stringify(init);
      const a = playGame(s2, role, 'learner', learnerProfile(st2)), b = playGame(s2, role, 'frozen', learnerProfile(init));
      if (ch) { changed++; chN++; if (a.win) chL++; if (b.win) chF++; const k = role === 'civ' ? init.civ + '→' + st2.civ : init.spy + '→' + st2.spy; transitions[k] = (transitions[k] || 0) + 1; }
      if (a.win) g2L++; if (b.win) g2F++;
    }
    out[role] = { pairs, game1Win: +(g1W / pairs).toFixed(3), changedRate: +(changed / pairs).toFixed(3), transitions,
      game2WinLearner: +(g2L / pairs).toFixed(3), game2WinFrozen: +(g2F / pairs).toFixed(3), ciLearner: winCI(g2L, pairs), ciFrozen: winCI(g2F, pairs),
      amongChanged: { n: chN, learner: +(chL / Math.max(1, chN)).toFixed(3), frozen: +(chF / Math.max(1, chN)).toFixed(3) } };
  }
  return out;
}

if (MAIN) {
  const V2 = { ...L.BAL, ...(process.env.BAL ? JSON.parse(process.env.BAL) : {}) }; // 当前默认 = logic.js 中的 BAL（v2）
  const V1 = { ...V2, aiGuessBoost: 0, noiseK: 1.8, sharedLate: -0.2, streakK: 0, guessOpts: 4, guessFrom: 1, spyWinAt: 3 };
  Object.assign(L.BAL, V1); const before = runAll('调整前 v1（第一轮默认）'); const learnV1 = learnerExperiment(N);
  Object.assign(L.BAL, V2); const after = runAll('调整后 v2（当前默认）'); const learnV2 = learnerExperiment(N);
  console.log('\n## 学习型画像（跨 2 局）v1\n', JSON.stringify(learnV1, null, 1), '\n## v2\n', JSON.stringify(learnV2, null, 1));
  saveData('05-undercover.json', { N, generated: new Date().toISOString(), minutesPerRound: MIN_PER_ROUND, humanGuessModel: '0.12+0.4×把握度（固定，不随 BAL 变）',
    profileDesc: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, v.desc])), before, after, learner: { v1: learnV1, v2: learnV2 } });
}
