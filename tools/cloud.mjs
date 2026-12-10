// node 端调用云函数的小工具（供 sim/*-cloud.mjs 实测用），记录延迟。
const URL_ = process.env.AI_URL || 'https://aliyun-ee-quota-wbvmebudhe.cn-hangzhou.fcapp.run';
export async function cloudChat(messages, { model = 'qwen-plus', temperature = 0.8, max_tokens = 300, timeoutMs = 30000 } = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages, temperature, max_tokens }), signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => ({}));
    const ms = Date.now() - t0;
    if (!r.ok || typeof j.reply !== 'string') return { ok: false, ms, error: `HTTP ${r.status} ${j.err || ''}` };
    return { ok: true, ms, text: j.reply, usedModel: j.usedModel, tokens: j.usage?.total_tokens };
  } catch (e) { return { ok: false, ms: Date.now() - t0, error: e.name === 'TimeoutError' ? 'timeout' : String(e.message) }; }
}
