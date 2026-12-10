// 第二轮 vs 第三轮 拟真试玩者（LLM）对比：同样的 5 个人设、同样的问卷（tools/playtest/run.mjs 未改题目）、同样的种子。
// 用法：node tools/compare-r2r3.mjs → research/data/compare-r2r3.json + 控制台表格
// ⚠ 不是真人数据；每格 10 局，0.3~0.4 分以内视为噪声。
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = path.join(ROOT, 'research/data/playtest');
const avg = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null;
const games = (d, f = () => true) => d.sessions.filter(f).flatMap(s => (s.games || []).map(g => ({ ...g, persona: s.persona, cond: s.cond })));
// 07"巧妙度困惑"：局后访谈的"最困惑"里提到巧妙度/判定/判分/评分标准
const CLEV = /巧妙|判定|判分|评分标准|凭什么判|打分/;
function metrics(gs) {
  const st = gs.flatMap(g => g.steps);
  const g1 = gs.filter(g => g.gameNo === 1);
  return {
    n: gs.length, fun: avg(gs.map(g => +g.interview.fun).filter(Boolean)), again: avg(gs.map(g => +g.interview.again).filter(Boolean)),
    wantNextG1: `${g1.filter(g => g.interview.wantNext === true).length}/${g1.length}`,
    win: avg(gs.map(g => g.result.win ? 1 : 0)), aha: avg(gs.map(g => g.steps.filter(x => x.aha).length)),
    surprised: avg(gs.map(g => g.steps.filter(x => x.surprised).length)),
    bored: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]), confused: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]),
    firstDecisionSec: avg(g1.map(g => g.firstDecisionSec).filter(x => x != null)),
    clevConfusion: avg(gs.map(g => CLEV.test(String(g.interview.confusing || '')) ? 1 : 0)),
    clevConfusionSteps: avg([st.filter(x => CLEV.test(x.confused || '')).length / Math.max(1, st.length)]),
  };
}
const out = {};
for (const [dir, f] of ['r3', 'r3b'].filter(d => fs.existsSync(path.join(D, d))).flatMap(d => fs.readdirSync(path.join(D, d)).filter(f => f.endsWith('.json')).map(f => [d, f]))) {
  const r3 = JSON.parse(fs.readFileSync(path.join(D, dir, f), 'utf8'));
  const r2p = path.join(D, r3.proto + '.json'), r2 = f === r3.proto + '.json' && fs.existsSync(r2p) ? JSON.parse(fs.readFileSync(r2p, 'utf8')) : null;
  const rows = [];
  const add = (label, d, flt) => { if (d) rows.push({ row: label, ...metrics(games(d, flt)) }); };
  for (const c of new Set([...(r2?.conds || []), ...r3.conds])) {
    if (r2?.conds.includes(c)) add(`r2 ${c}`, r2, s => s.cond === c);
    if (r3.conds.includes(c)) add(`${dir} ${c}`, r3, s => s.cond === c);
  }
  add('r2 全部', r2); add(dir + ' 全部', r3);
  add('r2 新手', r2, s => s.persona === 'newbie'); add(dir + ' 新手', r3, s => s.persona === 'newbie');
  const k = dir + '/' + f.replace('.json', '');
  out[k] = rows;
  console.log('\n## ' + k); console.table(rows);
}
fs.writeFileSync(path.join(ROOT, 'research/data/compare-r2r3.json'), JSON.stringify(out, null, 1));
