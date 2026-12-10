// 04-teach-bot 云端实测：用 logic.js 里真实的 buildCloudMessages / parseCloudReply，
// 对 5 关 × 两种教学方式调用云端，记录延迟、JSON 合法率、云端准确率 vs 本地学习器期望准确率。总调用 ≤ 12。
import { require, saveData, mean, table } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
const L = require('../prototypes/04-teach-bot/logic.js');

const g = L.newGame(777);
const lab = (lv, id) => L.labelOf(lv, id);
const ham = (a, b) => L.obj(a).f.reduce((s, v, i) => s + (v !== L.obj(b).f[i]), 0);
function contrastive(lv) {
  const P = lv.pool.filter(id => lab(lv, id)), N = lv.pool.filter(id => !lab(lv, id)), ex = [];
  for (const p of P) { if (ex.length >= lv.K) break; ex.push(p); const n = N.filter(x => !ex.includes(x)).sort((a, b) => ham(p, a) - ham(p, b))[0]; if (n != null && ex.length < lv.K) ex.push(n); }
  return ex;
}
const posOnly = lv => lv.pool.filter(id => lab(lv, id)).slice(0, lv.K);

const plan = [];
g.levels.forEach((lv, i) => {
  plan.push({ lv, teach: '对照教学', ex: contrastive(lv), hint: lv.tier >= 3 ? lv.rule.feats[0] : -1, model: 'qwen-plus' });
  plan.push({ lv, teach: '只给正例', ex: posOnly(lv), hint: -1, model: i % 2 ? 'qwen4-max' : 'qwen-plus' });
});
plan.push({ lv: g.levels[4], teach: '对照教学', ex: contrastive(g.levels[4]), hint: g.levels[4].rule.feats[0], model: 'qwen4-max' });

const calls = [];
for (const c of plan) {
  const msgs = L.buildCloudMessages(c.lv, c.ex, c.hint);
  const r = await cloudChat(msgs, { model: c.model, temperature: 0.7, max_tokens: 400, timeoutMs: 30000 });
  const parsed = r.ok ? L.parseCloudReply(r.text, 20) : null;
  const ev = parsed ? L.evaluate(c.lv, parsed.labels, c.ex.length, false) : null;
  const localExp = L.expectedAcc(c.lv, c.ex, c.hint);
  const rec = { level: c.lv.idx + 1, tier: c.lv.tierName, robot: c.lv.robot.kind, order: c.lv.orderText, teach: c.teach, hint: c.hint, model: c.model, usedModel: r.usedModel,
    ok: r.ok, ms: r.ms, error: r.error, valid: !!parsed, ruleText: parsed?.ruleText, cloudCorrect: ev?.correct, localExpAcc: +localExp.toFixed(3), raw: r.text?.slice(0, 400) };
  calls.push(rec);
  console.log(`L${rec.level} ${rec.tier}/${rec.robot} ${rec.teach} ${c.model}: ${r.ok ? r.ms + 'ms' : 'FAIL ' + r.error} valid=${rec.valid} cloud=${rec.cloudCorrect ?? '-'}/20 local≈${(localExp * 20).toFixed(1)}/20 | ${rec.ruleText ?? (r.text || '').slice(0, 80)}`);
}
const okMs = calls.filter(c => c.ok).map(c => c.ms);
const byModel = {};
for (const m of ['qwen-plus', 'qwen4-max']) {
  const cs = calls.filter(c => c.model === m), v = cs.filter(c => c.valid);
  byModel[m] = { n: cs.length, ok: cs.filter(c => c.ok).length, valid: v.length, meanMs: Math.round(mean(cs.filter(c => c.ok).map(c => c.ms))), maxMs: Math.max(0, ...cs.filter(c => c.ok).map(c => c.ms)),
    meanCloudCorrect: +mean(v.map(c => c.cloudCorrect)).toFixed(2), meanLocalExp: +mean(v.map(c => c.localExpAcc * 20)).toFixed(2) };
}
const summ = { calls: calls.length, ok: okMs.length, valid: calls.filter(c => c.valid).length, validRate: +(calls.filter(c => c.valid).length / calls.length).toFixed(3),
  meanMs: Math.round(mean(okMs)), maxMs: Math.max(...okMs), byModel };
console.log('\n' + table(Object.entries(byModel).map(([m, v]) => ({ 模型: m, 次数: v.n, 成功: v.ok, 合法: v.valid, '均值ms': v.meanMs, '最大ms': v.maxMs, '云端分对/20': v.meanCloudCorrect, '同示例本地期望/20': v.meanLocalExp }))));
console.log(JSON.stringify(summ));
saveData('04-teach-bot-cloud.json', { when: new Date().toISOString(), seed: 777, summary: summ, calls });
