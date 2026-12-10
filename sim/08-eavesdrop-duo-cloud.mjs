// 08 隔墙有耳 云端实测：队友出题（buildMateCluePrompt/parseMateClue）、队友猜题（buildMateGuessPrompt/parseMateGuess）、
// 窃听者台词（buildEavesPrompt/parseEaves）。先用本地 AI 打 2 局积累暗号本，再在第 3 局里调用云端。≤30 次调用，串行。
import { require, saveData, mean } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
const L = require('../prototypes/08-eavesdrop-duo/logic.js');

async function chat(msgs, o) {
  for (let k = 0; k < 3; k++) { const r = await cloudChat(msgs, { timeoutMs: 25000, ...o }); if (r.ok) return r; await new Promise(s => setTimeout(s, 1500 * (k + 1))); if (k === 2) return r; }
}
// 简单"私语派"玩家：出题挑期望分最高的（手牌+暗号本，按窃听者公开估计）；猜题按暗号本/公认值，并避开窃听者
function playerClue(G) {
  const cur = G.cur, T = cur.target;
  const opts = cur.hand.map(w => L.resolveClue(G, w, 'you')).concat(L.bookOptions(G).map(o => L.resolveClue(G, o.w, 'you')));
  let best = null, bv = -1;
  for (const cl of opts) {
    const mu = cl.bookPos != null ? cl.bookPos : cl.c, ee = L.eavesEstimate(G, 'you', cl);
    const ev = L.evVsE(G, mu, cl.bookPos != null ? 5 : 9, T, Math.abs(ee.mu - T));
    if (ev > bv) { bv = ev; best = cl; }
  }
  return best;
}
function playerGuess(G) {
  const cl = G.cur.clue, bk = G.carry.book[G.cur.spec.id + '|' + cl.word];
  let g = bk ? bk.pos : cl.c != null ? cl.c : 50;
  const e = G.cur.eaves.guess; if (Math.abs(g - e) < 3) g = e + (g >= e ? 3 : -3);
  return Math.max(0, Math.min(100, Math.round(g)));
}
function localRound(G) {
  const cur = G.cur;
  if (cur.type === 'mate') { L.setClue(G, L.mateClueLocal(G), 'local'); L.setEaves(G, L.eavesGuessLocal(G), 'local'); L.finishRound(G, playerGuess(G)); }
  else { L.setClue(G, playerClue(G), 'local'); L.setEaves(G, L.eavesGuessLocal(G), 'local'); const m = L.mateGuessLocal(G); L.setMateGuess(G, m.guess, 'local', m); L.finishRound(G); }
  L.nextRound(G);
}

const calls = [];
const ALL = [[31, 'wen', 'feng', 'qwen-plus'], [32, 'yan', 'ba', 'qwen-plus'], [33, 'mo', 'feng', 'qwen4-max']];
const setups = process.env.SETUPS ? process.env.SETUPS.split(',').map(i => ALL[+i]) : ALL;
const MAXE = +(process.env.MAXE || 4);
for (const [seed, mate, eaves, model] of setups) {
  let carry = null;
  for (let g = 0; g < 2; g++) { const G0 = L.newGame({ seed: seed * 10 + g, mate, eaves, carry }); while (!G0.over) localRound(G0); carry = L.carryOut(G0); }
  const G = L.newGame({ seed: seed * 10 + 2, mate, eaves, carry });
  let nClue = 0, nGuess = 0, nE = 0;
  while (!G.over) {
    const cur = G.cur, T = cur.target, spec = cur.spec.l + '↔' + cur.spec.r;
    if (cur.type === 'mate' && nClue < 3) {
      const msgs = L.buildMateCluePrompt(G);
      const cands = L.mateCandidates(G); const bestLocal = Math.max(...cands.map(c => c.ev));
      const r = await chat(msgs, { model, temperature: 0.8, max_tokens: 160 }); nClue++;
      const v = r.ok ? L.parseMateClue(G, r.text) : null;
      // LLM 原始选择的期望分（即使被本地仲裁拒绝）
      let evLLM = null, rawWord = null;
      try { const j = JSON.parse((r.text || '').replace(/```(?:json)?/gi, '').slice((r.text || '').indexOf('{'))); rawWord = j.word; const c0 = L.resolveClue(G, j.word, 'mate'); if (!c0.error) { const m0 = L.mateEstimate(G, c0), e0 = L.eavesEstimate(G, 'mate', c0); evLLM = +L.evVsE(G, c0.kind === 'coin' ? +j.pos : m0.mu, m0.sd + 3, T, Math.abs(e0.mu - T)).toFixed(2); } } catch (e) {}
      const clue = v || L.mateClueLocal(G); L.setClue(G, clue, v ? 'cloud' : 'fallback');
      const ee = L.eavesEstimate(G, 'mate', clue), me = L.mateEstimate(G, clue);
      const evPick = L.evVsE(G, clue.kind === 'coin' && v ? v.llmPos : me.mu, me.sd + 3, T, Math.abs(ee.mu - T));
      // 窃听者（云端台词 + 陌生词的常识估计）
      const local = L.eavesGuessLocal(G);
      let ev = null;
      if (nE < MAXE) { const re = await chat(L.buildEavesPrompt(G, local), { model, temperature: 0.8, max_tokens: 160 }); nE++; ev = re.ok ? L.parseEaves(G, re.text, local) : null;
        calls.push({ kind: 'eaves', model, mate, eaves, ok: re.ok, ms: re.ms, valid: !!ev, basis: local.est.basis, word: clue.word, local: local.guess, llm: ev?.llm, final: ev?.guess, target: T, line: ev?.line, raw: (re.text || re.error || '').slice(0, 200) }); }
      L.setEaves(G, ev || local, ev ? 'cloud' : 'local');
      const pg = playerGuess(G);
      const rec = L.finishRound(G, pg);
      calls.push({ kind: 'clue', model, mate, eaves, ok: r.ok, ms: r.ms, valid: !!v, rawWord, evLLM, guardRejected: r.ok && !v && evLLM != null, spec, target: T, word: v?.word, wordKind: v?.kind, llmPos: v?.llmPos, llmEaves: v?.llmEaves, localEaves: Math.round(ee.mu), bookPos: v?.bookPos, evPick: +evPick.toFixed(2), evBestLocal: +bestLocal.toFixed(2), line: v?.line, stolen: rec.stolen, pT: rec.pT, raw: (r.text || r.error || '').slice(0, 200) });
      console.log(`[出题 ${mate}/${model}] ${spec} 目标${T} ${r.ms}ms valid=${!!v} | ${v ? `「${v.word}」(${v.kind}) 自评队友${v.llmPos}/窃听${v.llmEaves} 本地窃听${Math.round(ee.mu)} EV ${evPick.toFixed(2)} vs 本地最优 ${bestLocal.toFixed(2)} | ${v.line}` : r.text} → ${rec.stolen ? '被抢' : '+' + rec.pT}`);
      L.nextRound(G);
    } else if (cur.type === 'you' && nGuess < 3) {
      L.setClue(G, playerClue(G), 'local');
      const local0 = L.eavesGuessLocal(G);
      let ev = null;
      if (nE < MAXE) { const re = await chat(L.buildEavesPrompt(G, local0), { model, temperature: 0.8, max_tokens: 160 }); nE++; ev = re.ok ? L.parseEaves(G, re.text, local0) : null;
        calls.push({ kind: 'eaves', model, mate, eaves, ok: re.ok, ms: re.ms, valid: !!ev, basis: local0.est.basis, word: cur.clue.word, local: local0.guess, llm: ev?.llm, final: ev?.guess, target: T, line: ev?.line, raw: (re.text || re.error || '').slice(0, 200) }); }
      L.setEaves(G, ev || local0, ev ? 'cloud' : 'local');
      const local = L.mateGuessLocal(G);
      const r = await chat(L.buildMateGuessPrompt(G), { model, temperature: 0.6, max_tokens: 140 }); nGuess++;
      const v = r.ok ? L.parseMateGuess(G, r.text, local) : null;
      L.setMateGuess(G, (v || local).guess, v ? 'cloud' : 'fallback', v || local);
      const rec = L.finishRound(G);
      calls.push({ kind: 'guess', model, mate, eaves, ok: r.ok, ms: r.ms, valid: !!v, spec, target: T, word: cur.clue.word, wordKind: cur.clue.kind, e: cur.eaves.guess, llm: v?.llm, local: local.guess, fused: v?.guess, errLLM: v ? Math.abs(v.llm - T) : null, errLocal: Math.abs(local.guess - T), errFused: v ? Math.abs(v.guess - T) : null, errE: Math.abs(cur.eaves.guess - T), stolen: rec.stolen, thought: v?.thought, raw: (r.text || r.error || '').slice(0, 200) });
      console.log(`[猜 ${mate}/${model}] ${spec} 目标${T} 词「${cur.clue.word}」(${cur.clue.kind}) 窃听${cur.eaves.guess} ${r.ms}ms valid=${!!v} | LLM ${v?.llm} 本地 ${local.guess} 融合 ${v?.guess} → ${rec.stolen ? '被抢' : '+' + rec.pT} | ${v?.thought || r.text}`);
      L.nextRound(G);
    } else localRound(G);
  }
  console.log(`== ${mate}/${eaves}/${model} 第3局：我方 ${G.scoreT} : ${G.scoreE}`);
}
const ok = calls.filter(c => c.ok), v = calls.filter(c => c.valid);
const cl = calls.filter(c => c.kind === 'clue' && c.valid), clAll = calls.filter(c => c.kind === 'clue'), gs = calls.filter(c => c.kind === 'guess' && c.valid), es = calls.filter(c => c.kind === 'eaves');
const summary = {
  calls: calls.length, ok: ok.length, valid: v.length, validRate: +(v.length / calls.length).toFixed(2),
  meanMs: Math.round(mean(ok.map(c => c.ms))), maxMs: Math.max(...ok.map(c => c.ms)),
  clue: { n: calls.filter(c => c.kind === 'clue').length, valid: cl.length, kinds: { lex: cl.filter(c => c.wordKind === 'lex').length, book: cl.filter(c => c.wordKind === 'book').length, coin: cl.filter(c => c.wordKind === 'coin').length },
    evPick: +mean(clAll.map(c => c.evPick)).toFixed(2), evLLMraw: +mean(calls.filter(c => c.kind === 'clue' && c.evLLM != null).map(c => c.evLLM)).toFixed(2), guardRejected: calls.filter(c => c.guardRejected).length, evBestLocal: +mean(clAll.map(c => c.evBestLocal)).toFixed(2),
    eavesBeliefErr: +mean(cl.filter(c => c.llmEaves != null).map(c => Math.abs(c.llmEaves - c.localEaves))).toFixed(1), stolen: cl.filter(c => c.stolen).length },
  guess: { n: calls.filter(c => c.kind === 'guess').length, valid: gs.length, errLLM: +mean(gs.map(c => c.errLLM)).toFixed(1), errLocal: +mean(gs.map(c => c.errLocal)).toFixed(1), errFused: +mean(gs.map(c => c.errFused)).toFixed(1), errE: +mean(gs.map(c => c.errE)).toFixed(1), stolen: gs.filter(c => c.stolen).length },
  eaves: { n: es.length, valid: es.filter(c => c.valid).length, lineHasNumber: es.filter(c => c.valid && c.line && c.line.includes(String(c.final))).length },
};
console.log(JSON.stringify(summary, null, 1));
saveData('08-eavesdrop-duo-cloud.json', { when: new Date().toISOString(), summary, calls });
