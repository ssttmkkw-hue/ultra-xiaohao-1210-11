# AI × 玩家 共玩玩法研究（第六轮 · 最后一轮）

> ⚠ **云端 AI 函数自 2026-12-11 起不可用：阿里云账号欠费**（所有请求返回 403 `{"Code":"AccessDenied","Message":"Current user is in debt."}`），**需要 kk 充值后才会恢复**。仓库里没有任何 key，也没有改用其他云端通道。影响：① 原型的"云端 AI"开关打开后会自动回退本地并提示"云端不可用（服务账号欠费），已自动改用本地 AI"；**试玩模式固定本地 AI，给朋友的试玩包不受影响**（`node tools/cloud-403-test.mjs` 用真实 403 实测）。② 第六轮的 LLM 试玩与评审改由 **Claude Opus** 扮演，标 `[试玩者访谈(Claude)]`，不与 qwen-plus 历史数据合并。

研究问题：**在"AI 和玩家共同参与"的游戏里，什么样的玩法才真正好玩、有可玩度？**
第一轮：梳理形式 → 7 个可玩网页原型 → 模拟 + 浏览器冒烟 + 云端实测 → 横向对比。
第二轮：修设计缺陷、砍/降级弱原型、新增混合原型 08；LLM 拟真试玩者访谈、A/B、评分锚点。
第三轮：不加新原型，改进 06/07/04/08 与"60 秒上手"；分析"aha 变多但不想再来"；做真人试玩包。
第四轮（按 `reviews/round-3.md`）：**不加新原型**。06 做成 6 局一季的"搭档季"并测连玩曲线；07 只改信息结构（每层必有一条弱点线索）；04 把"14 个候选"改成每次推荐 4 个并标出能教什么；08 保持现状放进进阶模式；真人试玩包按真人点法完整走查；写出研究结论草稿 `research/CONCLUSIONS.md`。
第五轮（补 `reviews/round-4.md` 的三条待办）：**不加原型、不加机制类别**。06 自适应目标"两局同向才调"（防锯齿）；07 线索词与方案卡同词 + 安慰剂对照 + 人工编码困惑，弄清"想再来升、困惑不降"；04 实时预览"它现在会怎么分"+「可以交了」；新增 7 个差异明显的试玩者人设。⚠ 本轮中途云端函数中断（503→403），**04 的 LLM 配对、新人设跑测、评审没有完成**（见 `research/01-comparison.md` §0、§5）。
第六轮（本轮，按 `reviews/round-5.md`）：云端仍欠费 → 给拟真试玩者加 Claude 后端（claudez），用 Claude 补 04 配对、跑 7 个新人设、**跨模型复核**第五轮的关键结论、跑怀疑者评审；07 加"明显不是线索"的氛围句对照；试玩模式锁定本地 AI。不加原型、不加机制。

> ⚠ **仍然没有真人数据。** 第二~五轮的试玩者是 qwen-plus（`[试玩者访谈(LLM)]`），第六轮是 Claude Opus（`[试玩者访谈(Claude)]`）。所有结论都标了证据等级：`[模拟]` `[云端]` `[试玩者访谈(LLM)]` `[试玩者访谈(Claude)]` `[人工编码]` `[评审者(LLM)]` `[评审者(Claude)]` `[静态审计]` `[未验证]`；`research/CONCLUSIONS.md` 顶部列出了哪些结论只来自 qwen、哪些来自 Claude、哪些两者一致、哪些未验证。真人数据要等试玩包回收（`research/human-playtest-kit.md` §0 是 kk 的操作清单）。

## 最终结论
详见 **`research/CONCLUSIONS.md`**（①什么形式好玩、为什么 ②负结论清单 ③设计原则 ④下一步）。一句话版本：

1. **最好玩的形式是"AI 当队友 + 互相建模"（06）**：语言是信号（一个词就是一步棋）、AI 对你的建模以具体对照呈现（"你说的 X 我以为在 a，你其实指 b"）、回合短、马上揭晓。`[试玩者访谈(LLM)]` 中；**第六轮 Claude 复核：06 不比 04/07 差，但领先不可区分**（想再来 3.70 / 3.65 / 3.60）`[试玩者访谈(Claude)]` → 弱~中
2. **AI 的乐趣来自能力，不来自出场次数**：会归纳的学生、会读懂你的队友让人想玩；AI 制造的 aha 时刻变多并不让人更想再来（同一人设内 r=0.06）。`[试玩者访谈(LLM) n=140]` 中
3. **脑用本地、嘴用 LLM**：LLM 当学生（04）、当同桌讨论者（05）、当判分 GM（07 云端）都更差或更不稳定；LLM 只负责说话和听懂自由文本，输出一律经代码校验。`[云端]` `[试玩者访谈(LLM)]` 强
4. **先改信息结构，再考虑解释文案**：07 每层一条线索让 qwen 试玩者想再来 +0.85~1.1（三批一致），其中约一半是安慰剂（不含线索的句子也 +0.45）`[试玩者访谈(LLM)]`。**第六轮换 Claude：安慰剂效应消失（−0.10），"明显不是线索"的氛围句也不升（+0.05），线索改变的是出招（命中弱点 77% → 86%）而不是想再来（+0.15）**`[试玩者访谈(Claude) n=20/组]`。两个模型一致的只有：描述里的每一句都会被当成可能的规则信息。中
5. **缩小选择空间提升结果、不等于不卡（负结论）**：04 每次推荐 4 个后，新手星数 5.4 → 8.3，但教学时更卡——新手不知道"什么时候算教完"。第五轮的实时预览「它现在会怎么分」在模拟里是准确的"教完"信号（出现时 81~85% 拿 ≥2 星），第四轮那句提示是差信号（48%）；第六轮 Claude 配对：预览让人每单少用示例（5.07 → 4.40）、不少拿星；但 Claude 扮演的新手根本不卡（13/15 星），**对真人新手卡顿的效果仍未验证**。`[试玩者访谈(LLM) n=8/组]` `[模拟]` `[试玩者访谈(Claude)]` 中
6. **跨局结构不防厌倦，锯齿也不是原因（负结论）**：06 搭档季连玩 6 局，想再来和单局版一样下滑；第五轮把自适应目标改成"两局同向才调"，锯齿消失（P(赢|上局赢)/P(赢|上局输) 0.32/0.64 → 0.52/0.48）、连玩不变差，但仍然下滑。**第六轮 Claude 复核方向一致**（3.53 → 3.33，无聊 0.01 → 0.14），并发现 v5 对强玩家太松（Claude 胜率 92%，"过线后全在刷分"）。`[试玩者访谈(LLM)]` `[试玩者访谈(Claude)]` 中（跨模型一致）
7. **LLM 试玩者只能排除坏设计，不能选最好的设计；而且换试玩者模型，结论会变**：同内容的第 1 局两组想再来可差 0.8；第六轮同种子同提示词换成 Claude，07 的安慰剂效应、04 的新手卡点、06 的领先都没有复现，只有 06 连玩厌倦跨模型一致。**只有跨模型一致的结论才值得带到真人试玩。** `[试玩者访谈(LLM)]` `[试玩者访谈(Claude)]` 强（方法论）

## 怎么打开原型
- **双击 `prototypes/index.html`**（合集页，按推荐顺序列出），或直接双击任一 `prototypes/NN-名字/index.html`。纯 HTML/JS/CSS，无构建、无 CDN、离线可玩，手机和电脑都能玩。
- 每个原型打开后首屏只有一句目标和一个按钮；规则默认折叠，第一次用到时界面会提示。
- 默认**本地规则 AI**。顶部开关可切到**云端 AI**（免 key 的阿里云函数，超时/不合法/403 自动回退本地并提示；05 页面默认关闭云端；**2026-12-11 起因欠费不可用**；试玩模式下开关锁定为本地）。网络受限时 `node tools/proxy.mjs`。仓库里没有任何 API key。
- **给朋友试玩**：合集页点「开启试玩模式」，按 06 → 04 → 07 玩（06 想玩几局玩几局，最多 6 局），每局结束答 5 个小问题，最后在合集页「生成要发回的文字」并复制。不联网、不上传、不收集个人信息。kk 的操作清单（打包、找几个人、怎么回收、怎么统计）：`research/human-playtest-kit.md` §0。
- 手机上打开本地文件不方便时：`cd prototypes && python3 -m http.server 8000`，同一 Wi-Fi 下用手机访问 `http://<电脑IP>:8000/`（不要发布 Pages/Render）。

## 推荐排序（第六轮 · 最终，详见 `research/01-comparison.md`）
| 排序 | 原型 | 形式 | 第六轮做了什么 | 第六轮结果（Claude 试玩者）|
|---|---|---|---|---|
| 1 | **06 默契频道** | AI 队友 + 互相建模 | 跨模型复核连玩厌倦；7 个新人设 | 厌倦方向与 qwen 一致；v5 对强玩家太松（胜率 92%）；领先 04/07 不可区分 `[试玩者访谈(Claude)]` |
| 2~3 | **07 一盏灯下** | AI 当 GM + 立设定 | "明显不是线索"的氛围句对照；跨模型复核安慰剂 | 安慰剂效应不复现（−0.10）、氛围句 +0.05；线索提高命中率 `[试玩者访谈(Claude)]` `[人工编码]` |
| 2~3 | **04 教它分拣** | 玩家教 AI | Claude 配对：实时预览 vs 无 | 少用示例、不少星；新手卡顿测不出（天花板）`[试玩者访谈(Claude)]` |
| 进阶 | **08 隔墙有耳** | 06 的进阶模式 | 不改 | — |
| — | 05 圆桌卧底 | 社交推理 | 不再投入，云端默认关闭 | — |
| — | 01 / 02 / 03 | 吹牛骰 / 砍价 / 审讯 | 只保留 `research/components.md` | — |

04 与 07 的第 2/3 位**等真人数据决定**（7 个新人设与 Claude 评审里 04 略高于 07，均在噪声内）。

## 目录
```
prototypes/   index.html 合集页（推荐顺序 + 进阶模式 + 试玩模式） · NN-名字/{index.html, logic.js, ui.js, style.css}
              _shared/（rng、ai-client、onboard.js 首屏引导、playtest.js 真人试玩模式、样式、CONVENTIONS.md）
sim/          NN-名字.mjs 模拟 · 第五轮：06-wavelength-duo-adapt.mjs、07-lantern-gm-vocab.mjs、04-teach-bot-preview.mjs · *-ab.mjs A/B · *-r3.mjs 第三轮对照 · 第四轮：06-wavelength-duo-season.mjs、07-lantern-gm-clues.mjs、04-teach-bot-batch.mjs
              *-cloud.mjs · adapters/ 文字化 UI 接口（06 默认 v4 搭档季，@v3 单局版；07 @noclue；04 @pool/@b2/@pool2）
tools/        smoke.mjs · playtest/run.mjs 拟真试玩者（第四轮加 --hist all；第五轮加 7 个新人设 --personas new、--extra conf 补充提问；第六轮加 --backend claudez）· claudez.mjs Claude 后端 · run-r6.mjs / analyze-r6.mjs 第六轮 · cloud-403-test.mjs 云端 403 回退实测 · run-r5.mjs 第五轮跑测队列 · analyze-r5.mjs · analyze-r4.mjs 第四轮分析 · playtest-kit-e2e.mjs 试玩包真人点法走查
              aggregate-human.mjs 真人回收统计（第四轮加 06 连玩曲线）· playtest-kit-test.mjs · judge.mjs · compare-r2r3.mjs · analyze-replay.mjs · proxy.mjs
research/     CONCLUSIONS.md 研究结论（最终稿）· 01-comparison.md 第六版横向对比 · 02-why-no-replay.md · human-playtest-kit.md
              NN-名字.md 各原型报告（顶部"第六轮"/"第五轮"一节）· archive/（第一~五版对比）· data/（原始数据；playtest/r5、r6 为第五/六轮转录（r6 = Claude），r5/r6-analysis.json 为汇总，coding/ 为 07 困惑人工编码）
reviews/      监督者评审
```

## 复现
```bash
node tools/smoke.mjs                                    # 8 个原型 × 手机/电脑 + 语法 + key 扫描
node tools/playtest-kit-e2e.mjs                         # 试玩包按真人点法完整走查（两位"朋友"→问卷→导出→复制→aggregate）
node sim/06-wavelength-duo-season.mjs                   # 06 搭档季结构 [模拟]
node sim/07-lantern-gm-clues.mjs                        # 07 线索审计 + 线索可见度×读懂率 [模拟]
node sim/04-teach-bot-batch.mjs                         # 04 全池 vs 推荐 4 个（随手挑的新手）[模拟]
# 第四轮 LLM 试玩（会真实调用云端；同种子配对）
node tools/playtest/run.mjs 06-wavelength-duo --conds model --games 6 --hist all --seed 1400 --out r4/06-season-v4.json    # 对照 --conds model@v3；第二批 --seed 1450
node tools/playtest/run.mjs 07-lantern-gm --conds model --seed 1700 --out r4/07-clue.json                                   # 对照 --conds model@noclue；第二批 --seed 1750
node tools/playtest/run.mjs 04-teach-bot --conds model@b2 --seed 1800 --maxSteps 100 --out r4/04-b2.json                    # 对照 model@pool2；新手批 --personas newbie,impatient --seed 1900
node tools/analyze-r4.mjs
# 第五轮
node sim/06-wavelength-duo-adapt.mjs && node sim/07-lantern-gm-vocab.mjs && node sim/04-teach-bot-preview.mjs
node tools/run-r5.mjs                                   # 全部第五轮 LLM 跑测（同种子配对，已完成的自动跳过；云端恢复后补跑 04 / 新人设）
node tools/analyze-r5.mjs
# 第六轮（云端欠费，试玩者 = Claude Opus via claudez）
node tools/cloud-403-test.mjs                           # 云端 403 时自动回退本地并提示；试玩模式锁定本地
node tools/run-r6.mjs && node tools/analyze-r6.mjs      # 04 配对、7 新人设、06/07 跨模型复核、07 氛围句
node tools/aggregate-human.mjs research/data/human --out research/human-playtest-results.md   # 回收真人数据后
```
