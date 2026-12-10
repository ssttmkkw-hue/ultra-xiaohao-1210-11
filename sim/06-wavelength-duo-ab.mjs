// 06 默契频道 · A/B 对照：同一批脚本画像 × 同样指标，比较 (a) rule 完全规则 AI（不学习） (b) model 玩家建模 AI (c) cloud 云端 LLM（+本地模型融合）
// 运行：node sim/06-wavelength-duo-ab.mjs        （NOCLOUD=1 跳过云端）→ research/data/06-wavelength-duo-ab.json
// 云端：3 画像 × 2 局（顺序调用，并发 1），每局 8 次调用（4 出题 + 4 猜题），失败重试 2 次后回退本地。
import { saveData, table, require, mean, entropy, winCI } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
import { makePlayer, playerGuessRound, playerChooseClue, afterAIGuess, beforeGame, afterGame } from './06-wavelength-duo.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');
const r2 = x => +(+x).toFixed(2), pc = x => (100 * x).toFixed(0) + '%';
const PERS = Object.keys(L.PERSONAS);
const AB_PROFILES = ['precise', 'human', 'biased'];

const cloudLog = [];
async function cloud(messages, o) {
  let r;
  for (let k = 0; k < 3; k++) {
    r = await cloudChat(messages, { model: 'qwen-plus', timeoutMs: 20000, ...o });
    if (r.ok) break;
    await new Promise(res => setTimeout(res, 1200 * (k + 1)));
  }
  return r;
}

/** 一局；cond ∈ rule/model/cloud。云端条件下 AI 出题/猜题走 LLM，校验失败回退本地 */
async function playGame(G, pl, cond, tag) {
  beforeGame(pl);
  const choices = [];
  while (!G.over) {
    const cur = G.cur;
    if (cur.type === 'ai') {
      let clue = null, src = 'local';
      if (cond === 'cloud') {
        const r = await cloud(L.buildCluePrompt(G), { temperature: 0.8, max_tokens: 150 });
        clue = r.ok ? L.parseClue(G, r.text) : null; src = clue ? 'cloud' : 'fallback';
        cloudLog.push({ tag, kind: 'clue', ok: r.ok, ms: r.ms, valid: !!clue, spec: cur.spec.l + '↔' + cur.spec.r, target: cur.target, word: clue?.word, inLex: clue?.inLex, isCode: !!clue?.isCode, llmPos: clue?.llmPos, line: clue?.line, raw: (r.text || r.error || '').slice(0, 160) });
      }
      L.setAIClue(G, clue || L.aiClueLocal(G), src);
      const rec = playerGuessRound(G, pl);
      if (cond === 'cloud') Object.assign(cloudLog[cloudLog.length - 1], { playerGuess: rec.guess, err: rec.d });
    } else {
      const { words, meta } = playerChooseClue(G, pl);
      L.playerGiveClue(G, words); choices.push(meta);
      const local = L.aiGuessLocal(G);
      let v = null, src = 'local';
      if (cond === 'cloud') {
        const r = await cloud(L.buildGuessPrompt(G), { temperature: 0.6, max_tokens: 120 });
        v = r.ok ? L.parseGuess(G, r.text, local) : null; src = v ? 'cloud' : 'fallback';
        cloudLog.push({ tag, kind: 'guess', ok: r.ok, ms: r.ms, valid: !!v, spec: cur.spec.l + '↔' + cur.spec.r, target: cur.target, words, llm: v?.llm, local: local.guess, fused: v?.guess,
          errLLM: v ? Math.abs(v.llm - cur.target) : null, errLocal: Math.abs(local.guess - cur.target), errFused: v ? Math.abs(v.guess - cur.target) : null, thought: v?.thought, raw: (r.text || r.error || '').slice(0, 160) });
      }
      const g = v || local; L.setAIGuess(G, g.guess, src, g);
      afterAIGuess(G, pl);
      L.finishRound(G);
    }
    L.nextRound(G);
  }
  G.choices = choices; afterGame(pl, G);
  return G;
}

/** 会话（2 局，模型跨局保留） */
async function session({ profile, cond, seed, persona, tag }) {
  const pl = makePlayer(profile, seed);
  let M = null; const games = [];
  for (let g = 0; g < 2; g++) {
    const G = L.newGame({ seed: seed + g * 31, persona, modeling: cond !== 'rule', model: M });
    await playGame(G, pl, cond, tag + ':g' + (g + 1));
    games.push({ score: G.score, win: G.result.win, aiClues: G.history.filter(h => h.type === 'ai').map(h => ({ spec: h.spec, bucket: Math.floor(h.target / 20), word: h.clues[0] })),
      errAIClue: mean(G.history.filter(h => h.type === 'ai').map(h => h.d)), errPlayerClue: mean(G.history.filter(h => h.type === 'player').map(h => h.d)), bonus: G.history.reduce((t, h) => t + (h.bonus || 0), 0) });
    M = G.M;
  }
  return games;
}
function metrics(sessions) {
  const g1 = sessions.map(s => s[0]), g2 = sessions.map(s => s[1]), all = sessions.flat();
  const clues = all.flatMap(g => g.aiClues);
  const cells = {}; clues.forEach(c => { const k = c.spec + '@' + c.bucket; (cells[k] = cells[k] || []).push(c.word); });
  const multi = Object.values(cells).filter(a => a.length >= 3);
  const w = all.filter(g => g.win).length;
  return { n: all.length, mean: r2(mean(all.map(g => g.score))), win: r2(w / all.length), winCI: winCI(w, all.length), g1: r2(mean(g1.map(g => g.score))), g2: r2(mean(g2.map(g => g.score))),
    g2minusG1: r2(mean(g2.map(g => g.score)) - mean(g1.map(g => g.score))), errAIClue: r2(mean(all.map(g => g.errAIClue))), errPlayerClue: r2(mean(all.map(g => g.errPlayerClue))),
    aiDistinctWordRatio: r2(new Set(clues.map(c => c.spec + '|' + c.word)).size / clues.length), aiWordEntropy: entropy(clues.map(c => c.spec + '|' + c.word)),
    cellEntropy: multi.length ? r2(mean(multi.map(a => entropy(a)))) : null };
}

const out = { generatedAt: new Date().toISOString(), note: '脚本画像（非真人）。local 部分大样本；paired 部分为同种子同人设的小样本，rule/model/cloud 三条件逐局对照。', local: {}, paired: {} };
// ---------- 大样本：rule vs model（本地） ----------
const NL = process.env.FAST ? 60 : 400;
const lrows = [];
for (const profile of AB_PROFILES) {
  const res = {};
  for (const cond of ['rule', 'model']) {
    const ss = [];
    for (let i = 0; i < NL; i++) ss.push(await session({ profile, cond, seed: 70000 + i * 7919, persona: PERS[i % PERS.length], tag: 'L' }));
    res[cond] = metrics(ss);
  }
  out.local[profile] = res;
  lrows.push({ 画像: profile, '均分 rule/model': res.rule.mean + ' / ' + res.model.mean, '建模增益': r2(res.model.mean - res.rule.mean), '胜率 rule/model': pc(res.rule.win) + ' / ' + pc(res.model.win),
    '第2局−第1局 rule/model': res.rule.g2minusG1 + ' / ' + res.model.g2minusG1, 'AI出题熵(bit) rule/model': res.rule.aiWordEntropy + ' / ' + res.model.aiWordEntropy, '格内熵 rule/model': res.rule.cellEntropy + ' / ' + res.model.cellEntropy });
}
console.log(`\n### A/B 大样本（本地，${NL} 会话 × 2 局 / 画像 / 条件，4 人设轮换）\n`);
console.log(table(lrows));
out.localRows = lrows;

// ---------- 小样本配对：rule / model / cloud（同种子、同人设） ----------
const PAIRED = [['precise', 'jing', 81001], ['human', 'yan', 81002], ['biased', 'mo', 81003]];
const prow = [];
const conds = process.env.NOCLOUD ? ['rule', 'model'] : ['rule', 'model', 'cloud'];
for (const cond of conds) {
  const ss = [];
  for (const [profile, persona, seed] of PAIRED) {
    const s = await session({ profile, cond, seed, persona, tag: profile + '/' + persona + '/' + cond });
    ss.push(s);
    out.paired[cond + ':' + profile] = s.map(g => ({ score: g.score, win: g.win, bonus: g.bonus, errAIClue: r2(g.errAIClue), errPlayerClue: r2(g.errPlayerClue), aiWords: g.aiClues.map(c => c.word) }));
    if (cond === 'cloud') console.log(`[cloud] ${profile}/${persona}: ${s.map(g => g.score).join(' → ')}`);
  }
  const m = metrics(ss); out.paired[cond] = m;
  prow.push({ 条件: cond, '6局均分': m.mean, 胜率: pc(m.win), '第1局→第2局': m.g1 + ' → ' + m.g2, 'AI出题时玩家误差': m.errAIClue, '玩家出题时AI误差': m.errPlayerClue, 'AI出题不同词占比': pc(m.aiDistinctWordRatio) });
}
const cl = cloudLog.filter(c => c.tag.endsWith(':g1') || c.tag.endsWith(':g2'));
if (cl.length) {
  const ok = cl.filter(c => c.ok), v = cl.filter(c => c.valid), clues = v.filter(c => c.kind === 'clue'), gs = v.filter(c => c.kind === 'guess');
  out.cloudSummary = { calls: cl.length, ok: ok.length, valid: v.length, validRate: r2(v.length / cl.length), meanMs: Math.round(mean(ok.map(c => c.ms))), maxMs: Math.max(...ok.map(c => c.ms)),
    clueInLex: clues.filter(c => c.inLex).length + '/' + clues.length, clueUsedCode: clues.filter(c => c.isCode).length, clueErr: r2(mean(clues.map(c => c.err))),
    guessErr: { llm: r2(mean(gs.map(c => c.errLLM))), local: r2(mean(gs.map(c => c.errLocal))), fused: r2(mean(gs.map(c => c.errFused))) } };
  out.cloudCalls = cl;
  console.log('\n云端：', out.cloudSummary);
}
console.log(`\n### A/B 小样本配对（3 画像 × 2 局，同种子同人设：precise/小镜、human/小焰、biased/墨墨）\n`);
console.log(table(prow));
out.pairedRows = prow;
saveData('06-wavelength-duo-ab.json', out);
