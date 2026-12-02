# Session 任务切分与准确率计划

## 当前实现

Viewer 的 Tasks 页在执行前提供「大模型切分」和「规则切分」。规则切分在本地运行。大模型切分复用 Analyzer 的终端登录或供应商 API Key。Viewer 的「模型配置」显示当前 Analyzer、命令是否可用及登录命令。命令检查不验证认证，会话切分时才会请求模型。用户可用 `ccwhat web --agent claude --analyzer-agent codex` 切换 Analyzer，日志仍由 `--agent` 选择。

模型收到主会话用户请求、助手回复节选、工具名、文件路径和工具失败标记。长会话分批送给模型，每批带相邻轮和最新任务起点。模型根据用户是否转向可独立验收的目标来决定边界。程序校验事件 ID，从原始事件提取证据。模型标记为不确定的候选留在当前任务，供人工复核。第一阶段只在主会话用户消息处切分，同一条消息中的多个目标留在同一片段。模型出错时保留已有结果，用户可以继续使用规则切分。

## 准确率改进计划

1. **P0 · 建立人工基准。** 从 Claude Code、Codex 和 OpenCode 各抽 15–20 条脱敏会话，覆盖失败后返工、同文件的新目标、没有转折词的需求变化、只读分析、单条消息多目标和长会话。按 Session 分出调优集和留出集。双人标注边界事件 ID、目标和争议原因，复核分歧后固定留出集。
2. **P1 · 逐类修正误切和漏切。** 在同一批样本上比较规则和模型。在误切最多的类型优先补连续追问、失败重试和同目标实施步骤的正反例。在漏切最多的类型补同文件新目标和独立只读请求的例子。长会话单独检查窗口交界，只有实验显示有效才调整前后文长度。
3. **P2 · 对不确定边界复核。** 对模型标记不确定、或规则与模型强烈分歧的边界补充前后证据，再做定向二次判断。优先展示人工应检查的消息。对于同一条消息的多个目标，先标注对应的执行证据与稳定事件锚点，再评估是否能自动拆分。
4. **验收。** 以边界事件 ID 完全匹配的 Precision、Recall 和 F1 为主，辅以 ±1 轮命中率、每 100 个边界的人工修正次数、模型失败率和 P95 耗时。建议首轮在留出集上以模型 Precision 不低于规则且 F1 提升至少 5 个百分点为目标，并检查 Dataset 中任务证据有没有串段。真实会话的准确率以评测结果为准。

## 原规则基线

`ccwhat/task_segments/` 中的本地规则实现用于离线切分和准确率对照。

---

## 调用方式

```python
from ccwhat.task_segments import segment_session

result = segment_session(session_dict)  # session_dict 来自 ClaudeAdapter.load_session()
for task in result.tasks:
    print(task.task_id, task.title, task.status)   # status 永远是 "unevaluated"
```

HTTP API：

```http
POST /api/task-segments
Content-Type: application/json

{"sessionId": "<session-id>", "method": "rules"}
```

---

## 模块结构

```
ccwhat/task_segments/
  models.py      — 数据类：NormalizedEvent, EvidenceBundle, TaskSegment, ...
  events.py      — 将 raw JSONL 归一化为 NormalizedEvent 列表
  rules.py       — 规则加载器、意图分类、延续否决、Todo 抽取
  evidence.py    — 证据抽取：文件、命令、错误、final claim
  bm25.py        — 本地内存 BM25，用于 Todo/证据关联
  overlap.py     — 加权 Jaccard overlap，用于文件主题变化检测
  segmenter.py   — 核心状态机，整合上述模块
```

规则词典路径：`ccwhat/assets/task_segment_rules.json`

---

## 边界评分逻辑

每个候选边界（来自用户消息）计算一个综合分数：

| 信号 | 分值 |
|------|------|
| 命中新任务 marker（帮我/实现/修复/add/fix...） | +2.0 |
| 命中强边界词（另外/还有一件事...） | +2.0 |
| 用户 Todo 列表 | +1.5 |
| 前一任务已有 final claim | +1.0 |
| 前瞻窗口有 edit/write evidence（权重≥3） | +1.5 |
| 前瞻窗口有测试命令 | +1.0 |
| 文件 overlap 低（<0.25）且 module overlap 低（<0.5）且有 edit 证据 | +2.0 |
| **抑制：** 命中延续 marker（还是/继续/没通过...） | 否决（score→0） |
| **抑制：** 前瞻窗口只有 Read/Grep，无 edit | -1.0 |
| **抑制：** 文件 overlap 高（>0.5） | -1.5 |

**默认阈值**：`score >= 3.0` → 开新 Task。

可通过修改 `task_segment_rules.json` 中的 `thresholds.split_score` 调整。

---

## 调参旋钮

所有旋钮都在 `ccwhat/assets/task_segment_rules.json`：

| 字段 | 作用 |
|------|------|
| `thresholds.split_score` | 边界分数阈值，越高越保守（默认 3.0） |
| `thresholds.file_overlap_low` | 文件 overlap 低阈值（默认 0.25） |
| `thresholds.module_overlap_low` | 模块 overlap 低阈值（默认 0.5） |
| `new_task_markers.zh_phrases` | 中文新任务关键词列表 |
| `continuation_markers.zh_phrases` | 中文延续/反馈关键词列表 |
| `file_weights.edit_weight` | 编辑操作文件权重（默认 3.0） |
| `file_weights.downgrade_patterns` | 通用文件降权系数（README、lock 等） |

---

## 设计原则

- **Precision > Recall**：宁可少切（保守），也不把一个连续任务切碎
- **第一版 status 永远是 `unevaluated`**：不做成功/失败判断
- **Subagent 归属主任务**：subagent 不单独开新 Task
- **工具 Todo 不切分**：只有用户目标型 Todo 才能产生候选 Task
- **Final claim 关闭 Task**：后续反馈消息 reopen，而非开新 Task

---

## 已知局限

1. 隐含的新需求（用户没有明确说"新任务"）可能漏切
2. 前后端同时修改但属同一任务的场景可能误切（通过 module overlap 缓解）
3. 中文分词依赖 2-gram，罕见词组可能误判
4. 对于频繁跨主题来回的 session，会标记 `is_ambiguous: true`，不强行细切

---

## 调试

API 返回 `debugBoundaries` 数组，每项包含：

```json
{
  "eventId": "main:32",
  "score": 4.5,
  "shouldSplit": true,
  "reasons": ["user_new_task:feature:+2.0", "window_edit_weight:3.0:+1.5", ...]
}
```

通过 reasons 可以快速定位是哪个信号触发了切分，方便补充规则。
