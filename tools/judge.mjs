// LLM 评审者打分（评分锚点见 research/rubric.md）：3 种提示框架 × N 次重复，报告均值/标准差/极差。
// 用法：node tools/judge.mjs 06-wavelength-duo,04-teach-bot,... [--reps 2] [--model qwen4-max]
// 输入：research/NN.md 的第二轮一节（无则全文）+ research/data/playtest/NN.json 的汇总与访谈摘录。输出 research/data/judge.json（合并写入）。
import fs from 'node:fs';
import path from 'node:path';
import { cloudChat as qwenChat } from './cloud.mjs';
import { claudezChat } from './claudez.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const protos = args[0].split(',');
// 第六轮：--backend claudez --model opus = 评审者由 Claude 扮演（云端函数因欠费 403）。结果标 [评审者(Claude)]，tag 自动加 -claude，不与 qwen 评审分合并。
const BACKEND = opt('backend', 'cloud');
const REPS = +opt('reps', 2), MODEL = BACKEND === 'claudez' ? 'claudez:' + opt('model', 'opus') : opt('model', 'qwen-plus');
const cloudChat = (m, o) => BACKEND === 'claudez' ? claudezChat(m, { model: MODEL.slice(8), timeoutMs: 180000 }) : qwenChat(m, o); // 评审要求 qwen4-max，但跑测当天它持续 503（第三轮 2026-12-11 复查仍 503）
// 第三轮：--round 3 读报告的「## 第三轮」一节 + research/data/playtest/<--pt 目录>/NN.json；--frames skeptic 只跑怀疑者框架（评审指定的基线）。
// 三个框架的提示词与第二轮逐字相同；结果写入 judge.json 的 "<id>@<tag>"（--tag，默认 r<round>-<frames>），不覆盖第二轮的记录。
const ROUND = +opt('round', 2), FRAMES_SEL = opt('frames', 'designer,skeptic,player').split(','), PT = opt('pt', ROUND === 2 ? '' : 'r3');
const TAG = opt('tag', ROUND === 2 && FRAMES_SEL.length === 3 ? '' : `r${ROUND}${args.includes('--cum') ? 'cum' : ''}-${FRAMES_SEL.join('+')}`) + (args.includes('--backend') && opt('backend') === 'claudez' ? '-claude' : '');
const DIMS = ['上手时间', '决策深度', '重玩欲望', 'AI惊喜感', '玩家能动性', '共同参与感', '节奏'];
const rubric = fs.readFileSync(path.join(ROOT, 'research/rubric.md'), 'utf8').split('## 新增')[0];

function v2Section(id) {
  const s = fs.readFileSync(path.join(ROOT, 'research', id + '.md'), 'utf8');
  // --cum：第三轮输入 = 第三轮一节 + 第二轮一节（累积报告；只给第三轮一节时，核心玩法的描述不在输入里，怀疑者会按"无证据"压低）
  // 第五轮：推广到任意轮次。固定口径（r3 定的主数）= --cum：第 N 轮一节 + 第 N-1 轮一节（到第 N-2 轮标题为止）
  const CN = ['', '一', '二', '三', '四', '五', '六'];
  const head = '## 第' + CN[ROUND] + '轮', next = args.includes('--cum') ? '## 第' + CN[Math.max(1, ROUND - 2)] + '轮' : '## 第' + CN[ROUND - 1] + '轮';
  const a = s.indexOf(head), b = s.indexOf(next, a + 1);
  let t = a >= 0 ? s.slice(a, b > a ? b : undefined) : s;
  // 去掉自评分数表，避免评审者锚定在设计者分数上
  t = t.replace(/###[^\n]*评分[\s\S]*?(?=\n###|\n## |$)/g, '');
  return t.slice(0, 9000);
}
function playtest(id) {
  const ptf = typeof PT_OVERRIDE === 'object' && PT_OVERRIDE[id] ? PT_OVERRIDE[id] : path.join(PT, id + '.json');
  const f = path.join(ROOT, 'research/data/playtest', ptf);
  if (!fs.existsSync(f)) return '（无试玩者数据）';
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const pick = ['fun', 'again', 'wantNextAfterG1', 'wantNextAfterG2', 'ahaPerGame', 'surprisedPerGame', 'boredRate', 'confusedRate', 'firstDecisionSec', 'winRate', 'stepsPerGame', 'freeUse'];
  const rows = Object.entries(d.byCond).map(([c, m]) => `${c}: ` + pick.map(k => `${k}=${m[k]}`).join(' '));
  const quotes = [];
  for (const s of d.sessions) for (const g of s.games || []) { const iv = g.interview || {}; quotes.push(`[${s.cond}/${s.personaName}/第${g.gameNo}局 fun${iv.fun} again${iv.again}] ${iv.oneLine || ''} | 无聊:${iv.boring || ''} | 困惑:${iv.confusing || ''}`); }
  return `试玩者（${d.backend === 'claudez' ? 'Claude' : 'LLM'} 扮演 ${d.personas?.length || 5} 种人设，每人 ${d.games || 2} 局；不是真人）汇总：\n${rows.join('\n')}\n访谈摘录：\n${quotes.slice(0, 14).map(q => q.slice(0, 160)).join('\n')}`;
}
const FRAMES = {
  designer: d => [{ role: 'system', content: '你是资深游戏设计师，评审 AI 与玩家共玩的小游戏原型。严格按给定的行为锚点打分，可以打 1~5 的整数。只输出 JSON。' },
    { role: 'user', content: `评分锚点：\n${rubric}\n\n原型资料（设计者报告）：\n${d.report}\n\n${d.play}\n\n按锚点给 7 个维度打分。输出 {"scores":{${DIMS.map(x => `"${x}":整数`).join(',')}},"why":"≤80字总体理由"}` }],
  skeptic: d => [{ role: 'system', content: '你是一个持怀疑态度的外部评审。设计者的报告往往自我感觉良好；模拟数据不是真人；LLM 试玩者也不是真人。凡是没有证据支撑的维度，往低打。只输出 JSON。' },
    { role: 'user', content: `${d.play}\n\n设计者报告：\n${d.report}\n\n评分锚点：\n${rubric}\n\n输出 {"scores":{${DIMS.map(x => `"${x}":整数1-5`).join(',')}},"why":"≤80字：最大的疑点"}` }],
  player: d => [{ role: 'system', content: '你代表普通玩家的视角，只关心"好不好玩、想不想再玩"。主要依据试玩者数据和访谈，其次才看设计报告。按锚点打分。只输出 JSON。' },
    { role: 'user', content: `试玩数据：\n${d.play}\n\n（参考）设计报告节选：\n${d.report.slice(0, 4000)}\n\n评分锚点：\n${rubric}\n\n输出 {"scores":{${DIMS.map(x => `"${x}":整数1-5`).join(',')}},"why":"≤80字"}` }],
};
function parse(t) { try { t = t.replace(/```(?:json)?/g, ''); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { return null; } }
const PT_OVERRIDE = Object.fromEntries((opt('ptmap', '') || '').split(',').filter(Boolean).map(x => x.split('=')));
const outF = path.join(ROOT, 'research/data/judge.json');
const all = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF, 'utf8')) : {};
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
await Promise.all(protos.map(async id => {
  const d = { report: v2Section(id), play: playtest(id) };
  const runs = [];
  for (const [fname, f] of Object.entries(FRAMES).filter(([k]) => FRAMES_SEL.includes(k))) for (let r = 0; r < REPS; r++) {
    let j = null;
    for (let k = 0; k < 3 && !j?.scores; k++) { const res = await cloudChat(f(d), { model: MODEL, temperature: 0.7, max_tokens: 400, timeoutMs: 60000 }); j = parse(res.text); }
    if (j?.scores) runs.push({ frame: fname, rep: r, scores: Object.fromEntries(DIMS.map(x => [x, +j.scores[x]])), why: j.why });
  }
  const stats = {};
  for (const x of DIMS) { const v = runs.map(r => r.scores[x]).filter(n => n >= 1 && n <= 5); stats[x] = { mean: +mean(v).toFixed(2), sd: +sd(v).toFixed(2), min: Math.min(...v), max: Math.max(...v) }; }
  const avgs = runs.map(r => mean(DIMS.map(x => r.scores[x])));
  const byFrame = Object.fromEntries(FRAMES_SEL.map(f => [f, +mean(runs.filter(r => r.frame === f).map(r => mean(DIMS.map(x => r.scores[x])))).toFixed(2)]));
  // 第五轮（评审 E）：报区间——重复之间的最小~最大，以及对重复的 bootstrap 95% 区间（2000 次重抽）
  const bs = []; let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let b = 0; b < 2000; b++) { const smp = avgs.map(() => avgs[Math.floor(rnd() * avgs.length)]); bs.push(mean(smp)); }
  bs.sort((a, b) => a - b);
  const interval = { min: +Math.min(...avgs).toFixed(2), max: +Math.max(...avgs).toFixed(2), ci95: [+bs[50].toFixed(2), +bs[1949].toFixed(2)] };
  all[TAG ? id + '@' + TAG : id] = { interval, round: ROUND, frames: FRAMES_SEL, playtestFile: PT_OVERRIDE[id] || path.join(PT, id + '.json'), when: new Date().toISOString(), model: MODEL, n: runs.length, overall: { mean: +mean(avgs).toFixed(2), sd: +sd(avgs).toFixed(2) }, byFrame, stats, runs };
  console.log(id, TAG, all[TAG ? id + '@' + TAG : id].overall, interval, byFrame, Object.entries(stats).map(([k, v]) => `${k}${v.mean}±${v.sd}`).join(' '));
}));
fs.writeFileSync(outF, JSON.stringify(all, null, 1));
console.log('saved research/data/judge.json');
