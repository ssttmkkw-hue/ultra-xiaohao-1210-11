// 第五轮分析：读 research/data/playtest/r5/*.json，输出 research/data/r5-analysis.json，并在控制台打印 markdown 表。
//  A. 04：b2（无"教完"信号）/ cue（第四轮看数据后加的提示）/ pv（实时预览 + 可以交了）——教学步困惑率、每单教学步数、星、好玩/想再来
//  B. 06：v4（每局调目标）vs v5（两局同向才调）——连玩 6 局曲线、P(赢|上局赢) vs P(赢|上局输)、胜负交替率、人设内 r(想再来,赢)、第 1 局
//  C. 07：noclue / r4clue / v5（同词线索）/ placebo（安慰剂氛围句）——想再来、命中弱点、补充提问（把握、归因、读到线索）、出招多样性
//  D. 新人设（7 个）× 前三名最终版（+04/07 上一版对照）——单独成表
// 所有组间差都是同种子配对：按（人设, 种子批, 局序）配对，报配对差的均值与 bootstrap 95% 区间（2000 次，按会话重抽）。
// 证据等级：[试玩者访谈(LLM)]。07 的困惑类别另有人工编码（research/data/coding/），本脚本只做计数。
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = f => { const p = path.join(ROOT, 'research/data/playtest/r5', f + '.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const S_ = (...fs_) => fs_.flatMap(f => { const d = D(f); return d ? d.sessions.map(s => ({ ...s, batch: f })) : []; });
const avg = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null;
const pct = (k, n) => n ? `${k}/${n} (${Math.round(100 * k / n)}%)` : '–';
const num = x => (x == null || isNaN(+x)) ? null : +x;
const table = rows => { if (!rows.length) return ''; const c = Object.keys(rows[0]); return `| ${c.join(' | ')} |\n|${c.map(() => '---').join('|')}|\n` + rows.map(r => `| ${c.map(k => r[k] ?? '–').join(' | ')} |`).join('\n'); };
let seed = 20261211; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
/** 配对差：units = [{key, a:[...], b:[...]}]（同一配对单元里两组各自的观测），返回 mean(b)-mean(a) 与 bootstrap 区间（按单元重抽） */
function paired(units) {
  const u = units.filter(x => x.a.length && x.b.length); if (!u.length) return null;
  const d = u.map(x => avg(x.b) - avg(x.a)), m = d.reduce((s, x) => s + x, 0) / d.length, bs = [];
  for (let k = 0; k < 2000; k++) { let s = 0; for (let i = 0; i < d.length; i++) s += d[Math.floor(rnd() * d.length)]; bs.push(s / d.length); }
  bs.sort((x, y) => x - y);
  return { n: u.length, diff: +m.toFixed(2), ci95: [+bs[50].toFixed(2), +bs[1949].toFixed(2)] };
}
const fmtP = p => p ? `${p.diff >= 0 ? '+' : ''}${p.diff} [${p.ci95[0]}, ${p.ci95[1]}] (n=${p.n})` : '–';
function withinCorr(rows, key, xf, yf) {
  const g = {}; rows.forEach(r => (g[key(r)] = g[key(r)] || []).push(r));
  const xs = [], ys = [];
  Object.values(g).forEach(list => { const mx = avg(list.map(xf)), my = avg(list.map(yf)); list.forEach(r => { xs.push(xf(r) - mx); ys.push(yf(r) - my); }); });
  const sxy = xs.reduce((s, x, i) => s + x * ys[i], 0), sxx = xs.reduce((s, x) => s + x * x, 0), syy = ys.reduce((s, y) => s + y * y, 0);
  return sxx && syy ? +(sxy / Math.sqrt(sxx * syy)).toFixed(2) : null;
}
/** 同种子配对：同一人设、同一局种子（各组用相同 --seed 单独跑，会话种子 = seed + 人设序号×101 + 局序×7）；perGame=false 时按会话（第 1 局种子）配对 */
function pairBy(ssA, ssB, f, perGame = true) {
  const map = {};
  for (const [side, ss] of [['a', ssA], ['b', ssB]]) for (const s of ss) for (const g of s.games) {
    const kk = `${s.persona}|${perGame ? g.seed : s.games[0].seed}`; (map[kk] = map[kk] || { key: kk, a: [], b: [] })[side].push(f(g, s)); }
  return Object.values(map).map(u => ({ ...u, a: u.a.filter(x => x != null), b: u.b.filter(x => x != null) }));
}
const out = {};

// ---------------- A. 04 ----------------
const teachSteps = g => g.steps.filter(x => /订单（只有你看得见）/.test(x.screen));
function part04(ss) {
  const gs = ss.flatMap(s => s.games), st = gs.flatMap(teachSteps), g1 = gs.filter(g => g.gameNo === 1);
  const lv = gs.flatMap(g => g.result.metrics.levels || []);
  return { 局数: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)), 第1局后想继续: pct(g1.filter(g => g.interview.wantNext === true).length, g1.length),
    平均星: avg(gs.map(g => g.result.score)), 教学步困惑率: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每单教学步数: avg([st.length / Math.max(1, gs.length * 5)]),
    每单示例数: avg(lv.map(l => l.used)), '交卷时预览6/6': lv.some(l => l.pvReady != null) ? pct(lv.filter(l => l.pvReady).length, lv.length) : '–',
    '换一批/局': avg(gs.map(g => g.steps.filter(x => x.action === 'more').length)), 切全部候选的单: lv.filter(l => l.switchedAll).length, 未打完: gs.filter(g => (g.result.metrics.levels || []).length < 5).length };
}
const A = {};
const arms04 = ['b2', 'cue', 'pv'];
for (const a of arms04) {
  const nov = S_(`04-${a}-nov`, `04-${a}-novb`).concat(S_(`04-${a}`).filter(s => ['newbie', 'impatient'].includes(s.persona)));
  A[a] = { all5: part04(S_(`04-${a}`)), novice: part04(nov) };
}
const nov04 = a => S_(`04-${a}-nov`, `04-${a}-novb`).concat(S_(`04-${a}`).filter(s => ['newbie', 'impatient'].includes(s.persona)));
const tconf = g => { const t = teachSteps(g); return t.length ? t.filter(x => x.confused).length / t.length : null; };
A.paired = {};
for (const a of ['cue', 'pv']) A.paired[a + ' − b2'] = {
  '新手+急躁·教学步困惑率': fmtP(paired(pairBy(nov04('b2'), nov04(a), tconf))), '新手+急躁·星': fmtP(paired(pairBy(nov04('b2'), nov04(a), g => g.result.score))),
  '新手+急躁·想再来': fmtP(paired(pairBy(nov04('b2'), nov04(a), g => num(g.interview.again)))), '5人设·星': fmtP(paired(pairBy(S_('04-b2'), S_(`04-${a}`), g => g.result.score))),
  '5人设·教学步困惑率': fmtP(paired(pairBy(S_('04-b2'), S_(`04-${a}`), tconf))), '5人设·想再来': fmtP(paired(pairBy(S_('04-b2'), S_(`04-${a}`), g => num(g.interview.again)))) };
out.A = A;
console.log('## A. 04 教完的信号');
console.log(table(arms04.flatMap(a => [{ 组: a + '·新手+急躁(3批)', ...A[a].novice }, { 组: a + '·5人设', ...A[a].all5 }])));
console.log('\n配对差（后者 − b2，[bootstrap 95%]）：'); console.log(table(Object.entries(A.paired).map(([k, v]) => ({ 对比: k, ...v }))));

// ---------------- B. 06 ----------------
function curve06(ss) {
  return Array.from({ length: 6 }, (_, k) => { const gs = ss.map(s => s.games[k]).filter(Boolean), st = gs.flatMap(g => g.steps);
    return { 局: k + 1, n: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)), 想继续: pct(gs.filter(g => g.interview.wantNext === true).length, gs.length), 胜率: avg(gs.map(g => g.result.win ? 1 : 0)), 目标: avg(gs.map(g => g.result.metrics.goal)), 每步无聊: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]) }; });
}
function saw(ss) {
  let ww = 0, wn = 0, lw = 0, ln = 0, alt = 0, pairs = 0, aW = [], aL = [], holds = 0, changes = 0;
  for (const s of ss) for (let i = 1; i < s.games.length; i++) { const p = s.games[i - 1].result.win, w = s.games[i].result.win; pairs++; if (p !== w) alt++; if (p) { wn++; if (w) ww++; } else { ln++; if (w) lw++; } }
  for (const s of ss) for (const g of s.games) { (g.result.win ? aW : aL).push(num(g.interview.again)); }
  for (const s of ss) for (let i = 1; i < s.games.length; i++) { if (s.games[i].result.metrics.goal !== s.games[i - 1].result.metrics.goal || s.games[i].result.metrics.level !== s.games[i - 1].result.metrics.level) changes++; else holds++; }
  return { 'P(赢|上局赢)': `${(ww / wn).toFixed(2)} (${ww}/${wn})`, 'P(赢|上局输)': `${(lw / ln).toFixed(2)} (${lw}/${ln})`, pWW: ww / wn, pWL: lw / ln, 胜负交替率: +(alt / pairs).toFixed(2), 目标变动: `${changes}/${pairs}`, '赢的局想再来': avg(aW.filter(x => x)), '输的局想再来': avg(aL.filter(x => x)) };
}
const B = {};
for (const [k, files] of Object.entries({ v4: ['06-v4', '06-v4b'], v5: ['06-v5', '06-v5b'] })) {
  const ss = S_(...files); if (!ss.length) continue;
  const rows = ss.flatMap(s => s.games.map(g => ({ p: s.persona + s.batch, again: num(g.interview.again), win: g.result.win ? 1 : 0, g: g.gameNo })));
  B[k] = { sessions: ss.length, curve: curve06(ss), saw: saw(ss), meanAgain: avg(rows.map(r => r.again).filter(x => x)), meanFun: avg(ss.flatMap(s => s.games.map(g => num(g.interview.fun))).filter(x => x)), winRate: avg(rows.map(r => r.win)),
    againG1toG3: avg(rows.filter(r => r.g <= 3).map(r => r.again).filter(x => x)), againG4toG6: avg(rows.filter(r => r.g >= 4).map(r => r.again).filter(x => x)),
    rAgainWin: withinCorr(rows, r => r.p, r => r.win, r => r.again), rAgainGameNo: withinCorr(rows, r => r.p, r => r.g, r => r.again),
    retain: ss.filter(s => s.games.slice(0, 5).every(g => g.interview.wantNext !== false)).length + '/' + ss.length,
    byPersona: Object.fromEntries(ss.map(s => [s.persona + '@' + s.batch, s.games.map(g => `${g.interview.again}${g.interview.wantNext ? '+' : '-'}${g.result.win ? 'W' : 'L'}${g.result.metrics.goal}`).join(' ')])) };
}
if (B.v4 && B.v5) {
  const a = S_('06-v4', '06-v4b'), b = S_('06-v5', '06-v5b');
  B.paired = { 想再来: fmtP(paired(pairBy(a, b, g => num(g.interview.again), false))), '想再来·第4~6局': fmtP(paired(pairBy(a, b, g => g.gameNo >= 4 ? num(g.interview.again) : null, false))), 好玩: fmtP(paired(pairBy(a, b, g => num(g.interview.fun), false))), 胜率: fmtP(paired(pairBy(a, b, g => g.result.win ? 1 : 0, false))),
    '第1局想再来（内容相同，噪声参照）': fmtP(paired(pairBy(a, b, g => g.gameNo === 1 ? num(g.interview.again) : null, false))) };
  // 第 1 局：两组第 1 局界面逐字相同（见 /tmp 检查 + 本节说明），比的是试玩者噪声
  B.game1 = { v4: B.v4.curve[0], v5: B.v5.curve[0] };
}
out.B = B;
console.log('\n## B. 06 防锯齿');
for (const k of ['v4', 'v5']) if (B[k]) console.log(`\n### ${k}（${B[k].sessions} 会话）\n` + table(B[k].curve) + `\n锯齿：${JSON.stringify(B[k].saw)}\n均值 again ${B[k].meanAgain} fun ${B[k].meanFun} 胜率 ${B[k].winRate} · 第1~3局 ${B[k].againG1toG3} → 第4~6局 ${B[k].againG4toG6} · r(again,赢)=${B[k].rAgainWin} r(again,局序)=${B[k].rAgainGameNo} · 留存到第6局 ${B[k].retain}`);
if (B.paired) console.log('\n配对差（v5 − v4）：', B.paired);

// ---------------- C. 07 ----------------
const ent = a => { const c = {}; a.forEach(x => c[x] = (c[x] || 0) + 1); const n = a.length; return n ? +Object.values(c).reduce((s, k) => s - k / n * Math.log2(k / n), 0).toFixed(2) : null; };
const arms07 = ['noclue', 'r4clue', 'v5', 'placebo'];
const ss07 = a => S_(`07-${a}`, `07-${a}-b`);
const C = {};
for (const a of arms07) {
  const ss = ss07(a); if (!ss.length) continue;
  const gs = ss.flatMap(s => s.games), m = gs.map(g => g.result.metrics), st = gs.flatMap(g => g.steps), ex = gs.map(g => g.extra || {});
  const tagsPerGame = m.map(x => new Set((x.playTags || []).filter(Boolean)).size);
  C[a] = { 局数: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)),
    '想再来(两批)': [`07-${a}`, `07-${a}-b`].map(f => avg(S_(f).flatMap(s => s.games.map(g => num(g.interview.again))).filter(x => x))).join(' / '),
    胜率: avg(gs.map(g => g.result.win ? 1 : 0)), 命中弱点的出招: pct(m.reduce((s, x) => s + x.weakHit, 0), m.reduce((s, x) => s + x.plays, 0)), 平均巧妙度: avg(m.map(x => x.avgClev).filter(x => x != null)),
    '巧妙度0的出招': pct(m.reduce((s, x) => s + x.clev0, 0), m.reduce((s, x) => s + x.plays, 0)), 用了线索那招: pct(m.reduce((s, x) => s + (x.clueHit || 0), 0), m.reduce((s, x) => s + (x.clueRooms || 0), 0)),
    每步困惑: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每步aha: avg([st.filter(x => x.aha).length / Math.max(1, st.length)]),
    '把握(1-5)': avg(ex.map(x => num(x.confidence)).filter(x => x)), '归因=自己的判断': pct(ex.filter(x => /自己/.test(x.attrib || '')).length, gs.length), '归因=提示': pct(ex.filter(x => /提示/.test(x.attrib || '')).length, gs.length), '归因=运气': pct(ex.filter(x => /运气/.test(x.attrib || '')).length, gs.length),
    '说出了一句线索': pct(ex.filter(x => String(x.readClue || '').trim().length > 3).length, gs.length),
    '每局用过的做法种数': avg(tagsPerGame), '做法熵(bit)': ent(m.flatMap(x => (x.playTags || []).filter(Boolean))), '自由文本/局': avg(gs.map(g => g.steps.filter(x => x.action === 'free').length)), '举灯观察/局': avg(gs.map(g => g.steps.filter(x => x.action === 'observe').length)), '出招/局': avg(m.map(x => x.plays)) };
}
C.paired = {};
for (const a of ['r4clue', 'v5', 'placebo']) C.paired[a + ' − noclue'] = { 想再来: fmtP(paired(pairBy(ss07('noclue'), ss07(a), g => num(g.interview.again)))), 把握: fmtP(paired(pairBy(ss07('noclue'), ss07(a), g => num(g.extra?.confidence)))), 做法种数: fmtP(paired(pairBy(ss07('noclue'), ss07(a), g => new Set((g.result.metrics.playTags || []).filter(Boolean)).size))), 命中弱点率: fmtP(paired(pairBy(ss07('noclue'), ss07(a), g => g.result.metrics.plays ? g.result.metrics.weakHit / g.result.metrics.plays : null))) };
C.paired['v5 − r4clue'] = { 想再来: fmtP(paired(pairBy(ss07('r4clue'), ss07('v5'), g => num(g.interview.again)))), 把握: fmtP(paired(pairBy(ss07('r4clue'), ss07('v5'), g => num(g.extra?.confidence)))), 做法种数: fmtP(paired(pairBy(ss07('r4clue'), ss07('v5'), g => new Set((g.result.metrics.playTags || []).filter(Boolean)).size))), 命中弱点率: fmtP(paired(pairBy(ss07('r4clue'), ss07('v5'), g => g.result.metrics.plays ? g.result.metrics.weakHit / g.result.metrics.plays : null))) };
C.paired['placebo − r4clue'] = { 想再来: fmtP(paired(pairBy(ss07('r4clue'), ss07('placebo'), g => num(g.interview.again)))), 把握: fmtP(paired(pairBy(ss07('r4clue'), ss07('placebo'), g => num(g.extra?.confidence)))) };
// 人工编码（若已完成）
const codF = path.join(ROOT, 'research/data/coding/07-r5-interview.json'), codS = path.join(ROOT, 'research/data/coding/07-r5-steps.json');
for (const [nm, f] of [['interview', codF], ['steps', codS]]) if (fs.existsSync(f)) {
  const c = JSON.parse(fs.readFileSync(f, 'utf8')); C['coding_' + nm] = {};
  for (const a of arms07) { const it = c.items.filter(x => x.arm === a), cnt = {}; it.forEach(x => cnt[x.codes[0]] = (cnt[x.codes[0]] || 0) + 1); C['coding_' + nm][a] = { n: it.length, steps: c.steps?.[a], ...cnt }; }
}
out.C = C;
console.log('\n## C. 07 线索');
console.log(table(arms07.filter(a => C[a]).map(a => ({ 组: a, ...C[a] }))));
console.log('\n配对差：'); console.log(table(Object.entries(C.paired).map(([k, v]) => ({ 对比: k, ...v }))));
if (C.coding_interview) console.log('\n人工编码·访谈：', C.coding_interview);
if (C.coding_steps) console.log('人工编码·逐步：', C.coding_steps);

// ---------------- D. 新人设 ----------------
const Dn = {};
const rowsD = [];
for (const [proto, f] of [['06 v5', '06-new'], ['07 v5', '07-new'], ['07 无线索', '07-new-noclue'], ['04 pv', '04-new'], ['04 b2', '04-new-b2']]) {
  const ss = S_(f); if (!ss.length) continue;
  for (const s of ss) { const gs = s.games, st = gs.flatMap(g => g.steps);
    rowsD.push({ 原型: proto, 人设: s.personaName, 好玩: gs.map(g => g.interview.fun).join('/'), 想再来: gs.map(g => g.interview.again).join('/'), '第1局后想继续': gs[0]?.interview.wantNext ? '是' : '否', 胜: gs.map(g => g.result.win ? 'W' : 'L').join(''), 每步困惑: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每步无聊: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]), 一句话: String(gs.at(-1)?.interview.oneLine || '').slice(0, 40) }); }
  const gs = ss.flatMap(s => s.games), st = gs.flatMap(g => g.steps);
  Dn[proto] = { 局数: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)), 第1局后想继续: pct(gs.filter(g => g.gameNo === 1 && g.interview.wantNext === true).length, gs.filter(g => g.gameNo === 1).length), 每步困惑: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每步无聊: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]), 胜率: avg(gs.map(g => g.result.win ? 1 : 0)) };
  if (proto.startsWith('04')) Object.assign(Dn[proto], { 教学步困惑率: avg([gs.flatMap(teachSteps).filter(x => x.confused).length / Math.max(1, gs.flatMap(teachSteps).length)]), 平均星: avg(gs.map(g => g.result.score)) });
}
Dn.paired = { '04 pv − b2·教学步困惑率': fmtP(paired(pairBy(S_('04-new-b2'), S_('04-new'), tconf))), '04 pv − b2·想再来': fmtP(paired(pairBy(S_('04-new-b2'), S_('04-new'), g => num(g.interview.again)))), '04 pv − b2·星': fmtP(paired(pairBy(S_('04-new-b2'), S_('04-new'), g => g.result.score))),
  '07 v5 − 无线索·想再来': fmtP(paired(pairBy(S_('07-new-noclue'), S_('07-new'), g => num(g.interview.again)))) };
// 前三名在新人设里的排序（按人设配对：同一个人设玩三个原型）
const per = {}; for (const [proto, f] of [['06', '06-new'], ['07', '07-new'], ['04', '04-new']]) for (const s of S_(f)) { (per[s.persona] = per[s.persona] || {})[proto] = avg(s.games.map(g => num(g.interview.again)).filter(x => x)); }
Dn.rankByPersona = Object.fromEntries(Object.entries(per).map(([p, v]) => [p, Object.entries(v).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k}:${x}`).join(' > ')]));
Dn.rows = rowsD;
out.D = Dn;
console.log('\n## D. 新人设（7 个，每格 7 人设 × 2 局）');
console.log(table(Object.entries(Dn).filter(([k]) => !['paired', 'rows', 'rankByPersona'].includes(k)).map(([k, v]) => ({ 原型: k, ...v }))));
console.log('\n配对：', Dn.paired, '\n各人设的想再来排序：', Dn.rankByPersona);
console.log('\n' + table(rowsD));
fs.writeFileSync(path.join(ROOT, 'research/data/r5-analysis.json'), JSON.stringify(out, null, 1));
console.log('\nsaved research/data/r5-analysis.json');
