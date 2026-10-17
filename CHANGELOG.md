# Changelog

## 0.2.0 — DSH 0.2.0-rc.2 适配

面向 DeepSeek Harness `0.2.0-rc.2` 的适配版本。

### 修复

- **面板打开即崩溃（React error #130）**：侧边栏徽章打开时抛出
  `Element type is invalid … got: undefined`，整个 slot 条目被卸载。
  原因是客户端 bundle 从 `@deepseek-ai/dsh-client-ui-primitives` 引入了
  `IconRefreshOutline14`、`IconChevronLeftOutline14`、`IconChevronRightOutline14`，
  这三个 `*14` 图标在 0.2 的 primitives 中已被移除。前端现在**不 import 任何
  Harness 客户端包**，图标全部内联绘制（16px 网格、`currentColor`），
  `Tooltip` 改用原生 `title`。
- **`GET /api/usage-stats/usage` 返回 500**：旧的聚合读 `session.events`
  （0.2 已移除），并调用 `sessionPersistence.listSnapshots()` /
  `readFrom()`（0.2 已不存在）。改为 `persistence.list()` +
  `open(id, "read")` + `handle.read(offset)` + `close()`，
  并保留 `sessions` 作为无持久化会话的兜底。
- **用量统计口径**：`assistant/chunk` 事件在 0.2 已不存在，用量改由
  `assistant/message` 的 `data.usage`（或该事件 `stream` 中最后一个 `usage`
  chunk）承载，`assistant/attempt` 也计入；同一 `(turn, step)` 替换而非累加，
  `llm/retry-started` 清空槽位。
- **供应商连接信息**：`settings.get(ns)` 已移除，改用 `settings.describe()`
  的实时配置投影，并按 `listConfigurableProviders()` 给出的
  `settingsNs` / `settingsPath` 取回 `apiKeyEnv` / `baseURL` / `displayName`。
- **未定义的主题令牌**：`--dsw-alias-fill-l1` / `--dsw-alias-fill-l2` 在当前
  主题中不存在，导致进度条、状态胶囊、图例色块的底色消失。改为
  `--tdt-fill-1/2`（`--dsw-alias-bg-layer-2` / `--dsw-alias-bg-skeleton` 的别名）。

### 改进

- **聚合性能**：按日志产物的稳定标识（`sizeBytes` + `eventCount`）判重，
  不再使用后端 `revision`（旧格式产物的 revision 会混入全语料哈希，任何一个
  会话写入都会让所有旧日志失效并重新解码）。无法打开的旧格式日志按同一标识
  记忆并跳过，警告合并为一条。实测 121 个本地会话：冷启一次约 34 s（后台），
  之后每次约 0.2 s。
- **徽章显示今日用量**：面板未打开时也会加载一次用量，徽章直接显示今日
  token 数（`39.7M`），不再需要先打开面板。
- **供应商选择器收敛**：只列出已配置的供应商（此前会把目录里几十个
  `pending` 路由全部塞进下拉框）。
- **趋势图与日用量条**：横轴末端标签向内锚定，不再被 viewBox 裁切；
  “最近 14 天”的条形恢复按比例绘制（此前 `flex:1` 让所有条形一样长）。
- **余额可用性判断**：`/account` 返回 `available`、`/balance` 返回
  `isAvailable`，两种字段都接受，余额充足时不再显示“不可用”。
- 面板请求超时放宽（用量 45 s / 账户 25 s），覆盖重启后首次冷聚合。

## 0.1.0

首个公开版本：每日用量热力图、按日按模型明细、供应商余额、订阅配额窗口。
