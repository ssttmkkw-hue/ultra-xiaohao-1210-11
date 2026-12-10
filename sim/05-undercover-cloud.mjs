// 05-undercover 云端实测：描述 / 讨论 / 猜词 / 裁判 四类 prompt。≤16 次调用。
import { require, saveData, mean } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
const L = require('../prototypes/05-undercover/logic.js');
const calls = [];
async function call(label, msgs, parse, model = 'qwen-plus', extra = {}) {
  const r = await cloudChat(msgs, { model, temperature: 0.9, max_tokens: 150, timeoutMs: 20000 });
  const v = r.ok ? parse(r.text) : null;
  const rec = { label, model, ok: r.ok, ms: r.ms, valid: !!v, value: v, raw: (r.text || r.error || '').slice(0, 200), ...extra };
  calls.push(rec);
  console.log(`[${label}] ${model} ${r.ms}ms valid=${!!v} | ${v ? JSON.stringify(v).slice(0, 140) : rec.raw}`);
  return v;
}
// 两局：一局玩家平民（AI 中有卧底），推进描述阶段，AI 发言全部走云端
for (const [seed, model] of [[11, 'qwen-plus'], [23, 'qwen-plus'], [5, 'qwen4-max']]) {
  const st = L.newGame({ seed, role: 'civ' });
  console.log(`-- seed ${seed}: 平民词 ${st.civWord} / 卧底词 ${st.spyWord}，卧底=${st.players[st.spyId].name}`);
  let n = 0;
  while (st.phase === 'describe') {
    const d = L.pendingDescriber(st);
    if (d === 0) { const c = L.playerCards(st)[0]; L.commitDescribe(st, 0, { attrId: c.attrId, text: c.text }, 'human'); continue; }
    const role = st.players[d].role;
    const v = n < 3 ? await call('描述·' + (role === 'spy' ? '卧底' : '平民'), L.buildDescribePrompt(st, d), t => L.parseDescribe(st, d, t), model, { role, word: st.players[d].word }) : null;
    n++;
    L.commitDescribe(st, d, v || L.localDescribe(st, d), v ? 'cloud' : 'local');
  }
  if (seed !== 5) {
    const t = L.pendingTalker(st);
    const v = await call('讨论·' + st.players[t].role, L.buildTalkPrompt(st, t), x => L.parseTalk(st, t, x), model);
    L.commitTalk(st, t, v || L.localTalk(st, t), v ? 'cloud' : 'local');
  }
}
// 猜词
const g = L.newGame({ seed: 31, role: 'civ' }); let guard = 0;
while (g.phase !== 'guess' && g.phase !== 'over' && guard++ < 300) L.autoStep(g, g.rng);
if (g.phase === 'guess') await call('卧底猜词', L.buildGuessPrompt(g), x => L.parseGuess(g, x), 'qwen-plus', { truth: g.civWord, options: g.guessOptions });
// 裁判：玩家自由描述
const jg = L.newGame({ seed: 9, role: 'civ' });
for (const text of ['小时候最期待它', '吃完会发胖', '跟钱有关']) await call('裁判「' + text + '」(' + jg.pair.a + '/' + jg.pair.b + ')', L.buildJudgePrompt(jg, text), x => L.parseJudge(jg, x, text), 'qwen-plus');
const ok = calls.filter(c => c.ok), v = calls.filter(c => c.valid);
const descs = calls.filter(c => c.label.startsWith('描述') && c.valid);
const summary = { calls: calls.length, ok: ok.length, valid: v.length, validRate: +(v.length / calls.length).toFixed(2), meanMs: Math.round(mean(ok.map(c => c.ms))), maxMs: Math.max(...ok.map(c => c.ms)),
  describeSides: descs.map(c => c.role + ':' + c.value.side + ':' + c.value.text), unmatchedX: descs.filter(c => c.value.side === 'X').length + '/' + descs.length };
console.log(JSON.stringify(summary, null, 1));
saveData('05-undercover-cloud.json', { when: new Date().toISOString(), summary, calls });
