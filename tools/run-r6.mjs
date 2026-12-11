// 第六轮 LLM 试玩跑测队列——试玩者 = Claude Opus（claudez 后端）。云端函数因阿里云账号欠费 403（"Current user is in debt"）不可用。
// ⚠ 另一个模型家族：结果写到 research/data/playtest/r6/，证据标签 [试玩者访谈(Claude)]，只做 Claude 内部的同种子配对，不与 qwen-plus 历史数据合并。
// 种子与第五轮相同（便于对照同一局面，但不合并比较）。用法：node tools/run-r6.mjs [--par 4] [--only 07,04] [--tester opus]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const PAR = +opt('par', 4), ONLY = opt('only', ''), TESTER = opt('tester', 'opus');
const R = (proto, cond, seed, out, extra = []) => ({ key: out, argv: ['tools/playtest/run.mjs', proto, '--backend', 'claudez', '--tester', TESTER, '--conds', cond, '--seed', String(seed), '--out', 'r6/' + out + '.json', ...extra] });
export const JOBS = [
  // 3 + c. 07：无线索 / v5 线索 / 第五轮安慰剂句 / 第六轮"明显不是线索"的氛围句（ambient），旧 5 人设 × 2 局，两批种子（同第五轮），补充提问 conf
  ...[2700, 2750].flatMap((sd, b) => ['noclue', 'v5', 'placebo', 'ambient'].map(a => R('07-lantern-gm', a === 'v5' ? 'model' : 'model@' + a, sd, `07-${a}${b ? '-b' : ''}`, ['--extra', 'conf']))),
  // a. 04：b2（无"教完"信号）vs pv（实时预览 + 可以交了），新手+急躁两批 + 旧 5 人设一批（同第五轮设计，去掉已从网页移除的 cue 组）
  ...[2000, 2050].flatMap((sd, b) => ['b2', 'pv'].map(a => R('04-teach-bot', 'model@' + a, sd, `04-${a}-nov${b ? 'b' : ''}`, ['--personas', 'newbie,impatient', '--maxSteps', '100']))),
  ...['b2', 'pv'].map(a => R('04-teach-bot', 'model@' + a, 2200, `04-${a}`, ['--maxSteps', '100'])),
  // b. 7 个新人设 × 前三名最终版 × 2 局；04/07 另加上一版对照（同种子）
  R('06-wavelength-duo', 'model', 2900, '06-new', ['--personas', 'new']),
  R('07-lantern-gm', 'model', 2900, '07-new', ['--personas', 'new', '--extra', 'conf']),
  R('07-lantern-gm', 'model@noclue', 2900, '07-new-noclue', ['--personas', 'new', '--extra', 'conf']),
  R('04-teach-bot', 'model@pv', 2900, '04-new', ['--personas', 'new', '--maxSteps', '100']),
  R('04-teach-bot', 'model@b2', 2900, '04-new-b2', ['--personas', 'new', '--maxSteps', '100']),
  // c. 06 连玩：v5，旧 5 人设 × 6 局，--hist all，两批种子（同第五轮）
  ...[2400, 2450].map((sd, b) => R('06-wavelength-duo', 'model', sd, `06-v5${b ? 'b' : ''}`, ['--games', '6', '--hist', 'all'])),
];
if (import.meta.url === `file://${process.argv[1]}`) {
  const logDir = path.join(ROOT, 'research/data/playtest/r6/logs'); fs.mkdirSync(logDir, { recursive: true });
  const todo = JOBS.filter(j => !fs.existsSync(path.join(ROOT, 'research/data/playtest/r6', j.key + '.json')) && (!ONLY || ONLY.split(',').some(p => j.key.startsWith(p))));
  console.log(`待跑 ${todo.length} 条，并行 ${PAR}，试玩者 claudez:${TESTER}`);
  let next = 0;
  const worker = async () => { while (next < todo.length) { const j = todo[next++]; const t0 = Date.now();
    await new Promise(res => { const log = fs.openSync(path.join(logDir, j.key + '.log'), 'a'); const p = spawn('node', j.argv, { cwd: ROOT, stdio: ['ignore', log, log] }); p.on('exit', c => { console.log(`${new Date().toISOString().slice(11, 19)} ${j.key} exit ${c} ${Math.round((Date.now() - t0) / 60000)} 分钟`); res(); }); }); } };
  await Promise.all(Array.from({ length: PAR }, worker));
  console.log('全部完成');
}
