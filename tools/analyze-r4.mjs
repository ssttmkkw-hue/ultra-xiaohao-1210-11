// 第四轮分析（评审 A/B/C）：读 research/data/playtest/r4/*.json，输出 research/data/r4-analysis.json 并在控制台打印 markdown 表。
//  A. 06 搭档季（v4）vs 第三轮单局版（v3）连玩 6 局：每局 好玩/想再来/想继续/无聊/胜率/情绪；"按想继续=否就停"的留存曲线；厌倦词；局内 again 与胜负的人设内相关
//  B. 07 每层必有线索 vs 无线索（v3b 描述）：困惑率、"弱点要猜"类困惑、"巧妙度"类困惑、命中弱点比例
//  C. 04 推荐 4 个 vs 全部候选：教学步骤的困惑/无效输出、首个决策、新手指标、"不知道挑哪个"类困惑
// 证据等级：[试玩者访谈(LLM)]。所有正则编码规则写在本文件里，可复现。
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = f => { const p = path.join(ROOT, 'research/data/playtest/r4', f + '.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const sessionsOf = (...fs_) => fs_.map(D).filter(Boolean).flatMap(d => d.sessions);
const avg = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null;
const pct = (k, n) => n ? `${k}/${n} (${Math.round(100 * k / n)}%)` : '–';
function fisher(a, b, c, d) { // 双侧 Fisher 精确检验 [[a,b],[c,d]]
  const lf = n => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
  const n = a + b + c + d, r1 = a + b, c1 = a + c;
  const p = x => Math.exp(lf(r1) + lf(n - r1) + lf(c1) + lf(n - c1) - lf(n) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(n - r1 - c1 + x));
  const p0 = p(a); let s = 0;
  for (let x = Math.max(0, r1 + c1 - n); x <= Math.min(r1, c1); x++) { const px = p(x); if (px <= p0 + 1e-12) s += px; }
  return +Math.min(1, s).toFixed(3);
}
function withinCorr(rows, key, xf, yf) { // 人设内去均值 Pearson
  const g = {}; rows.forEach(r => (g[key(r)] = g[key(r)] || []).push(r));
  const xs = [], ys = [];
  Object.values(g).forEach(list => { const mx = avg(list.map(xf)), my = avg(list.map(yf)); list.forEach(r => { xs.push(xf(r) - mx); ys.push(yf(r) - my); }); });
  const sxy = xs.reduce((s, x, i) => s + x * ys[i], 0), sxx = xs.reduce((s, x) => s + x * x, 0), syy = ys.reduce((s, y) => s + y * y, 0);
  return sxx && syy ? +(sxy / Math.sqrt(sxx * syy)).toFixed(2) : null;
}
const table = rows => { if (!rows.length) return ''; const c = Object.keys(rows[0]); return `| ${c.join(' | ')} |\n|${c.map(() => '---').join('|')}|\n` + rows.map(r => `| ${c.map(k => r[k] ?? '–').join(' | ')} |`).join('\n'); };
const out = {};

// ---------- A. 06 ----------
const FATIGUE = /重复|腻|单调|一样|套路|疲|千篇一律|新鲜感|老一套|机械|刷/;
const GROWTH = /了解|懂我|懂你|记住|记得|成长|进步|越来越|复赛|挑战|成就|季/;
function curve(ss) {
  const G = Math.max(...ss.map(s => s.games.length));
  return Array.from({ length: G }, (_, k) => {
    const gs = ss.map(s => s.games[k]).filter(Boolean), st = gs.flatMap(g => g.steps);
    const alive = ss.filter(s => s.games.slice(0, k).every(g => g.interview.wantNext !== false)).length; // 之前每局都说"想继续"的人
    return { 局: k + 1, n: gs.length, 好玩: avg(gs.map(g => +g.interview.fun).filter(x => x)), 想再来: avg(gs.map(g => +g.interview.again).filter(x => x)),
      想继续下一局: pct(gs.filter(g => g.interview.wantNext === true).length, gs.length), '留存(之前都想继续)': `${alive}/${ss.length}`,
      胜率: avg(gs.map(g => g.result.win ? 1 : 0)), 每步无聊: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]), 情绪: avg(st.map(x => x.mood).filter(x => x)),
      厌倦词: gs.filter(g => FATIGUE.test([g.interview.boring, g.interview.oneLine, g.interview.strategyNext].join(' '))).length };
  });
}
const A = {};
for (const [k, files] of Object.entries({ v4: ['06-season-v4', '06-season-v4b'], v3: ['06-season-v3', '06-season-v3b'] })) {
  const ss = sessionsOf(...files); if (!ss.length) continue;
  const rows = ss.flatMap(s => s.games.map(g => ({ p: s.persona, again: +g.interview.again, fun: +g.interview.fun, win: g.result.win ? 1 : 0, g: g.gameNo })));
  A[k] = { sessions: ss.length, batches: files.filter(f => D(f)).length, curve: curve(ss),
    meanAgain: avg(rows.map(r => r.again)), meanFun: avg(rows.map(r => r.fun)), winRate: avg(rows.map(r => r.win)),
    rAgainWin: withinCorr(rows, r => r.p, r => r.win, r => r.again), rAgainGameNo: withinCorr(rows, r => r.p, r => r.g, r => r.again),
    againG1toG3: avg(rows.filter(r => r.g <= 3).map(r => r.again)), againG4toG6: avg(rows.filter(r => r.g >= 4).map(r => r.again)),
    growthMentions: pct(ss.flatMap(s => s.games).filter(g => GROWTH.test([g.interview.aha, g.interview.ai, g.interview.oneLine].join(' '))).length, ss.flatMap(s => s.games).length),
    byPersona: Object.fromEntries([...new Set(ss.map(s => s.persona))].map(p => [p, ss.filter(s => s.persona === p).map(s => s.games.map(g => `${g.interview.again}${g.interview.wantNext ? '+' : '-'}${g.result.win ? 'W' : 'L'}`).join(' '))])) };
  if (k === 'v4') {
    const ms = ss.flatMap(s => s.games.map(g => g.result.metrics.season)).filter(Boolean);
    const ch = ms.filter(m => m.challenge);
    A[k].season = { challenges: ch.length, challengeDone: ch.filter(m => m.challenge.done === true).length, challengeMissing: ch.filter(m => m.challenge.done == null).length,
      achAtEnd: avg(ss.map(s => s.games.at(-1)?.result.metrics.season?.ach || 0)), endings: ss.map(s => s.games.at(-1)?.result.metrics.season?.ending).filter(Boolean) };
  }
}
out.A = A;
console.log('## A. 06 连玩 6 局');
for (const k of Object.keys(A)) console.log(`\n### ${k}（${A[k].sessions} 个会话）\n` + table(A[k].curve) + `\n均值 again ${A[k].meanAgain} · fun ${A[k].meanFun} · 胜率 ${A[k].winRate} · 第1~3局 again ${A[k].againG1toG3} → 第4~6局 ${A[k].againG4toG6} · 人设内 r(again,赢)=${A[k].rAgainWin} · r(again,局序)=${A[k].rAgainGameNo} · 提到成长/了解：${A[k].growthMentions}` + (A[k].season ? `\n季：挑战 ${A[k].season.challengeDone}/${A[k].season.challenges} 完成（${A[k].season.challengeMissing} 次刻度没出现）· 季末成就均 ${A[k].season.achAtEnd}/9 · 结局 ${A[k].season.endings.join('、')}` : ''));

// ---------- B. 07 ----------
const WEAK = /弱点|猜|藏|看不出|怕什么|怕啥|描述|线索|提示/;
const CLEV = /巧妙|判定|凭什么|打分|评分|公式|加值|算的|咋算|怎么算/;
const B = {};
for (const [k, files] of Object.entries({ clue: ['07-clue', '07-clue-b'], noclue: ['07-noclue', '07-noclue-b'] })) {
  const ss = sessionsOf(...files); if (!ss.length) continue;
  const gs = ss.flatMap(s => s.games), st = gs.flatMap(g => g.steps), m = gs.map(g => g.result.metrics);
  const stepConf = st.filter(x => x.confused), conf = gs.map(g => g.interview.confusing || '');
  B[k] = { games: gs.length, fun: avg(gs.map(g => +g.interview.fun).filter(x => x)), again: avg(gs.map(g => +g.interview.again).filter(x => x)), win: avg(gs.map(g => g.result.win ? 1 : 0)),
    wantNextG1: pct(gs.filter(g => g.gameNo === 1 && g.interview.wantNext === true).length, gs.filter(g => g.gameNo === 1).length),
    stepConfused: avg([stepConf.length / st.length]), stepConfWeak: avg([stepConf.filter(x => WEAK.test(x.confused)).length / st.length]), stepConfClev: avg([stepConf.filter(x => CLEV.test(x.confused)).length / st.length]),
    interviewWeak: gs.filter((g, i) => WEAK.test(conf[i]) && !CLEV.test(conf[i])).length, interviewClev: gs.filter((g, i) => CLEV.test(conf[i])).length,
    plays: m.reduce((s, x) => s + x.plays, 0), weakHit: m.reduce((s, x) => s + x.weakHit, 0), clev0: m.reduce((s, x) => s + x.clev0, 0), clueHit: m.reduce((s, x) => s + (x.clueHit || 0), 0), clueRooms: m.reduce((s, x) => s + (x.clueRooms || 0), 0),
    avgClev: avg(m.map(x => x.avgClev).filter(x => x != null)), freePlans: avg(m.map(x => x.freePlans || 0)) };
}
if (B.clue && B.noclue) {
  B.test = { interviewWeak_p: fisher(B.clue.interviewWeak, B.clue.games - B.clue.interviewWeak, B.noclue.interviewWeak, B.noclue.games - B.noclue.interviewWeak),
    interviewClev_p: fisher(B.clue.interviewClev, B.clue.games - B.clue.interviewClev, B.noclue.interviewClev, B.noclue.games - B.noclue.interviewClev),
    weakHit_p: fisher(B.clue.weakHit, B.clue.plays - B.clue.weakHit, B.noclue.weakHit, B.noclue.plays - B.noclue.weakHit) };
}
out.B = B;
console.log('\n## B. 07 线索必现');
console.log(table(Object.entries(B).filter(([k]) => k !== 'test').map(([k, v]) => ({ 条件: k, 局数: v.games, 好玩: v.fun, 想再来: v.again, 胜率: v.win, 第1局后想继续: v.wantNextG1, 每步困惑: v.stepConfused, '每步困惑·弱点': v.stepConfWeak, '每步困惑·巧妙度': v.stepConfClev,
  '访谈最困惑=弱点要猜': pct(v.interviewWeak, v.games), '访谈最困惑=巧妙度': pct(v.interviewClev, v.games), 命中弱点的出招: pct(v.weakHit, v.plays), '巧妙度0': pct(v.clev0, v.plays), 用了线索那招: pct(v.clueHit, v.clueRooms), 平均巧妙度: v.avgClev }))));
if (B.test) console.log('Fisher p：', B.test);

// ---------- C. 04 ----------
const PICK = /挑|选哪|哪几个|哪个|候选|示例|不知道.*选|该选/;
const C = {};
// v1（batch/pool）：步数上限 60，推荐组大量局被截断（见「未打完」列）且提示卡来回切；v2（b2/pool2）：上限 100、提示卡每单选定不可收回、格子满时推荐不带编号——以 v2 为准
for (const [k, files] of Object.entries({ 'v1·batch': ['04-batch', '04-batch-nov'], 'v1·pool': ['04-pool', '04-pool-nov'], 'v2·batch': ['04-b2', '04-b2-nov'], 'v2·pool': ['04-pool2', '04-pool2-nov'] })) {
  const ssAll = sessionsOf(...files); if (!ssAll.length) continue;
  const part = (ss, label) => {
    const gs = ss.flatMap(s => s.games), st = gs.flatMap(g => g.steps);
    const teach = st.filter(x => /订单（只有你看得见）/.test(x.screen));
    const conf = gs.map(g => g.interview.confusing || '');
    const g1 = gs.filter(g => g.gameNo === 1);
    return { 组: label, 局数: gs.length, 好玩: avg(gs.map(g => +g.interview.fun).filter(x => x)), 想再来: avg(gs.map(g => +g.interview.again).filter(x => x)), 第1局后想继续: pct(g1.filter(g => g.interview.wantNext === true).length, g1.length),
      平均星: avg(gs.map(g => g.result.score)), '教学步困惑率': avg([teach.filter(x => x.confused).length / Math.max(1, teach.length)]), '教学步·挑示例类困惑': avg([teach.filter(x => x.confused && PICK.test(x.confused)).length / Math.max(1, teach.length)]),
      '每单教学步数': avg([teach.length / Math.max(1, gs.length * 5)]), 无效输出率: avg([st.filter(x => x.invalid).length / Math.max(1, st.length)]), '首个决策(估算秒)': avg(g1.map(g => g.firstDecisionSec).filter(x => x != null)),
      未打完的局: pct(gs.filter(g => (g.result.metrics.levels || []).length < 5).length, gs.length), '提示卡操作/局': avg(gs.map(g => g.steps.filter(x => /^h\d$/.test(x.action)).length)),
      '访谈最困惑=挑示例': pct(conf.filter(x => PICK.test(x)).length, gs.length), 切到全部候选的单数: gs.reduce((s, g) => s + (g.result.metrics.levels || []).filter(l => l.switchedAll).length, 0) };
  };
  const nov = ssAll.filter(s => s.persona === 'newbie' || s.persona === 'impatient');
  C[k] = { all: part(sessionsOf(files[0]), k + '·5人设'), novice: part(nov, k + '·新手+急躁（两批）'), newbie: part(ssAll.filter(s => s.persona === 'newbie'), k + '·新手') };
}
out.C = C;
console.log('\n## C. 04 推荐 4 个 vs 全部候选');
console.log(table(Object.values(C).flatMap(v => [v.all, v.novice, v.newbie])));
fs.writeFileSync(path.join(ROOT, 'research/data/r4-analysis.json'), JSON.stringify(out, null, 1));
console.log('\nsaved research/data/r4-analysis.json');
