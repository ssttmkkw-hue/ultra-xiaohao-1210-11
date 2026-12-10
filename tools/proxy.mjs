#!/usr/bin/env node
// 可选的本地零依赖代理：浏览器 -> http://localhost:8787/chat -> 阿里云函数。
// 仅在浏览器直连被 CORS/网络拦截时使用。实测（2026-12）直连 CORS 可用，因此默认不需要。
// 用法：node tools/proxy.mjs [端口]    页面 AI 开关里"线路"选"本地代理:8787"。
// 本代理不保存、不注入任何 key（上游云函数免 key）。
import http from 'node:http';
const PORT = +(process.argv[2] || process.env.PORT || 8787);
const UPSTREAM = process.env.UPSTREAM || 'https://aliyun-ee-quota-wbvmebudhe.cn-hangzhou.fcapp.run';
const ALLOWED_MODELS = new Set(['qwen-plus', 'qwen4-max']);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method !== 'POST' || !req.url.startsWith('/chat')) { res.writeHead(404, cors); return res.end('{"err":"POST /chat"}'); }
  let body = '';
  req.on('data', c => { body += c; if (body.length > 2e5) req.destroy(); });
  req.on('end', async () => {
    const t0 = Date.now();
    try {
      const j = JSON.parse(body || '{}');
      if (!Array.isArray(j.messages)) throw new Error('messages 必须是数组');
      const payload = {
        model: ALLOWED_MODELS.has(j.model) ? j.model : 'qwen-plus',
        messages: j.messages.slice(-20),
        temperature: Math.min(1.5, Math.max(0, +j.temperature || 0.8)),
        max_tokens: Math.min(1500, Math.max(16, +j.max_tokens || 300)),
      };
      const r = await fetch(UPSTREAM, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(60000) });
      const text = await r.text();
      console.log(`[proxy] ${payload.model} ${r.status} ${Date.now() - t0}ms`);
      res.writeHead(r.status, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
    } catch (e) {
      console.log(`[proxy] error ${e.message}`);
      res.writeHead(502, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ err: String(e.message || e) }));
    }
  });
}).listen(PORT, () => console.log(`AI 代理已启动 http://localhost:${PORT}/chat -> ${UPSTREAM}`));
