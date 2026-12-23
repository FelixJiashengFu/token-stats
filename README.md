<div align="center">

# Token Stats

**查看每次 AI 对话的 Token 用量、上下文峰值和估算成本。支持 Antigravity、DeepSeek Harness、Muse Harness 和 WorkBuddy 国内版与国际版。**

[![检查](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml/badge.svg)](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml)
[![GitHub Release 2.1.0](https://img.shields.io/badge/release-v2.1.0-166d65?style=flat-square)](https://github.com/FelixJiashengFu/token-stats/releases/tag/v2.1.0)
[![npm](https://img.shields.io/npm/v/%40jiashengfu%2Ftoken-stats?style=flat-square&color=166d65)](https://www.npmjs.com/package/@jiashengfu/token-stats)
![平台](https://img.shields.io/badge/Windows_%7C_macOS-334155?style=flat-square)
![语言](https://img.shields.io/badge/中文_%7C_English-334155?style=flat-square)

**[下载 Antigravity 插件 ZIP](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-antigravity-v2.1.0.zip) · [下载 DeepSeek Harness 插件 ZIP](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-harness-v2.1.0.zip)**

[安装与更新](INSTALL.md) · [WorkBuddy 连接器](INSTALL.md#workbuddy) · [源码 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/tags/v2.1.0.zip) · [更新记录](CHANGELOG.md) · [English](#english)

![Antigravity 的 Token Stats 面板，显示当前会话用量、上下文、缓存节省、月度预算、趋势和模型占比](https://raw.githubusercontent.com/FelixJiashengFu/token-stats/main/docs/antigravity.png)

<sub>Antigravity 插件界面，使用合成会话演示。运行时按需读取本机日志。</sub>

</div>

## 在 Antigravity 中快速开始

1. [下载 v2.1.0 安装包](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-antigravity-v2.1.0.zip)，解压后将整个 `token-stats` 文件夹放进下表的目录。包内已包含编译好的界面和服务，无需运行 npm。
2. 在左侧 **Plugins → Token 统计** 打开全页面板，也可从对话侧栏的 **+** 打开。首次使用默认显示桌面端记录，点 **AGY CLI** 查看命令行记录。
3. 试试「打开 Token 统计，查看当前会话的上下文和缓存命中率」。只想要文字时，可以说「汇总本月用量和预计月底成本，列出历史用量最高的五个会话」。

| 系统 | 解压后应存在的文件 |
| --- | --- |
| Windows | `%USERPROFILE%\.gemini\config\plugins\token-stats\plugin.json` |
| macOS | `~/.gemini/config/plugins/token-stats/plugin.json` |

交互面板需要 [Antigravity App 2.34.0 或更新版本](https://antigravity.google/docs/mcp-apps/)。IDE 和 CLI 可通过对话获取文字摘要。建议使用 Node.js 24。升级旧版、检查插件状态或从源码构建，请看[安装指南](INSTALL.md#antigravity)。

## 先从这四个问题开始

| 想查什么 | 在哪里看 |
| --- | --- |
| 当前对话耗了多少？ | 宿主提供会话 ID 时，顶部卡片显示会话用量、当前与峰值上下文、缓存命中率和分模型明细。**点击卡片或按 `F` 翻转查看总量**。未确认当前会话时，Antigravity 会显示总量或标注「最近活跃会话」。 |
| 今天为什么用得多？ | 在**用量趋势**里切换「Token / 估算成本 / 缓存率」和「今日分时 / 7 / 30 / 90 / 180 天 / 全部」，对照水平平均参考线并用鼠标、触屏或键盘方向键查看每个时段。 |
| 哪场对话最耗或上下文最大？ | 在**各会话用量与成本**里按总量、成本、最近活动、创建时间、缓存命中率或峰值上下文排序。点「查看」可把任意会话固定到顶部翻转卡，也可在模型分布里一键筛选相关会话。CSV 包含筛选后的所有页。 |
| 本月预算还够吗？ | 在**月度预算**里看节奏状态徽章、日均消耗、剩余日均可用额度、月底预测与本月缓存已省金额。在**价格与预算设置**里填 0 可关闭预算提醒。 |

CPU、进程与系统内存、运行时间随面板一起刷新。macOS 在系统提供可用指标时额外显示 GPU。

## 安装

### 方式一：DeepSeek Harness 插件（原生 Cordis）

[下载 Harness v2.1.0 安装包](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-harness-v2.1.0.zip)，解压后通过 Harness 的本地插件入口选择含 `package.json` 和 `cordis.patch.yml` 的目录。支持原生侧边栏和可选的 `dsh-better-sidebar`。

<details>
<summary>查看 DeepSeek Harness 面板（合成会话）</summary>

![DeepSeek Harness 中的会话翻转卡、缓存节省、月度预算和用量趋势](https://raw.githubusercontent.com/FelixJiashengFu/token-stats/main/docs/dashboard.png)

</details>

**使用 npm 已发布版**，可运行下面的命令。将 `web` 换成你实际使用的 profile，具体版本见 [npm](https://www.npmjs.com/package/@jiashengfu/token-stats)。

```bash
dsh plugin --profile web add @jiashengfu/token-stats
```

重启对应 profile 后刷新界面。首次打开会显示索引进度。请避免在同一 profile 同时启用多个版本。详见[安装与排查指南](INSTALL.md)。

### 方式二：Antigravity 插件（MCP App）

按[上方步骤](#在-antigravity-中快速开始)安装预构建插件。数据源「全部」合并桌面端、CLI、DeepSeek Harness、Muse Harness 和 WorkBuddy 两版。要单独对比桌面与 CLI，分别查询 `antigravity` 和 `antigravity-cli`。价格和预算设置保存在 `${PLUGIN_DATA}/settings.json`。

### 方式三：WorkBuddy 国内版与国际版

通过本地 MCP 连接器查用量。安装后可以对 WorkBuddy 说「用 token-stats 查看本月用量，再列出累计用量最高的五个会话」。支持 MCP Apps 的客户端还能打开交互面板。

使用 Node.js 24，在仓库根目录运行以下命令构建一次。

```bash
cd adapters/mcp-app
npm ci --ignore-scripts
npm run build
```

| 要接入的客户端 | 在同一目录运行 | 首次打开的数据源 |
| --- | --- | --- |
| WorkBuddy 国内版 | `npm run sync:workbuddy -- cn` | `workbuddy` |
| WorkBuddy AI 国际版 | `npm run sync:workbuddy -- intl` | `workbuddy-ai` |

进入「连接器 → 自定义连接器」，找到 `token-stats` 并按提示信任。每条安装命令只更新对应客户端，写入前会备份原配置。在这两个客户端中，切换「全部」即可合并两版日志。费用按模型单价估算，实际扣除的积分以客户端账单为准。[查看路径、权限及排查方法](INSTALL.md#workbuddy)。

<details>
<summary>查看 WorkBuddy 两版合并面板（使用合成会话）</summary>

![WorkBuddy 合并视图，顶部可切换版本，会话表使用 WB CN 和 WB Intl 区分来源](https://raw.githubusercontent.com/FelixJiashengFu/token-stats/main/docs/workbuddy.png)

</details>

## 2.1.0 更新

- **桌面和 CLI 分开统计。** 打开单个来源只扫描对应目录。修复文件改写、重复上报与追加写入时的计数，标题缺失时保留会话 ID。
- **侧栏支持切换和固定会话。** 窄屏也能点「查看」。再次打开面板会清除上次调用留下的筛选条件。内嵌环境限制剪贴板时，可手动复制摘要或 CSV。
- **成本和预算。** 补充 Gemini API 参考价。文字摘要可查看日均消耗、剩余额度与月底预测。CSV 增加上下文、缓存率和节省金额列，沿用面板排序。

<details>
<summary>查看 2.0.0 的会话翻转卡与趋势功能</summary>

- **会话优先 3D 翻转卡。** 检测到当前活动会话时，主卡片默认直接显示该会话的 Token 构成、当前与峰值上下文、估算成本、总占比与缓存节省金额；点击卡片或按 `F` 平滑 3D 翻转查看全部总 Token。切换对话自动重置到新会话正面，也可从会话表或侧边栏排行点选任意历史会话聚焦查看。
- **真实缓存节省与上下文窗口追踪。** 按官方价表峰谷/固定价差（或自定义单价）逐条计算缓存命中省下的费用；同步追踪每场会话的最新上下文与峰值上下文，精确处理同步替换与重试。
- **趋势与预算全面增强。** 用量趋势新增「缓存率」视图、均值/峰值汇总与平均参考虚线；月度预算新增节奏状态徽章、日均消耗、余日均可用额度与本月缓存节省；支持模型一键跳转筛选会话、按缓存率/峰值上下文排序、一键复制 Markdown 摘要及 `F` / `R` 快捷键。
- **MCP 聚焦单会话。** `open_token_stats` 与 `get_token_stats_summary` 支持可选 `sessionId` 参数，在 Antigravity 和 WorkBuddy 中同样支持会话翻转卡。

</details>

<details>
<summary>查看 1.9.0 性能优化记录</summary>

- **减轻刷新负担。** 完整面板与侧边栏共享请求。面板隐藏后暂停轮询。支持范围读取的活动会话只取新增事件，索引和统计结果按版本复用。
- **分清重试和重复上报。** 支持压缩流中的用量记录。跨天或切换模型的替换样本会同时更新请求数、Token 和费用。
- 在 2,000 个合成会话的本机测试里，面板首包缩小 **27.5%**。用量不变且仅有一个 CPU 样本时，刷新响应由 1,267,875 B 降至 ~704 B。长会话追加后，仅增量读取 1 条新增事件。[查看测试条件、接口说明和复现方法](docs/performance.md)。

</details>

## 统计口径

```text
总 Token = 未缓存输入 + 缓存读取 + 缓存写入 + 输出
缓存命中率 = 缓存读取 / (未缓存输入 + 缓存读取 + 缓存写入)
单次上下文 = 未缓存输入 + 缓存读取 + 缓存写入
```

- 推理 Token 包含在输出中，只单独展示。Harness 分叉会话跳过标记为继承的事件。
- Harness 的同一 turn / step 连续上报的用量相互替换。匹配的 `llm/retry-started` 标志一次新的尝试，前一次已报告的用量继续保留。Antigravity 按会话、步骤编号、类型和时间戳识别修正记录。没有上报用量的尝试无法还原。
- 缓存节省按缓存读取 Token 乘以「未缓存输入单价 − 缓存读取单价」逐请求估算，未计价模型不计入节省。
- 日期和预算采用宿主所在时区的自然日。最近 7 天包含今天，空白日期按零显示。选择全部历史时，跨度超过 180 天的记录按月展示。
- 按模型筛选会话能找出包含该模型的对话。会话总量与导出仍包括该会话中所有模型，展开明细可查看单个模型的用量。

## 成本有依据，预算更直观

| 模式 | 如何计算 |
| --- | --- |
| 内置价格表 | 按请求时间和实际路由估算，覆盖的 DeepSeek 规则区分峰谷。DeepSeek 模型行用人民币，Google 模型行由美元换算成加元，汇总和预算使用加元（CA$）。 |
| 自定义单价 | 按每百万 Token 设置未缓存输入、缓存读写和输出单价。货币符号只改变显示。按每个模型的实际用量计算后汇总。 |

内置[价表](stats-pricing.js)在 **2026-12-22** 补充了 Gemini Hydrogen、Neon、Helium 和 Argon 的[公开 API 价格](https://aistudio.google.com/docs/pricing)和[适用时段](https://aistudio.google.com/docs/changelog)。其他原有费率与加元汇率仍采用 **2026-11-02** 快照。Antigravity 已知思考档位按基础模型的 API 单价估算。套餐扣费和积分请查看客户端账单。无匹配模型或时段的用量标为未计价，排除在预算与缓存节省之外。月底预测按本月累计估算值除以当前日序，再乘以本月天数。

## 数据与访问范围

- Token Stats 在本地读取日志并汇总，无需额外的 API Key。Harness 插件将设置保存在浏览器的 `localStorage`，MCP 连接器使用本地设置文件。通过 MCP 查询时，宿主可收到模型名、会话标题、ID 与用量。请按使用场景选择可信的宿主和模型。
- 同源接口 `GET /token-stats/v1/stats` 复用宿主访问控制。完整响应含会话 ID、标题、工作目录和系统信息，不返回聊天正文。远程部署请限制访问。CSV 含 ID 和标题，分享前请脱敏。
- 桌面端若以 `file://` 加载页面，可能无法访问同源接口。此时请使用 Harness Web 界面。

## 开发与验证

使用 Node.js 24。核心测试和基准只使用 Node 内置模块。浏览器测试另需开发依赖，使用合成日志、React 与隔离的 Harness 接口。

```bash
npm test
npm run bench
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm run test:browser

# MCP App (Antigravity + WorkBuddy) build & tests
cd adapters/mcp-app
npm ci --ignore-scripts
npm run build
npm test
npm run test:browser
```

## English

Token Stats 2.1 tracks local token usage, session rankings, peak context, cache savings and monthly budgets. Click the session card or press `F` to switch between one conversation and the overall totals.

- **Antigravity** — [download the prebuilt plugin](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-antigravity-v2.1.0.zip). Extract the `token-stats` folder into `~/.gemini/config/plugins/` (Windows: `%USERPROFILE%\.gemini\config\plugins\`). We recommend Node.js 24. In Antigravity App 2.34.0+, open **Token 统计** from Plugins or the side pane. IDE and CLI clients get text summaries. Select desktop and AGY CLI logs separately. An explicit `sessionId` takes priority over host conversation metadata. Settings persist in `${PLUGIN_DATA}`.
- **DeepSeek Harness** — [download the Harness ZIP](https://github.com/FelixJiashengFu/token-stats/releases/download/v2.1.0/token-stats-harness-v2.1.0.zip), extract it, and install the folder containing `package.json` and `cordis.patch.yml` as a local plugin. For the [published npm version](https://www.npmjs.com/package/@jiashengfu/token-stats), run `dsh plugin --profile web add @jiashengfu/token-stats` with your profile name.
- **WorkBuddy China / International** — With Node.js 24, run `cd adapters/mcp-app`, `npm ci --ignore-scripts` and `npm run build`. Run `npm run sync:workbuddy -- cn` for China or `npm run sync:workbuddy -- intl` for International. Trust `token-stats` under **Connectors → Custom connectors**. Ask for `get_token_stats_summary` with `workbuddy`, `workbuddy-ai` or `all` (both editions). The interactive dashboard requires an MCP Apps host. Costs use model rates, and actual WorkBuddy credit charges may differ.

Built-in rates use a dated snapshot. Unpriced usage is excluded from budget estimates. CSV exports include session IDs and titles. Please remove personal data before [reporting an issue](https://github.com/FelixJiashengFu/token-stats/issues).
