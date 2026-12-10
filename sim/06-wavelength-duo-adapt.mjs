// 06 默契频道 · 第五轮（round-4 评审待办 B）：自适应目标防锯齿——三种调整规则在搭档季 6 局里的比较（脚本画像，不测"好不好玩"）
//   every = 第四轮（每局都按本局得分调） · hys2 = 第五轮（连续两局同向才调，调后重计；网页默认） · win3 = 备选（最近 3 局对目标的平均差）
// 指标：P(赢|上局赢) vs P(赢|上局输)（锯齿 = 前者明显低于后者）、各局胜率、胜负交替率、目标变动次数、季末档位；第 1 局胜率（引导不受影响：第 1 局目标/频段在三种规则下完全相同）。
// 运行：node sim/06-wavelength-duo-adapt.mjs → research/data/06-wavelength-duo-adapt.json
import { saveData, table, require, mean } from './lib.mjs';
import { makePlayer, playGame } from './06-wavelength-duo.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');
const NS = Number(process.env.NS || 400), PERS = ['wen', 'yan', 'mo', 'jing'];
const rows = [], data = {};
for (const mode of ['every', 'hys2', 'win3']) for (const key of ['human', 'biased', 'precise', 'lazy', 'random']) {
  let ww = 0, wn = 0, lw = 0, ln = 0, alt = 0, pairs = 0, changes = 0; const winBy = Array.from({ length: 6 }, () => []), lvlEnd = [], goals = [];
  // 同种子配对：三种规则用同一批玩家画像种子与对局种子
  for (let s = 0; s < NS; s++) {
    const pseed = 91000 + s * 7919, pl = makePlayer(key, pseed); let M = null, prev = null, prevGoal = null;
    for (let g = 0; g < 6; g++) {
      const cfg = Object.assign({}, L.CFG_V4, { adaptMode: mode });
      const G = L.newGame({ seed: pseed + g * 31, persona: PERS[s % 4], cfg, model: M });
      playGame(G, pl);
      const w = !!G.result.win; winBy[g].push(w ? 1 : 0); goals.push(G.cfg.goal);
      if (prev != null) { pairs++; if (prev !== w) alt++; if (prev) { wn++; if (w) ww++; } else { ln++; if (w) lw++; } }
      if (prevGoal != null && (G.result.next.goal !== G.cfg.goal || G.result.next.lvl !== (M?.lvl || 1))) changes++;
      prev = w; prevGoal = G.cfg.goal; M = G.M;
    }
    lvlEnd.push(M.lvl || 1);
  }
  const d = { winByGame: winBy.map(a => +mean(a).toFixed(2)), win: +mean(winBy.flat()).toFixed(2), pWW: +(ww / wn).toFixed(2), pWL: +(lw / ln).toFixed(2), altRate: +(alt / pairs).toFixed(2), lvlEnd: +mean(lvlEnd).toFixed(2), goalMean: +mean(goals).toFixed(1) };
  data[mode + '·' + key] = d;
  rows.push({ 规则: mode, 画像: key, '各局胜率 1→6': d.winByGame.join(' / '), 平均胜率: d.win, 'P(赢|上局赢)': d.pWW, 'P(赢|上局输)': d.pWL, '差(赢后−输后)': +(d.pWW - d.pWL).toFixed(2), 胜负交替率: d.altRate, 季末档位: d.lvlEnd });
}
console.log(`\n### 自适应目标三种规则（脚本画像，每格 ${NS} 季 × 6 局，同种子配对）\n` + table(rows));
saveData('06-wavelength-duo-adapt.json', { note: '[模拟] 脚本画像；胜负按各局自适应目标判定；同种子配对', NS, rows, data });
