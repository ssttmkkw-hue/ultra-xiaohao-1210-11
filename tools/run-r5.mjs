// 第五轮 LLM 试玩跑测队列（同种子配对：每个实验的各组用相同 --seed、各自单独一条命令，因为 run.mjs 的会话种子含条件序号）
// 用法：node tools/run-r5.mjs [--par 4] [--only 06,07]   日志：research/data/playtest/r5/logs/*.log
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const PAR = +opt('par', 4), ONLY = opt('only', '');
const R = (proto, cond, seed, out, extra = []) => ({ key: out, argv: ['tools/playtest/run.mjs', proto, '--conds', cond, '--seed', String(seed), '--out', 'r5/' + out + '.json', ...extra] });
export const JOBS = [
  // B. 06 防锯齿：v4（每局调）vs v5（两局同向才调），5 人设 × 6 局连玩，两批种子
  ...[2400, 2450].flatMap((sd, b) => [R('06-wavelength-duo', 'model@v4', sd, `06-v4${b ? 'b' : ''}`, ['--games', '6', '--hist', 'all']), R('06-wavelength-duo', 'model', sd, `06-v5${b ? 'b' : ''}`, ['--games', '6', '--hist', 'all'])]),
  // C. 07：无线索 / r4 线索 / v5 同词线索 / 安慰剂句，5 人设 × 2 局，两批种子，补充提问 conf
  ...[2700, 2750].flatMap((sd, b) => ['noclue', 'r4clue', 'v5', 'placebo'].map(a => R('07-lantern-gm', a === 'v5' ? 'model' : 'model@' + a, sd, `07-${a}${b ? '-b' : ''}`, ['--extra', 'conf']))),
  // A. 04：b2（无信号）/ cue（r4 提示）/ pv（实时预览），新手+急躁两批 + 5 人设一批
  ...[2000, 2050].flatMap((sd, b) => ['b2', 'cue', 'pv'].map(a => R('04-teach-bot', 'model@' + a, sd, `04-${a}-nov${b ? 'b' : ''}`, ['--personas', 'newbie,impatient', '--maxSteps', '100']))),
  ...['b2', 'cue', 'pv'].map(a => R('04-teach-bot', 'model@' + a, 2200, `04-${a}`, ['--maxSteps', '100'])),
  // D. 新人设（7 个）× 前三名最终版 × 2 局；04/07 另加上一版对照（同种子）
  R('06-wavelength-duo', 'model', 2900, '06-new', ['--personas', 'new']),
  R('07-lantern-gm', 'model', 2900, '07-new', ['--personas', 'new', '--extra', 'conf']),
  R('07-lantern-gm', 'model@noclue', 2900, '07-new-noclue', ['--personas', 'new', '--extra', 'conf']),
  R('04-teach-bot', 'model@pv', 2900, '04-new', ['--personas', 'new', '--maxSteps', '100']),
  R('04-teach-bot', 'model@b2', 2900, '04-new-b2', ['--personas', 'new', '--maxSteps', '100']),
];
if (import.meta.url === `file://${process.argv[1]}`) {
  const logDir = path.join(ROOT, 'research/data/playtest/r5/logs'); fs.mkdirSync(logDir, { recursive: true });
  const todo = JOBS.filter(j => !fs.existsSync(path.join(ROOT, 'research/data/playtest/r5', j.key + '.json')) && (!ONLY || ONLY.split(',').some(p => j.key.startsWith(p))));
  console.log(`待跑 ${todo.length} 条，并行 ${PAR}`);
  let next = 0;
  const worker = async () => { while (next < todo.length) { const j = todo[next++]; const t0 = Date.now();
    await new Promise(res => { const log = fs.openSync(path.join(logDir, j.key + '.log'), 'a'); const p = spawn('node', j.argv, { cwd: ROOT, stdio: ['ignore', log, log] }); p.on('exit', c => { console.log(`${new Date().toISOString().slice(11, 19)} ${j.key} exit ${c} ${Math.round((Date.now() - t0) / 60000)} 分钟`); res(); }); }); } };
  await Promise.all(Array.from({ length: PAR }, worker));
  console.log('全部完成');
}
