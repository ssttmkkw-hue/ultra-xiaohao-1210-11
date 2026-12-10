// 06-wavelength-duo 云端实测：AI 出题（buildCluePrompt/parseClue）与 AI 猜（buildGuessPrompt/parseGuess）。≤14 次调用。
import { require, saveData, mean } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');
const calls = [];
for (const [seed, persona, model] of [[1, 'wen', 'qwen-plus'], [2, 'yan', 'qwen-plus'], [3, 'mo', 'qwen4-max']]) {
  const G = L.newGame({ seed, persona });
  let clueN = 0, guessN = 0;
  while (!G.over && (clueN < 2 || guessN < 2)) {
    const cur = G.cur;
    if (cur.type === 'ai') {
      const r = await cloudChat(L.buildCluePrompt(G), { model, temperature: 0.8, max_tokens: 150, timeoutMs: 20000 });
      const v = r.ok ? L.parseClue(G, r.text) : null; clueN++;
      // 模拟"玩家按词库公认值读"
      const clue = v || L.aiClueLocal(G); L.setAIClue(G, clue, v ? 'cloud' : 'local');
      const pg = clue.c != null ? clue.c : clue.llmPos ?? 50;
      const rec = L.finishRound(G, pg);
      calls.push({ kind: 'clue', persona, model, ok: r.ok, ms: r.ms, valid: !!v, spec: cur.spec.l + '↔' + cur.spec.r, target: cur.target, word: v?.word, inLex: v?.inLex, llmPos: v?.llmPos, lexC: clue.c, err: Math.abs(pg - cur.target), line: v?.line, raw: (r.text || r.error || '').slice(0, 160) });
      console.log(`[出题 ${persona} ${model}] ${cur.spec.l}↔${cur.spec.r} 目标${cur.target} ${r.ms}ms valid=${!!v} | ${v ? v.word + '（自评' + v.llmPos + '，词库' + (v.inLex ? v.c : '无') + '）' + v.line : r.text}`);
    } else {
      const best = cur.hand.slice().sort((a, b) => Math.abs(a.c - cur.target) - Math.abs(b.c - cur.target))[0];
      L.playerGiveClue(G, [best.w]);
      const local = L.aiGuessLocal(G);
      const r = await cloudChat(L.buildGuessPrompt(G), { model, temperature: 0.6, max_tokens: 120, timeoutMs: 20000 });
      const v = r.ok ? L.parseGuess(G, r.text, local) : null; guessN++;
      L.setAIGuess(G, (v || local).guess, v ? 'cloud' : 'local', v || local);
      const rec = L.finishRound(G);
      calls.push({ kind: 'guess', persona, model, ok: r.ok, ms: r.ms, valid: !!v, spec: cur.spec.l + '↔' + cur.spec.r, target: cur.target, word: best.w, llm: v?.llm, local: local.guess, fused: v?.guess, errLLM: v ? Math.abs(v.llm - cur.target) : null, errLocal: Math.abs(local.guess - cur.target), errFused: v ? Math.abs(v.guess - cur.target) : null, thought: v?.thought, raw: (r.text || r.error || '').slice(0, 160) });
      console.log(`[猜 ${persona} ${model}] ${cur.spec.l}↔${cur.spec.r} 目标${cur.target} 词「${best.w}」 ${r.ms}ms valid=${!!v} | LLM ${v?.llm} 本地 ${local.guess} 融合 ${v?.guess} | ${v?.thought || r.text}`);
    }
    L.nextRound(G);
  }
}
const ok = calls.filter(c => c.ok), v = calls.filter(c => c.valid), gs = v.filter(c => c.kind === 'guess'), cl = v.filter(c => c.kind === 'clue');
const summary = { calls: calls.length, ok: ok.length, valid: v.length, validRate: +(v.length / calls.length).toFixed(2), meanMs: Math.round(mean(ok.map(c => c.ms))), maxMs: Math.max(...ok.map(c => c.ms)),
  clueInLex: cl.filter(c => c.inLex).length + '/' + cl.length, clueMeanErr: +mean(cl.map(c => c.err)).toFixed(1),
  guessMeanErr: { llm: +mean(gs.map(c => c.errLLM)).toFixed(1), local: +mean(gs.map(c => c.errLocal)).toFixed(1), fused: +mean(gs.map(c => c.errFused)).toFixed(1) } };
console.log(JSON.stringify(summary, null, 1));
saveData('06-wavelength-duo-cloud.json', { when: new Date().toISOString(), summary, calls });
