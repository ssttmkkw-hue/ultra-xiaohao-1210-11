// 默契频道 无头模拟（第二轮）：玩家画像 × 人设(学习方式) × AI 条件(建模/规则) × 配置版本(v1/v2)
// 运行：node sim/06-wavelength-duo.mjs        （FAST=1 小样本快速跑）
// v1 = 第一轮配置（3 位人设、同一个学习器、无暗号）；v2 = 人设学习方式 + 暗号 + 老刻度回访 + 墨墨教尺子
import { RNG, summary, winCI, entropy, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');

const hu = L._hu;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r1 = x => +(+x).toFixed(1), r2 = x => +(+x).toFixed(2), pc = x => (100 * x).toFixed(0) + '%';
function gauss(r) { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// ---------- 玩家画像 ----------
// a,b：对"公认词值"的线性刻度偏差；idio：个人对单词的特异理解幅度（×词的歧义度）
// clue：best=挑自己读起来最接近目标的卡；scheme=会教暗号/用暗号；troll=故意把词用在错误位置（教坏）
// useTaught：会记住墨墨"教"的尺子；adapt：跨局学习型（第 1 局输了 → 第 2 局改策略）
const BASE = { a: 1.0, b: 0, idio: 0.8, guess: 'read', clue: 'best', cards: true };
const PROFILES = {
  precise:  { ...BASE, label: '精确型' },
  biased:   { ...BASE, label: '偏差型(+15)', b: 15 },
  stretch:  { ...BASE, label: '夸张型(×1.35)', a: 1.35 },
  learner:  { ...BASE, label: '局内学习型(+10)', b: 10, guess: 'learn' },
  conserv:  { ...BASE, label: '保守型(猜50)', guess: 'mid', cards: false },
  random:   { ...BASE, label: '随机型', guess: 'rand', clue: 'rand', cards: 'rand' },
  human:    { ...BASE, label: '普通人(随机偏差)', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6 },
  lazy:     { ...BASE, label: '摆烂', guess: 'mid', clue: 'first', cards: false },
  schemer:  { ...BASE, label: '暗号型(精确+硬教+释义)', clue: 'scheme' },
  soft:     { ...BASE, label: '暗号型(精确+只用释义)', clue: 'scheme', hardTeach: false },
  hschemer: { ...BASE, label: '普通人+教暗号', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6, clue: 'scheme' },
  pupil:    { ...BASE, label: '学尺子型(精确+记它教的值)', useTaught: true },
  troll:    { ...BASE, label: '教坏型(半数轮故意用错词)', clue: 'troll' },
  adapt:    { ...BASE, label: '跨局学习型(输了就修正读偏)', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6, adapt: 'offset' },
  adaptS:   { ...BASE, label: '跨局学习型(输了就修正+教暗号)', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6, adapt: 'scheme' },
};
const V1_PROFILES = ['precise', 'biased', 'stretch', 'learner', 'conserv', 'random', 'human', 'lazy'];
const INVENTED = ['咕噜', '嘀嗒', '啾啾', '呼噜噜', '叮当当', '噗噗', '哒哒哒', '嗷呜'];

function makePlayer(key, seed) {
  const p = PROFILES[key];
  const r = RNG.make(seed ^ 0x9e3779b9);
  const a = p.a === 'rnd' ? 0.8 + 0.45 * r() : p.a, b = p.b === 'rnd' ? Math.round(gauss(r) * 8) : p.b;
  return { ...p, a, b, key, seed, off: 0, r, game: 0, g1: null };
}
function perceive(pl, specId, word, c, s) {
  const idio = pl.idio * (s || 8) * hu('pl' + pl.seed + '|' + specId + '|' + word);
  return clamp(50 + pl.a * (c - 50) + pl.b + idio + gauss(pl.r) * (pl.gnoise || 3), 0, 100);
}
const round5 = x => Math.round(x / 5) * 5;
/** 玩家读 AI 的线索词：暗号按约定值读；学尺子型按墨墨教过的值读；词库外词（云端）按 LLM 自评±12 读 */
function readClue(pl, G, c) {
  if (c.isCode || c.test) return clamp(c.codePos + gauss(pl.r) * 2, 0, 100); // 暗号/暗号候选：玩家知道自己的意思
  const tv = G.cfg.teach && c.key && G.M.taught ? G.M.taught[c.key] : null;
  if (pl.useTaught && tv != null) return clamp(round5(tv) + gauss(pl.r) * 3, 0, 100);
  if (c.c == null) return clamp((c.llmPos ?? 50) + gauss(pl.r) * 12, 0, 100);
  return perceive(pl, G.cur.spec.id, c.word, c.c, c.s);
}

/** AI 出题轮：玩家决定用卡并给出猜测（同步部分；clue 已由调用方设好） */
function playerGuessRound(G, pl) {
  const cur = G.cur, T = cur.target;
  if (pl.cards === true) {
    if (G.cards.ask && cur.n === 3 && pl.clue !== 'scheme') L.askSecond(G); // 暗号型把追问留给「释义」
    else if (G.cards.band && cur.n === 7) L.useBand(G);
  } else if (pl.cards === 'rand' && pl.r() < 0.25) { pl.r() < 0.5 ? L.askSecond(G) : L.useBand(G); }
  const reads = cur.clues.map(c => readClue(pl, G, c));
  let g = mean(reads);
  if (pl.guess === 'learn' && !cur.clues.some(c => c.isCode)) g += pl.off;
  if (cur.band && cur.band.hint != null && pl.guess !== 'mid' && pl.guess !== 'rand') g += cur.band.hint;
  if (pl.guess === 'mid') g = 50;
  if (pl.guess === 'rand') g = pl.r.range(0, 100);
  const rec = L.finishRound(G, g);
  if (pl.guess === 'learn') { const raw = mean(reads); pl.off += 0.4 * ((T - raw) - pl.off); }
  pl.aiRoundErr = (pl.aiRoundErr || []); pl.aiRoundErr.push(T - mean(reads));
  return rec;
}
/** 玩家出题轮：选词（返回 {words, meta}） */
function playerChooseClue(G, pl) {
  const cur = G.cur, spec = cur.spec, T = cur.target;
  const hand = cur.hand.map(h => ({ ...h, p: h.code != null ? h.code : (pl.useTaught && h.taught != null ? h.taught : perceive(pl, spec.id, h.w, h.c, h.s)) }));
  const best = hand.slice().sort((a, b) => Math.abs(a.p - T) - Math.abs(b.p - T))[0];
  const bestErr = Math.abs(best.p - T);
  let words = [best.w], meta = { kind: 'card', known: best.known || best.code != null };
  if (pl.clue === 'rand') { const h = pl.r.pick(hand); words = [h.w]; meta = { kind: 'card', known: h.known }; }
  else if (pl.clue === 'first') { words = [hand[0].w]; meta = { kind: 'card', known: hand[0].known }; }
  else if (pl.clue === 'troll' && pl.r() < 0.5) {
    const far = hand.slice().sort((a, b) => Math.abs(b.p - T) - Math.abs(a.p - T))[0];
    words = [far.w]; meta = { kind: 'troll', known: far.known };
  } else if (pl.clue === 'scheme') {
    const codes = cur.codes || [];
    const ok = codes.filter(c => c.ok).sort((a, b) => Math.abs(a.pos - T) - Math.abs(b.pos - T))[0];
    const cand = codes.filter(c => !c.ok).sort((a, b) => Math.abs(a.pos - T) - Math.abs(b.pos - T))[0];
    if (ok && Math.abs(ok.pos - T) <= 9 && (ok.fresh > 0 || Math.abs(ok.pos - T) < bestErr)) { words = [ok.w]; meta = { kind: 'code', known: true }; }
    else if (cand && Math.abs(cand.pos - T) <= 10 && bestErr > 3) { words = [cand.w]; meta = { kind: 'reinforce', known: true }; }
    else if (codes.length < 3 && G.cfg.codes && G.cfg.modeling && ((pl.hardTeach !== false && bestErr > 9) || (G.cards.ask && bestErr <= 6))) {
      const used = new Set(codes.map(c => c.w));
      const w = INVENTED.find(x => !used.has(x));
      if (bestErr <= 6) { L.askSecond(G); words = [best.w, w]; meta = { kind: 'teach', known: false, alias: true }; } // 释义：几乎零成本
      else { words = [w]; meta = { kind: 'teach', known: false }; } // 硬教：本轮大概率丢分
    }
  }
  if (pl.cards === 'rand' && G.cards.ask && pl.r() < 0.2) { L.askSecond(G); words = [words[0], pl.r.pick(hand).w]; }
  return { words, meta };
}
function afterAIGuess(G, pl) {
  const cur = G.cur, T = cur.target;
  const useBand = (pl.cards === true && G.cards.band && cur.n === 6) || (pl.cards === 'rand' && G.cards.band && pl.r() < 0.2);
  if (useBand) L.useBand(G);
  if (cur.band && cur.band.guess != null) {
    const n = G.cfg.nudge, g0 = cur.guess;
    const best = [-1, 0, 1].sort((x, y) => Math.abs(g0 + x * n - T) - Math.abs(g0 + y * n - T))[0];
    if (pl.cards === true) L.nudge(G, best); else L.nudge(G, pl.r.pick([-1, 0, 1]));
  }
}
/** 跨局学习型：每局开始前根据上一局调整 */
function beforeGame(pl) {
  pl.game++;
  if (pl.adapt && pl.game === 2 && pl.g1) {
    pl.changed = false;
    if (!pl.g1.win) { // 第 1 局输了：把第 1 局观察到的系统性读偏纳入修正，并开始教暗号
      pl.guess = 'learn'; pl.off = mean(pl.g1.aiErr); pl.changed = true;
      if (pl.adapt === 'scheme') pl.clue = 'scheme';
    }
  }
  pl.aiRoundErr = [];
}
function afterGame(pl, G) { if (pl.game === 1) pl.g1 = { win: G.result.win, aiErr: pl.aiRoundErr.slice() }; }

/** 本地整局（AI 侧全部本地决策） */
function playGame(G, pl) {
  beforeGame(pl);
  const choices = [];
  while (!G.over) {
    const cur = G.cur;
    if (cur.type === 'ai') {
      L.setAIClue(G, L.aiClueLocal(G), 'local');
      playerGuessRound(G, pl);
    } else {
      const { words, meta } = playerChooseClue(G, pl);
      L.playerGiveClue(G, words); choices.push(meta);
      const lg = L.aiGuessLocal(G); L.setAIGuess(G, lg.guess, 'local', lg);
      afterAIGuess(G, pl);
      L.finishRound(G);
    }
    L.nextRound(G);
  }
  G.choices = choices;
  afterGame(pl, G);
  return G;
}

const PERS_V1 = L.PERSONA_ORDER_V1, PERS_V2 = Object.keys(L.PERSONAS);
const persList = cfg => cfg.styles ? PERS_V2 : PERS_V1;

function runBatch({ cfg, profile, modeling, n, seed0, persona }) {
  const scores = [], wins = [], clueWords = [], refl = [], syncEnd = [], S = [];
  const typeSplit = { ai: [], player: [] };
  for (let i = 0; i < n; i++) {
    const seed = seed0 + i * 7919, P = persona || persList(cfg)[i % persList(cfg).length];
    const G = L.newGame({ seed, persona: P, cfg, modeling });
    playGame(G, makePlayer(profile, seed + 13));
    scores.push(G.score); wins.push(G.result.win ? 1 : 0); syncEnd.push(G.M.sync); S.push(G.score >= 30 ? 1 : 0);
    for (const h of G.history) { typeSplit[h.type].push(h.pts); if (h.type === 'ai') clueWords.push(h.spec + ':' + h.clues[0]); refl.push(h.refl); }
  }
  const w = wins.reduce((s, x) => s + x, 0);
  return { scores, w, n, ci: winCI(w, n), aiPts: mean(typeSplit.ai), plPts: mean(typeSplit.player), clueWords, refl, syncEnd, sRate: mean(S) };
}

// ---------- 多局会话：模型跨局保留，统计成长曲线与"重复套路"指标 ----------
function runSession({ cfg, profile, modeling, sessions, games, seed0, persona }) {
  const per = Array.from({ length: games }, () => ({ score: [], win: [], S: [], bonus: [], codes: [], codeRounds: [], specRep: [], aiWordRep: [], plWordRep: [], knownPick: [], teach: [], betray: [], trust: [], aiErrPl: [], changed: [] }));
  const aiWordsByGame = Array.from({ length: games }, () => []);
  for (let s = 0; s < sessions; s++) {
    let M = null; const pseed = seed0 + s * 104729;
    const pl = makePlayer(profile, pseed);
    const P = persona || persList(cfg)[s % persList(cfg).length];
    const seenSpec = new Set(), seenAI = new Set(), seenPl = new Set();
    for (let g = 0; g < games; g++) {
      const G = L.newGame({ seed: pseed + g * 31, persona: P, cfg, modeling, model: M });
      playGame(G, pl);
      const X = per[g], H = G.history;
      X.score.push(G.score); X.win.push(G.result.win ? 1 : 0); X.S.push(G.score >= 30 ? 1 : 0);
      X.bonus.push(H.reduce((t, h) => t + (h.bonus || 0), 0));
      X.codes.push(L.codeBook(G.M).filter(c => c.ok).length);
      X.codeRounds.push(H.filter(h => h.code).length / H.length);
      X.specRep.push(mean(G.specs.map(sp => seenSpec.has(sp.id) ? 1 : 0)));
      const aiW = H.filter(h => h.type === 'ai').map(h => h.spec + '|' + h.clues[0]);
      const plW = H.filter(h => h.type === 'player' && h.clues.length === 1).map(h => h.spec + '|' + h.clues[0]);
      X.aiWordRep.push(mean(aiW.map(k => seenAI.has(k) ? 1 : 0)));
      X.plWordRep.push(plW.length ? mean(plW.map(k => seenPl.has(k) ? 1 : 0)) : 0);
      X.knownPick.push(G.choices.length ? mean(G.choices.map(c => c.known ? 1 : 0)) : 0);
      X.teach.push(G.choices.filter(c => c.kind === 'teach' || c.kind === 'reinforce').length);
      X.betray.push(H.filter(h => h.ev === 'betray').length);
      X.trust.push(G.M.trust);
      // AI 在"诚实轮"（非暗号、非故意教坏/教暗号）的猜题误差 → 衡量教坏的反噬
      const plH = H.filter(h => h.type === 'player');
      X.aiErrPl.push(mean(plH.filter((h, i) => !h.code && G.choices[i] && G.choices[i].kind === 'card').map(h => h.d)));
      if (pl.adapt && g === 1) X.changed.push(pl.changed ? 1 : 0);
      aiWordsByGame[g].push(...aiW);
      G.specs.forEach(sp => seenSpec.add(sp.id)); aiW.forEach(k => seenAI.add(k)); plW.forEach(k => seenPl.add(k));
      M = G.M;
    }
  }
  return {
    byGame: per.map((x, i) => ({ game: i + 1, score: r2(mean(x.score)), win: r2(mean(x.win)), S: r2(mean(x.S)), bonus: r2(mean(x.bonus)), codes: r2(mean(x.codes)),
      codeRoundShare: r2(mean(x.codeRounds)), specRepeat: r2(mean(x.specRep)), aiWordRepeat: r2(mean(x.aiWordRep)), plWordRepeat: r2(mean(x.plWordRep)),
      knownPick: r2(mean(x.knownPick)), teachRounds: r2(mean(x.teach)), betray: r2(mean(x.betray)), trust: r2(mean(x.trust)), aiErrNonCode: r1(mean(x.aiErrPl)),
      ...(x.changed.length ? { changedRate: r2(mean(x.changed)) } : {}) })),
    aiWordEntropyByGame: aiWordsByGame.map(a => entropy(a)),
    raw: { scoreByGame: per.map(x => x.score), winByGame: per.map(x => x.win) },
  };
}
const slope = ys => { const n = ys.length, xs = ys.map((_, i) => i), mx = mean(xs), my = mean(ys); return xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0); };

export { PROFILES, makePlayer, playGame, playerGuessRound, playerChooseClue, afterAIGuess, beforeGame, afterGame, readClue, runBatch, runSession, PERS_V1, PERS_V2 };
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) main();

function main() {
  const FAST = !!process.env.FAST;
  const N = FAST ? 150 : 900, NS = FAST ? 60 : 240, NP = FAST ? 60 : 300;
  const out = { generatedAt: new Date().toISOString(), N, NS, NP, note: 'v1 = 第一轮配置复现（3 人设）；v2 = 第二轮（4 人设学习方式 + 暗号 + 老刻度回访 + 教尺子）', versions: {} };

  // ===== A. 画像 × 建模开/关（v1 复现 + v2） =====
  for (const cfg of [L.CFG_V1, L.CFG_V2]) {
    const V = { profiles: [] }, rows = [];
    const keys = cfg.styles ? Object.keys(PROFILES).filter(k => !PROFILES[k].adapt) : V1_PROFILES;
    for (const key of keys) {
      const on = runBatch({ cfg, profile: key, modeling: true, n: N, seed0: 1000 });
      const off = runBatch({ cfg, profile: key, modeling: false, n: N, seed0: 1000 });
      const so = summary(on.scores);
      const row = { 画像: PROFILES[key].label, '均分(建模)': so.mean.toFixed(1), '均分(规则)': mean(off.scores).toFixed(1), '建模增益': (so.mean - mean(off.scores)).toFixed(2),
        '胜率(建模)': (on.w / N * 100).toFixed(1) + '% [' + on.ci.map(x => (x * 100).toFixed(0)).join(',') + ']', '胜率(规则)': (off.w / N * 100).toFixed(1) + '%',
        'S率(≥30)': pc(on.sRate), '默契终值': mean(on.syncEnd).toFixed(0) };
      rows.push(row);
      V.profiles.push({ key, ...row, summaryOn: so, summaryOff: summary(off.scores), clueEntropy: entropy(on.clueWords) });
    }
    console.log(`\n### ${cfg.name}：画像 × 建模开/关（单局，每格 ${N} 局，人设轮换 ${persList(cfg).join('/')}）\n`);
    console.log(table(rows));
    out.versions[cfg.name] = V;
  }

  // ===== B. v2 人设学习方式差异：画像 × 人设，6 局会话 =====
  const cfg = L.CFG_V2;
  const PP = ['precise', 'biased', 'human', 'schemer', 'soft', 'pupil', 'troll'];
  const prow = [], pdata = {};
  for (const P of PERS_V2) for (const key of PP) {
    const s = runSession({ cfg, profile: key, modeling: true, sessions: NP, games: 6, seed0: 5000, persona: P });
    const b = s.byGame;
    pdata[P + ':' + key] = s.byGame;
    prow.push({ 人设: L.PERSONAS[P].name + '(' + L.PERSONAS[P].learnTag.split('：')[0] + ')', 画像: PROFILES[key].label,
      '第1局均分': b[0].score, '第6局均分': b[5].score, '第1→6局': (b[5].score - b[0].score >= 0 ? '+' : '') + (b[5].score - b[0].score).toFixed(1),
      '6局平均胜率': pc(mean(b.map(x => x.win))), '第6局S率': pc(b[5].S), '第6局暗号数': b[5].codes, '第6局暗号加分': b[5].bonus,
      '背叛事件/局': r2(mean(b.map(x => x.betray))), '第6局信任': b[5].trust, '诚实轮AI猜误差(第6局)': b[5].aiErrNonCode });
  }
  console.log(`\n### v2 人设 × 画像：连续 6 局（模型跨局保留），各 ${NP} 会话\n`);
  console.log(table(prow));
  out.personaSessions = { rows: prow, byGame: pdata };

  // ===== C. 6 局成长曲线 + 重复套路检验（v1 vs v2，规则 vs 建模），人设轮换 =====
  const growth = {}, grows = [], reps = [];
  for (const [vname, c, modeling] of [['v1-建模', L.CFG_V1, true], ['v2-规则', L.CFG_V2, false], ['v2-建模', L.CFG_V2, true]]) {
    for (const key of ['precise', 'human', 'biased', 'schemer', 'soft', 'hschemer', 'pupil']) {
      if (vname === 'v1-建模' && !V1_PROFILES.includes(key)) continue;
      const s = runSession({ cfg: c, profile: key, modeling, sessions: NS, games: 6, seed0: 9000 });
      growth[vname + ':' + key] = s;
      const b = s.byGame, sc = b.map(x => x.score);
      grows.push({ 条件: vname, 画像: PROFILES[key].label, ...Object.fromEntries(b.map(x => ['G' + x.game, x.score])), '胜率G1→G6': pc(b[0].win) + '→' + pc(b[5].win), 'S率G1→G6': pc(b[0].S) + '→' + pc(b[5].S),
        '斜率G1-3': r2(slope(sc.slice(0, 3))), '斜率G4-6': r2(slope(sc.slice(3))) });
      reps.push({ 条件: vname, 画像: PROFILES[key].label,
        '刻度重复率G3/G6': pc(b[2].specRepeat) + '/' + pc(b[5].specRepeat), 'AI词重复率G3/G6': pc(b[2].aiWordRepeat) + '/' + pc(b[5].aiWordRepeat),
        '玩家词重复率G3/G6': pc(b[2].plWordRepeat) + '/' + pc(b[5].plWordRepeat), '挑"它记得的词"G1/G6': pc(b[0].knownPick) + '/' + pc(b[5].knownPick),
        '暗号轮占比G6': pc(b[5].codeRoundShare), '暗号加分G3→G6': b[2].bonus + '→' + b[5].bonus, 'AI出题熵G1/G6(bit)': s.aiWordEntropyByGame[0] + '/' + s.aiWordEntropyByGame[5] });
    }
  }
  console.log(`\n### 连续 6 局成长曲线（每局均分），各 ${NS} 会话，人设轮换\n`);
  console.log(table(grows));
  console.log(`\n### 重复套路检验（第 3~6 局）\n`);
  console.log(table(reps));
  out.growth = { rows: grows, repetition: reps, data: Object.fromEntries(Object.entries(growth).map(([k, v]) => [k, { byGame: v.byGame, aiWordEntropyByGame: v.aiWordEntropyByGame }])) };

  // ===== C2. 更长视野：10 局，暗号型 vs 精确型（小焰/小镜）——暗号投资多久回本？ =====
  {
    const rows = []; out.long10 = {};
    for (const P of ['yan', 'jing']) for (const key of ['precise', 'schemer', 'soft']) {
      const s = runSession({ cfg, profile: key, modeling: true, sessions: NP, games: 10, seed0: 52000, persona: P });
      out.long10[P + ':' + key] = s.byGame;
      rows.push({ 人设: L.PERSONAS[P].name, 画像: PROFILES[key].label, 每局均分: s.byGame.map(x => x.score.toFixed(1)).join(' '), 'S率G10': pc(s.byGame[9].S), '暗号轮占比G10': pc(s.byGame[9].codeRoundShare), '暗号加分G10': s.byGame[9].bonus, '挑记得的词G10': pc(s.byGame[9].knownPick) });
    }
    console.log(`\n### 10 局长视野（各 ${NP} 会话）\n`);
    console.log(table(rows));
    out.long10Rows = rows;
  }

  // ===== D. 跨局学习型（第 1 局输了就改策略）vs 同种子不改的对照 =====
  out.adaptive = {};
  for (const akey of ['adapt', 'adaptS']) {
    const ad = runSession({ cfg, profile: akey, modeling: true, sessions: NS * 2, games: 2, seed0: 31000 });
    const ctl = runSession({ cfg, profile: 'human', modeling: true, sessions: NS * 2, games: 2, seed0: 31000 });
    // 只在"第 1 局输了"的会话上比较第 2 局
    const lostIdx = ad.raw.scoreByGame[0].map((s, i) => [s, i]).filter(([s]) => s < cfg.goal).map(([, i]) => i);
    const g2a = lostIdx.map(i => ad.raw.scoreByGame[1][i]), g2c = lostIdx.map(i => ctl.raw.scoreByGame[1][i]);
    out.adaptive[akey] = { label: PROFILES[akey].label, sessions: NS * 2, changedRate: ad.byGame[1].changedRate, lostG1: lostIdx.length, g2ScoreAdapt: r2(mean(g2a)), g2ScoreControl: r2(mean(g2c)), payoff: r2(mean(g2a) - mean(g2c)),
      g2WinAdapt: r2(mean(g2a.map(s => s >= cfg.goal ? 1 : 0))), g2WinControl: r2(mean(g2c.map(s => s >= cfg.goal ? 1 : 0))) };
    console.log('\n### ' + PROFILES[akey].label + '（对照：同种子不改策略的普通人，只比较第 1 局输掉的会话）\n', out.adaptive[akey]);
  }

  // ===== E. 教坏的反噬：教坏型 vs 精确型，在"诚实轮"里 AI 的猜题误差 =====
  {
    const rows = [];
    for (const P of PERS_V2) {
      const t = pdata[P + ':troll'], p = pdata[P + ':precise'];
      rows.push({ 人设: L.PERSONAS[P].name, '精确型 诚实轮AI误差G1/G6': p[0].aiErrNonCode + '/' + p[5].aiErrNonCode, '教坏型 诚实轮AI误差G1/G6': t[0].aiErrNonCode + '/' + t[5].aiErrNonCode,
        '教坏型均分G1/G6': t[0].score + '/' + t[5].score, '精确型均分G1/G6': p[0].score + '/' + p[5].score, '教坏型信任G6': t[5].trust });
    }
    console.log('\n### 教坏的反噬（AI 在玩家"诚实出题轮"的猜题误差）\n');
    console.log(table(rows));
    out.backfire = rows;
  }

  // ===== F. AI 多样性（v2，单局） =====
  {
    const words = {}, refl = [];
    for (let i = 0; i < 600; i++) {
      const G = L.newGame({ seed: 777 + i, persona: PERS_V2[i % 4] });
      playGame(G, makePlayer('precise', i));
      G.history.forEach(h => { if (h.type === 'ai') { const k = h.spec + '@' + Math.floor(h.target / 20); (words[k] = words[k] || []).push(h.clues[0]); } refl.push(h.refl); });
    }
    const ents = Object.values(words).filter(a => a.length >= 5).map(a => entropy(a));
    out.diversity = { cellsWith5plus: ents.length, meanEntropyPerCell: r2(mean(ents)), reflectionEntropy: entropy(refl), distinctReflections: new Set(refl).size };
    console.log('\n### AI 多样性（v2）\n', out.diversity);
  }
  out.duration = { rounds: 8, estMinutes: +((4 * 26 + 4 * 31) / 60).toFixed(1), deadlocks: 0, note: '固定 8 轮；自写暗号词比点卡多约 5~8 秒/次（未计入）' };
  saveData('06-wavelength-duo.json', out);
}
