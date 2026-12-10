# AI × 玩家 共玩玩法研究（第三轮）

研究问题：**在"AI 和玩家共同参与"的游戏里，什么样的玩法才真正好玩、有可玩度？**
第一轮：梳理形式 → 7 个可玩网页原型 → 模拟 + 浏览器冒烟 + 云端实测 → 横向对比。
第二轮：修设计缺陷、砍/降级弱原型、新增混合原型 08；LLM 拟真试玩者访谈（140 局）、A/B、评分锚点。
第三轮（本轮，按 `reviews/round-2.md`）：**不加新原型**，只改进 06/07/04/08 与总入口：06 自适应难度、07 巧妙度透明化、04 本地学生分档、全部"60 秒上手"改造、08 教程关；分析"为什么 aha 变多但不想再来"并做配对实验；做了**真人试玩包**。

> ⚠ **仍然没有真人数据。** 试玩者和评审者都是 LLM（qwen-plus；评审要求的 qwen4-max 在 2026-12-11 复查仍 503）。所有结论都标了证据等级：`[模拟]` `[云端]` `[试玩者访谈(LLM)]` `[评审者(LLM)]` `[未验证]`。真人数据要等试玩包回收（`research/human-playtest-kit.md`）。

## 怎么打开原型
- **双击 `prototypes/index.html`**（合集页，按推荐顺序列出），或直接双击任一 `prototypes/NN-名字/index.html`。纯 HTML/JS/CSS，无构建、无 CDN、离线可玩，手机和电脑都能玩。
- 每个原型打开后首屏只有一句目标和一个按钮；规则默认折叠，第一次用到时界面会提示。
- 默认**本地规则 AI**。顶部开关可切到**云端 AI**（免 key 的阿里云函数，超时/不合法自动回退本地并标注来源；05 页面默认关闭云端）。网络受限时 `node tools/proxy.mjs`。仓库里没有任何 API key。
- **给朋友试玩**：合集页点「开启试玩模式」，按 06 → 04 → 07 玩，每局结束答 5 个小问题，最后在合集页「生成要发回的文字」并复制。不联网、不上传、不收集个人信息。说明与统计见 `research/human-playtest-kit.md`。
- 手机上打开本地文件不方便时：`cd prototypes && python3 -m http.server 8000`，同一 Wi-Fi 下用手机访问 `http://<电脑IP>:8000/`（不要发布 Pages/Render）。

## 推荐排序（第三轮，详见 `research/01-comparison.md`）
| 排序 | 原型 | 形式 | 第三轮 | 试玩者 好玩/想再来 r2→r3 | 怀疑者评审 r2→r3 |
|---|---|---|---|---|---|
| 1 | **06 默契频道** | AI 队友 + 互相建模 | 自适应频段/目标、刻度参考词、"你说的X我以为在a"具体对照、渐进披露 | 3.57/3.70 → **3.83/4.27** | 2.86 → **3.18** |
| 2 | **04 教它分拣** | 玩家教 AI | 去掉 LLM 学生；学生能力三档（机灵/普通/迷糊）；"为什么对"归因 | 3.30/2.90 → 3.53/3.13 | 3.00 → 2.79 |
| 3 | **07 一盏灯下** | AI 当 GM + 立设定 | 巧妙度逐项明细、常驻公式、卡片标已知弱点、局末复盘 | 3.67/3.53 → 3.57/3.37 | 2.89 → 2.86 |
| + | **08 隔墙有耳** | 06 的进阶模式（06 玩满 3 局解锁，可跳过） | 3 轮教程关，不加机制 | 第一个正式局 3.2/2.2 → 3.8/3.4 | 2.71 → 3.14 |
| — | 05 圆桌卧底 | 社交推理 | 不再投入，云端默认关闭 | — | — |
| — | 01 / 02 / 03 | 吹牛骰 / 砍价 / 审讯 | 只保留 `research/components.md` | — | — |

04 与 07 在 LLM 试玩和评审里都在噪声内持平，第 2/3 位待真人试玩决定。评审分是"怀疑者"框架、累积报告输入、每格 4 次（§4 说明了换输入口径会移动 0.2~0.45 分）。

## 第三轮主要发现
1. **06 变好了，而且是唯一明显变好的**：LLM 试玩者胜率 10% → 57%，想再来 3.70 → 4.27，新手第 1 局后想继续 0/3 → 2/3，估算首个决策 83 → 48 秒。`[试玩者访谈(LLM) n=30]`
2. **但"想再来"的提升不来自自适应目标**：同版本只把目标改回固定 22 的配对实验，胜率 70% → 20%，想再来 4.2 vs 4.3。`[试玩者访谈(LLM) n=10+10 配对]`
3. **07 透明化只部分达成**：巧妙度困惑 53% → 27%（不显著，p≈0.06~0.11），困惑转向"弱点藏起来要猜"，好玩不变。
4. **aha 与"想再来"在同一人设内不相关（r=0.06）**；相关的是胜负（0.42）和"有下局计划"（0.30）。06 的 aha 96% 发生在不需要决策的揭晓步；完美主义者的 aha 常是"看穿了"。`research/02-why-no-replay.md`
5. **"60 秒上手"只在 06、08 达到（估算）**；07、04 的新手仍给 2.5~2.7 分。
6. 批次噪声：同版本同种子重测，单格好玩/想再来差约 0.2。

## 目录
```
prototypes/   index.html 合集页（推荐顺序 + 试玩模式） · NN-名字/{index.html, logic.js, ui.js, style.css}
              _shared/（rng、ai-client、onboard.js 首屏引导、playtest.js 真人试玩模式、样式、CONVENTIONS.md）
sim/          NN-名字.mjs 模拟 · *-ab.mjs A/B · *-r3.mjs 第三轮对照（06 自适应、04 三档） · *-cloud.mjs · adapters/ 文字化 UI 接口
tools/        smoke.mjs · playtest/run.mjs 拟真试玩者 · playtest/report.mjs · judge.mjs（--round 3 --frames skeptic）
              compare-r2r3.mjs r2→r3 对比 · analyze-replay.mjs aha/想再来分析 · aggregate-human.mjs 真人回收统计 · playtest-kit-test.mjs 试玩包自检 · proxy.mjs
research/     01-comparison.md 第三版横向对比（含 r2→r3 表） · 02-why-no-replay.md · human-playtest-kit.md
              playtest-interviews.md（第二轮）/ playtest-interviews-r3.md（第三轮） · rubric.md · components.md
              NN-名字.md 各原型报告（顶部"第三轮"一节） · archive/（第一、二版对比） · data/（原始数据；playtest/r3、r3b 为第三轮转录）
reviews/      监督者评审
```

## 复现
```bash
node tools/smoke.mjs                                    # 8 个原型 × 手机/电脑 + 语法 + key 扫描
node tools/playtest-kit-test.mjs                        # 试玩模式端到端（问卷 → 导出 JSON，无网络请求）
node sim/06-wavelength-duo-r3.mjs                       # 06 v2 vs v3 自适应目标 [模拟]
node sim/04-teach-bot-r3.mjs                            # 04 学生能力三档 [模拟]
node tools/playtest/run.mjs 06-wavelength-duo --conds rule,model,cloud --out r3/06-wavelength-duo.json   # 会真实调用云端
node tools/playtest/run.mjs 06-wavelength-duo --conds model@v3fixed --seed 1110 --out r3/06-wavelength-duo-h1.json  # H1 实验
node tools/compare-r2r3.mjs && node tools/analyze-replay.mjs
node tools/judge.mjs 06-wavelength-duo,07-lantern-gm,04-teach-bot,08-eavesdrop-duo --round 3 --frames skeptic --reps 4 --cum --tag r3cum-skeptic --ptmap 07-lantern-gm=r3b/07-lantern-gm.json
node tools/aggregate-human.mjs research/data/human --out research/human-playtest-results.md   # 回收真人数据后
```
