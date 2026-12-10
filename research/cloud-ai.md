# 云端 AI 接入实测记录（阿里云函数，免 key）

接口：`POST https://aliyun-ee-quota-wbvmebudhe.cn-hangzhou.fcapp.run`，body `{model, messages, temperature, max_tokens}` → `{reply, usedModel, usage, ...}`。
测试时间：2026-12-11（UTC+8）。脚本：`tools/cloud-bench.mjs`、`tools/cors-browser-test.mjs`，数据：`research/data/cloud-bench.json`。

## 1. 可用性
- curl 与 node fetch 均 200，`qwen-plus` 与 `qwen4-max` 都可用，`usedModel` 与请求一致。
- 首次（冷启动）调用 3.0~3.6s；之后 qwen-plus 约 1.1~1.2s、qwen4-max 约 1.5~1.9s（短输出，≤80 token）。各原型的长 prompt 实测延迟见各自报告。

## 2. 浏览器跨域（CORS）
| 请求 | Origin | access-control-allow-origin |
|---|---|---|
| OPTIONS 预检 | `null`（file:// 双击打开） | `null` ✓ |
| OPTIONS 预检 | `http://localhost:8080` | 回显 ✓ |
| OPTIONS 预检 | `https://example.github.io` | 回显 ✓ |
| POST | 任意 | `*` ✓ |

预检允许 `POST` + `content-type` 头。**结论：浏览器可直连**。已在真实 Chrome 中以 `file://` 打开页面实测：`AI.chat` 成功（origin = `file://`，约 2s），超时（1ms）时 `AI.decide` 正确回退到本地（source=`fallback`）。

因此 `tools/proxy.mjs` 只是**可选**备用：若将来云函数改了 CORS 策略、或所在网络拦截该域名，可 `node tools/proxy.mjs` 后在页面 AI 开关的"线路"选"本地代理:8787"。代理已实测转发成功（qwen-plus 200, 1.7s）。代理只白名单两个模型、裁剪 messages 与 max_tokens，不保存也不注入任何 key。

## 3. 统一的接入策略（prototypes/_shared/ai-client.js）
- 默认 **本地规则 AI**，无网络也能完整游玩；开关切到"云端 AI"后才发请求；设置存 localStorage。
- 每次调用 15s 超时（AbortController），HTTP 错误 / 超时 / 解析失败 / **logic 校验不通过** → 自动回退本地 AI，页面小字标注来源（本地/云端/回退）并累计回退次数。
- 模型可选 qwen-plus（快）/ qwen4-max（强）。
- 仓库与网页 JS 中没有任何 key（`tools/smoke.mjs` 会扫描疑似密钥）。

## 4. 初步观察（用于 prompt 设计）
- 短 JSON 指令遵循很好：10/10 返回合法 JSON。
- **多样性差**：相同/相似 prompt、temperature 0.9 下 5 次只出现 2~3 种不同台词（qwen-plus 与 qwen4-max 都如此）。→ 各原型的 prompt 需要注入随机"情绪/话题种子"、最近台词黑名单。
- **不会自然地"泄露"**：告诉它"你手里 0 个六却叫了四个六"，mood 仍然一律 `cocky`——LLM 默认表演自信，不会产生可读的 tell。→ 想让语言成为信号，必须在 prompt 里显式给出"此刻的紧张程度"等受控变量，或由规则层决定 tell，LLM 只负责措辞。
