<div align="center">

# Token Stats

**查看 DeepSeek Harness、Antigravity 和 WorkBuddy 国内版与国际版的会话用量、成本估算和月度预算。**

[![检查](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml/badge.svg)](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml)
![源码 2.0.0](https://img.shields.io/badge/source-2.0.0-166d65?style=flat-square)
[![npm](https://img.shields.io/npm/v/%40jiashengfu%2Ftoken-stats?style=flat-square&color=166d65)](https://www.npmjs.com/package/@jiashengfu/token-stats)
![平台](https://img.shields.io/badge/Windows_%7C_macOS-334155?style=flat-square)
![语言](https://img.shields.io/badge/中文_%7C_English-334155?style=flat-square)

**[下载最新版源码 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip) · [WorkBuddy 安装指南](INSTALL.md#workbuddy) · [安装与更新](INSTALL.md) · [性能实测](docs/performance.md) · [English](#english)**

![深色主题的 Token 统计 2.0 面板：默认展示当前会话 3D 翻转卡（点击翻转查看总 Token）、缓存已省金额、月度预算节奏、带平均参考线的趋势图与模型分布](https://raw.githubusercontent.com/FelixJiashengFu/token-stats/main/docs/dashboard.png)

<sub>截图由真实插件界面配合合成会话生成。运行时统计宿主提供的会话或本机日志。</sub>

</div>

## 先从这四个问题开始

| 想查什么 | 在哪里看 |
| --- | --- |
| 当前对话耗了多少？ | 有会话时，顶部主卡片**默认直接显示当前会话统计**（Token 总量、当前与峰值上下文、缓存命中率、缓存已省金额与分模型明细）。**点一下卡片（或按 `F`）即可 3D 翻转查看总 Token**，切换会话自动翻回正面。 |
| 今天为什么用得多？ | 在**用量趋势**里切换「Token / 估算成本 / 缓存率」和「今日分时 / 7 / 30 / 90 / 180 天 / 全部」，对照水平平均参考线并用鼠标、触屏或键盘方向键查看每个时段。 |
| 哪场对话最耗或上下文最大？ | 在**各会话用量与成本**里按总量、成本、最近活动、创建时间、缓存命中率或峰值上下文排序。点「查看」可把任意会话固定到顶部翻转卡，也可在模型分布里一键筛选相关会话。CSV 包含筛选后的所有页。 |
| 本月预算还够吗？ | 在**月度预算**里看节奏状态徽章、日均消耗、剩余日均可用额度、月底预测与本月缓存已省金额。在**价格与预算设置**里填 0 可关闭预算提醒。 |

在右侧栏快速查看当前会话翻转卡、排行和预算，或从左侧打开完整统计面板。支持原生侧边栏和可选的 `dsh-better-sidebar`。CPU、进程与系统内存、运行时间随面板一起刷新。macOS 在系统提供可用指标时额外显示 GPU。

## 安装

### 方式一：DeepSeek Harness 插件（原生 Cordis）

**使用本仓库的 2.0.0**，请[下载源码 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip)，解压后通过 Harness 的本地插件入口选择含 `package.json` 和 `cordis.patch.yml` 的目录。插件已包含可以直接加载的客户端，无需构建或安装开发依赖。

**使用 npm 已发布版**，可运行下面的命令。将 `web` 换成你实际使用的 profile，具体版本见 [npm](https://www.npmjs.com/package/@jiashengfu/token-stats)。

```bash
dsh plugin --profile web add @jiashengfu/token-stats
```

重启对应 profile 后刷新界面。首次打开会显示索引进度。请避免在同一 profile 同时启用多个版本。详见[安装与排查指南](INSTALL.md)。

### 方式二：Antigravity 插件（MCP App）

仓库同时提供 [adapters/mcp-app](adapters/mcp-app) 与 [adapters/antigravity-plugin](adapters/antigravity-plugin) 双端适配层（SEP-1865 MCP App）：

- 默认读取本机 Antigravity 会话日志（`~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` 与 `conversation_summaries.db`），并支持一键切换或汇总本机 **DeepSeek Harness**（`~/.dsh/sessions`）、**Muse Harness**（`~/.muse-harness/sessions`）、**WorkBuddy 国内版** 和 **WorkBuddy 国际版** 日志。
- 自动注册侧边栏（`aux_pane`）与全屏面板（`global`）入口，支持按 `sessionId` 直接聚焦单场会话，预算与自定义单价保存在 `${PLUGIN_DATA}/settings.json`。

构建并安装到 `~/.gemini/config/plugins/token-stats`：

```bash
cd adapters/mcp-app
npm ci --ignore-scripts
npm run build
npm run sync:antigravity
```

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

## 2.0.0 更新

- **会话优先 3D 翻转卡。** 检测到当前活动会话时，主卡片默认直接显示该会话的 Token 构成、当前与峰值上下文、估算成本、总占比与缓存节省金额；点击卡片或按 `F` 平滑 3D 翻转查看全部总 Token。切换对话自动重置到新会话正面，也可从会话表或侧边栏排行点选任意历史会话聚焦查看。
- **真实缓存节省与上下文窗口追踪。** 按官方价表峰谷/固定价差（或自定义单价）逐条计算缓存命中省下的费用；同步追踪每场会话的最新上下文与峰值上下文，精确处理同步替换与重试。
- **趋势与预算全面增强。** 用量趋势新增「缓存率」视图、均值/峰值汇总与平均参考虚线；月度预算新增节奏状态徽章、日均消耗、余日均可用额度与本月缓存节省；支持模型一键跳转筛选会话、按缓存率/峰值上下文排序、一键复制 Markdown 摘要及 `F` / `R` 快捷键。
- **MCP 聚焦单会话。** `open_token_stats` 与 `get_token_stats_summary` 支持可选 `sessionId` 参数，在 Antigravity 和 WorkBuddy 中同样支持会话翻转卡。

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

- 推理 Token 包含在输出中，只单独展示。分叉会话跳过继承事件，避免重复计入父会话消耗。
- 同一 turn / step 连续上报的用量相互替换。匹配的 `llm/retry-started` 标志一次新的尝试，前一次已报告的用量继续保留。没有上报用量的尝试无法还原。
- 缓存节省按缓存读取 Token 乘以「未缓存输入单价 − 缓存读取单价」逐请求估算，未计价模型不计入节省。
- 日期和预算采用宿主所在时区的自然日。最近 7 天包含今天，空白日期按零显示。选择全部历史时，跨度超过 180 天的记录按月展示。
- 按模型筛选会话能找出包含该模型的对话。会话总量与导出仍包括该会话中所有模型，展开明细可查看单个模型的用量。

## 成本有依据，预算更直观

| 模式 | 如何计算 |
| --- | --- |
| 内置价格表 | 按请求时间和实际路由估算，覆盖的 DeepSeek 规则区分峰谷。DeepSeek 模型行用人民币，Google 模型行由美元换算成加元，汇总和预算使用加元（CA$）。 |
| 自定义单价 | 按每百万 Token 设置未缓存输入、缓存读写和输出单价。货币符号只改变显示。按每个模型的实际用量计算后汇总。 |

内置[价格与汇率快照](stats-pricing.js)标注日期为 **2026-11-02**，不联网更新。无匹配模型或时段的用量标为未计价。代理底层价不含代理加价。订阅权益、免费额度、阶梯优惠和部分存储费用均可能造成差异。月底预测按本月累计估算值除以当前日序，再乘以本月天数。实际费用以服务商账单为准。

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

Token Stats 2.0 adds a session-first 3D flip usage dashboard and compact sidebar to DeepSeek Harness, plus an MCP App (SEP-1865) adapter for Antigravity and both editions of WorkBuddy. Whenever a session is active, the hero card shows **that session's stats first** (token breakdown, latest & peak context window, cache hit rate, cache savings, and per-model details) — **click the card (or press `F`) to flip smoothly in 3D to overall Total tokens**.

- **DeepSeek Harness (2.0.0 source)** — [download the ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip), extract it, and install the folder containing `package.json` and `cordis.patch.yml` as a local Harness plugin. For the [published npm version](https://www.npmjs.com/package/@jiashengfu/token-stats), run `dsh plugin --profile web add @jiashengfu/token-stats` with your profile name.
- **Antigravity Plugin (MCP App)** — builds `adapters/mcp-app` into a single-file SEP-1865 UI (`app.html`) and stdio server (`server.mjs`) that reads local Antigravity transcripts (plus optional DeepSeek Harness, Muse Harness and WorkBuddy logs), supports optional `sessionId` focus, persists pricing/budget preferences in `${PLUGIN_DATA}`, and syncs to `~/.gemini/config/plugins/token-stats` via `npm run build && npm run sync:antigravity`.
- **WorkBuddy China / International** — With Node.js 24, run `cd adapters/mcp-app`, `npm ci --ignore-scripts` and `npm run build`. Run `npm run sync:workbuddy -- cn` for China or `npm run sync:workbuddy -- intl` for International. Trust `token-stats` under **Connectors → Custom connectors**. Ask for `get_token_stats_summary` with `workbuddy`, `workbuddy-ai` or `all` (both editions). The interactive dashboard requires an MCP Apps host. Costs use model rates, and actual WorkBuddy credit charges may differ.

Built-in rates use a dated snapshot. Unpriced usage is excluded from budget estimates. CSV exports include session IDs and titles. Please remove personal data before [reporting an issue](https://github.com/FelixJiashengFu/token-stats/issues).
