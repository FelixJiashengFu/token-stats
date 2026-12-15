<div align="center">

# Token Stats

**在 DeepSeek Harness 里，看清每一场对话用了多少 Token、花费多少、这个月还剩多少预算。**

[![检查](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml/badge.svg)](https://github.com/FelixJiashengFu/token-stats/actions/workflows/check.yml)
![源码 1.9.0](https://img.shields.io/badge/source-1.9.0-166d65?style=flat-square)
[![npm](https://img.shields.io/npm/v/%40jiashengfu%2Ftoken-stats?style=flat-square&color=166d65)](https://www.npmjs.com/package/@jiashengfu/token-stats)
![平台](https://img.shields.io/badge/Windows_%7C_macOS-334155?style=flat-square)
![语言](https://img.shields.io/badge/中文_%7C_English-334155?style=flat-square)

**[下载最新版源码 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip) · [安装与更新](INSTALL.md) · [性能实测](docs/performance.md) · [English](#english)**

![深色主题的 Token 统计面板，包含用量构成、月度预算、近 30 天趋势、模型分布与可筛选的会话表](https://raw.githubusercontent.com/FelixJiashengFu/token-stats/main/docs/dashboard.png)

<sub>截图由真实插件界面配合合成会话生成。运行时只统计宿主提供的会话日志。</sub>

</div>

## 先从这三个问题开始

| 想查什么 | 在哪里看 |
| --- | --- |
| 今天为什么用得多？ | 在**用量趋势**里选“今日分时”，用鼠标、触屏或键盘方向键查看具体时段的 Token、请求数和费用。可切换近 7、30、90、180 天或全部历史。 |
| 哪场对话最耗？ | 在**各会话用量与成本**里按总量、成本、最近活动或创建时间排序。搜索标题、ID 或任一使用过的模型，展开看分项。CSV 包含筛选后的所有页。 |
| 本月预算还够吗？ | 在**价格与预算设置**里填写月预算，查看已用比例、剩余金额和月底预测。填 0 关闭提醒。部分用量未计价时，预测只包含能估算的部分。 |

在右侧栏快速查看排行和预算，或从左侧打开完整统计面板。支持原生侧边栏和可选的 `dsh-better-sidebar`。CPU、进程与系统内存、运行时间随面板一起刷新。macOS 在系统提供可用指标时额外显示 GPU。

## 安装

### 方式一：DeepSeek Harness 插件（原生 Cordis）

**使用本仓库的 1.9.0**，请[下载源码 ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip)，解压后通过 Harness 的本地插件入口选择含 `package.json` 和 `cordis.patch.yml` 的目录。插件已包含可以直接加载的客户端，无需构建或安装开发依赖。

**使用 npm 已发布版**，可运行下面的命令。将 `web` 换成你实际使用的 profile，具体版本见 [npm](https://www.npmjs.com/package/@jiashengfu/token-stats)。

```bash
dsh plugin --profile web add @jiashengfu/token-stats
```

重启对应 profile 后刷新界面。首次打开会显示索引进度。请避免在同一 profile 同时启用多个版本。详见[安装与排查指南](INSTALL.md)。

### 方式二：Antigravity 插件（MCP App）

仓库同时提供 [adapters/mcp-app](adapters/mcp-app) 与 [adapters/antigravity-plugin](adapters/antigravity-plugin) 双端适配层（SEP-1865 MCP App）：

- 默认读取本机 Antigravity 会话日志（`~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` 与 `conversation_summaries.db`），并支持一键切换或汇总本机 **DeepSeek Harness**（`~/.dsh/sessions`）和 **Muse Harness**（`~/.muse-harness/sessions`）日志。
- 自动注册侧边栏（`aux_pane`）与全屏面板（`global`）入口，预算与自定义单价保存在 `${PLUGIN_DATA}/settings.json`。

构建并安装到 `~/.gemini/config/plugins/token-stats`：

```bash
cd adapters/mcp-app
npm ci --ignore-scripts
npm run build
npm run sync:antigravity
```

## 1.9.0 更新

- **减轻刷新负担。** 完整面板与侧边栏共享请求。面板隐藏后暂停轮询。支持范围读取的活动会话只取新增事件，索引和统计结果按版本复用。
- **分清重试和重复上报。** 支持压缩流中的用量记录。跨天或切换模型的替换样本会同时更新请求数、Token 和费用。
- **按实际模型组合估算。** 每个日期、小时和预算周期都有各自的模型明细。可单独覆盖某个模型的价格，其余模型沿用默认价。
- **更容易排查异常。** 未计价、部分计价和日志读取失败分别提示。暂时无法读取时保留上次成功的数据，后续刷新自动重试。

在 2,000 个合成会话的本机测试里，面板首包缩小 **27.5%**。用量不变且仅有一个 CPU 样本时，刷新响应由 1,267,875 B 降至 698 B。长会话追加后，从请求到读到新总数的中位耗时由 17.81 ms 降至 1.45 ms。无请求头的完整接口增加了分时模型明细，响应体积上升 13.6%。[查看测试条件、接口说明和复现方法](docs/performance.md)。

## 统计口径

```text
总 Token = 未缓存输入 + 缓存读取 + 缓存写入 + 输出
缓存命中率 = 缓存读取 / (未缓存输入 + 缓存读取 + 缓存写入)
```

- 推理 Token 包含在输出中，只单独展示。分叉会话跳过继承事件，避免重复计入父会话消耗。
- 同一 turn / step 连续上报的用量相互替换。匹配的 `llm/retry-started` 标志一次新的尝试，前一次已报告的用量继续保留。没有上报用量的尝试无法还原。
- 日期和预算采用宿主所在时区的自然日。最近 7 天包含今天，空白日期按零显示。选择全部历史时，跨度超过 180 天的记录按月展示。
- 按模型筛选会话能找出包含该模型的对话。会话总量与导出仍包括该会话中所有模型，展开明细可查看单个模型的用量。

## 成本有依据，预算更直观

| 模式 | 如何计算 |
| --- | --- |
| 内置价格表 | 按请求时间和实际路由估算，覆盖的 DeepSeek 规则区分峰谷。DeepSeek 模型行用人民币，Google 模型行由美元换算成加元，汇总和预算使用加元（CA$）。 |
| 自定义单价 | 按每百万 Token 设置未缓存输入、缓存读写和输出单价。货币符号只改变显示。按每个模型的实际用量计算后汇总。 |

内置[价格与汇率快照](stats-pricing.js)标注日期为 **2026-11-02**，不联网更新。无匹配模型或时段的用量标为未计价。代理底层价不含代理加价。订阅权益、免费额度、阶梯优惠和部分存储费用均可能造成差异。月底预测按本月累计估算值除以当前日序，再乘以本月天数。实际费用以服务商账单为准。

## 数据与访问范围

- 插件在本地读取日志并汇总。无需额外的 API Key，不主动上传会话数据。预算和自定义价格保存在当前浏览器的 `localStorage` 中。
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

# MCP App (Antigravity) build & tests
cd adapters/mcp-app
npm ci --ignore-scripts
npm run build
npm test
```

## English

Token Stats adds a bilingual usage dashboard and a compact sidebar to DeepSeek Harness, plus an MCP App (SEP-1865) plugin adapter for Antigravity. Search and export sessions, compare token usage and estimated costs by model, set a monthly budget, and monitor system resources.

- **DeepSeek Harness (1.9.0 source)**: [download the ZIP](https://github.com/FelixJiashengFu/token-stats/archive/refs/heads/main.zip), extract it, and install the folder containing `package.json` and `cordis.patch.yml` as a local Harness plugin. For the [published npm version](https://www.npmjs.com/package/@jiashengfu/token-stats), run `dsh plugin --profile web add @jiashengfu/token-stats` with your profile name.
- **Antigravity Plugin (MCP App)**: builds `adapters/mcp-app` into a single-file SEP-1865 UI (`app.html`) and stdio server (`server.mjs`) that reads local Antigravity transcripts (plus optional DeepSeek Harness and Muse Harness local logs), persists pricing/budget preferences in `${PLUGIN_DATA}`, and syncs to `~/.gemini/config/plugins/token-stats` via `npm run build && npm run sync:antigravity`.

Built-in rates use a dated snapshot. Unpriced usage is excluded from budget estimates. CSV exports include session IDs and titles. Please remove personal data before [reporting an issue](https://github.com/FelixJiashengFu/token-stats/issues).
