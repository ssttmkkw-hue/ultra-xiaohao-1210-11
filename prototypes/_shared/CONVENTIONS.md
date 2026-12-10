# 原型工程约定（所有 prototypes/NN-name/ 必须遵守）

## 目录
```
prototypes/NN-name/
  index.html   # 双击可开（file://），中文界面，<html lang="zh-CN">，含 viewport meta
  logic.js     # 纯游戏逻辑 + 本地 AI + 云端 prompt 构造/解析，无 DOM。UMD 包装，node 可 require
  ui.js        # DOM / 交互，只调用 logic.js 的 API
  style.css    # 可选，本原型特有样式
sim/NN-name.mjs        # 无头模拟：多种玩家画像跑几百~几千局 → research/data/NN-name.json
sim/NN-name-cloud.mjs  # 云端 AI 实测脚本（调用 logic 的 prompt 构造器）→ research/data/NN-name-cloud.json
research/NN-name.md    # 评估报告
```

## 硬性规则
- 只用经典 `<script src>`，**禁止 `type="module"`**（file:// 下会被 CORS 拦），禁止任何 CDN/外链资源/网络字体。
- 引用共享文件：`../_shared/base.css`、`../_shared/rng.js`、`../_shared/ai-client.js`。
- logic.js 的 UMD 模板：
  ```js
  (function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
    else root.GameLogic = factory(root.RNG);
  })(typeof self !== 'undefined' ? self : this, function (RNG) { ... return { ..., selfTest }; });
  ```
  - 所有随机性都走传入/内部的 `RNG.make(seed)`，以便模拟可复现。
  - 导出 `selfTest()`：跑一两局完整的快速对局，返回小对象（如 `{ok:true, turns:12}`），`tools/smoke.mjs` 会调用。
  - 本地 AI 决策函数与"云端 prompt 构造 / 回复解析 / 合法性校验"函数都放 logic.js（node 端可复用测试真实 prompt）。
- 云端 AI：通过 `window.AI.decide({messages, parse, local, temperature, max_tokens, timeoutMs})` 调用；
  它在本地模式直接走 `local()`；云端模式超时/失败/解析不合法会自动回退 `local()`，返回 `{value, source}`，
  source ∈ local/cloud/fallback。UI 上要小字标注每条 AI 输出来源（本地/云端/回退）。
  - 云端回复必须经过 logic 的校验（如出价是否合法），不合法就当失败回退——LLM 永远不能把游戏状态弄坏。
  - 在页面顶部 `<div id="ai-toggle"></div>` 并调用 `AI.mountToggle('#ai-toggle')`。
  - 等待云端时要有"AI 思考中…"状态，并禁用重复提交。
- 页面暴露 `window.__smoke = async () => {...}`：用本地 AI 自动推进若干步（或整局），返回简短状态对象，不得抛错。
  （tools/smoke.mjs 会在真实 Chrome 的 file:// 下以手机/电脑两种视口调用它，并检查 console error、横向溢出。）
- 手机（390px 宽）和电脑都要能玩：无横向滚动，按钮够大，可点击而非依赖键盘/悬停。
- 一局 3~8 分钟；有明确胜负/得分/选择后果；有"再来一局"；首次打开有 3~5 行玩法说明（可折叠）。
- 绝不写任何 API key。云函数地址已在 ai-client.js 中，无需 key。

## 模拟（sim/）
- `import { RNG, summary, winCI, entropy, counts, hist, saveData, table, require } from './lib.mjs'`，
  `const L = require('../prototypes/NN-name/logic.js')`。
- 至少 5 种玩家画像（随机/贪心/保守/激进/摆烂/探索 等，按游戏语义定义），每种几百~几千局，固定种子。
- 统计：胜率(+95%CI)、得分分布、局长（回合数，并按每回合真人耗时估算分钟）、是否存在必胜/无脑最优策略、
  画像间差异、AI 行为多样性（动作/台词熵）、死局/卡死/超长局（设回合上限并计数）。
- 输出 JSON 到 research/data/NN-name.json，并在控制台打印 markdown 表格（贴进报告）。

## 报告 research/NN-name.md 结构
1. 一句话玩法 & 属于哪种 AI 共玩形式；核心乐趣假设
2. 规则与机制（含 AI 的角色、本地 AI 怎么决策、云端 AI 做什么）
3. 可玩度评分（1-5）：上手时间、决策深度、重玩欲望、AI 惊喜感、玩家能动性、共同参与感、节奏 —— 每项写依据（引用模拟数据/实测）
4. 模拟结果（表格 + 解读；是否有无脑最优解；做了哪些平衡调整及前后数据）
5. 冒烟测试结果
6. 云端 AI 实测：次数、延迟（均值/最大）、JSON 合法率、跑偏/出戏样例（原文摘录）、prompt 设计要点
7. 诚实的弱点清单
8. 下一轮想验证的假设
