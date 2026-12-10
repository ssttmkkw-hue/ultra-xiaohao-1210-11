// 04 教它分拣 · 第四轮（评审 C）：小批量推荐（每次 4 个 + 标出能教什么）对"不会挑"的新手有没有用
// 画像（都用默认学生「机灵」model，学生能力档不再调）：
//   随机·全池：从 14~16 个候选里随手挑 K-2~K 个（第三轮界面下的新手）
//   随机·推荐：每次从推荐的 4 个里随手挑 1 个，挑满同样的数量（第四轮界面下的新手，不看标签）
//   看标签·推荐：每次从推荐的 4 个里优先挑标着"能排除…"的（随机挑一个），否则随手挑
//   对照教学·全池：会教的老师（正反例成对）——参照上限
// 运行：node sim/04-teach-bot-batch.mjs → research/data/04-teach-bot-batch.json
import { RNG, saveData, table, mean, sd } from './lib.mjs';
import { L, contrastive } from './04-teach-bot-profiles.mjs';
const N = Number(process.env.N || 300);
const STRATS = {
  '随机·全池': (lv, rng) => rng.shuffle(lv.pool).slice(0, rng.range(Math.max(2, lv.K - 2), lv.K)),
  '随机·推荐': (lv, rng) => { const k = rng.range(Math.max(2, lv.K - 2), lv.K), sel = [], shown = []; while (sel.length < k) { const b = L.suggestBatch(lv, 'model', sel, -1, { exclude: shown }); b.forEach(c => shown.push(c.id)); sel.push(rng.pick(b).id); } return sel; },
  '看标签·推荐': (lv, rng) => { const k = rng.range(Math.max(2, lv.K - 2), lv.K), sel = [], shown = []; while (sel.length < k) { const b = L.suggestBatch(lv, 'model', sel, -1, { exclude: shown }); b.forEach(c => shown.push(c.id)); const kb = b.filter(c => c.kills); sel.push(rng.pick(kb.length ? kb : b).id); } return sel; },
  '对照教学·全池': (lv) => contrastive(lv),
};
const rows = [], data = {};
for (const [name, f] of Object.entries(STRATS)) {
  const stars = [], perLevel = [[], [], [], [], []], used = [];
  for (let i = 0; i < N; i++) {
    const G = L.newGame(6000 + i * 17), rng = RNG.make(777 + i);
    let tot = 0;
    G.levels.forEach((lv, li) => {
      const sel = f(lv, rng);
      const R = L.studentLearn('model', lv, sel, -1, G.rng), ev = L.evaluate(lv, R.labels, sel.length, false);
      tot += ev.stars; perLevel[li].push(ev.stars); used.push(sel.length);
    });
    stars.push(tot);
  }
  data[name] = { stars: +mean(stars).toFixed(2), sd: +sd(stars).toFixed(2), perLevel: perLevel.map(a => +mean(a).toFixed(2)), win10: +(stars.filter(x => x >= 10).length / N).toFixed(3), used: +mean(used).toFixed(2) };
  rows.push({ 画像: name, '平均星/15': data[name].stars, SD: data[name].sd, '≥10星(赢)': (data[name].win10 * 100).toFixed(1) + '%', '第1单星': data[name].perLevel[0], '第2单星': data[name].perLevel[1], '第3~5单星': +mean(data[name].perLevel.slice(2)).toFixed(2), 平均示例数: data[name].used });
}
console.log(`\n### 新手挑示例：全池 vs 推荐 4 个（学生=机灵，每画像 ${N} 局）\n` + table(rows));
saveData('04-teach-bot-batch.json', { note: '[模拟] 学生=机灵(model)，不用提示卡；新手=随手挑', N, rows, data });
