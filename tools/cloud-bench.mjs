#!/usr/bin/env node
// 云函数基准：延迟、JSON 合法率、CORS 头。用法：node tools/cloud-bench.mjs [每模型次数=5]
import fs from 'node:fs';
import { cloudChat } from './cloud.mjs';
const N = +(process.argv[2] || 5);
const URL_ = 'https://aliyun-ee-quota-wbvmebudhe.cn-hangzhou.fcapp.run';
const out = { when: new Date().toISOString(), cors: {}, runs: [] };
for (const origin of ['null', 'http://localhost:8080', 'https://example.github.io']) {
  const r = await fetch(URL_, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  out.cors['preflight ' + origin] = { status: r.status, allowOrigin: r.headers.get('access-control-allow-origin'), allowMethods: r.headers.get('access-control-allow-methods'), allowHeaders: r.headers.get('access-control-allow-headers') };
  const p = await fetch(URL_, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'qwen-plus', messages: [{ role: 'user', content: '回复 ok' }], max_tokens: 5 }) });
  out.cors['post ' + origin] = { status: p.status, allowOrigin: p.headers.get('access-control-allow-origin') };
}
const sys = '你是桌游里的对手角色"老金"，性格油滑。只输出 JSON：{"line":"不超过20字的台词","mood":"calm|nervous|cocky"}';
for (const model of ['qwen-plus', 'qwen4-max']) for (let i = 0; i < N; i++) {
  const r = await cloudChat([{ role: 'system', content: sys }, { role: 'user', content: `局势：你手里有${i % 3}个六，你刚叫了"四个六"。说一句话。` }], { model, temperature: 0.9, max_tokens: 80 });
  let json = null; if (r.ok) { try { const s = r.text.replace(/```(json)?/g, ''); json = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch {} }
  out.runs.push({ model, ok: r.ok, ms: r.ms, jsonOk: !!json, text: r.text || r.error });
  console.log(model, r.ms + 'ms', r.ok ? (json ? 'JSON✓' : 'JSON✗') : r.error, (r.text || '').slice(0, 60));
}
const agg = {};
for (const m of ['qwen-plus', 'qwen4-max']) { const rs = out.runs.filter(x => x.model === m); const ms = rs.map(x => x.ms).sort((a, b) => a - b); agg[m] = { n: rs.length, ok: rs.filter(x => x.ok).length, jsonOk: rs.filter(x => x.jsonOk).length, meanMs: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), maxMs: ms.at(-1), minMs: ms[0] }; }
out.agg = agg; console.log(out.cors, agg);
fs.writeFileSync(new URL('../research/data/cloud-bench.json', import.meta.url), JSON.stringify(out, null, 2));
