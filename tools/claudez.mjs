// 第六轮：claudez 后端（云端函数因阿里云账号欠费 403 "Current user is in debt" 不可用时的唯一 LLM 通道）。
// 每次调用 = 一个 `claudez -p --model <opus|sonnet> --dangerously-skip-permissions` 进程：
//   · --system-prompt 用调用方的 system 消息逐字替换 Claude Code 默认系统提示（不带任何工具、MCP、设置、项目记忆）；
//   · 多轮消息（只有"操作 id 无效，重新输出"这一种）拼成一段文字，第一条 user 消息逐字保留；
//   · 在空目录 /tmp/claudez-playtest 里运行，避免读到本仓库的 CLAUDE.md / 记忆；
//   · 并发上限（进程内信号量，CLAUDEZ_CONC，默认 6）、超时（默认 90s，杀进程）、失败退避重试由调用方负责（与 cloudChat 同接口：{ok, ms, text, error}）。
// ⚠ claudez 不能设 temperature / max_tokens——与 qwen 的调用参数不同，这是不可比的原因之一（另一个原因是模型家族不同）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CWD = '/tmp/claudez-playtest';
fs.mkdirSync(CWD, { recursive: true });
let active = 0; const queue = [];
const LIMIT = +(process.env.CLAUDEZ_CONC || 6);
const acquire = () => new Promise(res => { if (active < LIMIT) { active++; res(); } else queue.push(res); });
const release = () => { const n = queue.shift(); if (n) n(); else active--; };
export const stats = { calls: 0, ok: 0, fail: 0, ms: 0, costUSD: 0 };

/** messages → (system, prompt)。第一条 user 逐字；之后的 assistant/user 轮次用固定标记拼接。 */
export function flatten(messages) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const rest = messages.filter(m => m.role !== 'system');
  if (rest.length === 1) return { sys, prompt: rest[0].content };
  const prompt = rest.map((m, i) => i === 0 ? m.content : (m.role === 'assistant' ? `\n\n【你上一次的输出】\n${m.content}` : `\n\n【系统提示】\n${m.content}`)).join('');
  return { sys, prompt };
}

export async function claudezChat(messages, { model = 'sonnet', timeoutMs = 90000 } = {}) {
  const { sys, prompt } = flatten(messages);
  await acquire();
  const t0 = Date.now(); stats.calls++;
  try {
    return await new Promise(resolve => {
      const argv = ['-p', '--model', model, '--dangerously-skip-permissions', '--output-format', 'json', '--tools', '', '--no-session-persistence',
        '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--system-prompt', sys || '只输出 JSON。'];
      const p = spawn('claudez', argv, { cwd: CWD, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '', done = false;
      const fin = r => { if (done) return; done = true; clearTimeout(tm); r.ms = Date.now() - t0; if (r.ok) { stats.ok++; stats.ms += r.ms; } else stats.fail++; resolve(r); };
      const tm = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} fin({ ok: false, error: 'timeout' }); }, timeoutMs);
      p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
      p.on('error', e => fin({ ok: false, error: String(e.message) }));
      p.on('close', code => {
        let j = null; try { j = JSON.parse(out); } catch {}
        if (!j || j.is_error || typeof j.result !== 'string') return fin({ ok: false, error: `claudez exit ${code} ${(j?.result || err || out).slice(0, 200)}` });
        stats.costUSD += +j.total_cost_usd || 0;
        fin({ ok: true, text: j.result, usedModel: Object.keys(j.modelUsage || {})[0] || model });
      });
      p.stdin.end(prompt);
    });
  } finally { release(); }
}
