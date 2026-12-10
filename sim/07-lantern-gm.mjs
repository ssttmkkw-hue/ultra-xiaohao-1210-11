// 「一盏灯下」v2 无头模拟：
//  (1) 画像总表（rule GM，单局，N 局/画像）
//  (2) A/B：rule GM vs model GM（玩家建模，跨局记忆），同一批画像 × 同一批种子，连续 5 局
//      指标：均分/胜率、立设定 vs 不立差距、设定多样性（熵）、"同一招重复"的收益、学习型画像第 2 局是否改策略
// 输出 research/data/07-lantern-gm.json（画像总表）与 research/data/07-lantern-gm-ab.json（A/B，云端部分由 -cloud 脚本合并）
import fs from 'node:fs';
import { summary, winCI, entropy, counts, saveData, table, mean, sd, ROOT } from './lib.mjs';
import { L, PROFILES, playGame } from './07-lantern-gm-lib.mjs';

const N = Number(process.env.N || 2000);          // 总表每画像局数
const SESS = Number(process.env.SESS || 400);     // A/B 每画像会话数
const GAMES = Number(process.env.GAMES || 5);     // 每会话连续局数
export const WIN = g => g.alive && (g.relic || g.score >= 15); // "赢"：活着回来且（拿到遗物或得分≥15）

function agg(games) {
  const sc = games.map(g => g.score), n = games.length, wins = games.filter(WIN).length;
  const effs = games.flatMap(g => g.effects);
  const tiers = games.flatMap(g => g.tiers);
  return {
    n, score: +mean(sc).toFixed(2), sd: +sd(sc).toFixed(2), se: +(sd(sc) / Math.sqrt(n)).toFixed(2), median: summary(sc).p50,
    win: +(wins / n).toFixed(3), winCI: winCI(wins, n), survival: +(games.filter(g => g.alive).length / n).toFixed(3), relic: +(games.filter(g => g.relic).length / n).toFixed(3),
    depth: +mean(games.map(g => g.depth)).toFixed(2), minutes: +mean(games.map(g => g.minutes)).toFixed(2),
    full: +(tiers.filter(t => t === 'full').length / Math.max(1, tiers.length)).toFixed(3),
    setsPerGame: +mean(games.map(g => g.sets)).toFixed(2),
    kindEntropy: effs.length ? entropy(effs.map(e => e.kind)) : 0, keyEntropy: effs.length ? entropy(effs.map(e => e.key)) : 0,
    distinctKeys: new Set(effs.map(e => e.key)).size, kinds: counts(effs.map(e => e.kind)),
    staleRate: effs.length ? +(effs.filter(e => e.stale > 0).length / effs.length).toFixed(3) : 0,
    noveltyRate: effs.length ? +(effs.filter(e => e.novelty).length / effs.length).toFixed(3) : 0,
    settingCardFull: (() => { const t = games.flatMap(g => g.settingPlays); return t.length ? +(t.filter(x => x === 'full').length / t.length).toFixed(3) : null; })(),
    gmEvents: counts(games.flatMap(g => g.gmEvents.map(e => e.split(':')[0]))),
  };
}
const strip = g => { const { endState, ...rest } = g; return rest; };

// ---------- (1) 画像总表：rule GM，单局 ----------
async function overview() {
  const rows = [], data = {};
  for (const [name, prof] of Object.entries(PROFILES)) {
    if (name === 'learner') continue;
    const games = [];
    for (let i = 0; i < N; i++) games.push(strip(await playGame(prof, 70000 + i, { name: 'rule' })));
    const a = agg(games);
    data[name] = { desc: prof.desc, ...a, deathDepth: counts(games.filter(g => !g.alive).map(g => g.depth)), darkRate: +(games.filter(g => g.wentDark).length / N).toFixed(3), capped: games.filter(g => g.capped).length };
    rows.push({ 画像: name, 存活: (a.survival * 100).toFixed(1) + '%', 遗物: (a.relic * 100).toFixed(1) + '%', 胜率: (a.win * 100).toFixed(1) + '%', 均分: a.score, 中位分: a.median,
      均深: a.depth, 设定次数: a.setsPerGame, 分钟: a.minutes });
  }
  console.log(`\n### 画像总表（rule GM，每画像 ${N} 局）\n` + table(rows));
  return { rows, data };
}

// ---------- (2) A/B：rule vs model，连续 GAMES 局 ----------
const AB_PROFILES = ['noset', 'nosetBold', 'smart', 'smartDive', 'trickRewrite', 'trickSwap', 'formula', 'randomSet', 'learner'];
export async function runSession(profName, gmName, seed0, games, gmHooks = {}) {
  const prof = PROFILES[profName];
  let memory = null; const learn = {}; const out = [];
  for (let g = 0; g < games; g++) {
    const r = await playGame(prof, seed0 + g * 7919, { name: gmName, memory, ...gmHooks }, learn);
    r.gameNo = g + 1; r.learnerMode = prof.set === 'learn' ? (learn.switched ? 'smart' : 'fixed') : null;
    if (gmName !== 'rule') memory = L.updateMemory(memory, r.endState);
    if (prof.set === 'learn' && !learn.switched && (r.staleSeen || r.score < 12)) { learn.switched = true; learn.switchedAfter = g + 1; learn.reason = r.staleSeen ? 'stale' : 'lowScore'; }
    out.push(strip(r));
  }
  return { games: out, learn };
}
async function ab() {
  const res = {}, rows = [];
  for (const gm of ['rule', 'model']) {
    res[gm] = {};
    for (const p of AB_PROFILES) {
      const sessions = [];
      for (let i = 0; i < SESS; i++) sessions.push(await runSession(p, gm, 500000 + i * 101, GAMES));
      const all = sessions.flatMap(s => s.games);
      const byGame = []; for (let g = 1; g <= GAMES; g++) byGame.push(agg(all.filter(x => x.gameNo === g)));
      res[gm][p] = { desc: PROFILES[p].desc, all: agg(all), byGame: byGame.map(b => ({ score: b.score, win: b.win, staleRate: b.staleRate, setsPerGame: b.setsPerGame })) };
      if (p === 'learner') {
        const sw = sessions.filter(s => s.learn.switched);
        const g2 = sessions.map(s => s.games[1]);
        const g2sw = sessions.filter(s => s.learn.switchedAfter === 1).map(s => s.games[1]);
        const g2keep = sessions.filter(s => !s.learn.switched || s.learn.switchedAfter > 1).map(s => s.games[1]);
        res[gm][p].learning = {
          switchedBy2: +(sessions.filter(s => s.learn.switchedAfter === 1).length / SESS).toFixed(3),
          switchedEver: +(sw.length / SESS).toFixed(3), reasons: counts(sw.map(s => s.learn.reason)),
          g1Score: +mean(sessions.map(s => s.games[0].score)).toFixed(2), g2Score: +mean(g2.map(g => g.score)).toFixed(2),
          g2ScoreSwitched: +mean(g2sw.map(g => g.score)).toFixed(2), g2ScoreKept: g2keep.length ? +mean(g2keep.map(g => g.score)).toFixed(2) : null,
          g1ScoreOfSwitched: +mean(sessions.filter(s => s.learn.switchedAfter === 1).map(s => s.games[0].score)).toFixed(2),
        };
      }
      const a = res[gm][p].all;
      rows.push({ GM: gm, 画像: p, 均分: a.score + '±' + a.se, 胜率: (a.win * 100).toFixed(1) + '%', 遗物: (a.relic * 100).toFixed(1) + '%', 存活: (a.survival * 100).toFixed(1) + '%',
        设定次数: a.setsPerGame, 类型熵: a.kindEntropy, 设定种类: a.distinctKeys, 陈旧率: (a.staleRate * 100).toFixed(0) + '%', 第1局: res[gm][p].byGame[0].score, 第5局: res[gm][p].byGame[GAMES - 1].score });
    }
  }
  console.log(`\n### A/B：rule vs model（每画像 ${SESS} 会话 × ${GAMES} 局，同种子）\n` + table(rows));
  // 关键对比
  const key = {};
  for (const gm of ['rule', 'model']) {
    const R = res[gm], d = (a, b) => +(R[a].all.score - R[b].all.score).toFixed(2), dw = (a, b) => +((R[a].all.win - R[b].all.win) * 100).toFixed(1);
    key[gm] = {
      'smart-noset(分)': d('smart', 'noset'), 'smart-noset(胜率pp)': dw('smart', 'noset'),
      'smart-nosetBold(分)': d('smart', 'nosetBold'), 'smart-nosetBold(胜率pp)': dw('smart', 'nosetBold'),
      'trickRewrite-noset(分)': d('trickRewrite', 'noset'), 'trickSwap-noset(分)': d('trickSwap', 'noset'), 'formula-noset(分)': d('formula', 'noset'), 'randomSet-noset(分)': d('randomSet', 'noset'), 'smart-formula(分)': d('smart', 'formula'), 'smartDive-formula(分)': d('smartDive', 'formula'), 'smartDive-noset(分)': d('smartDive', 'noset'),
      'smart-trickRewrite(分)': d('smart', 'trickRewrite'), 'smart-trickSwap(分)': d('smart', 'trickSwap'),
      'trickRewrite 第1局→第5局': `${R.trickRewrite.byGame[0].score}→${R.trickRewrite.byGame[GAMES - 1].score}`,
      'formula 第1局→第5局': `${R.formula.byGame[0].score}→${R.formula.byGame[GAMES - 1].score}`,
      'smart 第1局→第5局': `${R.smart.byGame[0].score}→${R.smart.byGame[GAMES - 1].score}`,
    };
  }
  console.log('\n关键对比：'); console.table(key);
  return { res, rows, key };
}

const t0 = Date.now();
const ov = await overview();
const abRes = await ab();
console.log(`\n用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
saveData('07-lantern-gm.json', { when: new Date().toISOString(), version: 'v2', N, CFG: L.CFG, winDef: '活着回来且（拿到遗物或得分≥15）', profiles: ov.data, table: ov.rows,
  r1: 'research/data/07-lantern-gm-r1.json' });
// 合并进 A/B 文件（保留 -cloud 脚本写入的 cloud 部分）
let prev = {}; const abFile = ROOT + '/research/data/07-lantern-gm-ab.json';
try { prev = JSON.parse(fs.readFileSync(abFile, 'utf8')); } catch (e) {}
saveData('07-lantern-gm-ab.json', { ...prev, when: new Date().toISOString(), sess: SESS, games: GAMES, winDef: '活着回来且（拿到遗物或得分≥15）', profiles: AB_PROFILES,
  local: abRes.res, table: abRes.rows, key: abRes.key });
