/**
 * Service layer for Token Stats MCP App: multi-source aggregation, incremental
 * snapshots, settings persistence, CSV export, and Markdown summary generation.
 */
import { randomUUID } from 'node:crypto';
import {
  buildAggregate,
  dayKey,
} from '../../../stats-core.js';
import {
  basisFor,
  currencyFor,
  FX,
  PRICING_INFO,
} from '../../../stats-pricing.js';
import {
  loadSettings,
  saveSettings,
} from './settings-store.js';
import {
  AntigravityScanner,
  HarnessDiskScanner,
} from './sources.js';
import { WorkBuddyScanner } from './workbuddy.js';
import { ANTIGRAVITY_SOURCES, SOURCE_LABELS, WORKBUDDY_SOURCES, sourcesForHost } from './source-catalog.js';
import {
  CpuSampler,
  GpuSampler,
} from './telemetry.js';

const CPU_SAMPLE_MS = 2000;

function dashboardRow(s) {
  return {
    id: s.id,
    source: s.source,
    title: s.title,
    mainModel: s.mainModel,
    seeded: s.seeded,
    live: s.live,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    error: s.error,
    turns: s.turns,
    userMessages: s.userMessages,
    requests: s.requests,
    lastInput: s.lastInput ?? 0,
    peakInput: s.peakInput ?? 0,
    buckets: s.buckets,
    total: s.total,
    unpriced: s.unpriced,
    cny: s.cny,
    usd: s.usd,
    cnyProxy: s.cnyProxy,
    usdProxy: s.usdProxy,
    cnySaved: s.cnySaved ?? 0,
    usdSaved: s.usdSaved ?? 0,
    models: s.models.length === 1 ? undefined : s.models,
  };
}

function csvCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

function fmtCompact(n) {
  const num = Number(n ?? 0);
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
}

function fmtMoneyVal(n, currency) {
  if (n == null) return '未计价';
  if (n > 0 && n < 0.0001) return `<${currency}0.0001`;
  return `${currency}${n.toFixed(n > 0 && n < 0.01 ? 4 : 2)}`;
}

function cacheRateOf({ cacheRead, cacheWrite, input }) {
  const total = input + cacheRead + cacheWrite;
  return total ? cacheRead / total : 0;
}

function customCost(settings, row) {
  const prices = settings.prices || {};
  const rates = Object.hasOwn(prices, row.model) ? prices[row.model] : prices['*'];
  if (!rates) return 0;
  return (
    (row.input * rates.input)
    + (row.cacheRead * rates.cacheRead)
    + (row.cacheWrite * rates.cacheWrite)
    + (row.output * rates.output)
  ) / 1e6;
}

function customSaved(settings, row) {
  const prices = settings.prices || {};
  const rates = Object.hasOwn(prices, row.model) ? prices[row.model] : prices['*'];
  if (!rates) return 0;
  return ((row.cacheRead || 0) * Math.max(0, rates.input - rates.cacheRead)) / 1e6;
}

function sessionCost(settings, pricing, row) {
  if (settings.mode === 'custom') {
    const models = row.models ?? [{ model: row.mainModel, ...(row.buckets ?? row) }];
    return models.reduce((sum, m) => sum + customCost(settings, m), 0);
  }
  const fx = pricing?.fx || FX;
  return (row.cny + row.cnyProxy) * fx.cnyCad + (row.usd + row.usdProxy) * fx.usdCad;
}

function sessionSaved(settings, pricing, row) {
  if (settings.mode === 'custom') {
    const models = row.models ?? [{ model: row.mainModel, ...(row.buckets ?? row) }];
    return models.reduce((sum, m) => sum + customSaved(settings, m), 0);
  }
  const fx = pricing?.fx || FX;
  return (row.cnySaved || 0) * fx.cnyCad + (row.usdSaved || 0) * fx.usdCad;
}

function pricedValues(settings, pricing, row) {
  const unpriced = settings.mode === 'official' ? row.unpriced : 0;
  const unknown = unpriced > 0 && unpriced === row.total;
  return {
    unpriced,
    cost: unknown ? null : sessionCost(settings, pricing, row),
    saved: unknown ? null : sessionSaved(settings, pricing, row),
  };
}

function monthlyBudgetFor(today, budget, { cost: amount, saved, unpriced }) {
  const [year, month, day] = today.split('-').map(Number);
  const monthDays = new Date(year, month, 0).getDate();
  const daysLeft = monthDays - day;
  const projected = amount == null ? null : amount * monthDays / day;
  const remaining = budget && amount != null ? budget - amount : null;
  const status = !budget ? 'off'
    : amount == null ? 'unpriced'
      : amount > budget ? 'over'
        : projected > budget ? 'projectedOver'
          : amount / budget >= 0.8 ? 'near' : 'onTrack';
  return {
    status, amount, projected, remaining, unpriced,
    dailyAvg: amount == null ? null : amount / day,
    dailyBudgetLeft: remaining > 0 && daysLeft > 0 ? remaining / daysLeft : null,
    cacheSaved: saved,
  };
}

function budgetLine(month, budget, currency) {
  const labels = { off: '未设预算', unpriced: '未计价', over: '已超预算', projectedOver: '预计超支', near: '接近上限', onTrack: '节奏正常' };
  const money = value => fmtMoneyVal(value, currency);
  const parts = [labels[month.status]];
  if (budget > 0) parts.push(`上限 ${money(budget)}`);
  if (month.amount != null) {
    if (month.unpriced) parts.push('仅按已计价部分估算');
    if (month.remaining != null) parts.push(`${month.remaining < 0 ? '超出' : '剩余'} ${money(Math.abs(month.remaining))}`);
    parts.push(`日均 ${money(month.dailyAvg)}`, `预计月底 ${money(month.projected)}`);
    if (month.dailyBudgetLeft != null) parts.push(`余日均可用 ${money(month.dailyBudgetLeft)}`);
    parts.push(`本月缓存已省 ${money(month.cacheSaved)}`);
  } else if (!budget) parts.push('本月未计价');
  return `- **月度预算**: ${parts.join(' · ')}`;
}

export function createTokenStatsService({
  dataDir,
  antigravityDir,
  antigravityCliDir,
  dshDir,
  museDir,
  workbuddyDir,
  workbuddyAiDir,
  host,
  enableTelemetry = true,
}) {
  const sourceIds = sourcesForHost(host);
  const defaultSource = WORKBUDDY_SOURCES.includes(host) ? host : 'antigravity';
  const scanners = {
    antigravity: new AntigravityScanner(antigravityDir),
    'antigravity-cli': new AntigravityScanner(antigravityCliDir, 'antigravity-cli'),
    dsh: new HarnessDiskScanner(dshDir, 'dsh'),
    muse: new HarnessDiskScanner(museDir, 'muse'),
    workbuddy: new WorkBuddyScanner(workbuddyDir, 'workbuddy'),
    'workbuddy-ai': new WorkBuddyScanner(workbuddyAiDir, 'workbuddy-ai'),
  };

  const activeIds = sourceIds.filter(id => id !== 'all');
  const cpu = enableTelemetry ? new CpuSampler() : null;
  const gpu = enableTelemetry ? new GpuSampler() : null;
  let telemetryTimer = null;
  if (enableTelemetry) {
    telemetryTimer = setInterval(() => {
      cpu.sample();
      gpu.sample();
    }, CPU_SAMPLE_MS);
    telemetryTimer.unref?.();
  }

  const snapshots = new Map();
  const inFlight = new Map();
  let cachedSettings = null;

  async function ensureSettings() {
    if (!cachedSettings) {
      cachedSettings = await loadSettings(dataDir, defaultSource);
      if (!sourceIds.includes(cachedSettings.source)) cachedSettings.source = defaultSource;
    }
    return cachedSettings;
  }

  function resolveSource(requested) {
    if (requested && !sourceIds.includes(requested)) throw new Error('Invalid source selection');
    return requested || cachedSettings?.source || defaultSource;
  }

  function scannersFor(sourceKey) {
    if (sourceKey === 'all') return activeIds.map(id => scanners[id]);
    return [scanners[sourceKey]];
  }

  async function refreshScanner(key) {
    const existing = inFlight.get(key);
    if (existing) return existing;
    const promise = scanners[key].refresh().finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise;
  }

  async function refreshSource(sourceKey, { force = false } = {}) {
    const list = sourceKey === 'all' ? activeIds : [sourceKey];
    await Promise.all(list.map((k) => {
      if (!force && inFlight.has(k)) return inFlight.get(k);
      return refreshScanner(k);
    }));
  }

  function buildSnapshot(sourceKey, now) {
    const activeScanners = scannersFor(sourceKey);
    const versions = activeScanners.map((s) => s.version).join(':');
    const today = dayKey(now);
    const prev = snapshots.get(sourceKey);

    if (prev && prev.versions === versions && prev.day === today) {
      return prev;
    }

    const rawStates = [];
    for (const scanner of activeScanners) {
      for (const st of scanner.getStates()) rawStates.push(st);
    }

    // Disambiguate rare cross-source ID collisions when viewing "all".
    const idCounts = new Map();
    for (const st of rawStates) {
      idCounts.set(st.id, (idCounts.get(st.id) || 0) + 1);
    }
    const effectiveStates = [];
    const sourceById = new Map();
    const revById = new Map();
    for (const st of rawStates) {
      const effectiveId = (idCounts.get(st.id) || 0) > 1 ? `${st.source}:${st.id}` : st.id;
      const wrapped = effectiveId === st.id ? st : { ...st, id: effectiveId };
      effectiveStates.push(wrapped);
      sourceById.set(effectiveId, st.source);
      revById.set(effectiveId, st.source + ':' + (st._rev ?? 0));
    }

    const aggregate = buildAggregate(effectiveStates, now);
    for (const row of aggregate.models) {
      row.basis = basisFor(row.model);
      row.currency = currencyFor(row.model);
    }
    for (const s of aggregate.sessions) {
      s.source = sourceById.get(s.id) ?? sourceKey;
    }

    const totalTokens = aggregate.totals.total;
    const unpricedTokens = aggregate.totals.unpriced;
    const cnyTotal = aggregate.totals.cny + aggregate.totals.cnyProxy;
    const usdTotal = aggregate.totals.usd + aggregate.totals.usdProxy;
    const { sessions, generatedAt, ...summary } = aggregate;

    let changed = null;
    if (prev && prev.day === today) {
      const upsert = [];
      const remove = [];
      for (const s of sessions) {
        if (prev.revById.get(s.id) !== revById.get(s.id)) {
          upsert.push(dashboardRow(s));
        }
      }
      for (const oldId of prev.revById.keys()) {
        if (!revById.has(oldId)) remove.push(oldId);
      }
      if (upsert.length + remove.length < Math.max(1, sessions.length / 2)) {
        changed = { base: prev.revision, upsert, remove };
      }
    }

    const dashSessions = sessions.map(dashboardRow);
    const snap = {
      day: dayKey(generatedAt),
      revision: randomUUID(),
      versions,
      revById,
      fullSessions: sessions,
      dashSessions,
      changed,
      failed: sessions.filter((s) => s.error).length,
      summary,
      pricing: {
        ...PRICING_INFO,
        fx: FX,
        coverage: {
          totalTokens,
          unpricedTokens,
          pricedTokens: totalTokens - unpricedTokens,
          pricedShare: totalTokens > 0 ? (totalTokens - unpricedTokens) / totalTokens : 0,
          cnyTotal,
          usdTotal,
          cadTotal: cnyTotal * FX.cnyCad + usdTotal * FX.usdCad,
          cadSaved: (aggregate.totals.cnySaved ?? 0) * FX.cnyCad + (aggregate.totals.usdSaved ?? 0) * FX.usdCad,
          unpricedModels: aggregate.models
            .filter((m) => m.unpriced > 0)
            .map((m) => ({ model: m.model, tokens: m.unpriced, requests: m.unpricedRequests })),
        },
      },
    };
    snapshots.set(sourceKey, snap);
    return snap;
  }

  function listAvailableSources() {
    const sources = activeIds.map(id => ({
      id, label: SOURCE_LABELS[id],
      available: scanners[id].indexingDone ? scanners[id].exists() : null,
      sessions: scanners[id].indexingDone ? scanners[id].cache.size : null,
    }));
    const complete = sources.every(s => s.sessions != null);
    return [...sources, {
      id: 'all', label: SOURCE_LABELS.all,
      available: sources.some(s => s.available) || (complete ? false : null),
      sessions: complete ? sources.reduce((sum, s) => sum + s.sessions, 0) : null,
    }];
  }

  function indexingInfo(sourceKey) {
    const active = scannersFor(sourceKey);
    const snap = snapshots.get(sourceKey);
    return {
      done: active.every((s) => s.indexingDone),
      refreshing: active.some((s) => inFlight.has(s.sourceId)),
      failed: snap?.failed ?? active.reduce((sum, s) => sum + s.getFailedCount(), 0),
      scanned: active.reduce((sum, s) => sum + s.cache.size, 0),
      total: active.reduce((sum, s) => sum + s.totalListed, 0),
      startedAt: Math.min(...active.map((s) => s.indexingStartedAt)),
      lastRefreshAt: Math.max(...active.map((s) => s.lastRefreshAt)),
      error: active.map((s) => s.lastError).find(Boolean) ?? null,
    };
  }

  async function getStats({ source, revision, force = false } = {}) {
    const settings = await ensureSettings();
    const activeSource = resolveSource(source);
    // Opening or refreshing a single source must not parse other products' logs.
    await refreshSource(activeSource, { force });

    const now = Date.now();
    const snap = buildSnapshot(activeSource, now);
    const meta = {
      generatedAt: now,
      revision: snap.revision,
      activeSource,
      sources: listAvailableSources(),
      settings,
      cpu: cpu ? { now: cpu.now, series: cpu.samples } : { now: null, series: [] },
      gpu: gpu ? { now: gpu.now, series: gpu.samples } : { now: null, series: [] },
      indexing: indexingInfo(activeSource),
    };

    if (revision && revision === snap.revision) {
      return { ...meta, unchanged: true };
    }
    if (revision && snap.changed && revision === snap.changed.base) {
      return {
        ...meta,
        ...snap.summary,
        pricing: snap.pricing,
        changes: snap.changed,
      };
    }
    return {
      ...meta,
      ...snap.summary,
      pricing: snap.pricing,
      sessions: snap.dashSessions,
    };
  }

  async function getSummary({ source, sessionId, hostSessionId, days = 30, limit = 10 } = {}) {
    const settings = await ensureSettings();
    const activeSource = resolveSource(source);
    await refreshSource(activeSource);

    const now = Date.now();
    const snap = buildSnapshot(activeSource, now);
    const { totals, counts, windows, models } = snap.summary;
    const currency = settings.mode === 'custom' ? settings.currency : 'CA$';

    const valuesFor = row => pricedValues(settings, snap.pricing, row);
    const { cost: totalCost, saved: totalSaved } = valuesFor({ ...totals, models });
    const month = valuesFor(windows.monthToDate);
    const today = valuesFor(windows.today);
    const monthlyBudget = monthlyBudgetFor(windows.today.day, settings.budget, month);
    const costText = ({ cost, unpriced }) =>
      fmtMoneyVal(cost, currency) + (unpriced && cost != null ? '（部分计价）' : '');
    const cacheRate = `${(cacheRateOf(totals) * 100).toFixed(1)}%`;

    const start = new Date(now);
    start.setDate(start.getDate() - Math.max(0, days - 1));
    const cutoff = dayKey(start);
    const windowDays = snap.summary.daily.filter((d) => d.day >= cutoff && d.day <= windows.today.day);
    const windowTokens = windowDays.reduce((s, d) => s + d.total, 0);
    const windowRequests = windowDays.reduce((s, d) => s + d.requests, 0);

    const topModels = models.slice(0, limit).map((m) => ({
      model: m.model,
      total: m.total,
      requests: m.requests,
      share: m.share,
      ...valuesFor(m),
    }));

    const topSessions = snap.fullSessions.slice(0, limit).map((s) => ({
      id: s.id,
      source: s.source,
      title: s.title || s.id,
      mainModel: s.mainModel,
      total: s.total,
      requests: s.requests,
      lastInput: s.lastInput ?? 0,
      peakInput: s.peakInput ?? 0,
      updatedAt: s.updatedAt,
      cacheRate: cacheRateOf(s.buckets),
      ...valuesFor(s),
    }));

    // Only use a host-provided ID for Antigravity. A WorkBuddy or Harness
    // session with the same ID must not become the active conversation.
    const useHost = hostSessionId && (ANTIGRAVITY_SOURCES.includes(activeSource)
      || (activeSource === 'all' && activeIds.includes('antigravity')));
    let matchedSession;
    if (sessionId) {
      matchedSession = snap.fullSessions.find(s => s.id === sessionId);
    } else if (useHost) {
      for (const product of ANTIGRAVITY_SOURCES) {
        matchedSession = snap.fullSessions.find(s => s.source === product
          && (s.id === hostSessionId || s.id === `${product}:${hostSessionId}`));
        if (matchedSession) break;
      }
    }
    const focusedSession = matchedSession ? {
      id: matchedSession.id,
      source: matchedSession.source,
      title: matchedSession.title || matchedSession.id,
      live: matchedSession.live,
      mainModel: matchedSession.mainModel,
      total: matchedSession.total,
      requests: matchedSession.requests,
      turns: matchedSession.turns,
      userMessages: matchedSession.userMessages,
      lastInput: matchedSession.lastInput ?? 0,
      peakInput: matchedSession.peakInput ?? 0,
      buckets: matchedSession.buckets,
      cacheRate: cacheRateOf(matchedSession.buckets),
      ...valuesFor(matchedSession),
      updatedAt: matchedSession.updatedAt,
    } : null;

    const lines = [
      `## Token Stats (${SOURCE_LABELS[activeSource] || activeSource})`,
    ];
    if (focusedSession) {
      const fRate = `${(focusedSession.cacheRate * 100).toFixed(1)}%`;
      lines.push(
        `- **当前聚焦会话**: ${focusedSession.title} (\`${focusedSession.mainModel}\`) — ${focusedSession.total.toLocaleString('en-US')} tokens（输入 ${fmtCompact(focusedSession.buckets.input)} · 缓存读取 ${fmtCompact(focusedSession.buckets.cacheRead)} · 缓存写入 ${fmtCompact(focusedSession.buckets.cacheWrite)} · 输出 ${fmtCompact(focusedSession.buckets.output)}，缓存命中率 ${fRate}${focusedSession.peakInput > 0 ? `，当前上下文 ${fmtCompact(focusedSession.lastInput)}，峰值上下文 ${fmtCompact(focusedSession.peakInput)}` : ''}，估算成本 ${costText(focusedSession)}${focusedSession.saved > 0 ? `，缓存已省 ${fmtMoneyVal(focusedSession.saved, currency)}` : ''}）`,
      );
    } else if (sessionId || useHost) {
      lines.push('- 未找到指定会话的用量记录。以下为所选数据源的汇总。');
    }
    lines.push(
      `- **总 Token**: ${totals.total.toLocaleString('en-US')}（输入 ${fmtCompact(totals.input)} · 缓存读取 ${fmtCompact(totals.cacheRead)} · 缓存写入 ${fmtCompact(totals.cacheWrite)} · 输出 ${fmtCompact(totals.output)}，缓存命中率 ${cacheRate}${totalSaved > 0 ? `，缓存累计省 ${fmtMoneyVal(totalSaved, currency)}` : ''}）`,
      `- **会话 / 请求**: ${counts.sessions} 个会话（今日活跃 ${counts.activeToday}，有消耗 ${counts.withUsage}） / ${totals.requests} 次请求`,
      `- **今日 / 本月 / 近 ${days} 天**: ${fmtCompact(windows.today.total)} (${costText(today)}) / ${fmtCompact(windows.monthToDate.total)} (${costText(month)}) / ${fmtCompact(windowTokens)} (${windowRequests} 次请求)`,
      `- **累计估算成本**: ${fmtMoneyVal(totalCost, currency)}${settings.mode === 'official' ? `（已计价 ${(snap.pricing.coverage.pricedShare * 100).toFixed(1)}%，未计价 ${fmtCompact(snap.pricing.coverage.unpricedTokens)}）` : '（自定义单价）'}`,
      budgetLine(monthlyBudget, settings.budget, currency),
    );
    if (settings.mode === 'official' && totals.unpriced > 0) {
      lines.push('- 未计价用量不计入估算成本、缓存节省和预算。可在面板中设置自定义单价。');
    }

    const indexing = indexingInfo(activeSource);
    if (indexing.error || indexing.failed) {
      lines.push('- 部分会话日志读取失败，用量可能不完整。');
    } else if (!counts.sessions) {
      lines.push('- 未找到对应版本的本地会话日志。请在该客户端完成一次对话后刷新。');
    }
    if (ANTIGRAVITY_SOURCES.includes(activeSource) ||
      (activeSource === 'all' && snap.fullSessions.some(s => ANTIGRAVITY_SOURCES.includes(s.source)))) {
      lines.push('- Antigravity 成本和缓存节省按模型单价估算。套餐用量及积分扣除以客户端为准。');
    }
    if (WORKBUDDY_SOURCES.includes(activeSource) ||
      (activeSource === 'all' && snap.fullSessions.some(s => WORKBUDDY_SOURCES.includes(s.source)))) {
      lines.push('- WorkBuddy 费用按模型单价估算，实际积分扣费请查看客户端账单。');
    }

    if (topModels.length > 0) {
      lines.push('', '### 模型分布');
      for (const m of topModels) {
        lines.push(`- \`${m.model}\`: ${fmtCompact(m.total)} (${(m.share * 100).toFixed(1)}%, ${m.requests} reqs) · ${costText(m)}`);
      }
    }
    if (topSessions.length > 0) {
      lines.push('', `### Top ${topSessions.length} 会话`);
      for (const s of topSessions) {
        const label = activeSource === 'all' ? '[' + SOURCE_LABELS[s.source] + '] ' : '';
        lines.push(`- ${label}**${s.title}** (\`${s.mainModel}\`): ${fmtCompact(s.total)} · ${s.requests} reqs · ${costText(s)}`);
      }
    }

    return {
      markdown: lines.join('\n'),
      structured: {
        activeSource,
        indexing,
        sources: listAvailableSources(),
        generatedAt: now,
        totals,
        counts,
        windows: {
          today: windows.today,
          last7d: windows.last7d,
          last30d: windows.last30d,
          monthToDate: windows.monthToDate,
        },
        pricing: {
          mode: settings.mode,
          currency,
          budget: settings.budget,
          monthlyBudget,
          totalCost,
          todayCost: today.cost,
          cacheSaved: totalSaved,
          coverage: settings.mode === 'official' ? snap.pricing.coverage : {
            totalTokens: totals.total, pricedTokens: totals.total, pricedShare: totals.total ? 1 : 0,
            unpricedTokens: 0, unpricedModels: [],
          },
        },
        focusedSession,
        topModels,
        topSessions,
      },
    };
  }

  async function exportCsv({
    source,
    query = '',
    model = '',
    filter = 'allSessions',
    sort = 'total',
    lang = 'zh',
  } = {}) {
    const settings = await ensureSettings();
    const activeSource = resolveSource(source);
    await refreshSource(activeSource, { force: false });
    const snap = buildSnapshot(activeSource, Date.now());
    const official = settings.mode !== 'custom';
    const currency = official ? 'CA$' : settings.currency;
    const q = query.trim().toLowerCase();

    const filtered = snap.fullSessions.filter((s) => {
      if (model && !s.models.some((m) => m.model === model)) return false;
      if (filter === 'live' && !s.live) return false;
      if (filter === 'failed' && !s.error) return false;
      if (filter === 'notPriced' && official && !s.unpriced) return false;
      return !q || [s.title ?? '', s.id, s.mainModel, s.source ?? '', ...s.models.map((m) => m.model)]
        .some((v) => v.toLowerCase().includes(q));
    });

    if (sort === 'cost') {
      const costs = new Map(filtered.map((s) => [s, sessionCost(settings, snap.pricing, s)]));
      filtered.sort((a, b) => costs.get(b) - costs.get(a));
    } else if (sort === 'cacheRate') {
      filtered.sort((a, b) => cacheRateOf(b.buckets) - cacheRateOf(a.buckets));
    } else if (sort === 'peakInput' || sort === 'updatedAt' || sort === 'createdAt') {
      filtered.sort((a, b) => (b[sort] || 0) - (a[sort] || 0));
    }

    const isZh = String(lang).toLowerCase().startsWith('zh');
    const headers = isZh
      ? ['数据源', '会话 ID', '会话', '模型', '创建时间', '最近活动', '模型请求', '输入(未缓存)', '缓存读取', '缓存写入', '输出', '其中推理', '总 Token', '估算成本', '币种 / 符号', '未计价', '读取异常', '当前上下文', '峰值上下文', '缓存命中率 (%)', '缓存已省']
      : ['Source', 'Session ID', 'Session', 'Model', 'Created', 'Last active', 'Model requests', 'Input (uncached)', 'Cache read', 'Cache write', 'Output', 'incl. reasoning', 'Total tokens', 'Est. cost', 'Currency / symbol', 'unpriced', 'Read errors', 'Latest context', 'Peak context', 'Cache hit rate (%)', 'Cache saved'];

    const lines = [headers.map(csvCell).join(',')];
    const fmtIso = (ts) => (ts ? new Date(ts).toISOString() : '');
    for (const row of filtered) {
      const { cost, saved, unpriced } = pricedValues(settings, snap.pricing, row);
      lines.push([
        row.source || activeSource,
        row.id,
        row.title ?? '',
        row.mainModel,
        fmtIso(row.createdAt),
        fmtIso(row.updatedAt),
        row.requests,
        row.buckets.input,
        row.buckets.cacheRead,
        row.buckets.cacheWrite,
        row.buckets.output,
        row.buckets.reasoning,
        row.total,
        cost == null ? '' : Number(cost.toFixed(10)),
        currency,
        unpriced,
        row.error ? (isZh ? '读取异常' : 'Read errors') : '',
        row.lastInput ?? 0,
        row.peakInput ?? 0,
        Number((cacheRateOf(row.buckets) * 100).toFixed(6)),
        saved == null ? '' : Number(saved.toFixed(10)),
      ].map(csvCell).join(','));
    }

    return {
      filename: `token-stats-${activeSource}-${snap.summary.windows.today.day}.csv`,
      rowCount: filtered.length,
      csv: `\uFEFF${lines.join('\r\n')}`,
    };
  }

  async function getSettings() {
    return ensureSettings();
  }

  async function updateSettings(next) {
    await ensureSettings();
    const saved = await saveSettings(dataDir, { ...next, source: resolveSource(next?.source) });
    cachedSettings = saved;
    return saved;
  }

  function dispose() {
    if (telemetryTimer) {
      clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
    gpu?.dispose?.();
  }

  return {
    getStats,
    getSummary,
    exportCsv,
    getSettings,
    saveSettings: updateSettings,
    dispose,
  };
}
