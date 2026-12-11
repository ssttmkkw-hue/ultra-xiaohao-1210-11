// 第六轮分析：读 research/data/playtest/r6/*.json（试玩者 = Claude Opus，claudez 后端），输出 research/data/r6-analysis.json，并打印 markdown 表。
// ⚠ 证据标签 [试玩者访谈(Claude)]。只做 Claude 内部的同种子配对；E 节把第五轮 qwen-plus 的同口径数字**并排**列出（不合并、不做跨模型的差）。
//  A. 04：b2（无"教完"信号）vs pv（实时预览 + 可以交了）
//  B. 06 v5 连玩 6 局曲线（厌倦是否复现）+ 锯齿
//  C. 07：noclue / v5 / placebo（第五轮安慰剂）/ ambient（第六轮"明显不是线索"的氛围句）
//  D. 7 个新人设 × 前三名（单独成表）
//  E. 跨模型复核：同一结论在 qwen-plus（第五轮）与 Claude（第六轮）下各自的数字
//  F. 旧 5 人设下前三名的排序（同一人设玩三个原型，Claude）
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = f => { const p = path.join(ROOT, 'research/data/playtest/' + (f.includes('/') ? '' : 'r6/') , f + '.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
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
const EV = '[试玩者访谈(Claude)]';

// ---------------- A. 04 ----------------
const teachSteps = g => g.steps.filter(x => /订单（只有你看得见）/.test(x.screen));
const tconf = g => { const t = teachSteps(g); return t.length ? t.filter(x => x.confused).length / t.length : null; };
function part04(ss) {
  const gs = ss.flatMap(s => s.games), st = gs.flatMap(teachSteps), g1 = gs.filter(g => g.gameNo === 1);
  const lv = gs.flatMap(g => g.result.metrics.levels || []);
  return { 局数: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)), 第1局后想继续: pct(g1.filter(g => g.interview.wantNext === true).length, g1.length),
    平均星: avg(gs.map(g => g.result.score)), 教学步困惑率: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每单教学步数: avg([st.length / Math.max(1, gs.length * 5)]),
    每单示例数: avg(lv.map(l => l.used)), '交卷时预览6/6': lv.some(l => l.pvReady != null) ? pct(lv.filter(l => l.pvReady).length, lv.length) : '–',
    '换一批/局': avg(gs.map(g => g.steps.filter(x => x.action === 'more').length)), 未打完: gs.filter(g => (g.result.metrics.levels || []).length < 5).length };
}
const nov04 = a => S_(`04-${a}-nov`, `04-${a}-novb`).concat(S_(`04-${a}`).filter(s => ['newbie', 'impatient'].includes(s.persona)));
const A = {};
for (const a of ['b2', 'pv']) A[a] = { all5: part04(S_(`04-${a}`)), novice: part04(nov04(a)) };
A.paired = { 'pv − b2': {
  '新手+急躁·教学步困惑率': fmtP(paired(pairBy(nov04('b2'), nov04('pv'), tconf))), '新手+急躁·星': fmtP(paired(pairBy(nov04('b2'), nov04('pv'), g => g.result.score))),
  '新手+急躁·想再来': fmtP(paired(pairBy(nov04('b2'), nov04('pv'), g => num(g.interview.again)))), '5人设·星': fmtP(paired(pairBy(S_('04-b2'), S_('04-pv'), g => g.result.score))),
  '5人设·教学步困惑率': fmtP(paired(pairBy(S_('04-b2'), S_('04-pv'), tconf))), '5人设·想再来': fmtP(paired(pairBy(S_('04-b2'), S_('04-pv'), g => num(g.interview.again)))) } };
// 教学步困惑的内容（"不知道什么时候算教完"类）——正则只做粗筛，报告里另有人工抽读
const doneRe = /(教完|够了|什么时候|何时|交卷|可以交|学会了吗|学会没|学没学会|要教多少|教几个)/;
for (const a of ['b2', 'pv']) { const st = nov04(a).flatMap(s => s.games).flatMap(teachSteps).filter(x => x.confused); A[a].novice['"何时教完"类困惑(粗筛)'] = pct(st.filter(x => doneRe.test(x.confused)).length, st.length); }
out.A = A;
console.log(`## A. 04 教完的信号 ${EV}`);
console.log(table(['b2', 'pv'].flatMap(a => [{ 组: a + '·新手+急躁(3批)', ...A[a].novice }, { 组: a + '·5人设', ...A[a].all5 }])));
console.log('\n配对差（pv − b2）：'); console.log(table(Object.entries(A.paired).map(([k, v]) => ({ 对比: k, ...v }))));

// ---------------- B. 06 ----------------
function curve06(ss) {
  return Array.from({ length: 6 }, (_, k) => { const gs = ss.map(s => s.games[k]).filter(Boolean), st = gs.flatMap(g => g.steps);
    return { 局: k + 1, n: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)), 想继续: pct(gs.filter(g => g.interview.wantNext === true).length, gs.length), 胜率: avg(gs.map(g => g.result.win ? 1 : 0)), 目标: avg(gs.map(g => g.result.metrics.goal)), 每步无聊: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]) }; });
}
function saw(ss) {
  let ww = 0, wn = 0, lw = 0, ln = 0, alt = 0, pairs = 0; const aW = [], aL = [];
  for (const s of ss) for (let i = 1; i < s.games.length; i++) { const p = s.games[i - 1].result.win, w = s.games[i].result.win; pairs++; if (p !== w) alt++; if (p) { wn++; if (w) ww++; } else { ln++; if (w) lw++; } }
  for (const s of ss) for (const g of s.games) (g.result.win ? aW : aL).push(num(g.interview.again));
  return { 'P(赢|上局赢)': `${(ww / wn).toFixed(2)} (${ww}/${wn})`, 'P(赢|上局输)': `${(lw / ln).toFixed(2)} (${lw}/${ln})`, 胜负交替率: +(alt / pairs).toFixed(2), '赢的局想再来': avg(aW.filter(x => x)), '输的局想再来': avg(aL.filter(x => x)) };
}
function sum06(ss) {
  const rows = ss.flatMap(s => s.games.map(g => ({ p: s.persona + (s.batch || ''), again: num(g.interview.again), win: g.result.win ? 1 : 0, g: g.gameNo })));
  // 第 1~3 局 → 第 4~6 局 的会话内配对差（bootstrap）
  const units = ss.map(s => ({ key: s.persona + s.batch, a: s.games.filter(g => g.gameNo <= 3).map(g => num(g.interview.again)).filter(x => x), b: s.games.filter(g => g.gameNo >= 4).map(g => num(g.interview.again)).filter(x => x) }));
  return { sessions: ss.length, curve: curve06(ss), saw: saw(ss), meanAgain: avg(rows.map(r => r.again).filter(x => x)), winRate: avg(rows.map(r => r.win)),
    againG1toG3: avg(rows.filter(r => r.g <= 3).map(r => r.again).filter(x => x)), againG4toG6: avg(rows.filter(r => r.g >= 4).map(r => r.again).filter(x => x)), declineG4_6minusG1_3: fmtP(paired(units)),
    rAgainWin: withinCorr(rows, r => r.p, r => r.win, r => r.again), rAgainGameNo: withinCorr(rows, r => r.p, r => r.g, r => r.again),
    retain: ss.filter(s => s.games.slice(0, 5).every(g => g.interview.wantNext !== false)).length + '/' + ss.length,
    byPersona: Object.fromEntries(ss.map(s => [s.persona + '@' + s.batch, s.games.map(g => `${g.interview.again}${g.interview.wantNext ? '+' : '-'}${g.result.win ? 'W' : 'L'}`).join(' ')])) };
}
const B = { claude: sum06(S_('06-v5', '06-v5b')), qwen: sum06(S_('r5/06-v5', 'r5/06-v5b')) };
out.B = B;
console.log(`\n## B. 06 v5 连玩 6 局 ${EV}`);
for (const k of ['claude', 'qwen']) if (B[k].sessions) console.log(`\n### ${k}（${B[k].sessions} 会话）\n` + table(B[k].curve) + `\n锯齿：${JSON.stringify(B[k].saw)}\n均值 again ${B[k].meanAgain} 胜率 ${B[k].winRate} · 第1~3局 ${B[k].againG1toG3} → 第4~6局 ${B[k].againG4toG6}（会话内差 ${B[k].declineG4_6minusG1_3}）· r(again,赢)=${B[k].rAgainWin} r(again,局序)=${B[k].rAgainGameNo} · 留存到第6局 ${B[k].retain}\n${JSON.stringify(B[k].byPersona)}`);

// ---------------- C. 07 ----------------
const ent = a => { const c = {}; a.forEach(x => c[x] = (c[x] || 0) + 1); const n = a.length; return n ? +Object.values(c).reduce((s, k) => s - k / n * Math.log2(k / n), 0).toFixed(2) : null; };
const arms07 = ['noclue', 'v5', 'placebo', 'ambient'];
const ss07 = (a, dir = '') => S_(`${dir}07-${a}`, `${dir}07-${a}-b`);
// "这是不是线索/提示"类的琢磨（逐步 inner + confused，正则粗筛；第五轮人工编码的 T 类）
const clueQRe = /(线索|提示|暗示|伏笔|是不是.{0,6}(怕|弱点)|有什么用|什么意思|有关系|有用吗|关键)/;
function part07(ss) {
  const gs = ss.flatMap(s => s.games), m = gs.map(g => g.result.metrics), st = gs.flatMap(g => g.steps), ex = gs.map(g => g.extra || {});
  return { 局数: gs.length, 好玩: avg(gs.map(g => num(g.interview.fun)).filter(x => x)), 想再来: avg(gs.map(g => num(g.interview.again)).filter(x => x)),
    胜率: avg(gs.map(g => g.result.win ? 1 : 0)), 命中弱点的出招: pct(m.reduce((s, x) => s + x.weakHit, 0), m.reduce((s, x) => s + x.plays, 0)),
    每步困惑: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]), 每步aha: avg([st.filter(x => x.aha).length / Math.max(1, st.length)]),
    '每步"是不是线索"(粗筛)': +(st.filter(x => clueQRe.test((x.inner || '') + ' ' + (x.confused || ''))).length / Math.max(1, st.length)).toFixed(3),
    '把握(1-5)': avg(ex.map(x => num(x.confidence)).filter(x => x)), '说出了一句线索': pct(ex.filter(x => String(x.readClue || '').trim().length > 3).length, gs.length),
    '每局做法种数': avg(m.map(x => new Set((x.playTags || []).filter(Boolean)).size)), '出招/局': avg(m.map(x => x.plays)) };
}
const C = { claude: {}, qwen: {} };
for (const a of arms07) { if (ss07(a).length) C.claude[a] = part07(ss07(a)); if (ss07(a === 'v5' ? 'v5' : a, 'r5/').length) C.qwen[a] = part07(ss07(a, 'r5/')); }
const p07 = (dir, a, f) => fmtP(paired(pairBy(ss07('noclue', dir), ss07(a, dir), f)));
C.paired = {};
for (const a of ['v5', 'placebo', 'ambient']) C.paired[a + ' − noclue'] = { 'Claude·想再来': p07('', a, g => num(g.interview.again)), 'Claude·好玩': p07('', a, g => num(g.interview.fun)), 'Claude·把握': p07('', a, g => num(g.extra?.confidence)), 'Claude·命中率': p07('', a, g => g.result.metrics.plays ? g.result.metrics.weakHit / g.result.metrics.plays : null), 'qwen(第五轮)·想再来': a === 'ambient' ? '（未测）' : p07('r5/', a, g => num(g.interview.again)) };
C.paired['ambient − placebo'] = { 'Claude·想再来': fmtP(paired(pairBy(ss07('placebo'), ss07('ambient'), g => num(g.interview.again)))) };
C.paired['v5 − placebo'] = { 'Claude·想再来': fmtP(paired(pairBy(ss07('placebo'), ss07('v5'), g => num(g.interview.again)))), 'qwen(第五轮)·想再来': fmtP(paired(pairBy(ss07('placebo', 'r5/'), ss07('v5', 'r5/'), g => num(g.interview.again)))) };
out.C = C;
console.log(`\n## C. 07 线索 / 安慰剂 / 明显无信息的氛围句 ${EV}`);
console.log(table(arms07.filter(a => C.claude[a]).map(a => ({ 组: 'Claude·' + a, ...C.claude[a] })).concat(arms07.filter(a => C.qwen[a]).map(a => ({ 组: 'qwen(r5)·' + a, ...C.qwen[a] })))));
console.log('\n配对差：'); console.log(table(Object.entries(C.paired).map(([k, v]) => ({ 对比: k, ...v }))));

// ---------------- D. 新人设 ----------------
const Dn = {}; const rowsD = [];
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
const rank = files => { const per = {}; for (const [proto, fl] of files) for (const s of S_(...fl)) { const gs = s.games.slice(0, 2); (per[s.persona] = per[s.persona] || {})[proto] = (per[s.persona][proto] || []).concat(gs.map(g => num(g.interview.again)).filter(x => x)); }
  const by = Object.fromEntries(Object.entries(per).map(([p, v]) => [p, Object.entries(v).map(([k, a]) => [k, avg(a)]).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k}:${x}`).join(' > ')]));
  // 严格第一（并列第一记为"并列"，不算任何一方）
  const firsts = {}; Object.values(by).forEach(s => { const it = s.split(' > ').map(x => x.split(':')); const tops = it.filter(x => +x[1] === +it[0][1]); const k = tops.length > 1 ? '并列(' + tops.map(x => x[0]).join('=') + ')' : tops[0][0]; firsts[k] = (firsts[k] || 0) + 1; });
  const means = {}; for (const [proto, fl] of files) means[proto] = avg(S_(...fl).flatMap(s => s.games.slice(0, 2).map(g => num(g.interview.again))).filter(x => x));
  return { byPersona: by, 第一名次数: firsts, 均值: means }; };
Dn.rank = rank([['06', ['06-new']], ['07', ['07-new']], ['04', ['04-new']]]);
Dn.rows = rowsD;
out.D = Dn;
console.log(`\n## D. 新人设（7 个，每格 7 人设 × 2 局）${EV}`);
console.log(table(Object.entries(Dn).filter(([k]) => !['paired', 'rows', 'rank'].includes(k)).map(([k, v]) => ({ 原型: k, ...v }))));
console.log('\n配对：', Dn.paired, '\n排序：', Dn.rank);
console.log('\n' + table(rowsD));

// ---------------- F. 旧 5 人设下前三名排序（同一人设，前 2 局的想再来） ----------------
out.F = rank([['06', ['06-v5', '06-v5b']], ['07', ['07-v5', '07-v5-b']], ['04', ['04-pv']]]);
console.log(`\n## F. 旧 5 人设：前三名排序（06 取连玩会话的前 2 局）${EV}`, out.F);

// ---------------- E. 跨模型复核（并排，不合并） ----------------
out.E = {
  '06 连玩：第1~3局 → 第4~6局 想再来': { qwen: `${B.qwen.againG1toG3} → ${B.qwen.againG4toG6}（${B.qwen.declineG4_6minusG1_3}）`, claude: `${B.claude.againG1toG3} → ${B.claude.againG4toG6}（${B.claude.declineG4_6minusG1_3}）` },
  '06 连玩：r(想再来, 局序)': { qwen: B.qwen.rAgainGameNo, claude: B.claude.rAgainGameNo },
  '06 连玩：留存到第 6 局': { qwen: B.qwen.retain, claude: B.claude.retain },
  '06 连玩：r(想再来, 这局赢)': { qwen: B.qwen.rAgainWin, claude: B.claude.rAgainWin },
  '07 线索 − 无线索 想再来': { qwen: C.paired['v5 − noclue']['qwen(第五轮)·想再来'], claude: C.paired['v5 − noclue']['Claude·想再来'] },
  '07 安慰剂 − 无线索 想再来': { qwen: C.paired['placebo − noclue']['qwen(第五轮)·想再来'], claude: C.paired['placebo − noclue']['Claude·想再来'] },
  '07 安慰剂占线索效应的比例': { qwen: '≈0.45/0.65（v5）', claude: '见上两行' },
};
console.log('\n## E. 跨模型复核（并排，不合并）'); console.log(table(Object.entries(out.E).map(([k, v]) => ({ 结论: k, ...v }))));
fs.writeFileSync(path.join(ROOT, 'research/data/r6-analysis.json'), JSON.stringify(out, null, 1));
console.log('\nsaved research/data/r6-analysis.json');

// ---------------- C'. 07 加的那一句有没有被"琢磨"：试玩者的独白/困惑是否提到该层新增的那句（安慰剂/氛围句；线索组用该层线索句）----------------
// 方法：该步界面含新增句 → 独白+困惑里出现该句的任一双字词（去掉"你的/自己/已经…"等虚词）即记为"提到"；提到的条目导出给人工编码（research/data/coding/07-r6-sentence-mentions.json）。
{
  const { require: req } = await import('../sim/lib.mjs');
  const L7 = req('../prototypes/07-lantern-gm/logic.js');
  const STOP = new Set(['你的', '自己', '一个', '这里', '已经', '比刚', '好像', '刚才', '上面', '一下', '有点', '一些', '往前', '继续', '起了', '觉得', '想起', '忽然', '不知', '知道', '不太', '时间', '这一', '一路', '可以', '就能', '一点', '他的', '它的', '上的', '里的']);
  const sentOf = (a, screen) => { const dicts = a === 'placebo' ? [L7.PLACEBO] : a === 'ambient' ? [L7.AMBIENT] : a === 'v5' ? Object.values(L7.CLUES5) : [];
    for (const d of dicts) for (const v of Object.values(d)) if (screen.includes(v)) return v; return null; };
  const M = {}; const items = [];
  for (const a of ['v5', 'placebo', 'ambient']) { let shown = 0, men = 0;
    for (const s of ss07(a)) for (const g of s.games) for (const x of g.steps) { const sent = sentOf(a, x.screen); if (!sent) continue; shown++;
      const txt = (x.inner || '') + ' | ' + (x.confused || ''); const toks = (sent.replace(/「|」/g, '').match(/[一-龥]{2}/g) || []).filter(k => !STOP.has(k));
      if (toks.some(k => txt.includes(k))) { men++; items.push({ arm: a, persona: s.persona, seed: g.seed, step: x.i, sentence: sent, inner: x.inner, confused: x.confused }); } }
    M[a] = { 新增句出现的步: shown, 独白或困惑提到它: pct(men, shown) }; }
  out.C.sentenceMentions = M;
  const cf = path.join(ROOT, 'research/data/coding/07-r6-sentence-mentions.json');
  const prev = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : null;
  if (!prev) fs.writeFileSync(cf, JSON.stringify({ note: '第六轮 Claude 试玩者：独白/困惑里提到该层新增句的条目；code 由主持人人工填写：clueQ=把它当成可能的线索来琢磨/提问，use=据此出招，mood=只是复述/抒情，other', items: items.map(x => ({ ...x, code: '' })) }, null, 1));
  else { const cnt = {}; prev.items.forEach(x => { const k = x.arm + ':' + (x.code || '未编码'); cnt[k] = (cnt[k] || 0) + 1; }); out.C.sentenceCoding = cnt; }
  console.log('\n07 新增句被提到：', M, out.C.sentenceCoding || '(人工编码未完成)');
  fs.writeFileSync(path.join(ROOT, 'research/data/r6-analysis.json'), JSON.stringify(out, null, 1));
}
