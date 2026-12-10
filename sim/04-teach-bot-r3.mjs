// 04 教它分拣 · 第三轮（A3）：学生能力三档（机灵 model / 老实 literal / 迷糊 fuzzy）作为可调难度。
// 问题：三档是否真的拉开难度？"会教"与"不会教"的差距（技巧回报）在每档里是否都存在？
// 运行：node sim/04-teach-bot-r3.mjs → research/data/04-teach-bot-r3.json
import { saveData, table, mean } from './lib.mjs';
import { playGame } from './04-teach-bot-profiles.mjs';
const N = 300, rows = [];
for (const brain of ['model', 'literal', 'fuzzy', 'fuzzy2', 'rule']) {
  const row = { brain };
  for (const prof of ['摆烂', '随机', '只给正例', '对照教学', '最优教师']) {
    if (prof === '最优教师' && brain === 'rule') { row[prof] = null; continue; }
    const n = prof === '最优教师' ? 60 : N;
    row[prof] = +mean(Array.from({ length: n }, (_, i) => playGame(4000 + i * 13, prof, brain).stars)).toFixed(1);
  }
  row['技巧回报(对照−随机)'] = +(row['对照教学'] - row['随机']).toFixed(1);
  rows.push(row);
}
table(rows);
saveData('04-teach-bot-r3.json', { note: '[模拟] 平均星（/15）；每格 300 局（最优教师 60 局）', rows });
