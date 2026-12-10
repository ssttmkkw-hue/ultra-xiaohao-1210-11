// 「一盏灯下」无头模拟：多种玩家画像 × 多局，统计存活/深度/财宝/撤退层/灯油约束/局长/本地 GM 多样性
import { RNG, summary, winCI, entropy, counts, hist, saveData, table, require, mean } from './lib.mjs';
const L = require('../prototypes/07-lantern-gm/logic.js');

const N = Number(process.env.N || 2000);
const SEC_PER_ROOM = 45, SEC_PER_EXTRA = 15; // 真人每间房间约 45s（读描述+想方案+看结果），立设定/观察每次 +15s

// 玩家对房间弱点的"感知"：描述里有暗示，真人能读出一部分
function perceive(s, rng, pW, pR) {
  const r = s.room;
  if (!r._p) r._p = { w: r.weak.filter(() => rng() < pW), r: r.resist.filter(() => rng() < pR) };
  const w = [...new Set([...r._p.w, ...r.revealed, ...r.weak.filter(t => r.settings.length && r.revealed.includes(t))])];
  return { w, r: r._p.r };
}
function cardValue(s, c, w, rs) {
  const m = c.tags.filter(t => w.includes(t)).length;
  return m + (c.item && m ? 1 : 0) - c.tags.filter(t => rs.includes(t)).length - (c.tags[0] === s.lastTag && m ? 1 : 0);
}
function smartSetting(s, w, rs) {
  if (!L.canSet(s)) return null;
  const cards = L.settingCards(s);
  if (s.hp <= 3) { const c = cards.find(c => c.gainHp); if (c) return c.id; }
  if (s.oil <= L.returnCost(s) + 1) { const c = cards.find(c => c.gainOil); if (c) return c.id; }
  const cur = Math.max(...s.cards.map(c => cardValue(s, c, w, rs)));
  if (cur >= 2) return null;
  let best = null, bv = cur;
  for (const sc of cards) {
    if (!sc.addWeak) continue;
    const v = Math.max(...s.cards.map(c => cardValue(s, c, [...w, sc.addWeak], rs)));
    if (v > bv) { bv = v; best = sc.id; }
  }
  return best;
}
const sensibleRetreat = s => s.hp <= 3 || s.oil < Math.ceil((s.depth + 1) / L.CFG.returnOilPer) + 1 || (s.depth >= 5 && s.hp <= 4);

const PROFILES = {
  random:     { desc: '随机选卡，15% 概率随时撤退', plan: (s, rng) => rng.pick(s.cards), retreat: (s, rng) => rng() < 0.15 },
  brute:      { desc: '永远硬闯，HP/油不够才撤', plan: s => s.cards.find(c => c.id === 'g_force'), retreat: sensibleRetreat },
  reader:     { desc: '典型玩家：读出 60% 弱点，选最巧的卡，会用灵感，合理撤退', pW: .6, pR: .5, plan: 'best', set: 'smart', retreat: sensibleRetreat },
  oracle:     { desc: '全知贪心：知道全部弱点/反效果，合理撤退（上限）', pW: 1, pR: 1, plan: 'best', set: 'smart', retreat: sensibleRetreat },
  cautious:   { desc: '保守：reader 打法，第 3 层后必撤', pW: .6, pR: .5, plan: 'best', set: 'smart', retreat: s => s.depth >= 3 || sensibleRetreat(s) },
  aggressive: { desc: '激进：reader 打法，绝不撤退直到遗物', pW: .6, pR: .5, plan: 'best', set: 'smart', retreat: () => false },
  noset:      { desc: '对照：reader 打法但从不立设定', pW: .6, pR: .5, plan: 'best', set: null, retreat: sensibleRetreat },
  inspired:   { desc: '灵感狂用：一有灵感就立随机设定', pW: .6, pR: .5, plan: 'best', set: 'spam', retreat: sensibleRetreat },
  bold:       { desc: '大胆：reader 打法，只在 HP≤2 或油不够回程时撤（含遗物厅失败后）', pW: .6, pR: .5, plan: 'best', set: 'smart', retreat: s => s.hp <= 2 || s.oil < Math.ceil((s.depth + 1) / L.CFG.returnOilPer), relicRetreat: s => s.hp <= 3 },
  explorer:   { desc: '探索型：没把握(最佳卡<2)时先观察(1 油)再选', pW: .6, pR: .5, plan: 'best', set: 'smart', observe: true, retreat: sensibleRetreat }
};
for (let n = 1; n <= 7; n++) PROFILES['fixed' + n] = { desc: `reader 打法，第 ${n} 层后撤退`, sweep: true, pW: .6, pR: .5, plan: 'best', set: 'smart', retreat: s => s.depth >= n };

function play(prof, seed) {
  const s = L.newGame(seed), rng = RNG.make(seed ^ 0x9e3779b9);
  let extras = 0, guard = 0, wentDark = false, sets = 0, observes = 0;
  const comments = [], outcomes = [];
  while (!s.over && guard++ < 60) {
    if (s.phase === 'between') {
      if (prof.retreat(s, rng)) L.retreat(s); else L.descend(s);
      continue;
    }
    // room
    if (s.room.relic && s.history.length && s.history[s.history.length - 1].depth === s.depth && prof.relicRetreat && prof.relicRetreat(s)) { L.retreat(s); continue; }
    if (s.items.includes('oil') && s.oil <= 2) { L.refill(s); }
    let w = [], rs = [];
    if (prof.pW != null) ({ w, r: rs } = perceive(s, rng, prof.pW, prof.pR));
    if (prof.observe && !s.observedHere && s.oil > L.returnCost(s) + 1 && Math.max(...s.cards.map(c => cardValue(s, c, w, rs))) < 2) {
      L.observe(s); extras++; observes++; ({ w, r: rs } = perceive(s, rng, prof.pW, prof.pR)); rs = [...new Set([...rs, ...s.room.resist])];
    }
    let setId = null;
    if (prof.set === 'smart') setId = smartSetting(s, w, rs);
    if (prof.set === 'spam' && L.canSet(s)) setId = rng.pick(L.settingCards(s)).id;
    if (setId) {
      const r = L.applySetting(s, L.localSetting(s, setId)); extras++; sets++;
      if (s.over || s.phase !== 'room') continue;
      ({ w, r: rs } = perceive(s, rng, prof.pW ?? 0, prof.pR ?? 0));
    }
    const c = prof.plan === 'best' ? L.bestCard(s, w, rs) : prof.plan(s, rng);
    const j = L.localJudge(s, c);
    comments.push(j.comment); outcomes.push(j.outcomes.full);
    if (L.isDark(s)) wentDark = true;
    L.resolve(s, j, c);
    if (L.isDark(s) && !s.over) wentDark = true;
  }
  const lastFx = s.history.filter(h => h.cleverness != null);
  return {
    score: s.score, alive: s.alive, depth: s.depth, relic: s.relic, outcome: s.outcome, turns: s.turns, capped: guard >= 60,
    minutes: (s.turns * SEC_PER_ROOM + extras * SEC_PER_EXTRA) / 60, wentDark, sets, observes,
    retreatAt: s.alive && !s.relic ? s.depth : null, oilEnd: s.oil, hpEnd: s.hp, treasure: s.treasure,
    clev: lastFx.map(h => h.cleverness), tiers: lastFx.map(h => h.tier), comments, outcomes, persona: s.persona
  };
}

function runAll(label) {
  const rows = [], data = {};
  for (const [name, prof] of Object.entries(PROFILES)) {
    const games = [];
    for (let i = 0; i < N; i++) games.push(play(prof, 70000 + i));
    const alive = games.filter(g => g.alive).length, relic = games.filter(g => g.relic).length;
    const sc = games.map(g => g.score), mins = games.map(g => g.minutes);
    const clev = games.flatMap(g => g.clev), tiers = games.flatMap(g => g.tiers);
    data[name] = {
      desc: prof.desc, n: N, survival: +(alive / N).toFixed(3), survivalCI: winCI(alive, N), relicRate: +(relic / N).toFixed(3),
      score: summary(sc), depth: summary(games.map(g => g.depth)), minutes: summary(mins.map(x => +x.toFixed(2))),
      retreatHist: counts(games.map(g => g.retreatAt).filter(x => x != null)), deathDepth: counts(games.filter(g => !g.alive).map(g => g.depth)),
      darkRate: +(games.filter(g => g.wentDark).length / N).toFixed(3), capped: games.filter(g => g.capped).length,
      cleverness: counts(clev), tiers: counts(tiers), setsPerGame: +mean(games.map(g => g.sets)).toFixed(2),
      scoreHist: hist(sc, 10)
    };
    rows.push({ 画像: name, 存活: (alive / N * 100).toFixed(1) + '%', 遗物: (relic / N * 100).toFixed(1) + '%', 均分: mean(sc).toFixed(1), 中位分: data[name].score.p50,
      均深: mean(games.map(g => g.depth)).toFixed(2), 灯灭局: (data[name].darkRate * 100).toFixed(0) + '%', 分钟: mean(mins).toFixed(1),
      全成功: ((tiers.filter(t => t === 'full').length / tiers.length) * 100).toFixed(0) + '%' });
    if (name === 'reader') {
      const all = games.flatMap(g => g.comments), outs = games.flatMap(g => g.outcomes);
      data.diversity = { commentEntropy: entropy(all), distinctComments: new Set(all).size, outcomeEntropy: entropy(outs), distinctOutcomes: new Set(outs).size,
        personas: counts(games.map(g => g.persona)), clevernessEntropy: entropy(clev) };
    }
  }
  console.log(`\n### ${label}（每画像 ${N} 局）\n` + table(rows));
  return { rows, data };
}

// ---- 单独实验：同一方案在不同房间的判定分布（AI 判定不是固定套路的佐证） ----
function judgeSpread() {
  const out = {};
  for (const plan of ['g_force', 'i_bread', 'i_mirror', 'i_bell']) {
    const cs = [];
    for (let i = 0; i < 500; i++) {
      const s = L.newGame(900 + i);
      const item = plan.slice(2);
      if (plan.startsWith('i_') && !s.items.includes(item)) s.items[0] = item;
      const c = plan === 'g_force' ? { tags: ['force'], text: '硬闯', item: null } : { tags: L.ITEMS[item].tags, text: 'x', item };
      cs.push(L.localJudge(s, c).cleverness);
    }
    out[plan] = counts(cs);
  }
  return out;
}

const tag = process.env.TAG || 'final';
const res = runAll(`结果 [${tag}] CFG=${JSON.stringify({ startOil: L.CFG.startOil, startHp: L.CFG.startHp, baseDc: L.CFG.baseDc, bonus: L.CFG.bonus })}`);
const spread = judgeSpread();
console.log('\n同一方案在 500 个随机房间里的巧妙度分布：', JSON.stringify(spread));
console.log('\n本地 GM 多样性：', JSON.stringify(res.data.diversity));
let prev = {};
try { prev = JSON.parse((await import('node:fs')).readFileSync(new URL('../research/data/07-lantern-gm.json', import.meta.url))); } catch (e) {}
const out = { when: new Date().toISOString(), N, CFG: L.CFG, profiles: res.data, table: res.rows, judgeSpread: spread, before: prev.before || null };
if (process.env.SAVE_BEFORE) out.before = { CFG: L.CFG, table: res.rows };
saveData('07-lantern-gm.json', out);
