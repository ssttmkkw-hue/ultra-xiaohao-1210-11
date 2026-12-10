// 07 一盏灯下 · 第四轮（评审 B）：信息结构——"每层描述里必有一条看得懂的线索指向隐藏弱点"
// (1) 审计：第三轮描述（v3b）里有多少层带着能对上弱点的线索词；第四轮补的线索句是否都含对应弱点的词、是否误含忌讳的词
// (2) 模拟：线索可见度（有线索句的层占比 clueRate = 0/25/50/75/100%）× 读懂率 pRead，对胜率、"不知道弱点只能猜"的比例（盲猜率，困惑的代理指标）的影响
// ⚠ 模拟里"玩家读懂线索"是假设出来的（pRead），它只能回答"如果线索被读懂，杠杆有多大"；线索是否真的被读懂要看 LLM/真人试玩（research/07-lantern-gm.md 第四轮）。
// 运行：node sim/07-lantern-gm-clues.mjs → research/data/07-lantern-gm-clues.json
import { saveData, table, mean, winCI } from './lib.mjs';
import { L, playGame, sensibleRetreat } from './07-lantern-gm-lib.mjs';

// ---------- (1) 审计 ----------
const all = L.ROOMS.concat(L.RELIC_ROOMS);
const audit = { rooms: all.length, v3Variants: 0, v3WithClue: 0, v3MisleadResist: 0, clueSentences: 0, clueOk: 0, clueHasResist: [], clueHasOther: [] };
for (const r of all) {
  for (const d of r.desc) {
    audit.v3Variants++;
    if (L.clueTagsIn(d, r.weak).length) audit.v3WithClue++;
    if (L.clueTagsIn(d, r.resist).length) audit.v3MisleadResist++;
  }
  for (const t of r.weak) {
    const c = L.CLUES[r.id]?.[t]; if (!c) continue;
    audit.clueSentences++;
    if (L.clueTagsIn(c, [t]).length) audit.clueOk++;
    const res = L.clueTagsIn(c, r.resist); if (res.length) audit.clueHasResist.push(`${r.id}.${t}:${res}`);
    const oth = L.clueTagsIn(c).filter(x => x !== t && !r.weak.includes(x)); if (oth.length) audit.clueHasOther.push(`${r.id}.${t}:${oth}`);
  }
}
audit.weakTotal = all.reduce((s, r) => s + r.weak.length, 0);
console.log('审计', audit);

// ---------- (2) 模拟 ----------
// 读描述的玩家：描述里有某弱点的线索词 → 以 pRead 读懂；没有 → 以 pGuess 碰巧猜到。忌讳只有观察后才知道（或 pR 碰巧避开）。
// free=true：知道弱点但手里没有对应的卡时，自己写一句只用这种做法的方案（网页允许自由输入；巧妙度最多 1）
const FREE_TEXT = { light: '把灯举高照过去', sound: '大喊一声', food: '扔点吃的引开它', climb: '找落脚点爬过去', talk: '开口和它谈谈', trick: '假装自己是这里的主人', fire: '点火烧过去', water: '泼水', holy: '念一段祷词驱邪', stealth: '屏住呼吸悄悄溜过去', force: '用肩膀撞开' };
const mkReader = (pRead, pGuess = 0.12, observe = false, free = false) => ({
  planFn: free ? (s, w, rs) => {
    const c = L.bestCard(s, w, rs), hit = c.fixedClev != null || c.tags.some(t => w.includes(t));
    const t = w.find(x => !rs.includes(x) && x !== s.lastTag) || w.find(x => !rs.includes(x));
    return hit || !t ? c : L.parseFreePlan(s, FREE_TEXT[t]);
  } : null,
  desc: `读描述：有线索读懂率 ${pRead}，无线索 ${pGuess}${observe ? '，什么都不知道时先观察' : ''}`,
  observe: observe ? 'blind' : false, retreat: sensibleRetreat,
  perceiveFn(s, rng) {
    const r = s.room;
    if (!r._q) { const seen = L.clueTagsIn(r.desc, r.weak); r._q = { w: r.weak.filter(t => rng() < (seen.includes(t) ? pRead : pGuess)), r: r.resist.filter(() => rng() < 0.3) }; }
    const w = [...new Set([...r._q.w, ...r.revealed])];
    const rs = [...new Set([...r._q.r, ...(r.observedResist || [])])].filter(t => !w.includes(t));
    return { w, r: rs };
  },
});
const WIN = g => g.alive && (g.relic || g.score >= 15);
const N = Number(process.env.N || 3000);
async function cell(prof, clueRate) {
  const gs = [];
  for (let i = 0; i < N; i++) gs.push(await playGame(prof, 90000 + i, { name: 'rule', clueRate }));
  const dec = gs.reduce((s, g) => s + g.decisions, 0), blind = gs.reduce((s, g) => s + g.blind, 0);
  const clev = gs.flatMap(g => g.clev);
  const wins = gs.filter(WIN).length;
  return { win: +(wins / N).toFixed(3), winCI: winCI(wins, N), relic: +(gs.filter(g => g.relic).length / N).toFixed(3), survival: +(gs.filter(g => g.alive).length / N).toFixed(3),
    blindRate: +(blind / dec).toFixed(3), clev: +mean(clev).toFixed(2), clev0: +(clev.filter(c => c === 0).length / clev.length).toFixed(3), observes: +mean(gs.map(g => g.observes)).toFixed(2), score: +mean(gs.map(g => g.score)).toFixed(1) };
}
const rows = [], data = {};
for (const [pName, prof] of [['读懂率 0.85', mkReader(0.85)], ['读懂率 0.5', mkReader(0.5)], ['读懂率 1.0', mkReader(1)], ['读懂率 0.85 + 盲时观察', mkReader(0.85, 0.12, true)], ['读懂率 0.85 + 没牌时自己写', mkReader(0.85, 0.12, false, true)], ['读懂率 0.5 + 没牌时自己写', mkReader(0.5, 0.12, false, true)]]) {
  for (const cr of [0, 0.25, 0.5, 0.75, 1]) {
    const c = await cell(prof, cr);
    data[`${pName}|${cr}`] = c;
    rows.push({ 玩家: pName, 线索可见度: cr * 100 + '%', 胜率: (c.win * 100).toFixed(1) + '%', 遗物: (c.relic * 100).toFixed(1) + '%', 存活: (c.survival * 100).toFixed(1) + '%', 盲猜率: (c.blindRate * 100).toFixed(1) + '%', 平均巧妙度: c.clev, '巧妙度0占比': (c.clev0 * 100).toFixed(1) + '%', 观察次数: c.observes, 均分: c.score });
  }
}
console.log(`\n### 线索可见度 × 读懂率（rule GM，不立设定，每格 ${N} 局）\n` + table(rows));
saveData('07-lantern-gm-clues.json', { note: '[模拟] 读懂率是假设；盲猜率 = 做决定时一个弱点都不知道的比例（"弱点要靠猜"的代理指标）', N, audit, rows, data });
