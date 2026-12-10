// 06 默契频道 · 第四轮（评审 A）：搭档季 6 局的结构检查（脚本画像，不测"好不好玩"）
// 问：① 自适应目标在连玩时是否造成"赢一局→下局变难→输"的锯齿（P(赢|上局赢) vs P(赢|上局输)）；② 复赛挑战完成率；③ 季末成就数与结局分布。
// 运行：node sim/06-wavelength-duo-season.mjs → research/data/06-wavelength-duo-season.json
import { saveData, table, require, mean } from './lib.mjs';
import { makePlayer, playGame } from './06-wavelength-duo.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');
const NS = Number(process.env.NS || 400), PERS = ['wen', 'yan', 'mo', 'jing'];
const rows = [], data = {};
for (const key of ['human', 'biased', 'precise', 'lazy', 'random']) {
  let ww = 0, wn = 0, lw = 0, ln = 0, chN = 0, chD = 0; const winBy = Array.from({ length: 6 }, () => []), ach = [], end = {};
  for (let s = 0; s < NS; s++) {
    const pseed = 91000 + s * 7919, pl = makePlayer(key, pseed); let M = null, prev = null;
    for (let g = 0; g < 6; g++) {
      const G = L.newGame({ seed: pseed + g * 31, persona: PERS[s % 4], cfg: L.CFG_V4, model: M });
      playGame(G, pl);
      const w = !!G.result.win; winBy[g].push(w ? 1 : 0);
      if (prev != null) { if (prev) { wn++; if (w) ww++; } else { ln++; if (w) lw++; } }
      prev = w;
      if (G.challenge) { chN++; if (G.challenge.result && G.challenge.result.done) chD++; }
      const sa = G.result.season; if (sa && sa.ending) { ach.push(sa.achCount); end[sa.ending.title] = (end[sa.ending.title] || 0) + 1; }
      M = G.M;
    }
  }
  data[key] = { winByGame: winBy.map(a => +mean(a).toFixed(2)), pWW: +(ww / wn).toFixed(2), pWL: +(lw / ln).toFixed(2), challengeDone: +(chD / chN).toFixed(2), achEnd: +mean(ach).toFixed(1), endings: end };
  rows.push({ 画像: key, '各局胜率 1→6': data[key].winByGame.join(' / '), 'P(赢|上局赢)': data[key].pWW, 'P(赢|上局输)': data[key].pWL, 复赛完成率: data[key].challengeDone, 季末成就: data[key].achEnd, 结局: Object.entries(end).map(([k, v]) => k + '×' + v).join(' ') });
}
console.log(`\n### 搭档季 6 局（脚本画像，每画像 ${NS} 季）\n` + table(rows));
saveData('06-wavelength-duo-season.json', { note: '[模拟] 脚本画像；胜负按各局自适应目标判定', NS, rows, data });
