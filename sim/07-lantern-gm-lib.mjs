// 「一盏灯下」模拟共用：玩家画像（脚本）+ 一局的异步对局循环（本地 GM 与云端 GM 共用）
import { RNG, require } from './lib.mjs';
export const L = require('../prototypes/07-lantern-gm/logic.js');

export const SEC_PER_ROOM = 45, SEC_PER_EXTRA = 15, SEC_PER_SETTING = 25;

// 玩家对房间弱点的"感知"：描述里有暗示，真人能读出一部分；已揭示/已观察到的忌讳一定知道
export function perceive(s, rng, pW, pR) {
  const r = s.room;
  if (!r._p) r._p = { w: r.weak.filter(() => rng() < pW), r: r.resist.filter(() => rng() < pR) };
  const w = [...new Set([...r._p.w.filter(t => r.weak.includes(t)), ...r.revealed])];
  const rs = [...new Set([...r._p.r.filter(t => r.resist.includes(t)), ...(r.observedResist || [])])].filter(t => !w.includes(t) || (r.observedResist || []).includes(t));
  return { w, r: rs };
}
export function cardValue(s, c, w, rs) {
  if (c.fixedClev != null) return c.fixedClev;
  const m = c.tags.filter(t => w.includes(t)).length;
  return m + (c.item && m ? 1 : 0) - c.tags.filter(t => rs.includes(t)).length - (c.tags[0] === s.lastTag && m ? 1 : 0);
}
const bestVal = (s, w, rs) => Math.max(...s.cards.map(c => cardValue(s, c, w, rs)));

export const sensibleRetreat = s => s.hp <= 3 || s.oil < L.returnCost(s) + 1 || (s.depth >= 5 && s.hp <= 4);
const boldRetreat = s => s.hp <= 2 || s.oil < L.returnCost(s);
// 会用设定的玩家：手里有伏笔/退路时敢往下冲（风险结构被设定改变后的理性反应）
export const smartRetreat = s => {
  const rc = L.returnCost(s);
  if (s.oil < rc + 1 || s.hp <= 2) return true;
  if (s.foreshadow || (s.routeCost != null && s.hp >= 5)) return s.hp <= 3 && !s.ward;
  return s.hp <= 3 || (s.depth >= 5 && s.hp <= 4);
};

// 玩家能看到的"陈旧"信息：本局已立的 + （model/cloud GM）笔记本里"连着两局都用"的
function visibleStaleKeys(s) {
  const k = new Set(s.settingLog.map(x => x.key));
  if (s.mem) for (const x of L.habitKeys(s.mem)) k.add(x); // 笔记本上写着"你连着两局都用"
  return k;
}
const SUG = L.SUGGEST;

/** 情境型设定选择：返回按优先级排序的候选文本（只用玩家看得到的信息：卡牌、资源、揭示的弱点、GM 笔记本） */
export const DEFAULT_ORDER = ['swap', 'foreshadow', 'rewrite', 'ward', 'route', 'shortcut', 'cache', 'rewrite0'];
export function smartCandidates(s, w, rs, order = DEFAULT_ORDER) {
  const cur = bestVal(s, w, rs), rc = L.returnCost(s), relic = s.room.relic, out = [];
  const stale = visibleStaleKeys(s);
  const fresh = (kind, tag) => !stale.has(L.settingKey(kind, tag));
  const heldTags = [...new Set(s.items.flatMap(i => L.ITEMS[i].tags))];
  const R = {
    // 危急：黑暗/残血且没好卡 → 用代价换确定性
    swap: () => {
      if (relic || !(L.isDark(s) || s.hp <= 3) || cur >= 2) return;
      const c2 = s.oil >= rc + 2 ? 'oil' : s.treasure >= 6 ? 'treasure' : s.items.length >= 2 ? 'item' : s.hp >= 3 ? 'hp' : null;
      return c2 && SUG.swap[c2];
    },
    // 早期：埋伏笔（决定冲遗物）
    foreshadow: () => {
      if (relic || s.foreshadow || s.depth > 3 || s.hp < 6) return;
      const tags = Object.keys(SUG.foreshadow).sort((a, b) => (heldTags.includes(b) - heldTags.includes(a)));
      for (const t of tags) if (fresh('foreshadow', t)) return SUG.foreshadow[t];
    },
    // 没好卡：改写弱点（只用背包里有配套物品的标签）
    rewrite: () => {
      if (cur >= 2) return;
      for (const t of Object.keys(SUG.rewrite)) if (!rs.includes(t) && heldTags.includes(t) && fresh('rewrite', t)) return SUG.rewrite[t];
    },
    // 有伏笔、状态好 → 走捷径直扑遗物
    shortcut: () => (fresh('shortcut') && !relic && s.foreshadow && !s.shortcutUsed && s.depth >= 2 && s.depth + 2 <= L.CFG.floors && s.hp >= 6 && s.oil >= rc + 4) ? SUG.shortcut : null,
    // 没好卡、还没有护身 → 护身
    ward: () => (fresh('ward') && !s.ward && cur < 2 && s.depth >= 2) ? SUG.ward : null,
    // 深层：留退路
    route: () => (fresh('route') && !relic && s.depth >= 4 && s.routeCost == null && (s.foreshadow || s.oil < rc + 3)) ? SUG.route : null,
    // 缺资源：补给
    cache: () => fresh('cache') && (s.hp <= 4 || s.oil <= rc + 1 || (s.foreshadow && s.depth >= 3 && s.oil <= rc + 3)) ? SUG.cache : null,
    // 实在没好卡：改写成没有配套物品的弱点（巧妙度 1）
    rewrite0: () => { if (cur >= 1) return; for (const t of Object.keys(SUG.rewrite)) if (!rs.includes(t) && fresh('rewrite', t)) return SUG.rewrite[t]; },
  };
  for (const k of order) { const x = R[k](); if (x && !out.includes(x)) out.push(x); }
  return out;
}
const useless = e => (e.kind === 'rewrite' && e.cardClev <= 0) || (e.kind === 'cache' && !e.amount) || (e.kind === 'ward' && !e.wards);

export const PROFILES = {
  random:     { desc: '随机选卡，15% 概率随时撤退', plan: 'random', retreat: (s, rng) => rng() < 0.15 },
  brute:      { desc: '永远硬闯，HP/油不够才撤', plan: 'force', retreat: sensibleRetreat },
  noset:      { desc: '读出 60% 弱点、选最巧的卡、合理撤退，从不立设定', pW: .6, pR: .5, retreat: sensibleRetreat },
  nosetBold:  { desc: '同 noset，但只在 HP≤2/油不够回程时撤（不立设定里的最强撤退策略）', pW: .6, pR: .5, retreat: boldRetreat },
  smart:      { desc: '情境型：按局势选设定类型（危急→换代价、早期→伏笔、没好卡→改写弱点、深层缺油→退路…），避开看得见的陈旧设定', pW: .6, pR: .5, set: 'smart', retreat: smartRetreat },
  smartDive:  { desc: '情境型·冲遗物：伏笔优先，其次危急换代价/护身/退路（看局势，但目标是遗物）', pW: .6, pR: .5, set: 'smart', order: ['foreshadow', 'swap', 'ward', 'route', 'rewrite', 'cache', 'rewrite0'], retreat: smartRetreat },
  trickRewrite: { desc: '一招鲜：没好卡时永远立"这里有一条地下河"', pW: .6, pR: .5, set: 'fixed', text: SUG.rewrite.water, retreat: smartRetreat },
  trickSwap:  { desc: '一招鲜：没好卡时永远"硬扛过去，受点伤也认了"（换代价·生命）', pW: .6, pR: .5, set: 'fixed', text: SUG.swap.hp, retreat: smartRetreat },
  formula:    { desc: '固定套路：每局按同一顺序立 伏笔·光 → 护身 → 退路（不看局势，只要有灵感就立）', pW: .6, pR: .5, set: 'formula', seq: [SUG.foreshadow.light, SUG.ward, SUG.route], retreat: smartRetreat },
  randomSet:  { desc: '一有灵感就随机点一条建议设定', pW: .6, pR: .5, set: 'random', retreat: smartRetreat },
  learner:    { desc: '学习型：第 1 局用一招鲜（地下河）；若上一局被判"陈旧"或得分<12，下一局改用情境型', pW: .6, pR: .5, set: 'learn', text: SUG.rewrite.water, retreat: smartRetreat },
  oracle:     { desc: '全知 + 情境型设定（上限）', pW: 1, pR: 1, set: 'smart', retreat: smartRetreat },
  cautious:   { desc: 'smart，第 3 层后必撤', pW: .6, pR: .5, set: 'smart', retreat: s => s.depth >= 3 || sensibleRetreat(s) },
  aggressive: { desc: 'smart，绝不撤退直到遗物', pW: .6, pR: .5, set: 'smart', retreat: () => false },
  explorer:   { desc: 'smart + 没把握(最佳卡<2)时先观察(1 油)', pW: .6, pR: .5, set: 'smart', observe: true, retreat: smartRetreat },
};
for (let n = 3; n <= 6; n++) PROFILES['fixed' + n] = { desc: `smart 打法，第 ${n} 层后撤退`, sweep: true, pW: .6, pR: .5, set: 'smart', retreat: s => s.depth >= n };

/**
 * 一局。gm = { name:'rule'|'model'|'cloud', memory, judge?(s,plan)->Promise<judge>, compile?(s,text)->Promise<effect> }
 * learnState：学习型画像的跨局状态（会被修改）
 */
export async function playGame(prof, seed, gm, learnState = {}) {
  const s = L.newGame(seed, { gm: gm.name, memory: gm.memory, clueRate: gm.clueRate });
  const rng = RNG.make((seed ^ 0x9e3779b9) >>> 0);
  let extras = 0, setSec = 0, guard = 0, wentDark = false, observes = 0;
  const effects = [];
  const judge = gm.judge || (async (st, plan) => L.localJudge(st, plan));
  const compile = gm.compile || (async (st, text) => L.localSetting(st, text));
  const mode = prof.set === 'learn' ? (learnState.switched ? 'smart' : 'fixed') : prof.set;
  while (!s.over && guard++ < 60) {
    if (s.phase === 'between') { if (prof.retreat(s, rng)) L.retreat(s); else L.descend(s); continue; }
    if (s.room.relic && s.history.length && s.history[s.history.length - 1].depth === s.depth && s.hp <= 3) { L.retreat(s); continue; }
    if (s.items.includes('oil') && s.oil <= 2) L.refill(s);
    let w = [], rs = [];
    if (prof.perceiveFn) ({ w, r: rs } = prof.perceiveFn(s, rng)); else if (prof.pW != null) ({ w, r: rs } = perceive(s, rng, prof.pW, prof.pR));
    if (prof.observe === true && !s.observedHere && s.oil > L.returnCost(s) + 1 && bestVal(s, w, rs) < 2) {
      L.observe(s); extras++; observes++; ({ w, r: rs } = prof.perceiveFn ? prof.perceiveFn(s, rng) : perceive(s, rng, prof.pW, prof.pR));
    }
    // ---- 立设定 ----
    if (mode && L.canSet(s)) {
      let cands = [];
      if (mode === 'smart') cands = smartCandidates(s, w, rs, prof.order);
      else if (mode === 'fixed') { if (bestVal(s, w, rs) < 2) cands = [prof.text]; }
      else if (mode === 'random') cands = [rng.pick(L.settingCards(s)).name];
      else if (mode === 'formula') { const x = prof.seq[s.settingLog.length]; if (x) cands = [x]; }
      const tries = gm.name === 'cloud' ? 1 : 3;
      for (const text of cands.slice(0, tries)) {
        const e = await compile(s, text);
        if (mode === 'smart' && useless(e)) continue; // 看到预览没用 → 取消（不花灵感）
        const before = { hp: s.hp, oil: s.oil, treasure: s.treasure, depth: s.depth };
        const res = L.applySetting(s, e); extras++; setSec += SEC_PER_SETTING;
        effects.push({ kind: e.kind, key: e.key, stale: e.stale, novelty: e.novelty, depth: before.depth, src: e.src || 'local' });
        break;
      }
      if (s.over || s.phase !== 'room') continue;
      if (prof.perceiveFn) ({ w, r: rs } = prof.perceiveFn(s, rng)); else if (prof.pW != null) ({ w, r: rs } = perceive(s, rng, prof.pW, prof.pR));
    }
    s._dec = (s._dec || 0) + 1; if (!w.length) s._blind = (s._blind || 0) + 1;
    if (prof.observe === 'blind' && !w.length && !s.observedHere && s.oil > L.returnCost(s) + 1) { L.observe(s); extras++; observes++; ({ w, r: rs } = prof.perceiveFn(s, rng)); }
    const c = prof.planFn ? prof.planFn(s, w, rs) : prof.plan === 'random' ? rng.pick(s.cards) : prof.plan === 'force' ? (s.cards.find(c => c.id === 'g_force') || s.cards[0]) : L.bestCard(s, w, rs);
    const j = c.fixedClev != null ? L.localJudge(s, c) : await judge(s, c);
    if (L.isDark(s)) wentDark = true;
    L.resolve(s, j, c);
  }
  const plays = s.history.filter(h => h.cleverness != null);
  return {
    seed, blind: s._blind || 0, decisions: s._dec || 0, score: s.score, alive: s.alive, depth: s.depth, relic: s.relic, outcome: s.outcome, turns: s.turns, capped: guard >= 60,
    minutes: (s.turns * SEC_PER_ROOM + extras * SEC_PER_EXTRA + setSec) / 60, wentDark, observes, effects,
    sets: effects.length, staleSeen: effects.some(e => e.stale > 0), gmEvents: s.gmEvents.slice(),
    clev: plays.map(h => h.cleverness), tiers: plays.map(h => h.tier), settingPlays: plays.filter(h => h.setting).map(h => h.tier),
    endState: s,
  };
}
