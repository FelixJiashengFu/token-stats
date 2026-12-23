# 更新记录

## 2.1.0 · Antigravity 桌面端与 CLI

- 为 [GitHub Release](https://github.com/FelixJiashengFu/token-stats/releases/tag/v2.1.0) 提供预构建的 Antigravity 和 DeepSeek Harness 插件安装包。Antigravity 更新时若有文件被锁定，同步命令会报告失败，保留旧版本号。
- 区分桌面和 CLI 日志。按需读取所选来源，处理追加、重写与同一步骤的用量修正，不再用聊天预览充当会话标题。
- 侧栏和全页面板可以跟随宿主提供的会话 ID，也可手动固定会话。修复窄屏「查看」、重复打开时的筛选、受限面板内的设置保存与复制功能。
- 补充 Gemini 底层 API 参考价与预算摘要。CSV 支持按峰值上下文、缓存命中率排序并导出上下文和缓存节省明细。

## 2.0.0

### 会话优先 3D 翻转卡与交互体验

- **有会话时默认显示当前会话统计，点一下翻转查看总 Token。** 在 DeepSeek Harness（通过原生右栏 `sidebar.right.pane.tab`、`sessions.list` 主视图订阅、`dsh.sessions.current` 与进行中会话自动识别）以及 Antigravity / WorkBuddy MCP App 中，顶部主卡片升级为 3D 翻转卡：正面展示当前会话的 Token 总量、输入/缓存/输出构成、估算成本与总占比、最新与峰值上下文、请求数/均次消耗及本会话模型明细；点击卡片任意空白区域、右上角翻转按钮或按快捷键 `F` 即可平滑 3D 翻转到背面查看全部总 Token，支持无障碍 `inert` 焦点衔接与 `prefers-reduced-motion`。
- **切换会话自动翻回正面，支持一键聚焦任意历史会话。** 切换对话时自动回到当前会话正面；在会话表或右栏排行中点击任意会话即可固定到顶部翻转卡查看，支持一键「回到当前」。

### 深度用量洞察与缓存节省

- **真实上下文窗口追踪。** 在 `stats-core.js` 中逐请求记录每场会话的最新上下文（`lastInput`）和峰值上下文（`peakInput`），并精确处理同步替换与重试回退。会话表新增按「峰值上下文」与「缓存命中率」排序。
- **真实缓存节省估算。** 在 `stats-pricing.js` 中按已验证的官方峰谷/固定价差计算每次缓存命中所节省的费用（`cnySaved` / `usdSaved`），并在自定义单价模式下同步计算，在会话卡、总计卡、月度预算卡与模型明细中直观展示「缓存已省」与「本月缓存已省」。
- **趋势图升级。** 用量趋势新增「缓存率」指标，补充均值/峰值摘要与水平平均参考虚线；工具提示同步显示该时段缓存命中率。
- **月度预算节奏与快捷操作。** 预算卡新增节奏状态徽章（节奏正常 / 接近上限 / 预计超支 / 已超预算）、日均消耗与剩余日均可用额度；模型分布支持一键「查看相关会话」跳转筛选；页头新增「复制摘要」一键导出 Markdown 汇总，支持 `F` 翻转与 `R` 刷新快捷键。
- **MCP 工具支持指定会话。** `open_token_stats` 与 `get_token_stats_summary` 新增可选 `sessionId` 参数，可直接聚焦单场会话并输出详细统计。

### WorkBuddy 国内版与国际版

- 新增两个本地数据源和按版本安装的 MCP 连接器。面板、用量摘要、价格设置和 CSV 导出均可区分两版。Antigravity 面板也可以查看两版记录。
- 识别助手回复与工具调用的用量，合并同一请求的重复字段和日志副本，避免重复计算缓存命中及推理 Token。
- 修复面板首次打开和快速切换来源时可能显示错误数据的问题。WorkBuddy 连接器的「全部」只包括本机两版 WorkBuddy。
- 增加隔离安装、stdio 调用、浏览器交互和跨平台测试。[查看安装与使用说明](INSTALL.md#workbuddy)

## 1.9.0

### 用量和费用

- 支持嵌套流用量和显式重试事件。重复上报跨小时、跨日期或切换模型时，同步修正请求数和费用。
- 按宿主自然日计算活跃会话和时间窗口，补齐空白日期。全部历史不再截断到最近 180 个有用量的日期。
- 自定义价格按每个时间段内实际用过的模型计算。区分完全未计价和部分计价，保留旧版设置键。

### 面板与性能

- 完整面板和侧边栏共享轮询。支持增量读取活动日志、按版本刷新以及隐藏时暂停。原有 GET 路径与默认完整响应保留。[性能与接口说明](docs/performance.md)
- 新增缓存命中率、预算余额、趋势图键盘操作、会话分页与模型筛选、明细展开和 CSV 导出。设置支持取消预览，保存失败时保留草稿。
- 样式仅作用于统计面板，不再为宿主的其他侧栏入口添加外框。
- 增加核心与宿主回归测试、浏览器交互与无障碍检查，以及跨平台 CI。

### Antigravity MCP App 适配（`adapters/mcp-app` & `adapters/antigravity-plugin`）

- 新增 SEP-1865 MCP App 服务端与单文件交互面板，支持 Antigravity 侧边栏（`aux_pane`）与全屏面板（`global`）入口。
- 支持增量读取本机 Antigravity `transcript.jsonl` 与 `conversation_summaries.db`，并可切换/汇总本机 DeepSeek Harness 与 Muse Harness 会话日志。
- 设置持久化到 `${PLUGIN_DATA}/settings.json`，支持 CSV 安全导出与 macOS/Linux/Windows CPU/内存/GPU 监控。

## 1.8.1

### 分发与安装

- 以 `@jiashengfu/token-stats` 提供 npm 分发，支持通过 `dsh plugin` 安装到指定 profile。
- 包名、Host 配置和客户端注册统一使用正式名称，替代本地包名 `@local/token-stats`。
- 完善项目首页、安装与更新指南、价格币种说明及常见问题。

### 从本地版迁移

在同一 profile 中移除旧的 `@local/token-stats`，再安装 `@jiashengfu/token-stats`，避免重复注册。Token 统计路由、面板标识和浏览器设置存储键保持不变。
