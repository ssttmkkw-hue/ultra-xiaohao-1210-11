// 真人试玩包的端到端自检（无头浏览器，file://）：开启试玩模式 → 06 打一局 → 问卷弹出并提交 → 合集页导出 JSON → 校验格式与"无个人信息"
// 用法：node tools/playtest-kit-test.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pw = require(process.env.PW_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const b = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
let netReq = 0; page.on('request', r => { if (!r.url().startsWith('file:')) netReq++; });
const P = f => 'file://' + path.join(ROOT, 'prototypes', f);
await page.goto(P('06-wavelength-duo/index.html?playtest=1'));
await page.waitForTimeout(300);
await page.evaluate(() => window.__smoke());          // 打完一局 → renderEnd → Playtest.gameEnd
await page.waitForSelector('.pt-modal', { timeout: 3000 });
await page.click('.pt-scale[data-n=fun] button[data-v="4"]');
await page.click('.pt-scale[data-n=again] button[data-v="5"]');
await page.fill('[data-t=boring]', '揭晓那步有点慢');
await page.fill('[data-t=oneLine]', '测试一句话');
await page.click('.pt-modal [data-a=ok]');
await page.goto(P('index.html'));
await page.click('#ptExport');
const txt = await page.inputValue('#ptOut');
const j = JSON.parse(txt);
const ok = j.kit === 'ux11-playtest-v1' && j.games.length === 1 && j.games[0].proto === '06' && j.games[0].q.fun === 4 && j.games[0].q.again === 5 && typeof j.games[0].sec === 'number' && typeof j.games[0].steps === 'number';
const pii = /@|\d{11}|userAgent|Mozilla|"ip"/i.test(txt);
console.log(JSON.stringify(j, null, 1).slice(0, 900));
console.log({ ok, pii, netReq, errs });
await b.close();
process.exit(ok && !pii && !errs.length && netReq === 0 ? 0 : 1);
