# 更新记录

## 未发布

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
