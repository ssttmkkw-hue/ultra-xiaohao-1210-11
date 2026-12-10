// 隔墙有耳 无头模拟：玩家画像（策略 × 刻度偏差）× 窃听者（听风/老八/无窃听者对照）× 连续 6 局战役
// 关键检验：(1) 私有语言策略是否优于"标准用词"；(2) 窃听者学习是否让同一招贬值；(3) 有无无脑最优；(4) 精确玩家是否有成长空间
// 运行：node sim/08-eavesdrop-duo.mjs [--n 150] [--v v0]
import { RNG, summary, winCI, entropy, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/08-eavesdrop-duo/logic.js');
const hu = L._hu, gauss = L._gauss;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const args = process.argv.slice(2);
const N = +(args[args.indexOf('--n') + 1] || 0) || 150; // 每格战役数
const GAMES = 6;
const VER = args.includes('--v') ? args[args.indexOf('--v') + 1] : 'v1';
const CFGV = VER === 'v0' ? L.CFG_V0 : L.CFG_V1;

// ---------- 玩家画像 ----------
// clue：出题策略；guess：猜题策略；learnMate：是否学习队友的刻度偏差（跨局）
const STRATS = {
  standard: { label: '标准派', clue: 'standard', guess: 'literal' },
  private: { label: '私语派', clue: 'private', guess: 'smart', learnMate: true },
  coiner: { label: '造词派', clue: 'coiner', guess: 'smart', learnMate: true },
  noread: { label: '私语派(不看窃听者)', clue: 'private', guess: 'bookonly', learnMate: true },
  onetrick: { label: '一招鲜', clue: 'onetrick', guess: 'smart', learnMate: true },
  random: { label: '随机', clue: 'random', guess: 'random' },
  lazy: { label: '摆烂', clue: 'first', guess: 'mid' },
  learner: { label: '学习型', clue: 'standard', guess: 'literal', adapt: true },
};
const BIASES = {
  precise: { label: '精确(和公认一致)', a: 1, b: 0, idio: 0.8, gnoise: 3 },
  biased: { label: '偏差(+12)', a: 1, b: 12, idio: 0.8, gnoise: 3 },
  human: { label: '普通人(随机偏差)', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6 },
};
const EAVES = { feng: { steal: true }, ba: { steal: true }, none: { steal: false } };
const MATES = ['wen', 'yan', 'mo'];
const CN = '甲乙丙丁戊己庚辛壬癸';
const CN2 = '子丑寅卯辰巳午未申酉戌亥';

function makePlayer(strat, biasKey, seed) {
  const B = BIASES[biasKey], r = RNG.make(seed ^ 0x51ed27);
  const a = B.a === 'rnd' ? 0.8 + 0.45 * r() : B.a, b = B.b === 'rnd' ? Math.round(gauss(r) * 8) : B.b;
  return { ...STRATS[strat], strat, biasKey, a, b, idio: B.idio, gnoise: B.gnoise, seed, r, mateOff: 0, mateN: 0, coinK: 0, trick: null, switched: false };
}
function perceive(pl, spec, w) {
  const e = L.lexOf(spec, w);
  if (!e) return null;
  return clamp(50 + pl.a * (e.c - 50) + pl.b + pl.idio * e.s * hu('pl' + pl.seed + '|' + spec.id + '|' + w) + gauss(pl.r) * pl.gnoise, 0, 100);
}
// 玩家读队友的词：book → 记得的位置；词库 → 自己的读法（+ 学到的队友偏移）；陌生词 → 盲猜
function readMateClue(G, pl) {
  const cur = G.cur, cl = cur.clue, spec = cur.spec;
  const bk = G.carry.book[spec.id + '|' + cl.word];
  let est, conf;
  if (pl.guess === 'random') return pl.r.range(0, 100);
  if (pl.guess === 'mid') return 50;
  if (bk && (pl.guess === 'smart' || pl.guess === 'bookonly' || cl.kind !== 'lex')) { est = bk.pos + gauss(pl.r) * 3; conf = 'book'; }
  else if (cl.c != null) { est = perceive(pl, spec, cl.word) + (pl.learnMate ? pl.mateOff : 0); conf = 'lex'; }
  else { est = 50 + gauss(pl.r) * 15; conf = 'blind'; }
  if (pl.guess === 'bookonly' && conf !== 'book' && bk) { est = bk.pos; }
  if (pl.guess === 'smart') {
    const e = cur.eaves.guess;
    if (Math.abs(est - e) < 3) est = e + (est >= e ? 3 : -3);
  }
  return clamp(Math.round(est), 0, 100);
}
function learnMate(pl, G, rec) {
  // 学习队友的刻度：队友出题的词库词，(目标 - 我的直觉读法) 的滑动平均（跨局保留）
  if (!pl.learnMate || rec.type !== 'mate' || rec.kind !== 'lex') return;
  const spec = G.specs[rec.n - 1];
  const raw = perceive(pl, spec, rec.word);
  pl.mateOff += 0.3 * ((rec.target - raw) - pl.mateOff);
}
function coinWord(pl, G) {
  for (let k = 0; k < 200; k++) {
    const w = CN[(pl.coinK + k) % 10] + CN2[Math.floor((pl.coinK + k) / 10) % 12] + '号';
    if (!G.carry.book[G.cur.spec.id + '|' + w] && !L.lexOf(G.cur.spec, w)) { pl.coinK += k + 1; return w; }
  }
  return '密语';
}
// 玩家出题
function playerClue(G, pl) {
  const cur = G.cur, spec = cur.spec, T = cur.target;
  const hand = cur.hand.map(w => ({ w, p: perceive(pl, spec, w) }));
  const standard = () => hand.slice().sort((a, b) => Math.abs(a.p - T) - Math.abs(b.p - T))[0].w;
  if (pl.clue === 'random') return pl.r.pick(hand).w;
  if (pl.clue === 'first') return hand[0].w;
  if (pl.clue === 'standard') return standard();
  // 私语/造词/一招鲜：评估手牌 + 暗号本（玩家能看到窃听者的公开笔记 → 用它的公开估计；队友读法：暗号本=记忆，词库=我的读法）
  const opts = [];
  for (const h of hand) {
    const cl = L.resolveClue(G, h.w, 'you');
    const bk = G.carry.book[cl.key];
    const mu = bk ? bk.pos : h.p, sd = bk ? 5 : 9;
    const ee = L.eavesEstimate(G, 'you', cl);
    opts.push({ w: h.w, ev: L.evVsE(G, mu, sd, T, Math.abs(ee.mu - T)), book: !!bk });
  }
  for (const o of L.bookOptions(G)) {
    if (opts.some(x => x.w === o.w)) continue;
    const cl = L.resolveClue(G, o.w, 'you');
    const ee = L.eavesEstimate(G, 'you', cl);
    opts.push({ w: o.w, ev: L.evVsE(G, o.pos, 5, T, Math.abs(ee.mu - T)), book: true, priv: o.priv, pos: o.pos, n: o.n });
  }
  opts.sort((a, b) => b.ev - a.ev);
  if (pl.clue === 'onetrick') {
    // 认准一个私房词，能用就用（不管窃听者听没听过）
    const bo = L.bookOptions(G).filter(o => o.priv && Math.abs(o.pos - T) <= 15);
    if (pl.trick && bo.some(o => o.w === pl.trick)) return pl.trick;
    if (bo.length) { pl.trick = bo[0].w; return bo[0].w; }
    if (G._pc == null) G._pc = 0;
    if (G._pc < 1) { G._pc++; const w = coinWord(pl, G); pl.trick = w; return w; }
    return standard();
  }
  if (pl.clue === 'coiner') {
    if (G._pc == null) G._pc = 0;
    if (opts[0].ev < 1.2 && G._pc < 2) { G._pc++; return coinWord(pl, G); }
  }
  return opts[0].w;
}

function playGame(G, pl, log) {
  while (!G.over) {
    const cur = G.cur;
    if (cur.type === 'mate') {
      L.setClue(G, L.mateClueLocal(G), 'local');
      L.setEaves(G, L.eavesGuessLocal(G), 'local');
      const g = readMateClue(G, pl);
      const rec = L.finishRound(G, g);
      learnMate(pl, G, rec); log.push(rec);
    } else {
      const w = playerClue(G, pl);
      const cl = L.resolveClue(G, w, 'you');
      L.setClue(G, cl.error ? L.resolveClue(G, cur.hand[0], 'you') : cl, 'local');
      L.setEaves(G, L.eavesGuessLocal(G), 'local');
      const mg = L.mateGuessLocal(G); L.setMateGuess(G, mg.guess, 'local', mg);
      log.push(L.finishRound(G));
    }
    L.nextRound(G);
  }
  return G;
}

// ---------- 跑格子 ----------
function runCell(strat, biasKey, eKey, n, cfgOver) {
  const games = []; // 每局一条
  const rounds = [];
  const learnerInfo = [];
  for (let c = 0; c < n; c++) {
    const seed = 1000 + c * 7919 + (strat.length * 31 + biasKey.length) * 101;
    const pl = makePlayer(strat, biasKey, seed);
    const mate = MATES[c % 3];
    let carry = null;
    const useCount = {}; // 私房词跨局使用次数
    for (let g = 1; g <= GAMES; g++) {
      const cfg = Object.assign({}, CFGV, cfgOver || {}, { steal: EAVES[eKey].steal });
      const G = L.newGame({ seed: seed + g * 13, mate, eaves: eKey === 'none' ? 'feng' : eKey, carry, cfg });
      const log = [];
      playGame(G, pl, log);
      for (const r of log) {
        const k = r.spec + '|' + r.word;
        const uses = r.kind === 'book' || r.kind === 'coin' ? (useCount[k] = (useCount[k] || 0) + 1) : 0;
        const priv = r.kind === 'coin' || (r.kind === 'book' && (r.bookPos != null && (L.lexOf(L.SPECTRA.find(s => s.id === r.spec), r.word) ? Math.abs(r.bookPos - L.lexOf(L.SPECTRA.find(s => s.id === r.spec), r.word).c) >= 10 : true)));
        rounds.push({ g, type: r.type, kind: r.kind, priv, eStatus: r.eStatus, stolen: r.stolen, got: r.got, pE: r.stolen ? r.pE : 0, pT: r.pT, dT: r.dT, dE: r.dE, uses });
      }
      const stolenN = log.filter(r => r.stolen).length;
      games.push({ g, win: G.result.win, T: G.scoreT, E: G.scoreE, stolen: stolenN, book: Object.keys(G.carry.book).length, mate, coins: log.filter(r => r.kind === 'coin').length, clueStrat: pl.clue });
      if (pl.adapt && g === 1) {
        const sw = stolenN >= 3;
        learnerInfo.push({ switched: sw, g1win: G.result.win, g1stolen: stolenN });
        if (sw) { Object.assign(pl, { clue: 'coiner', guess: 'smart', learnMate: true, switched: true }); }
      }
      if (pl.adapt) { const li = learnerInfo[learnerInfo.length - 1]; if (g === 2) { li.g2win = G.result.win; li.g2T = G.scoreT; li.g2E = G.scoreE; } }
      carry = L.carryOut(G);
    }
  }
  return { games, rounds, learnerInfo };
}
const pct = x => +(100 * x).toFixed(1);
function cellStats(res) {
  const gs = res.games, rs = res.rounds;
  const byG = []; for (let g = 1; g <= GAMES; g++) { const s = gs.filter(x => x.g === g); byG.push(pct(mean(s.map(x => x.win ? 1 : 0)))); }
  const youR = rs.filter(r => r.type === 'you');
  const w = gs.filter(x => x.win).length;
  return {
    win: pct(w / gs.length), ci: winCI(w, gs.length).map(pct), winByGame: byG,
    T: +mean(gs.map(x => x.T)).toFixed(1), E: +mean(gs.map(x => x.E)).toFixed(1), stealRate: pct(mean(rs.map(r => r.stolen ? 1 : 0))),
    teamPtsNoSteal: +mean(gs.map(x => x.T)).toFixed(1),
    youKinds: { lex: pct(mean(youR.map(r => r.kind === 'lex' ? 1 : 0))), book: pct(mean(youR.map(r => r.kind === 'book' ? 1 : 0))), coin: pct(mean(youR.map(r => r.kind === 'coin' ? 1 : 0))) },
    book6: +mean(gs.filter(x => x.g === GAMES).map(x => x.book)).toFixed(1),
    byMate: Object.fromEntries(['wen', 'yan', 'mo'].map(m => [m, pct(mean(gs.filter(x => x.mate === m).map(x => x.win ? 1 : 0)))])),
    roundWin: { you: pct(mean(youR.map(r => r.got > 0 ? 1 : 0))), mate: pct(mean(rs.filter(r => r.type === 'mate').map(r => r.got > 0 ? 1 : 0))) },
  };
}

const t0 = Date.now();
const out = { when: new Date().toISOString(), version: VER, N, GAMES, cells: {} };
const rows = [];
const allRounds = {};
for (const eKey of ['feng', 'ba', 'none']) {
  for (const biasKey of Object.keys(BIASES)) {
    for (const strat of Object.keys(STRATS)) {
      const res = runCell(strat, biasKey, eKey, N);
      const st = cellStats(res);
      out.cells[`${eKey}|${biasKey}|${strat}`] = { ...st, learner: res.learnerInfo.length ? summarizeLearner(res.learnerInfo) : undefined };
      allRounds[`${eKey}|${biasKey}|${strat}`] = res.rounds;
      rows.push({ 窃听者: eKey, 偏差: BIASES[biasKey].label, 画像: STRATS[strat].label, 胜率: eKey === 'none' ? '-' : st.win + '%', '第1→6局胜率': eKey === 'none' ? '-' : st.winByGame[0] + '→' + st.winByGame[5], 我方分: st.T, 窃听者分: st.E, 被抢率: st.stealRate + '%', '出题 词库/暗号/造词': `${st.youKinds.lex}/${st.youKinds.book}/${st.youKinds.coin}`, '6局后暗号本': st.book6 });
    }
  }
}
function summarizeLearner(li) {
  const sw = li.filter(x => x.switched), st = li.filter(x => !x.switched);
  return { n: li.length, switchedRate: pct(sw.length / li.length), g1win: pct(mean(li.map(x => x.g1win ? 1 : 0))),
    g2winSwitched: sw.length ? pct(mean(sw.map(x => x.g2win ? 1 : 0))) : null, g2winStayed: st.length ? pct(mean(st.map(x => x.g2win ? 1 : 0))) : null,
    g1winSwitched: sw.length ? pct(mean(sw.map(x => x.g1win ? 1 : 0))) : null };
}
console.log(`\n## 主表（${VER}，每格 ${N} 战役 × ${GAMES} 局 = ${N * GAMES} 局；队友人设轮换）\n`);
console.log(table(rows));

// ---------- 贬值检验：私房词回合的胜率 vs 窃听者知情状态、vs 第几次使用 ----------
function devalue(eKey, filt) {
  const rs = Object.entries(allRounds).filter(([k]) => k.startsWith(eKey + '|') && filt(k)).flatMap(([, v]) => v).filter(r => r.priv && (r.kind === 'book'));
  const by = (f, keys) => keys.map(k => { const s = rs.filter(r => f(r) === k); return { k, n: s.length, keep: s.length ? pct(mean(s.map(r => r.got > 0 ? 1 : 0))) : null, stolen: s.length ? pct(mean(s.map(r => r.stolen ? 1 : 0))) : null }; });
  return { byStatus: by(r => r.eStatus, ['fresh', 'dossier', 'seen']), byUse: by(r => Math.min(r.uses, 6), [2, 3, 4, 5, 6]) };
}
out.devalue = {};
for (const eKey of ['feng', 'ba']) {
  out.devalue[eKey] = devalue(eKey, k => /coiner|private|onetrick/.test(k));
  console.log(`\n### 贬值检验（窃听者=${eKey}，私语/造词/一招鲜画像的"私房词"回合；keep=我方保住得分率，stolen=被抢率）`);
  console.log(table(out.devalue[eKey].byStatus.map(x => ({ 窃听者知情: x.k, 回合数: x.n, 我方得分率: x.keep + '%', 被抢率: x.stolen + '%' }))));
  console.log(table(out.devalue[eKey].byUse.map(x => ({ 第几次使用: x.k + (x.k === 6 ? '+' : ''), 回合数: x.n, 我方得分率: x.keep + '%', 被抢率: x.stolen + '%' }))));
}
// 回合类型 × 出题方：词库词 vs 私房词 vs 新造词的保分率
out.byKind = {};
for (const eKey of ['feng', 'ba']) {
  const rs = Object.entries(allRounds).filter(([k]) => k.startsWith(eKey + '|')).flatMap(([, v]) => v);
  out.byKind[eKey] = ['lex', 'book', 'coin'].flatMap(kind => ['you', 'mate'].map(type => { const s = rs.filter(r => r.kind === kind && r.type === type); return { kind, type, n: s.length, keep: s.length ? pct(mean(s.map(r => r.got > 0 ? 1 : 0))) : null, stolen: s.length ? pct(mean(s.map(r => r.stolen ? 1 : 0))) : null }; }));
  console.log(`\n### 线索类型的保分率（窃听者=${eKey}，全部画像）`);
  console.log(table(out.byKind[eKey].map(x => ({ 类型: x.kind, 出题方: x.type === 'you' ? '玩家' : '队友', 回合数: x.n, 我方得分率: x.keep + '%', 被抢率: x.stolen + '%' }))));
}
// 学习型
console.log('\n### 学习型画像（第 1 局被抢 ≥3 轮 → 第 2 局起改用造词+读窃听者）');
const lrows = [];
for (const k of Object.keys(out.cells).filter(k => k.endsWith('|learner'))) { const l = out.cells[k].learner; lrows.push({ 格: k, 第1局后改策略: l.switchedRate + '%', 第1局胜率: l.g1win + '%', '改了的人 第1→2局': l.g1winSwitched + '%→' + l.g2winSwitched + '%', '没改的人 第2局': l.g2winStayed + '%' }); }
console.log(table(lrows));
// AI 行为多样性：窃听者台词 / 队友出题词（每 (刻度, 目标十分位) 格）
{
  const lines = [], words = {}, basis = [];
  let carry = null; const pl = makePlayer('private', 'human', 4242);
  for (let g = 0; g < 300; g++) {
    if (g % 6 === 0) carry = null;
    const G = L.newGame({ seed: 9000 + g, mate: MATES[g % 3], eaves: g % 2 ? 'ba' : 'feng', carry, cfg: CFGV });
    while (!G.over) {
      const cur = G.cur;
      if (cur.type === 'mate') {
        L.setClue(G, L.mateClueLocal(G), 'local');
        const k = cur.spec.id + '|' + Math.floor(cur.target / 10); (words[k] = words[k] || []).push(cur.clue.word);
        const e = L.eavesGuessLocal(G); L.setEaves(G, e, 'local'); lines.push(e.line); basis.push(e.est.basis);
        L.finishRound(G, readMateClue(G, pl));
      } else {
        const cl = L.resolveClue(G, playerClue(G, pl), 'you'); L.setClue(G, cl, 'local');
        const e = L.eavesGuessLocal(G); L.setEaves(G, e, 'local'); lines.push(e.line); basis.push(e.est.basis);
        const mg = L.mateGuessLocal(G); L.setMateGuess(G, mg.guess, 'local', mg); L.finishRound(G);
      }
      L.nextRound(G);
    }
    carry = L.carryOut(G);
  }
  const cells = Object.values(words).filter(a => a.length >= 5);
  out.diversity = { eavesLines: new Set(lines).size, eavesLineEntropy: entropy(lines), eavesBasis: Object.fromEntries(['lex', 'seen', 'dossier', 'near', 'blind'].map(b => [b, pct(basis.filter(x => x === b).length / basis.length)])),
    mateClueCells: cells.length, mateClueEntropyPerCell: +mean(cells.map(a => entropy(a))).toFixed(2) };
  console.log('\n### AI 多样性', JSON.stringify(out.diversity));
}
// 时长估计：每轮约 25 秒（看词+读窃听者+拨指针/挑词+揭晓）
out.minutes = +(8 * 25 / 60).toFixed(1);
out.wallSec = Math.round((Date.now() - t0) / 1000);
const fn = VER === 'v1' ? '08-eavesdrop-duo.json' : `08-eavesdrop-duo-${VER}.json`;
saveData(fn, out);
console.log('用时', out.wallSec, 's');
