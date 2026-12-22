# 安装 Token Stats

使用 **WorkBuddy 国内版或国际版**，请直接看 [WorkBuddy 连接器](#workbuddy)。使用 Antigravity 请看 [MCP App](#antigravity)。下面的 npm 安装命令和第 1 至 4 步适用于 DeepSeek Harness。

**[npm 包](https://www.npmjs.com/package/@jiashengfu/token-stats)** · **[下载 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip)** · **[返回项目介绍](README.md)**

**安装 Harness 仓库版 2.0.0** 可直接[下载 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip)，然后按下文第 1 至 4 步安装。源码包内已有客户端，无需执行 npm 构建。npm 渠道以注册表中实际发布的版本为准。

## 通过 npm 安装已发布版

已安装 Harness 的 `dsh` CLI 时，运行：

```bash
dsh plugin --profile web add @jiashengfu/token-stats
```

将 `web` 替换为实际使用的 profile 名称；插件只安装到指定 profile。安装后重启对应 profile，并刷新界面。

若已安装旧的 `@local/token-stats`，请先在同一 profile 中移除旧插件，避免两个版本重复注册同一面板与接口。新包名为 `@jiashengfu/token-stats`，浏览器设置使用的存储键保持不变。

如需使用旧版 1.8.1，可运行以下命令。

```bash
dsh plugin --profile web add @jiashengfu/token-stats@1.8.1
```

没有 CLI 或希望使用本地文件夹时，按下面的步骤安装。

## 1. 确认运行环境

- 已安装并运行支持本地插件安装的 **DeepSeek Harness**。
- 支持 **Windows / macOS**。GPU 监测仅在 macOS 且系统返回可用指标时显示。
- `dsh-better-sidebar` 为可选集成，无需提前安装。

Harness 侧边栏需要对应的宿主。使用 WorkBuddy 无需安装 DeepSeek Harness。

## 2. 下载并解压

点击上方 **下载 ZIP**，或在仓库首页选择 **Code → Download ZIP**，然后解压。

安装时请选择同时包含下面这些文件的文件夹，通常叫 `token-stats-main`：

```text
token-stats-main/
├── package.json
├── cordis.patch.yml
├── index.js
├── client.js
├── stats-core.js
├── stats-pricing.js
├── icon.svg
└── locale/
```

不要选择 ZIP 文件本身，也不要选择解压目录的上一级。

也可以通过 Git 获取：

```bash
git clone https://github.com/FelixJiashengFu/token-stats.git
```

这种方式安装时选择克隆得到的 `token-stats` 文件夹。

## 3. 安装到 Harness

任选一种方式：

**通过插件管理安装：** 在 Harness 的插件管理中选择「安装本地插件 / Install local bundle」或对应的本地安装入口，指向上一步的文件夹。具体入口名称以宿主版本为准。

**让 Harness 中的 AI 帮你安装：** 将下面的占位内容替换为实际完整路径后发送：

```text
安装这个本地插件包：<解压后的文件夹完整路径>
```

## 4. 刷新并打开统计

安装完成后刷新页面：Windows 按 `Ctrl+R`，macOS 按 `Cmd+R`。

- **左侧栏 → Token 统计：** 完整面板，查看当前会话翻转卡、趋势（含缓存率与均值参考线）、模型分布、会话明细与设置。
- **右侧栏 → Token 统计：** 紧凑面板，在当前对话旁默认直接显示本会话 Token 统计，点击卡片（或按 `F`）即可 3D 翻转查看总 Token。

首次打开会索引已有历史会话，界面有进度提示。会话越多、日志越大，等待时间可能越长；完成后会增量更新。

## 5. 设置你的月度预算

在完整面板中打开设置，选择计价模式并填写月度预算。

- **内置价格表模式：** 总成本、本月成本和预算以 **加元（CA$）** 为单位；DeepSeek 模型行显示人民币，Google 模型行换算为加元。价格与汇率来自项目内置快照，不会实时更新。
- **自定义单价模式：** 按你输入的单价和货币符号计算。仅修改货币符号不会自动换算金额。

在自定义模式下选择模型旁的“单独设置”，即可调整其四类单价。切换回“使用默认单价”会撤销该模型的覆盖。在预算框中填 0 可关闭提醒。保存后，完整面板和侧边栏会同步更新。取消或按 Esc 放弃本次修改。

设置保存在当前浏览器的 `localStorage` 中。更换浏览器或清理站点数据后，可能需要重新设置。如果出现保存失败提示，请检查站点的存储权限。

成本与月底预测均为估算；未计价的模型不代表免费，实际结算以服务商账单为准。详细规则见 [成本说明](README.md#成本有依据预算更直观) 和 [`stats-pricing.js`](stats-pricing.js)。

## 6. 查看和导出明细

在会话表里搜索标题、ID 或模型，选择筛选条件和排序方式。点击会话名称展开各模型用量。“导出 CSV”包含当前筛选结果的全部页面，保留每个会话的完整用量。时间以 UTC 写入文件。全部未计价的会话保留空白成本，部分计价的会话另列未计价 Token 数。分享前请检查会话标题和 ID。

## 常见问题

| 遇到的情况 | 可以先这样检查 |
| --- | --- |
| 安装时找不到插件文件 | 确认所选目录内直接包含 `package.json` 与 `cordis.patch.yml`，没有多套一层文件夹 |
| 安装后没有入口 | 刷新页面，并在插件管理中确认 `@jiashengfu/token-stats` 已启用；再检查宿主是否支持本地插件 |
| 首次打开还没有完整统计 | 查看索引进度并等待完成；大量历史日志需要更长时间 |
| 日志读取失败 | 选择会话表中的“读取异常”，检查受影响的会话。修复读取条件后点击刷新，插件会重试 |
| 暂停自动刷新后数据没变化 | 点击刷新，或在完整面板中重新选择刷新间隔。面板隐藏期间不会持续轮询 |
| 某些会话用量为空 | 确认 Harness 仍保留对应日志，且服务商响应中包含用量数据；插件不能补回缺失记录 |
| 某些模型显示「未计价」 | 当前内置表没有匹配该模型或请求时段的规则；可查看价格文件或使用自定义单价模式 |
| Windows 看不到 GPU | GPU 监测仅支持 macOS，这是当前的平台差异 |
| 桌面端提示读取失败 | 若页面以 Electron `file://` 加载，相对路径请求可能失败；请改用 Harness 的 Web 界面 |

仍有问题？请 [提交 Issue](https://github.com/FelixJiashengFu/token-stats/issues)，附上操作系统、Harness 版本、插件版本和复现步骤。截图与日志请先脱敏。

## 更新与卸载

**更新 npm 安装：** 将命令中的 `web` 替换为实际 profile 名称，再运行：

```bash
dsh plugin --profile web add @jiashengfu/token-stats@latest
```

更新后重启对应 profile 并刷新界面。

**更新本地安装：** 下载新版并解压到新的文件夹，再通过宿主提供的更新或本地安装入口加载。若宿主不支持直接替换同名插件，可先移除旧插件再安装新版；请保留原文件夹，便于需要时回退。

**卸载：** 在插件管理中移除 `@jiashengfu/token-stats`，刷新页面。插件不会删除你的会话记录。

## 数据与访问范围

插件通过 Harness 的会话服务读取日志，在 Host 侧计算统计，不主动向外部统计服务上传会话数据。统计接口包含用量、会话标题等聚合信息，不包含聊天正文。

统计接口复用宿主 Web 服务，没有插件独立的访问认证；同机进程可能读取统计，远程部署时请使用宿主的访问控制。

<a id="antigravity"></a>

## 安装为 Antigravity 插件（MCP App）

如需在 **Antigravity** 中使用（在右侧辅助栏 `aux_pane` 和左侧栏全局入口打开「Token 统计」）：

1. 确认本机已安装 Node.js 22+（推荐 Node 24，需内置 `node:sqlite` 与 `zlib.zstdDecompress` 支持）。
2. 构建并同步安装到本地 Antigravity 插件目录 `~/.gemini/config/plugins/token-stats`：

```bash
git clone https://github.com/FelixJiashengFu/token-stats.git
cd token-stats/adapters/mcp-app
npm ci --ignore-scripts
npm run build
npm run sync:antigravity
```

3. 安装完成后，Antigravity 会自动发现 `~/.gemini/config/plugins/token-stats/`。可在顶部「+」面板菜单或左侧栏打开 **Token 统计**，或在对话中直接让 AI 打开 Token 统计面板或查询用量摘要。
4. 数据源可在面板顶部切换：**Antigravity**（读取 `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` 与 `conversation_summaries.db`）、**DeepSeek**（`~/.dsh/sessions`）、**Muse**（`~/.muse-harness/sessions`）、**WorkBuddy 国内版**、**WorkBuddy 国际版**或**全部汇总**。月度预算与自定义单价保存在 `${PLUGIN_DATA}/settings.json`。

<a id="workbuddy"></a>

## 安装 WorkBuddy 国内版与国际版连接器

从本仓库源码构建，建议安装 Node.js 24。无需另装 Harness、Antigravity 或购买 API Key。已安装 Git 时可以运行以下命令，也可以下载源码 ZIP 并在解压后的 `adapters/mcp-app` 目录执行最后两行。

```bash
git clone https://github.com/FelixJiashengFu/token-stats.git
cd token-stats/adapters/mcp-app
npm ci --ignore-scripts
npm run build
```

在同一目录选择对应命令。要在两个客户端中都使用，可分别执行一次。

| 客户端 | 安装或更新 | 写入的配置 | 默认来源 |
| --- | --- | --- | --- |
| WorkBuddy 国内版 | `npm run sync:workbuddy -- cn` | `~/.workbuddy/mcp.json` | `workbuddy` |
| WorkBuddy AI 国际版 | `npm run sync:workbuddy -- intl` | `~/.workbuddy-ai/mcp.json` | `workbuddy-ai` |

1. 安装器把 `server.mjs` 和 `app.html` 复制到 `~/.token-stats-mcp/<默认来源>/bin/`，仅在选定客户端注册 `token-stats`。首次修改已有配置时在旁边创建 `mcp.json.bak-<时间戳>`。遇到损坏的 JSON、符号链接或不同的同名连接器时停止写入。备份可能包含其他服务的敏感配置，请妥善保存。
2. 打开 **连接器 → 自定义连接器**（**Connectors → Custom connectors**）。找到 `token-stats`，核对后点击「信任 / Trust」。若未看到新条目，请重启该客户端。官方入口见 [国内版连接器说明](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector) 和 [国际版连接器说明](https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector)。
3. 新建对话，使用下面任意一条提示。文字查询不依赖嵌入式面板。`open_token_stats` 同时提供文字摘要与 MCP Apps 资源，能否显示交互面板取决于客户端对 MCP Apps 的支持。

```text
调用 token-stats 的 get_token_stats_summary，查看当前版本累计和本月用量，列出前五个会话。
调用 get_token_stats_summary，source 设为 workbuddy，查看国内版。
调用 get_token_stats_summary，source 设为 workbuddy-ai，查看国际版。
调用 open_token_stats，source 设为 all，range 设为 30，显示两版合计和最近 30 天趋势。
```

### 数据范围和统计口径

- 每个 WorkBuddy 连接器都能读取本机两版日志，`all` 只汇总这两版。Antigravity 与通用 MCP 服务的 `all` 还包括 Antigravity、DeepSeek Harness 和 Muse Harness。两版即使出现相同会话 ID 也会分行显示。
- 默认在 `~/.workbuddy/` 与 `~/.workbuddy-ai/` 的 `projects/`、`sessions/` 下查找 `.jsonl`。Windows 中 `~` 为用户目录。跳过空文件、`subagents/` 子目录及未完成的 JSON 行。缺少日志时不会用积分或上下文容量推算 Token。
- 同一会话的同一模型请求只计一次。助手消息和 `function_call` 都可能记录用量，同一轮内的多个模型步骤分别计入。优先采用日志的输入、输出和总量，补齐缓存与推理明细。常见格式中缓存命中已包含在输入内。推理作为输出子项展示。**费用按模型价格估算，WorkBuddy 积分账单请在客户端查看。**
- 日志由本地进程只读解析。MCP 工具可能向宿主和当前模型提供会话 ID、显式标题、模型名和用量。不会用用户消息正文填充缺失标题，也不回传工具参数、思考正文或工作路径。分享 CSV 前请检查标题和 ID。

### 手动配置、更新和卸载

- 只生成 JSON 可运行 `node dist/workbuddy.mjs cn --print` 或 `node dist/workbuddy.mjs intl --print`。把 `mcpServers` 中的 `token-stats` 条目合并到现有配置。手动方式直接使用构建目录，需保留其中的 `server.mjs` 和 `app.html`。
- 自定义数据根目录可在 MCP 的 `args` 中追加 `--workbuddy-dir=<国内版根目录>`、`--workbuddy-ai-dir=<国际版根目录>`，也可设置 `TOKEN_STATS_WORKBUDDY_DIR` 和 `TOKEN_STATS_WORKBUDDY_AI_DIR`。请指定包含 `projects` 或 `sessions` 的绝对路径。命令行参数优先。
- 预算、价格和保存的来源位于 `~/.token-stats-mcp/<默认来源>/settings.json`。两版设置各自保存。更新时重新构建，执行对应的安装命令并重载该连接器。
- 卸载时在自定义连接器中移除 `token-stats`，按需删除对应的 `~/.token-stats-mcp/<默认来源>/`。请保留 WorkBuddy 自身的会话目录。
