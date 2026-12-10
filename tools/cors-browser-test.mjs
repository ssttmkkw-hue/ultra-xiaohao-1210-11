#!/usr/bin/env node
// 在真实 Chrome 中以 file:// 打开页面，验证 ai-client.js 直连云函数（Origin: null）与超时回退。
// 需要 playwright-core + Chrome（PW_CORE 指定 playwright-core 路径）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pw = require(process.env.PW_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cors-')); const html = path.join(dir, 't.html');
fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><script src="file://${ROOT}/prototypes/_shared/ai-client.js"></script>`);
const b = await pw.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const p = await b.newPage(); const logs = []; p.on('console', m => logs.push(m.type() + ': ' + m.text()));
await p.goto('file://' + html);
const direct = await p.evaluate(async () => { const t0 = Date.now(); try { const x = await AI.chat([{ role: 'user', content: '回复ok' }], { max_tokens: 5 }); return { ok: true, reply: x, ms: Date.now() - t0, origin: location.origin }; } catch (e) { return { ok: false, err: String(e) }; } });
const fallback = await p.evaluate(async () => { AI.setMode('cloud'); return AI.decide({ messages: [{ role: 'user', content: 'x' }], timeoutMs: 1, local: () => 'LOCAL' }); });
console.log(JSON.stringify({ direct, fallback, logs }, null, 2));
await b.close();
