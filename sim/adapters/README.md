# 文字化 UI 状态接口（adapter）

供 `tools/playtest/run.mjs`（LLM 拟真试玩者）与 A/B 对照脚本使用。每个保留原型一个 `sim/adapters/NN-name.mjs`：

```js
export const meta = {
  id: '06-wavelength-duo', title: '默契频道',
  rules: '与页面上的玩法说明一致的 3~6 行文字',
  conditions: { rule: '完全规则 AI 的说明', model: '玩家建模 AI', cloud: '云端 LLM AI' }, // 无 A/B 的原型只写 default
  defaultCondition: 'model',
};
export async function createSession({ seed, condition, carry, cloud, gameNo }) {
  // carry：上一局 session.carry() 的返回值（跨局记忆），首局为 null
  // cloud(messages, {temperature,max_tokens}) -> {ok, text, ms}：condition==='cloud' 时 AI 侧使用；失败要回退本地（与网页一致）
  return {
    async view() { return { text, actions: [{ id, label }], free: '若某操作需要自由输入，在这里提示格式', trivial: false } },
    async act({ id, free }) { return { text: '这一步之后界面上出现的反馈（AI 台词/结算）' } },
    get over() {},
    result() { return { win, score, text: '一句话结果', metrics: {} } },
    carry() { return 可 JSON 序列化的跨局状态 },
  };
}
```
约定：
- `view().text` 只能包含**真人在页面上看得到**的信息（不得泄露隐藏状态）。
- `trivial: true` 表示该界面只有"继续/下一步"这类无决策操作（用于估算"第一个决策点出现在多少秒"）。
- 非法输入不要抛错：返回 `{text:'提示…'}` 且不推进状态。
