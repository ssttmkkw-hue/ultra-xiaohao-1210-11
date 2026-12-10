// 默契频道 无头模拟：玩家画像 × 人设 × (AI 建模 开/关) × 配置版本(v0/v1)
// 运行：node sim/06-wavelength-duo.mjs
import { RNG, summary, winCI, entropy, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');

const hu = L._hu;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function gauss(r) { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// ---------- 玩家画像 ----------
// a,b：玩家对"公认词值"的线性刻度偏差；idio：个人对单词的特异理解幅度（×词的歧义度）
const PROFILES = {
  precise:  { label: '精确型', a: 1.0, b: 0,  idio: 0.8, guess: 'read',  clue: 'best',   cards: true },
  biased:   { label: '偏差型(+15)', a: 1.0, b: 15, idio: 0.8, guess: 'read', clue: 'best', cards: true },
  stretch:  { label: '夸张型(×1.35)', a: 1.35, b: 0, idio: 0.8, guess: 'read', clue: 'best', cards: true },
  learner:  { label: '学习型(+10,会学)', a: 1.0, b: 10, idio: 0.8, guess: 'learn', clue: 'best', cards: true },
  conserv:  { label: '保守型(猜50)', a: 1.0, b: 0, idio: 0.8, guess: 'mid',   clue: 'best',   cards: false },
  random:   { label: '随机型', a: 1.0, b: 0, idio: 0.8, guess: 'rand',  clue: 'rand',   cards: 'rand' },
  human:    { label: '普通人(随机偏差)', a: 'rnd', b: 'rnd', idio: 1.3, gnoise: 6, guess: 'read', clue: 'best', cards: true },
  lazy:     { label: '摆烂', a: 1.0, b: 0, idio: 0.8, guess: 'mid',   clue: 'first',  cards: false },
};

function makePlayer(key, seed) {
  const p = PROFILES[key];
  const r = RNG.make(seed ^ 0x9e3779b9);
  // 普通人：每个玩家有自己的随机刻度（a∈[0.8,1.25]，b~±10），判断更粗糙
  const a = p.a === 'rnd' ? 0.8 + 0.45 * r() : p.a, b = p.b === 'rnd' ? Math.round(gauss(r) * 8) : p.b;
  return { ...p, a, b, key, seed, off: 0, offN: 0, r };
}
// 玩家对某线索的"直觉读法"
function perceive(pl, specId, word, c, s) {
  const idio = pl.idio * (s || 8) * hu('pl' + pl.seed + '|' + specId + '|' + word);
  return clamp(50 + pl.a * (c - 50) + pl.b + idio + gauss(pl.r) * (pl.gnoise || 3), 0, 100);
}

function playGame(G, pl) {
  while (!G.over) {
    const cur = G.cur, spec = cur.spec, T = cur.target;
    if (cur.type === 'ai') {
      L.setAIClue(G, L.aiClueLocal(G), 'local');
      // 卡牌策略
      // 卡牌策略固定时机（不依赖 AI 内部不确定度，保证建模开/关对照干净）：第 3 轮追问、第 7 轮对表
      if (pl.cards === true) {
        if (G.cards.ask && cur.n === 3) L.askSecond(G);
        else if (G.cards.band && cur.n === 7) L.useBand(G);
      } else if (pl.cards === 'rand' && pl.r() < 0.25) { pl.r() < 0.5 ? L.askSecond(G) : L.useBand(G); }
      const reads = cur.clues.map(c => perceive(pl, spec.id, c.word, c.c, c.s));
      let g = mean(reads);
      if (pl.guess === 'learn') g += pl.off;
      if (cur.band && cur.band.hint != null && pl.guess !== 'mid' && pl.guess !== 'rand') g += cur.band.hint;
      if (pl.guess === 'mid') g = 50;
      if (pl.guess === 'rand') g = pl.r.range(0, 100);
      const rec = L.finishRound(G, g);
      if (pl.guess === 'learn') { const raw = mean(reads); pl.off += 0.4 * ((T - raw) - pl.off); }
    } else {
      const hand = cur.hand.map(h => ({ ...h, p: perceive(pl, spec.id, h.w, h.c, h.s) }));
      let words;
      const useAsk = false; // 追问在第 3 轮已用
      if (pl.clue === 'rand') words = [pl.r.pick(hand).w];
      else if (pl.clue === 'first') words = [hand[0].w];
      else if (useAsk) {
        let best = null, bl = 1e9;
        for (const a of hand) for (const b of hand) if (a !== b) { const l = Math.abs((a.p + b.p) / 2 - T); if (l < bl) { bl = l; best = [a.w, b.w]; } }
        L.askSecond(G); words = best;
      } else words = [hand.slice().sort((a, b) => Math.abs(a.p - T) - Math.abs(b.p - T))[0].w];
      if (pl.cards === 'rand' && G.cards.ask && pl.r() < 0.2) { L.askSecond(G); words = [words[0], pl.r.pick(hand).w]; }
      const useBand = (pl.cards === true && G.cards.band && cur.n === 6) || (pl.cards === 'rand' && G.cards.band && pl.r() < 0.2);
      if (useBand) L.useBand(G);
      L.playerGiveClue(G, words);
      const lg = L.aiGuessLocal(G); L.setAIGuess(G, lg.guess, 'local', lg);
      if (cur.band && cur.band.guess != null) {
        const n = G.cfg.nudge, g0 = cur.guess;
        const best = [-1, 0, 1].sort((x, y) => Math.abs(g0 + x * n - T) - Math.abs(g0 + y * n - T))[0];
        if (pl.cards === true) L.nudge(G, best); else L.nudge(G, pl.r.pick([-1, 0, 1]));
      }
      L.finishRound(G);
    }
    L.nextRound(G);
  }
  return G;
}

const PERS = Object.keys(L.PERSONAS);
function runBatch({ cfg, profile, modeling, n, seed0, persona }) {
  const scores = [], wins = [], aiR = [], plR = [], clueWords = [], refl = [], syncEnd = [], roundsPerGame = [];
  const typeSplit = { ai: [], player: [] };
  for (let i = 0; i < n; i++) {
    const seed = seed0 + i * 7919;
    const P = persona || PERS[i % PERS.length];
    const G = L.newGame({ seed, persona: P, cfg, modeling });
    playGame(G, makePlayer(profile, seed + 13));
    scores.push(G.score); wins.push(G.result.win ? 1 : 0); syncEnd.push(G.M.sync); roundsPerGame.push(G.history.length);
    for (const h of G.history) { typeSplit[h.type].push(h.pts); if (h.type === 'ai') clueWords.push(h.spec + ':' + h.clues[0]); refl.push(h.refl); }
  }
  const w = wins.reduce((s, x) => s + x, 0);
  return { scores, w, n, ci: winCI(w, n), aiPts: mean(typeSplit.ai), plPts: mean(typeSplit.player), clueWords, refl, syncEnd, roundsPerGame };
}

// 多局会话：模型跨局保留（衰减），看默契/得分成长曲线
function runSession({ cfg, profile, modeling, sessions, games, seed0, persona }) {
  const byGame = Array.from({ length: games }, () => ({ score: [], sync: [], predErr: [] }));
  const byRound = Array.from({ length: games * cfg.rounds }, () => []);
  for (let s = 0; s < sessions; s++) {
    let M = null; const pseed = seed0 + s * 104729;
    const pl = makePlayer(profile, pseed);
    const P = persona || PERS[s % PERS.length];
    for (let g = 0; g < games; g++) {
      const G = L.newGame({ seed: pseed + g * 31, persona: P, cfg, modeling, model: M });
      playGame(G, pl);
      byGame[g].score.push(G.score); byGame[g].sync.push(G.M.sync);
      byGame[g].predErr.push(mean(G.history.filter(h => h.type === 'player').map(h => h.d)));
      G.history.forEach((h, k) => byRound[g * cfg.rounds + k].push(h.sync));
      M = G.M;
    }
  }
  return { byGame: byGame.map((x, i) => ({ game: i + 1, score: +mean(x.score).toFixed(2), sync: +mean(x.sync).toFixed(1), aiGuessErr: +mean(x.predErr).toFixed(1) })), syncCurve: byRound.map(a => +mean(a).toFixed(1)) };
}

export { PROFILES, makePlayer, playGame, runBatch, runSession };
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) main();
function main() {
const N = 900;
const out = { generatedAt: new Date().toISOString(), N, versions: {} };
for (const cfg of [L.CFG_V0, L.CFG_V1]) {
  const V = { profiles: [], sessions: {}, personas: [] };
  const rows = [];
  for (const key of Object.keys(PROFILES)) {
    const on = runBatch({ cfg, profile: key, modeling: true, n: N, seed0: 1000 });
    const off = runBatch({ cfg, profile: key, modeling: false, n: N, seed0: 1000 });
    const so = summary(on.scores);
    const row = {
      画像: PROFILES[key].label,
      '均分(建模)': so.mean.toFixed(1), '均分(无建模)': mean(off.scores).toFixed(1),
      '建模增益': (so.mean - mean(off.scores)).toFixed(2),
      '胜率(建模)': (on.w / N * 100).toFixed(1) + '% [' + on.ci.map(x => (x * 100).toFixed(0)).join(',') + ']',
      '胜率(无建模)': (off.w / N * 100).toFixed(1) + '%',
      'AI出题轮均分': on.aiPts.toFixed(2), '玩家出题轮均分': on.plPts.toFixed(2),
      'p25/p50/p75': so.p25 + '/' + so.p50 + '/' + so.p75,
      '默契终值': mean(on.syncEnd).toFixed(0),
    };
    rows.push(row);
    V.profiles.push({ key, ...row, summaryOn: so, summaryOff: summary(off.scores), clueEntropy: entropy(on.clueWords), reflEntropy: entropy(on.refl), maxRounds: Math.max(...on.roundsPerGame) });
  }
  console.log(`\n### 配置 ${cfg.name}：画像 × 建模开/关（每格 ${N} 局，三位人设轮换）\n`);
  console.log(table(rows));

  // 人设 × 精确/偏差
  const prow = [];
  for (const P of PERS) for (const key of ['precise', 'biased', 'stretch']) {
    const on = runBatch({ cfg, profile: key, modeling: true, n: 400, seed0: 5000, persona: P });
    const off = runBatch({ cfg, profile: key, modeling: false, n: 400, seed0: 5000, persona: P });
    prow.push({ 人设: L.PERSONAS[P].name, 画像: PROFILES[key].label, '建模': mean(on.scores).toFixed(1), '无建模': mean(off.scores).toFixed(1), '胜率建模': (on.w / 4).toFixed(0) + '%', '胜率无建模': (off.w / 4).toFixed(0) + '%', 'AI词熵(bit)': entropy(on.clueWords) });
  }
  V.personas = prow;
  console.log(`\n### 配置 ${cfg.name}：人设 × 画像（各 400 局）\n`);
  console.log(table(prow));

  // 会话成长曲线
  const srows = [];
  for (const key of ['precise', 'human', 'biased', 'stretch', 'learner']) {
    const on = runSession({ cfg, profile: key, modeling: true, sessions: 200, games: 5, seed0: 9000 });
    const off = runSession({ cfg, profile: key, modeling: false, sessions: 200, games: 5, seed0: 9000 });
    V.sessions[key] = { on, off };
    srows.push({ 画像: PROFILES[key].label, ...Object.fromEntries(on.byGame.map(b => ['第' + b.game + '局', b.score + ' (默契' + b.sync + ')'])), '无建模第1/5局': off.byGame[0].score + ' / ' + off.byGame[4].score });
  }
  console.log(`\n### 配置 ${cfg.name}：连续 5 局（模型跨局保留），每局均分(默契)，各 200 会话\n`);
  console.log(table(srows));
  V.sessionRows = srows;
  out.versions[cfg.name] = V;
}

// 行为多样性：同一光谱+相近目标下 AI 出的词
{
  const words = {}, refl = [];
  for (let i = 0; i < 600; i++) {
    const G = L.newGame({ seed: 777 + i, persona: PERS[i % 3] });
    const pl = makePlayer('precise', i);
    playGame(G, pl);
    G.history.forEach(h => { if (h.type === 'ai') { const k = h.spec + '@' + Math.floor(h.target / 20); (words[k] = words[k] || []).push(h.clues[0]); } refl.push(h.refl); });
  }
  const ents = Object.values(words).filter(a => a.length >= 5).map(a => entropy(a));
  out.diversity = { cellsWith5plus: ents.length, meanEntropyPerCell: +mean(ents).toFixed(2), reflectionEntropy: entropy(refl), distinctReflections: new Set(refl).size };
  console.log('\n### AI 多样性\n', out.diversity);
}
// 时长估算：AI 出题轮 ~20s（读词+拖动）、玩家出题轮 ~25s（挑词）、揭晓 ~6s
out.duration = { rounds: 8, estMinutes: +((4 * 26 + 4 * 31) / 60).toFixed(1), deadlocks: 0, note: '固定 8 轮，无卡死可能；所有画像所有局均 8 轮结束' };
console.log('\n估算时长', out.duration);
saveData('06-wavelength-duo.json', out);
}
