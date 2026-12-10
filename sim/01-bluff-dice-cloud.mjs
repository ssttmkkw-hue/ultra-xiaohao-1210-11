// 01-bluff-dice 云端实测：真实 buildLinePrompt/parseLineReply；本地决策 + LLM 只负责"演台词"。≤12 次调用。
import { require, saveData, mean } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
const L = require('../prototypes/01-bluff-dice/logic.js');
const PLAYER_TEXTS = [null, '我手里全是好货，你敢开吗？', '呃……就这样吧。', null, '来啊，看谁先怂', null];
const calls = [];
let i = 0;
for (const persona of ['honest', 'fox', 'crazy']) {
  for (let k = 0; k < 4; k++) {
    // 推进到 AI 回合，拿一个真实决策
    const s = L.newGame({ seed: 100 + i * 13, persona });
    const prng = { pick: a => a[(i + k) % a.length], chance: () => false };
    if (s.turn === 'p') L.act(s, 'p', L.simplePlayer(s, Object.assign(() => 0.5, prng)));
    const dec = L.aiDecide(s);
    const pt = PLAYER_TEXTS[(i++) % PLAYER_TEXTS.length];
    const model = k === 3 ? 'qwen4-max' : 'qwen-plus';
    const r = await cloudChat(L.buildLinePrompt(s, dec, pt), { model, temperature: 0.9, max_tokens: 120, timeoutMs: 20000 });
    const p = r.ok ? L.parseLineReply(r.text, dec) : null;
    const rec = { persona, model, dec: dec.type === 'challenge' ? '开' : L.bidText(dec), bluff: !!dec.bluff, tone: dec.tone, playerText: pt, ok: r.ok, ms: r.ms, valid: !!p, line: p?.line, playerTone: p?.playerTone, raw: (r.text || r.error || '').slice(0, 200) };
    calls.push(rec);
    console.log(`${persona} ${model} ${rec.dec}${rec.bluff ? '(诈)' : ''} 语气=${rec.tone} ${r.ms}ms valid=${rec.valid} | ${rec.line || rec.raw}${pt ? ' | 玩家语气→' + rec.playerTone : ''}`);
  }
}
const ok = calls.filter(c => c.ok), v = calls.filter(c => c.valid);
const summary = { calls: calls.length, ok: ok.length, valid: v.length, validRate: +(v.length / calls.length).toFixed(2), meanMs: Math.round(mean(ok.map(c => c.ms))), maxMs: Math.max(...ok.map(c => c.ms)),
  distinctLines: new Set(v.map(c => c.line)).size, playerToneFilled: calls.filter(c => c.playerText && c.playerTone).length + '/' + calls.filter(c => c.playerText).length };
console.log(JSON.stringify(summary));
saveData('01-bluff-dice-cloud.json', { when: new Date().toISOString(), summary, calls });
