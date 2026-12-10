// 04-teach-bot 第二轮云端实测（第一轮数据已存 research/data/04-teach-bot-cloud-r1.json）
//  A. 受约束云端学生：抽象代号（不给颜色形状名）+ 只看记得住的示例 + 规则语法 + 代码执行性格和分拣。3 局 × 5 关 × 3 种老师。
//  B. 不受约束对照（第一轮 prompt：真名 + LLM 自己打标签），同示例 1 局 × 5 关 × 3 种老师 —— 看约束是否去掉了"常识优势"。
//  C. LLM 只当"嘴"：本地揣摩型学生给结论，LLM 配台词，代码校验台词不改规则。
// 并发 ≤2，失败重试 2 次，不合法回退本地。用法：node sim/04-teach-bot-cloud.mjs [--model qwen-plus]
import { RNG, mean, saveData, table } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
import { L, PROFILES } from './04-teach-bot-profiles.mjs';

const args = process.argv.slice(2);
const MODEL = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'qwen-plus';
const SEEDS = [777, 778, 779];
const ONLY_A = args.includes('--onlyA'); // 只重跑 A，B/C 沿用上次文件
import fs from 'node:fs';
const PREV = ONLY_A ? JSON.parse(fs.readFileSync(new URL('../research/data/04-teach-bot-cloud.json', import.meta.url), 'utf8')) : null;
const TEACH = ['对照教学', '随机', '只给正例'];
let calls = 0;
async function chat(msgs, o) {
  let r;
  for (let k = 0; k < 3; k++) { calls++; r = await cloudChat(msgs, { model: MODEL, timeoutMs: 30000, ...o }); if (r.ok) return r; await new Promise(s => setTimeout(s, 1500 * (k + 1))); }
  return r;
}
async function pool2(jobs) { const res = []; let i = 0; await Promise.all([0, 1].map(async () => { while (i < jobs.length) { const k = i++; res[k] = await jobs[k](); } })); return res; }

// ---------- 计划：示例与本地对照（确定性，先离线算好） ----------
const plan = [];
for (const seed of SEEDS) for (const teach of TEACH) {
  const g = L.newGame(seed), rng = RNG.make(seed * 3 + TEACH.indexOf(teach));
  for (const lv of g.levels) {
    let { ex, hint } = PROFILES[teach](lv, rng, g, 'model');
    if (hint >= 0) { if (g.hints > 0) g.hints--; else hint = -1; }
    plan.push({ seed, teach, lv, ex, hint });
  }
}

// ---------- A. 受约束云端学生 ----------
const A = await pool2(plan.map(c => async () => {
  const msgs = L.buildCloudStudentMessages(c.lv, c.ex, c.hint);
  const r = await chat(msgs, { temperature: 0.7, max_tokens: 320 });
  let v = r.ok ? L.parseCloudStudent(c.lv, c.ex, r.text) : null;
  const source = v ? 'cloud' : 'fallback';
  const learned = v || L.studentLearn('model', c.lv, c.ex, c.hint, RNG.make(c.seed));
  const ev = L.evaluate(c.lv, learned.labels, c.ex.length, false);
  const att = L.explainErrors(c.lv, c.ex, learned);
  const picks = v?.cloudMeta.picks;
  const rec = {
    seed: c.seed, level: c.lv.idx + 1, tier: c.lv.tierName, robot: c.lv.robot.kind, order: c.lv.orderText, teach: c.teach, hint: c.hint, nEx: c.ex.length,
    ok: r.ok, ms: r.ms, error: r.error, valid: !!v, source, rule: learned.hyp?.text, speech: learned.speech, correct: ev.correct, stars: ev.stars,
    meta: v?.cloudMeta, personalityDiffers: picks ? picks.rigid !== picks.dreamer : null,
    q: +L.teachQuality(c.lv, c.ex).toFixed(3),
    local: Object.fromEntries(['rule', 'literal', 'model'].map(b => [b, +(L.expectedAccFor(b, c.lv, c.ex, c.hint) * 20).toFixed(2)])),
    att: { errors: att.errors, attributable: att.attributable, defied: att.defied, unfixable: att.unfixable, kind: att.kind },
    raw: (r.text || '').slice(0, 300),
  };
  console.log(`A s${c.seed} L${rec.level} ${c.teach} ${r.ok ? r.ms + 'ms' : 'FAIL'} valid=${rec.valid} ${rec.correct}/20 (model≈${rec.local.model}) | ${rec.rule} | ${(v?.cloudMeta.raw || []).join(' ; ')}`);
  return rec;
}));

// ---------- B. 不受约束对照（第一轮 prompt） ----------
const Bplan = plan.filter(c => c.seed === SEEDS[0]);
const B = ONLY_A ? PREV.B.map(b => ({ ...b, constrainedCorrect: A.find(x => x.seed === SEEDS[0] && x.teach === b.teach && x.level === b.level)?.correct, constrainedValid: A.find(x => x.seed === SEEDS[0] && x.teach === b.teach && x.level === b.level)?.valid })) : await pool2(Bplan.map(c => async () => {
  const r = await chat(L.buildCloudMessages(c.lv, c.ex, c.hint), { temperature: 0.7, max_tokens: 400 });
  const v = r.ok ? L.parseCloudReply(r.text, 20) : null;
  const ev = v ? L.evaluate(c.lv, v.labels, c.ex.length, false) : null;
  const a = A.find(x => x.seed === c.seed && x.teach === c.teach && x.level === c.lv.idx + 1);
  const rec = { level: c.lv.idx + 1, teach: c.teach, ok: r.ok, ms: r.ms, valid: !!v, ruleText: v?.ruleText, correct: ev?.correct ?? null, constrainedCorrect: a?.correct, constrainedValid: a?.valid };
  console.log(`B L${rec.level} ${c.teach} valid=${rec.valid} 无约束 ${rec.correct}/20 vs 受约束 ${rec.constrainedCorrect}/20 | ${rec.ruleText}`);
  return rec;
}));

// ---------- C. LLM 只当嘴 ----------
const Cplan = plan.filter(c => c.teach === '对照教学' && c.seed !== SEEDS[0]).slice(0, 8);
const C = ONLY_A ? PREV.C : await pool2(Cplan.map(c => async () => {
  const learned = L.studentLearn('model', c.lv, c.ex, c.hint, RNG.make(c.seed + c.lv.idx));
  const r = await chat(L.buildMouthMessages(c.lv, learned), { temperature: 0.9, max_tokens: 120 });
  const say = r.ok ? L.parseMouth(c.lv, learned, r.text) : null;
  const rec = { level: c.lv.idx + 1, robot: c.lv.robot.kind, rule: learned.hyp.text, note: learned.note, ok: r.ok, ms: r.ms, valid: !!say, say, raw: (r.text || '').slice(0, 200) };
  console.log(`C L${rec.level} ${rec.robot} valid=${rec.valid} | ${rec.rule} → ${say || rec.raw}`);
  return rec;
}));

// ---------- 汇总（与 A/B 表同口径） ----------
const pct = x => +(x).toFixed(3);
const okMs = A.concat(B, C).filter(x => x.ok).map(x => x.ms);
const profiles = {};
for (const t of TEACH) {
  const xs = A.filter(a => a.teach === t);
  const perGame = SEEDS.map(s => xs.filter(a => a.seed === s).reduce((z, a) => z + a.stars, 0));
  const errs = xs.reduce((z, a) => z + a.att.errors, 0), attr = xs.reduce((z, a) => z + a.att.attributable, 0);
  profiles[t] = { n: SEEDS.length, stars: +mean(perGame).toFixed(2), win10: pct(perGame.filter(s => s >= 10).length / perGame.length),
    lvAcc: [1, 2, 3, 4, 5].map(l => pct(mean(xs.filter(a => a.level === l).map(a => a.correct / 20)))),
    quality: pct(mean(xs.map(a => a.q))), validRate: pct(xs.filter(a => a.valid).length / xs.length),
    meanCorrect: +mean(xs.map(a => a.correct)).toFixed(2), localModelSameEx: +mean(xs.map(a => a.local.model)).toFixed(2), localRuleSameEx: +mean(xs.map(a => a.local.rule)).toFixed(2), localLiteralSameEx: +mean(xs.map(a => a.local.literal)).toFixed(2),
    attribution: { errors: errs, attributable: attr, defied: xs.reduce((z, a) => z + a.att.defied, 0), unfixable: xs.reduce((z, a) => z + a.att.unfixable, 0), rate: errs ? pct(attr / errs) : null } };
}
const allErr = A.reduce((z, a) => z + a.att.errors, 0);
const cloudOnly = A.filter(a => a.valid);
function pearson(x, y) { const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return b && c ? +(a / Math.sqrt(b * c)).toFixed(3) : null; }
const abSummary = {
  n: `${SEEDS.length} 局 × 5 关 × ${TEACH.length} 种老师 = ${A.length} 次学习（${MODEL}）`, model: MODEL, profiles,
  gap: [0, 1, 2, 3, 4].map(t => ({ level: 'L' + (t + 1), random: profiles['随机'].lvAcc[t], contrast: profiles['对照教学'].lvAcc[t], info: null, opt: null,
    gapContrast: pct(profiles['对照教学'].lvAcc[t] - profiles['随机'].lvAcc[t]), gapInfo: null, gapOpt: null })),
  attribution: { errors: allErr, attributable: A.reduce((z, a) => z + a.att.attributable, 0), defied: A.reduce((z, a) => z + a.att.defied, 0), unfixable: A.reduce((z, a) => z + a.att.unfixable, 0),
    rate: pct(A.reduce((z, a) => z + a.att.attributable, 0) / allErr), defiedRate: pct(A.reduce((z, a) => z + a.att.defied, 0) / allErr), unfixableRate: pct(A.reduce((z, a) => z + a.att.unfixable, 0) / allErr) },
  qualityCorr: { all: pearson(A.map(a => a.q), A.map(a => a.correct / 20)) },
  validRate: pct(cloudOnly.length / A.length),
  syntaxBadRate: pct(mean(cloudOnly.map(a => a.meta.badSyntax / a.meta.raw.length))),
  contradictRate: pct(mean(cloudOnly.map(a => a.meta.contradicts / a.meta.raw.length))),
  personalityDiffersRate: pct(cloudOnly.filter(a => a.personalityDiffers).length / Math.max(1, cloudOnly.length)),
  cloudVsLocalSameEx: { cloudValidOnly: +mean(cloudOnly.map(a => a.correct)).toFixed(2), model: +mean(cloudOnly.map(a => a.local.model)).toFixed(2), literal: +mean(cloudOnly.map(a => a.local.literal)).toFixed(2), rule: +mean(cloudOnly.map(a => a.local.rule)).toFixed(2) },
  unconstrained: { n: B.length, valid: B.filter(b => b.valid).length, meanCorrect: +mean(B.filter(b => b.valid).map(b => b.correct)).toFixed(2),
    constrainedSameEx: +mean(B.filter(b => b.valid).map(b => b.constrainedCorrect)).toFixed(2),
    byTeach: Object.fromEntries(TEACH.map(t => [t, { unconstrained: +mean(B.filter(b => b.valid && b.teach === t).map(b => b.correct)).toFixed(2), constrained: +mean(B.filter(b => b.valid && b.teach === t).map(b => b.constrainedCorrect)).toFixed(2) }])) },
  mouth: { n: C.length, valid: C.filter(c => c.valid).length, samples: C.filter(c => c.valid).slice(0, 5).map(c => c.say) },
  latency: { meanMs: Math.round(mean(okMs)), maxMs: Math.max(...okMs) }, cloudCalls: calls,
};
console.log('\n' + table(TEACH.map(t => ({ 老师: t, 平均星: profiles[t].stars, 合法率: profiles[t].validRate, '云端分对/20': profiles[t].meanCorrect, '同示例 model/20': profiles[t].localModelSameEx, '同示例 literal/20': profiles[t].localLiteralSameEx, '同示例 rule/20': profiles[t].localRuleSameEx, 可归因: profiles[t].attribution.rate }))));
console.log(JSON.stringify({ ...abSummary, profiles: undefined, gap: undefined }, null, 1));
saveData('04-teach-bot-cloud.json', { when: new Date().toISOString(), model: MODEL, promptVersion: 'v2b（最多5条候选+逐条核对）；v2a（最多3条）见 04-teach-bot-cloud-v2a.json', abSummary, A, B, C });
