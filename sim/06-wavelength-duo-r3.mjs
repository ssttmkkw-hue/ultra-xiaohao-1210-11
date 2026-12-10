// 06 默契频道 · 第三轮（A1）对照：v2（固定目标 22、标准频段、首局全功能）vs v3（自适应频段/目标、AI 按玩家读词误差挑更直白的词、渐进披露）
// 脚本画像不看界面，所以测不到「参考词」的作用（那部分只能看 LLM 试玩/真人）；这里只测自适应目标 + 出题清晰度。
// 运行：node sim/06-wavelength-duo-r3.mjs → research/data/06-wavelength-duo-r3.json
import { saveData, table, require, mean } from './lib.mjs';
import { runSession } from './06-wavelength-duo.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');
const NS = 400, GAMES = 4;
const out = { note: '[模拟] 每格 400 会话 × 4 局，人设轮换；v3 的胜负按各局自适应目标判定，另报"按第二轮频段重算的分数"以便同尺比较', rows: [] };
for (const key of ['human', 'biased', 'random', 'precise', 'lazy']) {
  for (const cfg of [L.CFG_V2, L.CFG_V3]) {
    const s = runSession({ cfg, profile: key, modeling: true, sessions: NS, games: GAMES, seed0: 77000 });
    const row = { profile: key, cfg: cfg.name };
    s.raw.scoreByGame.forEach((sc, g) => { row['g' + (g + 1) + 'win'] = +mean(s.raw.winByGame[g]).toFixed(2); });
    row.g1score = +mean(s.raw.scoreByGame[0]).toFixed(1);
    out.rows.push(row);
  }
}
table(out.rows);
saveData('06-wavelength-duo-r3.json', out);
