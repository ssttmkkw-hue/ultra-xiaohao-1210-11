// 汇总真人试玩包回收的 JSON（research/human-playtest-kit.md）。
// 用法：node tools/aggregate-human.mjs <文件或目录>... [--out research/human-playtest-results.md]
//   每个文件可以是一段 JSON，也可以是把好几位朋友发回的文字直接粘在一起的 .txt（脚本会把每个 {"kit":"ux11-playtest-v1",...} 抠出来）。
//   同一个匿名 id 出现多次时只保留局数最多的那份（朋友可能发了两次）。
// 输出：按原型的人数/局数/好玩/想再来/第 1 局指标/时长/步数/胜率 + 三类原话（最无聊/最困惑/一句话）。证据等级：[真人试玩 n=人数]
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const oi = args.indexOf('--out'); const OUT = oi >= 0 ? args[oi + 1] : null;
const inputs = args.filter((a, i) => !a.startsWith('--') && !(oi >= 0 && i === oi + 1));
if (!inputs.length) { console.error('用法：node tools/aggregate-human.mjs <文件或目录>... [--out 输出.md]'); process.exit(1); }

function files(p) { const st = fs.statSync(p); return st.isDirectory() ? fs.readdirSync(p).flatMap(f => files(path.join(p, f))) : [p]; }
/** 从任意文本里抠出完整的 JSON 对象（括号配对，忽略字符串里的括号） */
function extract(text) {
  const out = []; let i = text.indexOf('{"kit"');
  while (i >= 0) {
    let depth = 0, inStr = false, esc = false, j = i;
    for (; j < text.length; j++) {
      const c = text[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) break; }
    }
    try { const o = JSON.parse(text.slice(i, j + 1)); if (o.kit === 'ux11-playtest-v1' && Array.isArray(o.games)) out.push(o); } catch (e) { /* 截断的粘贴，跳过 */ }
    i = text.indexOf('{"kit"', j + 1);
  }
  return out;
}
const byId = new Map(); let bad = 0;
for (const f of inputs.flatMap(files)) {
  const got = extract(fs.readFileSync(f, 'utf8'));
  if (!got.length) bad++;
  for (const o of got) { const prev = byId.get(o.id); if (!prev || o.games.length > prev.games.length) byId.set(o.id, o); }
}
const testers = [...byId.values()];
const mean = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null;
const sd = a => { if (a.length < 2) return null; const m = mean(a); return +Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)).toFixed(2); };
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const NAMES = { '06': '06 默契频道', '04': '04 教它分拣', '07': '07 一盏灯下', '08': '08 隔墙有耳' };
const protos = [...new Set(testers.flatMap(t => t.games.map(g => g.proto)))].sort();
const rows = [], quotes = {};
for (const p of protos) {
  const gs = testers.flatMap(t => t.games.filter(g => g.proto === p && !g.tutorial).map(g => ({ ...g, tid: t.id, device: t.device })));
  const ans = gs.filter(g => g.q && g.q.fun);
  const g1 = ans.filter(g => g.game === 1 || (g.game === 2 && p === '08'));
  const people = new Set(gs.map(g => g.tid)).size;
  // "想继续"：同一个人在这个原型上玩了不止 1 局（行为指标，不靠自报）
  const playedMore = [...new Set(gs.map(g => g.tid))].filter(id => gs.filter(g => g.tid === id).length >= 2).length;
  rows.push({ 原型: NAMES[p] || p, 人数: people, 局数: gs.length, 答卷: ans.length, 好玩: mean(ans.map(g => g.q.fun)), '好玩SD': sd(ans.map(g => g.q.fun)), 想再来: mean(ans.map(g => g.q.again)),
    '想再来≥4': ans.length ? Math.round(100 * ans.filter(g => g.q.again >= 4).length / ans.length) + '%' : null,
    第1局好玩: mean(g1.map(g => g.q.fun)), 第1局想再来: mean(g1.map(g => g.q.again)), '自发玩≥2局': `${playedMore}/${people}`,
    '时长中位(秒)': median(gs.map(g => g.sec)), '步数中位': median(gs.map(g => g.steps)), '首次点击中位(秒)': median(gs.filter(g => g.game === 1).map(g => g.firstClickSec).filter(x => x != null)),
    胜率: gs.some(g => g.win != null) ? Math.round(100 * gs.filter(g => g.win).length / gs.filter(g => g.win != null).length) + '%' : null });
  quotes[p] = { 最无聊: ans.map(g => g.q.boring).filter(Boolean), 最困惑: ans.map(g => g.q.confusing).filter(Boolean), 一句话: ans.map(g => g.q.oneLine).filter(Boolean) };
}
let md = `# 真人试玩汇总\n\n> 生成：\`node tools/aggregate-human.mjs ${inputs.join(' ')}\` · ${new Date().toISOString().slice(0, 10)}\n> 证据等级：\`[真人试玩 n=${testers.length} 人]\`。试玩者自报，样本小；"自发玩≥2局"是行为指标，比自报的"想再来"更可信。${bad ? `\n> ⚠ ${bad} 个文件里没找到完整的 JSON（可能粘贴被截断）。` : ''}\n\n`;
md += `设备：${['mobile', 'desktop'].map(d => `${d} ${testers.filter(t => t.device === d).length}`).join(' · ')}\n\n`;
const cols = rows.length ? Object.keys(rows[0]) : [];
md += `| ${cols.join(' | ')} |\n|${cols.map(() => '---').join('|')}|\n` + rows.map(r => `| ${cols.map(c => r[c] ?? '–').join(' | ')} |`).join('\n') + '\n\n';
// 第四轮：06 搭档季的"连玩"指标——每人自发玩了几局（试玩说明是"想玩几局就玩几局，最多 6 局"），以及按第几局的好玩/想再来曲线
if (protos.includes('06')) {
  const per = testers.map(t => t.games.filter(g => g.proto === '06' && !g.tutorial));
  const dist = {}; per.forEach(gs => { dist[gs.length] = (dist[gs.length] || 0) + 1; });
  md += `## 06 连玩\n- 每人自发玩的局数：${Object.keys(dist).sort((a, b) => a - b).map(k => `${k} 局 × ${dist[k]} 人`).join('，')}（中位 ${median(per.map(g => g.length))}）\n`;
  const G = Math.max(0, ...per.map(g => g.length));
  if (G) {
    md += `\n| 第几局 | 人数 | 好玩 | 想再来 | 赢的比例 |\n|---|---|---|---|---|\n`;
    for (let k = 1; k <= G; k++) { const gs = per.map(g => g[k - 1]).filter(Boolean), a = gs.filter(g => g.q && g.q.fun); md += `| ${k} | ${gs.length} | ${mean(a.map(g => g.q.fun)) ?? '–'} | ${mean(a.map(g => g.q.again)) ?? '–'} | ${gs.some(g => g.win != null) ? Math.round(100 * gs.filter(g => g.win).length / gs.length) + '%' : '–'} |\n`; }
  }
  md += '\n';
}
for (const p of protos) {
  md += `## ${NAMES[p] || p} 原话\n`;
  for (const [k, list] of Object.entries(quotes[p])) md += `- **${k}**（${list.length}）：${list.map(x => '「' + x.replace(/\|/g, '/') + '」').join(' ') || '–'}\n`;
  md += '\n';
}
if (OUT) { fs.writeFileSync(OUT, md); console.log('saved', OUT); } else console.log(md);
console.table(rows);
