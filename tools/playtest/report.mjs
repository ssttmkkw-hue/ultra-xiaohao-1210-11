// 把 research/data/playtest/*.json 汇总成 research/playtest-interviews.md（试玩者访谈记录）
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// 用法：node tools/playtest/report.mjs            → research/playtest-interviews.md（第二轮）
//       node tools/playtest/report.mjs r3 r3b    → research/playtest-interviews-r3.md（第三轮各子目录）
const SUB = process.argv.slice(2);
const dirs = SUB.length ? SUB.map(d => path.join(ROOT, 'research/data/playtest', d)) : [path.join(ROOT, 'research/data/playtest')];
const files = dirs.flatMap(dir => fs.readdirSync(dir).filter(f => /^\d\d-.*\.json$/.test(f)).sort().map(f => path.join(dir, f)));
const COLS = [['games', '局数'], ['fun', '好玩(1-5)'], ['again', '想再来(1-5)'], ['wantNextAfterG1', '第1局后想继续'], ['wantNextAfterG2', '第2局后想继续'], ['funG1', '第1局好玩'], ['funG2', '第2局好玩'],
  ['ahaPerGame', 'aha/局'], ['surprisedPerGame', '意外/局'], ['boredRate', '无聊率'], ['confusedRate', '困惑率'], ['firstDecisionSec', '首个决策(秒)'], ['winRate', '胜率'], ['stepsPerGame', '步/局'], ['freeUse', '自由输入/局']];
const fmt = v => v == null ? '–' : typeof v === 'number' ? (Math.abs(v) < 1 && v !== 0 ? (v * 100).toFixed(0) + '%' : String(v)) : v;
let md = SUB.length ? `# 拟真试玩者访谈记录（第三轮：${SUB.join(' + ')}）\n\n> 与第二轮相同的 5 个人设、同一份访谈问卷（tools/playtest/run.mjs 未改题目）、同样的种子。条件名带 @ 的是实验组（见 research/02-why-no-replay.md）。r3b 是 07 的第二版。\n> ⚠ 不是真人数据。已知偏差与第二轮相同（见 research/playtest-interviews.md 开头）；另外第三轮缩短了说明文字，"首个决策(秒)"按阅读字数估算，会随之机械下降。\n\n` : `# 拟真试玩者访谈记录（第二轮）

> ⚠ **这不是真人数据。** 试玩者由云端 LLM（qwen-plus）扮演 5 种人设（新手 / 急躁 / 杠精 / 完美主义者 / 剧情党），通过各原型的文字化 UI 接口（\`sim/adapters/\`）逐步游玩，每步自报内心独白、情绪、aha、意外、无聊、困惑，每局后接受访谈。每个人设连续玩 2 局（第 2 局能看到自己第 1 局后的想法）。
> 生成：\`node tools/playtest/run.mjs <原型> ...\` → \`research/data/playtest/<原型>.json\`（含全部逐步转录）；本文件由 \`node tools/playtest/report.mjs\` 生成。
> 已知偏差：① 试玩者和部分原型的云端 AI 是同一家族模型；② LLM 难以真正"乱玩"，新手也会做出合理选择（04 的新手自称"瞎选"却挑了对照示例）；③ 自报的 aha/意外有夸大倾向，只宜做原型间/条件间的相对比较；④ 每格只有 10 局，差 0.3 分以内视为噪声；⑤ 试玩者模型是 qwen-plus（评审要求的 qwen4-max 在跑测当天持续 503）；⑥ LLM 会编造文字接口里不存在的界面细节（如\"揭晓前 2 秒的加载动画\"），关于等待/动画的抱怨要打折；⑦ LLM 会陷入重复操作：04 的接口因此改为\"选定一组示例即提交\"（改了两次，前两次跑测作废），02 仍有 8/10 局、03 有 3/10 局触到 120 步上限。证据等级标为 \`[试玩者访谈(LLM) n=局数]\`。

`;
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  md += `## ${path.relative(path.join(ROOT, 'research/data/playtest'), f)}（${d.proto}）\n\n条件：${d.conds.join(' / ')} · 每条件 ${d.personas.length} 人设 × ${d.games} 局 · 用时 ${d.wallMin} 分钟 · AI 侧云端调用 ${d.aiCloud.calls} 次（成功 ${d.aiCloud.ok}，均值 ${d.aiCloud.meanMs} ms）\n\n`;
  md += `| 条件 | ${COLS.map(c => c[1]).join(' | ')} |\n|---|${COLS.map(() => '---').join('|')}|\n`;
  for (const [c, m] of Object.entries(d.byCond)) md += `| ${c} | ${COLS.map(([k]) => fmt(m[k])).join(' | ')} |\n`;
  md += `\n按人设（合并所有条件）：\n\n| 人设 | 好玩 | 想再来 | 第2局后想继续 | 无聊率 | 困惑率 |\n|---|---|---|---|---|---|\n`;
  for (const [p, m] of Object.entries(d.byPersona)) md += `| ${p} | ${fmt(m.fun)} | ${fmt(m.again)} | ${fmt(m.wantNextAfterG2)} | ${fmt(m.boredRate)} | ${fmt(m.confusedRate)} |\n`;
  md += `\n访谈摘录（每局一行：条件/人设/局 · 好玩/想再来 · 一句话 · 最无聊 · 最困惑 · 第 2 局是否改了玩法）：\n\n`;
  for (const s of d.sessions) for (const g of s.games || []) {
    const iv = g.interview || {};
    md += `- **${s.cond}/${s.personaName}/第${g.gameNo}局**（${g.result.text}）fun ${iv.fun ?? '?'} again ${iv.again ?? '?'} — ${iv.oneLine || iv.raw || ''}` +
      (iv.boring ? ` ｜无聊：${iv.boring}` : '') + (iv.confusing ? ` ｜困惑：${iv.confusing}` : '') + (g.gameNo > 1 && iv.changedStrategy ? ` ｜改玩法：${iv.changedStrategy}` : '') + '\n';
  }
  md += '\n';
}
const outName = SUB.length ? 'research/playtest-interviews-r3.md' : 'research/playtest-interviews.md';
fs.writeFileSync(path.join(ROOT, outName), md);
console.log('saved', outName, files.length, 'files');
