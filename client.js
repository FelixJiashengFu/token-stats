/**
 * Client half of @jiashengfu/token-stats.
 *
 * Surfaces:
 * - a right-sidebar tab (betterSidebar registerTab when available, native
 *   sidebarRightTabs + sidebar.right.pane.tab otherwise) with a compact
 *   single-column dashboard: token totals, session counts, estimated cost
 *   & budget, token timeline, top sessions, per-model breakdown, and host
 *   CPU / memory monitoring;
 * - a global sidebar panel (sidebar.panellist + main) with the full wide
 *   dashboard, including the per-session table and price/budget settings.
 *
 * All data comes from the Host half at GET /token-stats/v1/stats, folded
 * from the user's real session logs. Prices and budget are editable here
 * and persisted in localStorage; every money figure is an estimate.
 */
window.__ModuleLoader__.load({
  id: '@jiashengfu/token-stats',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef } = React;

    const PANEL_ID = 'token-stats';
    const API = '/token-stats/v1/stats';
    const LS_KEY = 'token-stats.settings.v1';

    let CTX = null;

    // ---------------------------------------------------------------- i18n
    const STR = {
      zh: {
        panel: 'Token 统计', totalTokens: '总 Token', sessions: '会话数量', requests: '模型请求',
        estCost: '累计估算成本', budget: '月度预算', today: '今日',
        last7d: '近 7 天', last30d: '近 30 天', input: '输入(未缓存)', cacheRead: '缓存读取',
        cacheWrite: '缓存写入', output: '输出', reasoning: '其中推理', live: '进行中',
        activeToday: '今日活跃', createdMonth: '本月新建',
        hourly: '今日分时', models: '按模型分布', sessionDetail: '各会话用量与成本',
        sysCpu: '系统 CPU', procCpu: 'Harness 进程 CPU', ofCore: '单核',
        gpuMem: '在用内存', gpuRenderer: '渲染', gpuTiler: '分块',
        cores: '核', load: '负载', memSys: '系统内存', memProc: '进程内存 (RSS)', uptimeProc: '进程运行',
        uptimeSys: '系统运行', settings: '价格与预算设置', currency: '货币符号', per1m: '单价（每 100 万 token）',
        defaultPrice: '默认单价', save: '保存', reset: '恢复默认', saved: '已保存',
        search: '搜索标题 / 模型 / ID', sort: '排序', byTotal: '总用量', byCost: '估算成本',
        byRecent: '最近活动', byCreated: '创建时间', byCache: '缓存命中率', byContext: '峰值上下文',
        title: '会话', model: '模型', created: '创建时间',
        recent: '最近活动', turns: '轮/消息', share: '占比', cost: '估算成本', showAll: '显示全部',
        showLess: '收起', loading: '正在读取真实会话统计…', indexing: '正在索引会话日志',
        predicted: '按当前节奏预计月底', overBudget: '已超出预算',
        refresh: '刷新', auto: '自动刷新', off: '关', seconds: '秒',
        error: '读取失败', retry: '重试', updatedAt: '更新于',
        tokensUnit: 'token', withUsage: '有消耗会话',
        days: '天', all: '全部', metric: '指标', estCostShort: '估算成本',
        tabDesc: '真实会话 Token 用量、成本预算与 CPU 监测', topSessions: '用量最高的会话',
        openFull: '打开完整面板',
        priceMode: '计价方式', officialPrices: '内置价格表', customPrices: '自定义单价',
        coverage: '已计价', unpricedPart: '未计价',
        priceSources: '官方价格出处（按请求时段适用）',
        timeline: '用量趋势', cacheRate: '缓存命中率', cacheRateShort: '缓存率', budgetOff: '未设预算',
        remaining: '剩余', partial: '部分计价', notPriced: '未计价', estimates: '成本为估算值，实际费用以服务商账单为准。',
        unknownCosts: '未计价部分不计入成本和预算。',
        selectPoint: '用方向键查看各时段', monthGroup: '按月汇总',
        filter: '筛选会话', allSessions: '全部会话', failed: '读取异常', empty: '尚无用量记录',
        noMatch: '没有符合条件的会话', clear: '清除筛选', previous: '上一页', next: '下一页', export: '导出 CSV',
        sessionId: '会话 ID', preview: '预览中',
        close: '取消', saveFail: '浏览器无法保存设置，请检查本地存储权限。', inherit: '使用默认单价', override: '单独设置',
        budgetHint: '按自然月计算，填 0 关闭预算提醒。', priceHint: '未单独设置的模型沿用默认单价。修改货币符号不会换汇。',
        priceDate: '价格快照', lastGood: '上次可用统计', readError: '部分日志读取失败，用量可能不完整',
        listError: '会话列表更新失败', invalidPrice: '请输入非负数字和货币符号。',
        modelFilter: '按模型筛选', rangeLabel: '统计范围', token: 'Token',
        avg: '有用量的会话平均消耗', currencyUnit: '币种 / 符号', cpuMemory: 'CPU 与内存',
        limited: '按已计价部分估算', details: '明细',
        proxyBadge: '代理底层价',
        // v2.0 strings
        currentSession: '当前会话', focusedSession: '已选会话',
        flipToTotal: '总 Token', flipToSession: '当前会话', flipToFocused: '已选会话',
        flipHintTotal: '点击卡片翻转查看总 Token', flipHintSession: '点击卡片翻转回会话统计',
        flipShortcut: '点击或按 F 翻转',
        unpin: '回到当前', clearFocus: '退出聚焦',
        inspectSession: '查看', inspected: '当前卡片', currentBadge: '当前',
        contextNow: '当前上下文', peakContext: '峰值', avgPerReq: '均次',
        turnsLabel: '对话轮数', messagesCount: '条消息', shareOfAll: '占总量',
        cacheSaved: '缓存已省', monthSaved: '本月缓存已省', totalSaved: '累计缓存已省',
        sessionEmpty: '当前会话尚无模型消耗，点一下翻转查看总 Token',
        sessionModels: '本会话明细',
        duration: '持续',
        dailyAvg: '日均', dailyBudgetLeft: '余日均可用', perDay: '/天',
        statusOnTrack: '节奏正常', statusNear: '接近上限', statusProjOver: '预计超支', statusOver: '已超预算',
        vs7dAvg: '较7日均',
        peakLabel: '峰值', avgLabel: '均值',
        filterByModel: '查看相关会话',
        copySummary: '复制摘要', copied: '已复制',
        inspectLatest: '查看最近会话',
        modelsCount: '个模型',
      },
      en: {
        panel: 'Token Stats', totalTokens: 'Total tokens', sessions: 'Sessions', requests: 'Model requests',
        estCost: 'Estimated total cost', budget: 'Monthly budget', today: 'Today',
        last7d: 'Last 7 days', last30d: 'Last 30 days', input: 'Input (uncached)', cacheRead: 'Cache read',
        cacheWrite: 'Cache write', output: 'Output', reasoning: 'incl. reasoning', live: 'live',
        activeToday: 'active today', createdMonth: 'created this month',
        hourly: 'Today by hour', models: 'By model', sessionDetail: 'Per-session usage & cost',
        sysCpu: 'System CPU', procCpu: 'Harness process CPU', ofCore: 'of one core',
        gpuMem: 'memory in use', gpuRenderer: 'renderer', gpuTiler: 'tiler',
        cores: 'cores', load: 'Load', memSys: 'System memory', memProc: 'Process memory (RSS)', uptimeProc: 'Process uptime',
        uptimeSys: 'System uptime', settings: 'Prices & budget', currency: 'Currency symbol', per1m: 'Price (per 1M tokens)',
        defaultPrice: 'Default price', save: 'Save', reset: 'Reset defaults', saved: 'Saved',
        search: 'Search title, model or ID', sort: 'Sort', byTotal: 'Total usage', byCost: 'Est. cost',
        byRecent: 'Most recent', byCreated: 'Created', byCache: 'Cache hit rate', byContext: 'Peak context',
        title: 'Session', model: 'Model', created: 'Created',
        recent: 'Last active', turns: 'Turns/Msgs', share: 'Share', cost: 'Est. cost', showAll: 'Show all',
        showLess: 'Show less', loading: 'Loading real session statistics…', indexing: 'Indexing session logs',
        predicted: 'Month-end estimate', overBudget: 'Over budget',
        refresh: 'Refresh', auto: 'Auto-refresh', off: 'Off', seconds: 's',
        error: 'Failed to load', retry: 'Retry', updatedAt: 'Updated',
        tokensUnit: 'tokens', withUsage: 'sessions with usage',
        days: 'd', all: 'All', metric: 'Metric', estCostShort: 'Est. cost',
        tabDesc: 'Real session token usage, cost budget and CPU monitoring', topSessions: 'Top sessions by usage',
        openFull: 'Open full dashboard',
        priceMode: 'Pricing', officialPrices: 'Built-in rates', customPrices: 'Custom prices',
        coverage: 'priced', unpricedPart: 'unpriced',
        priceSources: 'Official price sources (as of each request)',
        timeline: 'Usage trend', cacheRate: 'Cache hit rate', cacheRateShort: 'Cache %', budgetOff: 'No budget set',
        remaining: 'Remaining', partial: 'Partly priced', notPriced: 'Unpriced', estimates: 'Costs are estimates. Refer to your provider’s bill for actual charges.',
        unknownCosts: 'Unpriced tokens are excluded from costs and budgets.',
        selectPoint: 'Use arrow keys to inspect intervals', monthGroup: 'Grouped by month',
        filter: 'Filter sessions', allSessions: 'All sessions', failed: 'Read errors', empty: 'No usage recorded yet',
        noMatch: 'No matching sessions', clear: 'Clear filters', previous: 'Previous', next: 'Next', export: 'Export CSV',
        sessionId: 'Session ID', preview: 'Preview',
        close: 'Cancel', saveFail: 'Could not save settings. Check browser storage permissions.', inherit: 'Use default rates', override: 'Override',
        budgetHint: 'Uses the calendar month. Set to 0 to disable budget alerts.', priceHint: 'Models inherit default rates unless overridden. Changing the currency symbol does not convert amounts.',
        priceDate: 'Price snapshot', lastGood: 'Last available stats', readError: 'Some logs could not be read. Totals may be incomplete',
        listError: 'Session list could not be refreshed', invalidPrice: 'Enter non-negative numbers and a currency symbol.',
        modelFilter: 'Filter by model', rangeLabel: 'Time range', token: 'Tokens',
        avg: 'Avg. per session with usage', currencyUnit: 'Currency / symbol', cpuMemory: 'CPU & memory',
        limited: 'Priced usage only', details: 'Details',
        proxyBadge: 'proxy underlying',
        // v2.0 strings
        currentSession: 'Current session', focusedSession: 'Focused session',
        flipToTotal: 'Total tokens', flipToSession: 'Current session', flipToFocused: 'Focused session',
        flipHintTotal: 'Click card to flip to total tokens', flipHintSession: 'Click card to flip back to session',
        flipShortcut: 'Click or press F to flip',
        unpin: 'Back to current', clearFocus: 'Unpin',
        inspectSession: 'Focus', inspected: 'In card', currentBadge: 'Active',
        contextNow: 'Latest context', peakContext: 'Peak', avgPerReq: 'Avg/req',
        turnsLabel: 'Turns', messagesCount: 'msgs', shareOfAll: 'of total',
        cacheSaved: 'Cache saved', monthSaved: 'Saved by cache this month', totalSaved: 'Total saved by cache',
        sessionEmpty: 'No usage in this session yet — click to flip to total tokens',
        sessionModels: 'Session details',
        duration: 'Duration',
        dailyAvg: 'Daily avg', dailyBudgetLeft: 'Safe daily pace', perDay: '/day',
        statusOnTrack: 'On track', statusNear: 'Near limit', statusProjOver: 'Projected over', statusOver: 'Over budget',
        vs7dAvg: 'vs 7d avg',
        peakLabel: 'Peak', avgLabel: 'Avg',
        filterByModel: 'Filter sessions',
        copySummary: 'Copy summary', copied: 'Copied',
        inspectLatest: 'Inspect latest session',
        modelsCount: 'models',
      },
    };

    function lang() {
      try {
        const active = CTX?.locale?.getSnapshot?.().active;
        if (typeof active === 'string' && active.toLowerCase().startsWith('en')) return 'en';
      } catch { /* fall through */ }
      return 'zh';
    }
    function t(key) {
      return STR[lang()][key] ?? STR.zh[key] ?? key;
    }

    function StatsIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, className: props && props.className,
      },
        h('rect', { x: 4, y: 12, width: 4, height: 7, rx: 1, fill: 'currentColor', opacity: 0.55 }),
        h('rect', { x: 10, y: 8, width: 4, height: 11, rx: 1, fill: 'currentColor', opacity: 0.8 }),
        h('rect', { x: 16, y: 4, width: 4, height: 15, rx: 1, fill: 'currentColor' }));
    }

    function FlipIcon() {
      return h('svg', {
        width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, className: 'ts-flip-ico',
      },
        h('path', { d: 'M3 12a9 9 0 0 1 15.36-6.36L21 8' }),
        h('path', { d: 'M21 3v5h-5' }),
        h('path', { d: 'M21 12a9 9 0 0 1-15.36 6.36L3 16' }),
        h('path', { d: 'M3 21v-5h5' }));
    }

    const DEFAULT_SETTINGS = {
      mode: 'official', currency: '$', budget: 50,
      prices: { '*': { input: 0.3, cacheRead: 0.03, cacheWrite: 0.3, output: 1.2 } },
    };
    const priceKeys = Object.keys(DEFAULT_SETTINGS.prices['*']);
    const valid = n => Number.isFinite(n) && n >= 0;

    function loadSettings() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(LS_KEY));
        if (!parsed) return DEFAULT_SETTINGS;
        const prices = { ...DEFAULT_SETTINGS.prices };
        for (const [key, rates] of Object.entries(parsed.prices ?? {})) {
          if (priceKeys.every(k => valid(rates?.[k]))) {
            Object.defineProperty(prices, key, { value: rates, enumerable: true, configurable: true });
          }
        }
        return {
          mode: parsed.mode === 'custom' ? 'custom' : 'official',
          currency: typeof parsed.currency === 'string' && parsed.currency.trim() ? parsed.currency.trim() : '$',
          budget: valid(parsed.budget) ? parsed.budget : 50,
          prices,
        };
      } catch { return DEFAULT_SETTINGS; }
    }

    const official = settings => settings.mode !== 'custom';
    const currencyOf = settings => official(settings) ? 'CA$' : settings.currency;
    const hasPrice = (settings, model) => Object.hasOwn(settings.prices, model);
    const priceFor = (settings, model) => settings.prices[hasPrice(settings, model) ? model : '*'];

    function customCost(settings, row) {
      const rates = priceFor(settings, row.model);
      return (row.input * rates.input + row.cacheRead * rates.cacheRead
        + row.cacheWrite * rates.cacheWrite + row.output * rates.output) / 1e6;
    }

    function customSaved(settings, row) {
      const rates = priceFor(settings, row.model);
      return ((row.cacheRead || 0) * Math.max(0, rates.input - rates.cacheRead)) / 1e6;
    }

    // Time buckets use the actual model mix, including any overrides.
    // The same accessor serves rows, windows, the budget and CSV export.
    function costOf(data, settings, row) {
      if (!official(settings)) {
        const models = row === data.totals ? data.models : row.models;
        return models?.length ? models.reduce((sum, m) => sum + customCost(settings, m), 0)
          : customCost(settings, row.buckets ?? row);
      }
      const fx = data.pricing.fx;
      return (row.cny + row.cnyProxy) * fx.cnyCad + (row.usd + row.usdProxy) * fx.usdCad;
    }

    function savedOf(data, settings, row) {
      if (!official(settings)) {
        const models = row === data.totals ? data.models : row.models;
        return models?.length ? models.reduce((sum, m) => sum + customSaved(settings, m), 0)
          : customSaved(settings, { model: row.mainModel || row.model || '*', ...(row.buckets ?? row) });
      }
      const fx = data.pricing.fx;
      return (row.cnySaved || 0) * fx.cnyCad + (row.usdSaved || 0) * fx.usdCad;
    }

    function savedLabel(data, settings, row, local = false) {
      const cny = local && official(settings) && row.currency === 'CNY';
      const value = cny ? (row.cnySaved || 0) : savedOf(data, settings, row);
      if (!(value > 0)) return '';
      return fmtMoney(value, cny ? '¥' : currencyOf(settings));
    }

    function costLabel(data, settings, row, local = false) {
      if (official(settings) && row.total && row.unpriced === row.total) return t('notPriced');
      const cny = local && official(settings) && row.currency === 'CNY';
      const value = cny ? row.cny + row.cnyProxy : costOf(data, settings, row);
      return fmtMoney(value, cny ? '¥' : currencyOf(settings));
    }

    function cacheRateOf(b) {
      const denom = (b.cacheRead || 0) + (b.input || 0) + (b.cacheWrite || 0);
      return denom > 0 ? (b.cacheRead || 0) / denom : 0;
    }

    function shortModelName(model) {
      if (!model) return '—';
      const idx = model.lastIndexOf('/');
      return idx >= 0 ? model.slice(idx + 1) : model;
    }

    const formats = {};
    function formatter(compact) {
      const locale = lang() === 'zh' ? 'zh-CN' : 'en-US';
      return formats[locale + compact] ??= new Intl.NumberFormat(locale, compact
        ? { notation: 'compact', maximumFractionDigits: 2 } : {});
    }
    const fmtTokens = n => formatter(true).format(n ?? 0);
    const fmtInt = n => formatter(false).format(n ?? 0);
    const pct = n => (n * 100).toFixed(1) + '%';

    function fmtMoney(n, currency) {
      if (n > 0 && n < 0.0001) return '<' + currency + '0.0001';
      return currency + n.toFixed(n > 0 && n < 0.01 ? 4 : 2);
    }

    function fmtBytes(n) {
      return n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1) + ' GB' : Math.round(n / 2 ** 20) + ' MB';
    }
    function fmtDuration(sec) {
      const s = Math.max(0, Math.floor(sec || 0));
      if (s < 60) return s + 's';
      const hours = Math.floor(s / 3600);
      if (hours > 23) return Math.floor(hours / 24) + 'd ' + hours % 24 + 'h';
      if (hours > 0) return hours + 'h ' + Math.floor(s / 60) % 60 + 'm';
      return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    }
    const pad = n => String(n).padStart(2, '0');
    function fmtDate(ts, timeOnly = false) {
      if (!ts) return '—';
      const d = new Date(ts);
      const time = pad(d.getHours()) + ':' + pad(d.getMinutes());
      return timeOnly ? time + ':' + pad(d.getSeconds()) : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + time;
    }

    // Shared by the sidebar and full view. Keep only one timer and one
    // request in flight. The last unmount releases all session summaries.
    const subscribers = new Set();
    const visible = new Set();
    let view = { data: null, error: null, settings: loadSettings(), refreshMs: 5000 };
    let timer;
    let request;

    function publish(patch) {
      view = { ...view, ...patch };
      for (const update of subscribers) update(view);
    }
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || !visible.size || !view.refreshMs || request) return;
      const pending = view.data?.indexing?.refreshing && !view.data.indexing.done && !view.error;
      timer = setTimeout(load, pending ? 1000 : view.refreshMs);
    }
    function mergeResponse(prev, next) {
      const { unchanged, changes, ...payload } = next;
      if (unchanged && prev?.revision === next.revision) return { ...prev, ...payload };
      // Single-model dashboard rows reuse the session's token buckets.
      for (const s of changes?.upsert ?? payload.sessions ?? []) {
        s.models ??= [{
          model: s.mainModel, ...s.buckets, requests: s.requests, total: s.total,
          cny: s.cny, usd: s.usd, cnyProxy: s.cnyProxy, usdProxy: s.usdProxy,
          cnySaved: s.cnySaved ?? 0, usdSaved: s.usdSaved ?? 0, unpriced: s.unpriced,
        }];
      }
      if (changes && prev?.revision === changes.base) {
        const rows = new Map(prev.sessions.map(s => [s.id, s]));
        for (const id of changes.remove) rows.delete(id);
        for (const row of changes.upsert) rows.set(row.id, row);
        payload.sessions = [...rows.values()].sort((a, b) => b.total - a.total);
      }
      if (!Array.isArray(payload.sessions) || !payload.totals || !payload.pricing?.fx) throw Error(t('error'));
      return payload;
    }
    async function load() {
      if (request || !visible.size || document.hidden) return;
      clearTimeout(timer);
      const current = new AbortController();
      request = current;
      const timeout = setTimeout(() => current.abort(), 20000);
      try {
        const headers = { accept: 'application/json', 'x-token-stats-view': 'dashboard' };
        if (view.data?.revision) headers['x-token-stats-revision'] = view.data.revision;
        const res = await fetch(API, { headers, signal: current.signal, cache: 'no-store' });
        if (!res.ok) throw Error('HTTP ' + res.status);
        const payload = await res.json();
        if (request === current) publish({ data: mergeResponse(view.data, payload), error: null });
      } catch (error) {
        if (request === current) publish({ error: error.message || t('error') });
      } finally {
        clearTimeout(timeout);
        if (request === current) {
          request = null;
          schedule();
        }
      }
    }
    function visibility() {
      if (document.hidden) clearTimeout(timer);
      else if (!view.data || view.refreshMs) load();
    }
    function storageChanged(e) {
      if (e.key === LS_KEY || e.key === null) publish({ settings: loadSettings() });
    }
    function useStats(root) {
      const [snapshot, set] = useState(view);
      useEffect(() => {
        subscribers.add(set);
        set(view);
        if (subscribers.size === 1) {
          document.addEventListener('visibilitychange', visibility);
          window.addEventListener('storage', storageChanged);
          publish({ settings: loadSettings() });
        }
        // Native sidebar tabs can remain mounted with display:none.
        const setVisible = shown => {
          if (shown && subscribers.has(set)) {
            const resume = !visible.size;
            visible.add(set);
            if (resume) visibility();
          } else {
            visible.delete(set);
            if (!visible.size) clearTimeout(timer);
          }
        };
        const observer = typeof IntersectionObserver === 'function'
          ? new IntersectionObserver(entries => setVisible(entries.at(-1).isIntersecting)) : null;
        if (observer) observer.observe(root.current);
        else setVisible(true);
        return () => {
          observer?.disconnect();
          setVisible(false);
          subscribers.delete(set);
          if (subscribers.size) return;
          document.removeEventListener('visibilitychange', visibility);
          window.removeEventListener('storage', storageChanged);
          clearTimeout(timer);
          request?.abort();
          request = null;
          view = { ...view, data: null, error: null };
        };
      }, []);
      return snapshot;
    }

    function safeGet(name) {
      try { return CTX?.get?.(name); } catch { return undefined; }
    }
    function openPanel() {
      (safeGet('layout') ?? CTX?.layout)?.selectPanel?.(PANEL_ID);
    }

    // Track the currently open Harness session reactively:
    // 1. Explicit prop passed by sidebar.right.pane.tab / betterSidebar
    // 2. Host `sessions.list` store (`retainedBy.mainView > 0`)
    // 3. Fallback to persisted `dsh.sessions.current` when sessions.list is absent
    function readPersistedSessionId() {
      try {
        const raw = window.localStorage.getItem('dsh.sessions.current');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return typeof parsed?.sessionId === 'string' && parsed.sessionId ? parsed.sessionId : null;
      } catch { return null; }
    }
    function readHostMainSessionId() {
      const svc = safeGet('sessions');
      if (svc?.list?.getSnapshot) {
        try {
          const snap = svc.list.getSnapshot();
          const rows = Object.values(snap?.byId ?? {});
          const main = rows.find(row => (row?.retainedBy?.mainView ?? 0) > 0);
          return { authoritative: true, id: main?.id ?? null };
        } catch { /* fall through */ }
      }
      return { authoritative: false, id: readPersistedSessionId() };
    }
    function useHostSessionId(propSessionId) {
      const explicit = typeof propSessionId === 'string' && propSessionId ? propSessionId : null;
      const [detected, setDetected] = useState(() => explicit ?? readHostMainSessionId().id);
      useEffect(() => {
        if (explicit) { setDetected(explicit); return; }
        let unsubList = null;
        let offService = null;
        const sync = () => setDetected(readHostMainSessionId().id);
        const bindList = () => {
          if (unsubList) return;
          const svc = safeGet('sessions');
          if (typeof svc?.list?.subscribe === 'function') {
            try { unsubList = svc.list.subscribe(sync); } catch { unsubList = null; }
          }
          sync();
        };
        bindList();
        try {
          offService = CTX?.on?.('internal/service', name => { if (name === 'sessions') bindList(); });
        } catch { offService = null; }
        const onStorage = e => {
          if (!e.key || e.key === 'dsh.sessions.current') sync();
        };
        window.addEventListener('storage', onStorage);
        window.addEventListener('focus', sync);
        return () => {
          window.removeEventListener('storage', onStorage);
          window.removeEventListener('focus', sync);
          if (typeof unsubList === 'function') { try { unsubList(); } catch { /* ignore */ } }
          if (typeof offService === 'function') { try { offService(); } catch { /* ignore */ } }
        };
      }, [explicit]);
      return explicit ?? detected;
    }

    function useInert(hidden) {
      const ref = useRef(null);
      useEffect(() => {
        if (ref.current) ref.current.inert = hidden;
      }, [hidden]);
      return ref;
    }

    const div = (className, ...children) => h('div', { className }, ...children);
    const span = (className, ...children) => h('span', { className }, ...children);
    const button = (label, onClick, props) => h('button', { type: 'button', onClick, ...props }, label);
    const heading = label => h('h2', null, label);
    function Select({ label, value, options, onChange }) {
      return h('select', { 'aria-label': label, value, onChange: e => onChange(e.target.value) },
        options.map(([key, name]) => h('option', { key, value: key }, name)));
    }
    function Choices({ label, options, value, onChange }) {
      return h('div', { className: 'ts-choices', role: 'group', 'aria-label': label },
        options.map(([key, text]) => button(text, () => onChange(key), { key, 'aria-pressed': value === key })));
    }
    function Meter({ ratio, color }) {
      return div('ts-meter', h('i', { style: { width: Math.min(100, Math.max(0, ratio * 100)) + '%', background: color } }));
    }

    function shouldIgnoreFlip(e) {
      if (e.defaultPrevented) return true;
      if (window.getSelection?.()?.toString()) return true;
      return Boolean(e.target?.closest?.('button, a, summary, details, input, select, [data-no-flip]'));
    }

    function renderStackAndLegend(buckets, total) {
      const fields = [
        ['input', '--ts-brand'], ['cacheRead', '--ts-teal'], ['cacheWrite', '--ts-gold'], ['output', '--ts-purple'],
      ].filter(([key]) => key !== 'cacheWrite' || buckets.cacheWrite);
      return [
        div('ts-stack', ...fields.map(([key, color]) => h('i', {
          key, style: { width: 100 * (buckets[key] || 0) / (total || 1) + '%', background: 'var(' + color + ')' },
        }))),
        div('ts-legend', ...fields.map(([key, color]) => h('span', {
          key, title: t(key) + ' ' + fmtInt(buckets[key] || 0),
        }, h('i', { style: { background: 'var(' + color + ')' } }), t(key), ' ', h('b', null, fmtTokens(buckets[key] || 0)))),
        buckets.reasoning > 0 ? span('ts-note', t('reasoning') + ' ' + fmtTokens(buckets.reasoning)) : null),
      ];
    }

    function Summary({ data, settings, activeSession, sessionMode, onUnpin, onInspectLatest, flipped, onFlip, flipTriggerRef }) {
      const { totals, windows, counts } = data;
      const frontBtn = useRef(null);
      const backBtn = useRef(null);
      const focusAfterFlip = useRef(false);
      const hasSession = !!activeSession;
      const frontRef = useInert(hasSession && flipped);
      const backRef = useInert(hasSession && !flipped);

      useEffect(() => {
        if (!focusAfterFlip.current) return;
        focusAfterFlip.current = false;
        (flipped ? backBtn : frontBtn).current?.focus?.();
      }, [flipped]);

      const triggerFlip = (next, moveFocus = false) => {
        focusAfterFlip.current = moveFocus;
        onFlip(next);
      };
      if (flipTriggerRef) {
        flipTriggerRef.current = hasSession ? () => triggerFlip(!flipped, true) : null;
      }

      const metric = (label, value, detail, extra) => div('ts-metric',
        span('ts-label', label),
        div('ts-metric-val', h('strong', null, value), extra || null),
        div('ts-note ts-truncate', detail));

      // Overall Totals card content (used directly when no session is active,
      // or as the back face of the 3D flip card when a session is active)
      const totalRate = cacheRateOf(totals);
      const totalSavedText = savedLabel(data, settings, totals);
      const prior6d = Math.max(0, windows.last7d.total - windows.today.total);
      const avg7d = windows.last7d.total / 7;
      const todayDelta = prior6d > 0 && avg7d > 0 && windows.today.total > 0
        ? (windows.today.total - avg7d) / avg7d : null;
      const deltaBadge = todayDelta !== null && Math.abs(todayDelta) >= 0.05
        ? span('ts-delta ' + (todayDelta > 0.25 ? 'ts-delta-up' : todayDelta < -0.1 ? 'ts-delta-down' : ''),
          (todayDelta > 0 ? '+' : '') + Math.round(todayDelta * 100) + '%')
        : null;

      const renderTotalFace = (isBackFace) => {
        const isVisible = !isBackFace || flipped;
        const headerRight = div('ts-row ts-head-right',
          span('ts-note', t('cacheRate') + ' ' + pct(totalRate)),
          totalSavedText ? span('ts-pill ts-pill-pos', t('cacheSaved') + ' ' + totalSavedText) : null,
          isBackFace ? h('button', {
            ref: backBtn, type: 'button', className: 'ts-flip-btn',
            title: t('flipShortcut'),
            onClick: e => { e.stopPropagation(); triggerFlip(false, true); },
          }, h(FlipIcon), span('', sessionMode === 'pinned' ? t('flipToFocused') : t('flipToSession')))
            : (data.sessions.length > 0 && onInspectLatest
              ? h('button', {
                type: 'button', className: 'ts-flip-btn',
                onClick: () => onInspectLatest(),
              }, span('', t('inspectLatest'))) : null));

        return h('section', {
          ref: isBackFace ? backRef : undefined,
          'aria-hidden': isBackFace ? !flipped : undefined,
          className: 'ts-card ts-totals' + (isBackFace ? ' ts-flip-face ts-flip-back' : ''),
          onClick: isBackFace ? (e => { if (!shouldIgnoreFlip(e)) triggerFlip(false); }) : undefined,
        },
        div('ts-between ts-card-head', heading(t('totalTokens')), headerRight),
        div(isVisible ? 'ts-large' : 'ts-large-back', fmtInt(totals.total)),
        ...renderStackAndLegend(totals, totals.total),
        div('ts-metrics',
          metric(t('today'), fmtTokens(windows.today.total), costLabel(data, settings, windows.today), deltaBadge),
          metric(t('last7d'), fmtTokens(windows.last7d.total), t('last30d') + ' ' + fmtTokens(windows.last30d.total)),
          metric(t('sessions'), fmtInt(counts.sessions), t('activeToday') + ' ' + fmtInt(counts.activeToday) + ' · ' + t('live') + ' ' + fmtInt(counts.live)),
          metric(t('requests'), fmtInt(totals.requests), t('today') + ' ' + fmtInt(windows.today.requests))),
        div('ts-between ts-card-foot',
          h('details', { className: 'ts-more ts-note' }, h('summary', null, t('details')),
            div('ts-row', t('createdMonth') + ' ' + fmtInt(counts.createdThisMonth), ' · ', t('withUsage') + ' ' + fmtInt(counts.withUsage),
              ' · ', t('avg') + ' ' + fmtTokens(Math.round(totals.total / Math.max(1, counts.withUsage))),
              ' · ', t('last30d') + ' ' + costLabel(data, settings, windows.last30d),
              totalSavedText ? ' · ' + t('totalSaved') + ' ' + totalSavedText : '')),
          isBackFace ? span('ts-flip-hint', t('flipHintSession')) : null));
      };

      if (!hasSession) {
        return div('ts-overview', renderTotalFace(false), h(Budget, { data, settings }));
      }

      // Front Face: Current / Focused Session Statistics
      const s = activeSession;
      const sRate = cacheRateOf(s.buckets);
      const sSavedText = savedLabel(data, settings, s);
      const share = s.total / (totals.total || 1);
      const avgPerReq = s.requests > 0 ? Math.round(s.total / s.requests) : 0;
      const hasContext = (s.lastInput || 0) > 0 || (s.peakInput || 0) > 0;
      const hasTurns = (s.turns || 0) > 0 || (s.userMessages || 0) > 0;
      const durationSec = s.createdAt && s.updatedAt && s.updatedAt > s.createdAt
        ? Math.floor((s.updatedAt - s.createdAt) / 1000) : 0;
      const modelExtra = s.models.length > 1 ? ' +' + (s.models.length - 1) : '';
      const sessionTitle = s.title || s.id;

      const sessionFace = h('section', {
        ref: frontRef,
        'aria-hidden': flipped,
        className: 'ts-card ts-totals ts-session-hero ts-flip-face ts-flip-front',
        onClick: e => { if (!shouldIgnoreFlip(e)) triggerFlip(true); },
      },
      div('ts-between ts-card-head',
        div('ts-row ts-session-heading',
          s.live ? h('span', { className: 'ts-live-dot', 'aria-hidden': true }) : null,
          heading(sessionMode === 'pinned' ? t('focusedSession') : t('currentSession')),
          s.live ? span('ts-pill ts-pill-live', t('live')) : null),
        div('ts-row ts-head-right',
          sessionMode === 'pinned' && onUnpin
            ? h('button', {
              type: 'button', className: 'ts-ghost-btn', 'data-no-flip': '1',
              onClick: e => { e.stopPropagation(); onUnpin(); },
            }, t('unpin')) : null,
          h('button', {
            ref: frontBtn, type: 'button', className: 'ts-flip-btn',
            title: t('flipShortcut'),
            onClick: e => { e.stopPropagation(); triggerFlip(true, true); },
          }, h(FlipIcon), span('', t('flipToTotal'))))),
      div('ts-between ts-session-sub',
        div('ts-session-title ts-truncate', h('span', { title: sessionTitle }, sessionTitle)),
        div('ts-row ts-head-right',
          span('ts-note', t('cacheRate') + ' ' + pct(sRate)),
          sSavedText ? span('ts-pill ts-pill-pos', t('cacheSaved') + ' ' + sSavedText) : null)),
      div(flipped ? 'ts-large-back' : 'ts-large', fmtInt(s.total)),
      s.total > 0 ? h(React.Fragment, null, ...renderStackAndLegend(s.buckets, s.total))
        : div('ts-note ts-session-empty', t('sessionEmpty')),
      div('ts-metrics',
        metric(t('estCostShort'), costLabel(data, settings, s),
          (official(settings) && s.unpriced > 0 && s.unpriced !== s.total ? t('partial') + ' · ' : '')
          + t('shareOfAll') + ' ' + pct(share)),
        hasContext
          ? metric(t('contextNow'), fmtTokens(s.lastInput || s.peakInput),
            t('peakContext') + ' ' + fmtTokens(s.peakInput || s.lastInput))
          : metric(t('avgPerReq'), fmtTokens(avgPerReq), t('recent') + ' ' + fmtDate(s.updatedAt)),
        metric(t('requests'), fmtInt(s.requests), t('avgPerReq') + ' ' + fmtTokens(avgPerReq)),
        hasTurns
          ? metric(t('turnsLabel'), fmtInt(s.turns || s.userMessages), shortModelName(s.mainModel) + modelExtra)
          : metric(t('recent'), fmtDate(s.updatedAt, true), shortModelName(s.mainModel) + modelExtra)),
      div('ts-between ts-card-foot',
        h('details', { className: 'ts-more ts-note' }, h('summary', null, t('sessionModels')),
          div('ts-session-breakdown',
            div('ts-row', t('sessionId') + ' ' + s.id.slice(0, 22), ' · ',
              t('created') + ' ' + fmtDate(s.createdAt), ' · ', t('recent') + ' ' + fmtDate(s.updatedAt),
              durationSec > 0 ? ' · ' + t('duration') + ' ' + fmtDuration(durationSec) : '',
              s.userMessages > 0 ? ' · ' + fmtInt(s.userMessages) + ' ' + t('messagesCount') : ''),
            ...s.models.map(m => h('div', { key: m.model, className: 'ts-session-model-row' },
              span('ts-truncate', h('b', { title: m.model }, m.model)),
              span('ts-note', fmtTokens(m.total) + ' · ' + t('cacheRateShort') + ' ' + pct(cacheRateOf(m))
                + ' · ' + fmtInt(m.requests) + ' ' + t('requests')))))),
        span('ts-flip-hint', t('flipHintTotal'))));

      return div('ts-overview',
        div('ts-flip-stage',
          div('ts-flip-card' + (flipped ? ' ts-flipped' : ''), sessionFace, renderTotalFace(true))),
        h(Budget, { data, settings }));
    }

    function Budget({ data, settings }) {
      const row = data.windows.monthToDate;
      const cur = currencyOf(settings);
      const amount = costOf(data, settings, row);
      const monthSaved = savedOf(data, settings, row);
      const { budget } = settings;
      const ratio = budget ? amount / budget : 0;
      const [year, month, day] = data.windows.today.day.split('-').map(Number);
      const daysInMonth = new Date(year, month, 0).getDate();
      const elapsedDays = Math.max(1, day);
      const daysLeft = Math.max(0, daysInMonth - elapsedDays);
      const dailyAvg = amount / elapsedDays;
      const projected = amount * daysInMonth / elapsedDays;
      const covered = data.pricing.coverage;
      const money = value => fmtMoney(value, cur);
      const unknown = official(settings) && row.unpriced && row.total === row.unpriced;
      const statusBadge = budget > 0 && !unknown
        ? (ratio > 1 ? ['ts-pill-err', t('statusOver')]
          : projected > budget ? ['ts-pill-warn', t('statusProjOver')]
            : ratio >= 0.8 ? ['ts-pill-warn', t('statusNear')]
              : ['ts-pill-pos', t('statusOnTrack')])
        : null;
      return div('ts-card ts-budget',
        div('ts-between', heading(t('budget')),
          div('ts-row ts-head-right',
            statusBadge ? span('ts-pill ' + statusBadge[0], statusBadge[1]) : null,
            span(ratio > 1 ? 'ts-error' : 'ts-note', !budget ? t('budgetOff') : unknown ? '—' : pct(ratio)))),
        div('ts-spend', h('strong', null, costLabel(data, settings, row)),
          budget > 0 ? span('ts-label', ' / ' + money(budget)) : null),
        h(Meter, { ratio, color: ratio > 1 ? 'var(--ts-error)' : ratio >= 0.8 ? 'var(--ts-gold)' : 'var(--ts-teal)' }),
        budget > 0 && !unknown ? div('ts-between ts-note', ratio > 1 ? t('overBudget') : t('remaining'),
          span(ratio > 1 ? 'ts-error' : '', money(Math.abs(budget - amount)))) : null,
        !unknown && amount > 0 ? div('ts-between ts-note', t('predicted'),
          span(budget > 0 && projected > budget ? 'ts-error' : '', money(projected))) : null,
        !unknown && amount > 0 ? div('ts-between ts-note',
          span('', t('dailyAvg') + ' ' + money(dailyAvg) + t('perDay')),
          budget > 0 && amount < budget && daysLeft > 0
            ? span('', t('dailyBudgetLeft') + ' ' + money((budget - amount) / daysLeft) + t('perDay')) : null) : null,
        monthSaved > 0 ? div('ts-between ts-note',
          span('', t('monthSaved')),
          span('ts-pos', money(monthSaved))) : null,
        div('ts-divider'),
        div('ts-between', t('estCost'), h('b', null, costLabel(data, settings, data.totals))),
        official(settings) ? div('ts-note', t('coverage') + ' ' + pct(covered.pricedShare) + ' · '
          + t('unpricedPart') + ' ' + fmtTokens(covered.unpricedTokens),
        covered.unpricedTokens > 0 ? div('ts-warn', t('unknownCosts')) : null) : span('ts-note', t('customPrices')));
    }

    // ISO day strings are already local dates on the host. UTC arithmetic
    // here increments calendar labels without applying the browser's offset.
    function seriesFor(data, settings, range) {
      const today = data.windows.today.day;
      const hourly = range === 'hourly';
      const rows = hourly ? data.hourly : data.daily;
      const month = range === 0 && rows.length && Date.parse(today) - Date.parse(rows[0].day) >= 180 * 86400000;
      const groups = new Map();
      for (const row of rows) {
        const key = hourly ? row.hour : month ? row.day.slice(0, 7) : row.day;
        const point = groups.get(key) ?? { total: 0, requests: 0, cost: 0, unpriced: 0, input: 0, cacheRead: 0, cacheWrite: 0 };
        point.total += row.total;
        point.requests += row.requests;
        point.cost += costOf(data, settings, row);
        point.unpriced += row.unpriced;
        point.input += row.input || 0;
        point.cacheRead += row.cacheRead || 0;
        point.cacheWrite += row.cacheWrite || 0;
        groups.set(key, point);
      }
      const points = [];
      const add = key => {
        const g = groups.get(key) ?? { total: 0, requests: 0, cost: 0, unpriced: 0, input: 0, cacheRead: 0, cacheWrite: 0 };
        const denom = g.cacheRead + g.input + g.cacheWrite;
        points.push({ key, ...g, cacheRate: denom > 0 ? (g.cacheRead / denom) * 100 : 0 });
      };
      if (hourly) {
        for (let i = 0; i < 24; i++) add(today + 'T' + pad(i));
      } else if (month) {
        const d = new Date(rows[0].day.slice(0, 7) + '-01');
        const end = Date.parse(today);
        while (+d <= end) {
          add(d.toISOString().slice(0, 7));
          d.setUTCMonth(d.getUTCMonth() + 1);
        }
      } else {
        const end = Date.parse(today);
        const start = range ? end - (range - 1) * 86400000 : Date.parse(rows[0]?.day ?? today);
        for (let ms = start; ms <= end; ms += 86400000) add(new Date(ms).toISOString().slice(0, 10));
      }
      return { points, month, hourly };
    }

    function Trend({ data, settings, compact }) {
      const [range, setRange] = useState(30);
      const [metric, setMetric] = useState('total');
      const { points, month, hourly } = useMemo(() => seriesFor(data, settings, range),
        [data.daily, data.hourly, data.windows, settings, range]);
      const rangeOptions = compact ? [[7, t('last7d')], [30, t('last30d')], ['hourly', t('hourly')]]
        : [['hourly', t('hourly')], ...[7, 30, 90, 180].map(n => [n, n + t('days')]), [0, t('all')]];
      const total = points.reduce((sum, p) => sum + p[metric], 0);
      const requests = points.reduce((sum, p) => sum + p.requests, 0);
      const unit = currencyOf(settings);
      const unpriced = official(settings) && points.some(p => p.unpriced > 0);
      const unknown = unpriced && !points.some(p => p.total > p.unpriced);
      const isCost = metric === 'cost';
      const isCache = metric === 'cacheRate';
      const activePoints = points.filter(p => p.requests > 0);
      const totalCacheDenom = points.reduce((s, p) => s + p.cacheRead + p.input + p.cacheWrite, 0);
      const weightedCache = totalCacheDenom > 0
        ? (points.reduce((s, p) => s + p.cacheRead, 0) / totalCacheDenom) * 100 : 0;
      const peakVal = activePoints.reduce((m, p) => Math.max(m, p[metric]), 0);
      const avgVal = isCache
        ? weightedCache
        : (activePoints.length > 0 ? total / activePoints.length : 0);
      const fmtVal = n => isCache ? n.toFixed(1) + '%' : isCost ? fmtMoney(n, unit) : fmtTokens(Math.round(n));
      return div('ts-card ts-trend',
        div('ts-between', heading(t('timeline')),
          h(Choices, {
            label: t('metric'),
            options: [['total', t('token')], ['cost', t('estCostShort')], ['cacheRate', t('cacheRateShort')]],
            value: metric, onChange: setMetric,
          })),
        div('ts-toolbar', h(Choices, { label: t('rangeLabel'), options: rangeOptions, value: range, onChange: setRange })),
        div('ts-row ts-range-summary',
          h('strong', null, isCache ? weightedCache.toFixed(1) + '%'
            : isCost ? (unknown ? t('notPriced') : fmtMoney(total, unit)) : fmtInt(total)),
          span('ts-note', fmtInt(requests) + ' ' + t('requests')),
          activePoints.length > 1 && !(unknown && isCost)
            ? span('ts-note', t('avgLabel') + ' ' + fmtVal(avgVal) + ' · ' + t('peakLabel') + ' ' + fmtVal(peakVal)) : null,
          month ? span('ts-note', t('monthGroup')) : null,
          isCost && unpriced && !unknown ? span('ts-warn', t('limited')) : null),
        !requests || (unknown && isCost) ? div('ts-empty', !requests ? t('empty') : t('unknownCosts'))
          : h(Plot, { key: range + ':' + metric, points, metric, unit, hourly, month, settings, avgVal: activePoints.length > 1 ? avgVal : 0 }));
    }

    function Plot({ points, metric, unit, hourly, month, settings, avgVal }) {
      const [active, setActive] = useState(null);
      const end = points.length - 1;
      const index = Math.max(0, Math.min(end, active ?? end));
      const selected = points[index];
      const isCost = metric === 'cost';
      const isCache = metric === 'cacheRate';
      const max = isCache ? 100 : points.reduce((m, p) => Math.max(m, p[metric]), 0);
      const scale = max || 1;
      const format = n => isCache ? Math.round(n) + '%' : isCost ? fmtMoney(n, unit) : fmtTokens(Math.round(n));
      const label = key => hourly ? key.slice(11) + ':00' : month ? key : key.slice(5);
      const price = official(settings) && selected.unpriced && selected.total === selected.unpriced
        ? t('notPriced') : fmtMoney(selected.cost, unit);
      const detail = (hourly ? label(selected.key) : selected.key) + ' · ' + fmtInt(selected.total) + ' '
        + t('tokensUnit') + ' · ' + price + ' · ' + t('cacheRateShort') + ' ' + selected.cacheRate.toFixed(1) + '%'
        + ' · ' + fmtInt(selected.requests) + ' ' + t('requests');
      const barColor = isCache ? 'var(--ts-purple)' : isCost ? 'var(--ts-teal)' : 'var(--ts-brand)';
      const avgPct = avgVal > 0 ? Math.min(98, Math.max(2, 100 * avgVal / scale)) : 0;
      const onKeyDown = e => {
        const target = { ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: end }[e.key];
        if (target !== undefined) {
          e.preventDefault();
          setActive(Math.max(0, Math.min(end, target)));
        }
        if (e.key === 'Escape') setActive(null);
      };
      const atPointer = e => {
        const box = e.currentTarget.getBoundingClientRect();
        setActive(Math.floor((e.clientX - box.left) * points.length / Math.max(1, box.width)));
      };
      const ticks = Math.min(points.length, 5);
      return div('ts-chart',
        div('ts-axis', ...[scale, scale / 2, 0].map(n => span('', format(n)))),
        h('div', {
          className: 'ts-bars', role: 'slider', tabIndex: 0,
          'aria-label': t('timeline') + ' · ' + t('selectPoint'), 'aria-valuemin': 0, 'aria-valuemax': end,
          'aria-valuenow': index, 'aria-valuetext': detail,
          onKeyDown, onFocus: () => setActive(index), onBlur: () => setActive(null),
          onPointerMove: atPointer, onPointerDown: atPointer,
          onPointerLeave: e => { if (e.pointerType !== 'touch') setActive(null); },
        },
        avgPct > 0 ? h('div', { className: 'ts-avg-line', style: { bottom: avgPct + '%' }, 'aria-hidden': true }) : null,
        points.map((p, i) => h('i', {
          key: p.key, className: active != null && i === index ? 'ts-selected' : '',
        }, h('b', { style: { height: (p[metric] ? Math.max(1.5, 100 * p[metric] / scale) : 0) + '%', background: barColor } }))),
        active !== null ? h('div', { className: 'ts-tip', style: { left: index > end * 0.5 ? 'auto' : 0, right: index > end * 0.5 ? 0 : 'auto' } }, detail) : null),
        div('ts-ticks', ...Array.from({ length: ticks }, (_, i) => span('', label(points[Math.round(i * end / (ticks - 1 || 1))].key)))));
    }

    function ModelList({ data, settings, onFilterModel }) {
      const [expanded, setExpanded] = useState(false);
      const shown = expanded ? data.models : data.models.slice(0, 4);
      const details = m => [t('input') + ' ' + fmtInt(m.input), t('cacheRead') + ' ' + fmtInt(m.cacheRead),
        t('cacheWrite') + ' ' + fmtInt(m.cacheWrite), t('output') + ' ' + fmtInt(m.output),
        fmtInt(m.requests) + ' ' + t('requests')].join(' · ');
      return div('ts-card ts-models',
        div('ts-between', heading(t('models')),
          data.models.length > 4 ? button(expanded ? t('showLess') : t('showAll') + ' (' + fmtInt(data.models.length) + ')',
            () => setExpanded(!expanded), { 'aria-expanded': expanded }) : null),
        data.models.length ? div('ts-list', ...shown.map(m => {
          const mSaved = savedLabel(data, settings, m, true);
          return h('details', { key: m.model },
            h('summary', null,
              div('ts-nowrap', h('b', { className: 'ts-truncate', title: m.model }, m.model),
                span('ts-note', pct(m.share))),
              h(Meter, { ratio: m.share }),
              div('ts-between ts-note',
                span('', fmtTokens(m.total) + ' ' + t('tokensUnit') + ' · ' + t('cacheRateShort') + ' ' + pct(cacheRateOf(m))),
                span('', official(settings) && m.basis === 'official-underlying-proxy' ? t('proxyBadge') + ' · ' : '',
                  official(settings) && m.unpriced && m.total !== m.unpriced ? t('partial') + ' · ' : '',
                  costLabel(data, settings, m, true)))),
            div('ts-note', details(m)),
            mSaved ? div('ts-pos ts-note-sm', t('cacheSaved') + ' ' + mSaved) : null,
            official(settings) && m.unpriced > 0 ? div('ts-warn', t('notPriced') + ' ' + fmtInt(m.unpriced)) : null,
            onFilterModel ? div('ts-model-act',
              button(t('filterByModel'), () => onFilterModel(m.model), { className: 'ts-ghost-btn' })) : null);
        })) : div('ts-empty', t('empty')));
    }

    function System({ cpu, gpu }) {
      const p = cpu?.now;
      if (!p) return null;
      const g = gpu?.now;
      const path = (samples, key) => samples.map((s, i) =>
        (i / Math.max(1, samples.length - 1) * 360).toFixed(1) + ',' + (100 - Math.min(100, Math.max(0, s[key]))).toFixed(1)).join(' ');
      const metric = (label, value, color, note) => div('ts-system-stat',
        span('ts-label', h('i', { style: { background: color } }), label),
        h('strong', null, value), span('ts-note', note));
      return div('ts-card ts-system', div('ts-between', heading(t('cpuMemory')),
        span('ts-note', p.cores + ' ' + t('cores') + ' · ' + t('uptimeProc') + ' ' + fmtDuration(p.procUptimeSec))),
      div('ts-system-body',
        div('ts-system-stats',
          metric(t('sysCpu'), p.sysPct + '%', 'var(--ts-brand)', t('load') + ' ' + p.loadavg.join(' / ')),
          metric(t('procCpu'), p.procPct + '%', 'var(--ts-gold)', t('ofCore') + ' ' + p.procPctOfCore + '%'),
          metric(t('memSys'), fmtBytes(p.memSys.used), 'var(--ts-teal)', pct(p.memSys.used / p.memSys.total) + ' / ' + fmtBytes(p.memSys.total)),
          metric(t('memProc'), fmtBytes(p.memProc.rss), 'var(--ts-purple)', 'Heap ' + fmtBytes(p.memProc.heapUsed))),
        h('svg', { viewBox: '0 0 360 100', preserveAspectRatio: 'none', 'aria-hidden': true },
          [25, 50, 75].map(y => h('line', { key: y, x1: 0, x2: 360, y1: y, y2: y, stroke: 'var(--ts-line)' })),
          [['sysPct', '--ts-brand'], ['procPct', '--ts-gold']].map(([key, color]) =>
            h('polyline', { key, points: path(cpu.series, key), fill: 'none', strokeWidth: 1.6,
              vectorEffect: 'non-scaling-stroke', stroke: 'var(' + color + ')' })))),
      g ? div('ts-gpu', div('ts-between', h('b', null, 'GPU · ' + (g.name ?? '') + (g.cores ? ' · ' + g.cores + ' ' + t('cores') : '')),
        span('', g.util + '%')), h(Meter, { ratio: g.util / 100 }),
      gpu.series?.length > 1 ? h('svg', { viewBox: '0 0 360 100', preserveAspectRatio: 'none', 'aria-hidden': true },
        h('polyline', { points: path(gpu.series, 'util'), fill: 'none', strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke', stroke: 'var(--ts-brand)' })) : null,
      div('ts-note', t('gpuMem') + ' ' + fmtBytes(g.memInUse) + ' · ' + t('gpuRenderer') + ' ' + g.renderer + '% · ' + t('gpuTiler') + ' ' + g.tiler + '%')) : null,
      div('ts-note', p.platform + ' · Node ' + p.node + ' · PID ' + p.pid + ' · ' + t('uptimeSys') + ' ' + fmtDuration(p.sysUptimeSec)));
    }

    function TopSessions({ data, settings, activeSessionId, onFocusSession }) {
      const [expanded, setExpanded] = useState(false);
      return div('ts-card',
        heading(t('topSessions')),
        h('div', { className: 'ts-list', tabIndex: 0, role: 'region', 'aria-label': t('topSessions') },
          ...data.sessions.slice(0, expanded ? 100 : 8).map((s, i) => {
            const isCurrent = s.id === activeSessionId;
            return h('button', {
              key: s.id, type: 'button',
              className: 'ts-top ts-top-btn' + (isCurrent ? ' ts-top-active' : ''),
              'aria-pressed': isCurrent,
              onClick: () => onFocusSession?.(s.id),
            },
            span('ts-note', i + 1),
            div('ts-truncate',
              div('ts-row ts-top-title',
                span('ts-truncate', s.title ?? s.id),
                isCurrent ? span('ts-pill ts-pill-live', t('currentBadge')) : null),
              div('ts-note ts-truncate', s.mainModel)),
            div('ts-right', h('b', null, fmtTokens(s.total)), div('ts-note', costLabel(data, settings, s))));
          })),
        data.sessions.length > 8 ? button(expanded ? t('showLess') : t('showAll') + ' (' + Math.min(data.sessions.length, 100) + ')',
          () => setExpanded(!expanded), { 'aria-expanded': expanded, className: 'ts-wide' }) : null);
    }

    function csvCell(value) {
      // Treat user-provided titles/IDs as text even in spreadsheet apps.
      let text = String(value ?? '');
      if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    }
    function exportSessions(data, settings, rows) {
      const fields = [t('sessionId'), t('title'), t('model'), t('created'), t('recent'), t('requests'),
        ...priceKeys.map(t), t('reasoning'), t('totalTokens'), t('cost'), t('currencyUnit'), t('unpricedPart'), t('failed')];
      const csv = [fields.map(csvCell).join(',')];
      const date = ts => ts ? new Date(ts).toISOString() : '';
      for (const row of rows) {
        const unknown = official(settings) && row.total > 0 && row.total === row.unpriced;
        csv.push([row.id, row.title, row.mainModel, date(row.createdAt), date(row.updatedAt), row.requests,
          ...priceKeys.map(k => row.buckets[k]), row.buckets.reasoning, row.total,
          unknown ? '' : Number(costOf(data, settings, row).toFixed(10)), currencyOf(settings),
          official(settings) ? row.unpriced : 0, row.error ? t('failed') : ''].map(csvCell).join(','));
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      link.download = 'token-stats-' + data.windows.today.day + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    function buildMarkdownSummary(data, settings, activeSession) {
      const { totals, windows, counts } = data;
      const lines = ['### ' + t('panel') + ' (' + data.windows.today.day + ')'];
      if (activeSession) {
        lines.push('- **' + t('currentSession') + '**: ' + (activeSession.title || activeSession.id)
          + ' — ' + fmtInt(activeSession.total) + ' ' + t('tokensUnit')
          + ' (' + costLabel(data, settings, activeSession) + ', ' + t('cacheRate') + ' ' + pct(cacheRateOf(activeSession.buckets)) + ')');
      }
      lines.push('- **' + t('totalTokens') + '**: ' + fmtInt(totals.total)
        + ' (' + t('cacheRate') + ' ' + pct(cacheRateOf(totals))
        + ', ' + t('estCost') + ' ' + costLabel(data, settings, totals) + ')');
      lines.push('- **' + t('today') + ' / ' + t('last7d') + ' / ' + t('budget') + '**: '
        + fmtTokens(windows.today.total) + ' (' + costLabel(data, settings, windows.today) + ') / '
        + fmtTokens(windows.last7d.total) + ' / ' + costLabel(data, settings, windows.monthToDate));
      lines.push('- **' + t('sessions') + ' / ' + t('requests') + '**: '
        + fmtInt(counts.sessions) + ' / ' + fmtInt(totals.requests));
      return lines.join('\n');
    }

    function SessionDetail({ data, settings, session }) {
      const sSaved = savedLabel(data, settings, session);
      const dur = session.createdAt && session.updatedAt && session.updatedAt > session.createdAt
        ? Math.floor((session.updatedAt - session.createdAt) / 1000) : 0;
      return div('ts-detail', div('ts-note', t('sessionId') + ' · ' + session.id),
        div('ts-note', [t('created') + ' ' + fmtDate(session.createdAt), t('recent') + ' ' + fmtDate(session.updatedAt),
          dur > 0 ? t('duration') + ' ' + fmtDuration(dur) : null,
          t('requests') + ' ' + fmtInt(session.requests), t('turns') + ' ' + session.turns + '/' + session.userMessages,
          t('cacheRate') + ' ' + pct(cacheRateOf(session.buckets)),
          session.peakInput > 0 ? t('peakContext') + ' ' + fmtTokens(session.peakInput) : null,
          sSaved ? t('cacheSaved') + ' ' + sSaved : null,
          t('reasoning') + ' ' + fmtInt(session.buckets.reasoning)].filter(Boolean).join(' · ')),
        ...session.models.map(m => div('ts-note', h('b', null, m.model), ' · ',
          priceKeys.map(k => t(k) + ' ' + fmtInt(m[k])).join(' · '))));
    }

    const PAGE_SIZE = 15;
    function Sessions({ data, settings, activeSessionId, onFocusSession, modelFilter, onModelFilterChange, sectionRef }) {
      const [query, setQuery] = useState('');
      const [sort, setSort] = useState('total');
      const [filter, setFilter] = useState('allSessions');
      const [page, setPage] = useState(0);
      const [open, setOpen] = useState(null);
      const change = fn => value => { setPage(0); setOpen(null); fn(value); };
      const selectedModel = data.models.some(m => m.model === modelFilter) ? modelFilter : '';
      const activeFilter = !official(settings) && filter === 'notPriced' ? 'allSessions' : filter;
      const rows = useMemo(() => {
        const q = query.trim().toLowerCase();
        const matches = data.sessions.filter(s => {
          if (selectedModel && !s.models.some(m => m.model === selectedModel)) return false;
          if (activeFilter === 'live' && !s.live) return false;
          if (activeFilter === 'failed' && !s.error) return false;
          if (activeFilter === 'notPriced' && !s.unpriced) return false;
          return !q || [s.title ?? '', s.id, s.mainModel, ...s.models.map(m => m.model)]
            .some(value => value.toLowerCase().includes(q));
        });
        if (sort === 'total') return matches; // already ordered by the host
        if (sort === 'cost') {
          const costs = new Map(matches.map(s => [s, costOf(data, settings, s)]));
          return [...matches].sort((a, b) => costs.get(b) - costs.get(a));
        }
        if (sort === 'cacheRate') {
          return [...matches].sort((a, b) => cacheRateOf(b.buckets) - cacheRateOf(a.buckets));
        }
        if (sort === 'peakInput') {
          return [...matches].sort((a, b) => (b.peakInput || 0) - (a.peakInput || 0));
        }
        return [...matches].sort((a, b) => b[sort] - a[sort]);
      }, [data.sessions, data.pricing, settings, query, activeFilter, sort, selectedModel]);
      const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      const current = Math.min(page, pages - 1);
      const shown = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
      const clear = () => { setQuery(''); setFilter('allSessions'); onModelFilterChange(''); setPage(0); setOpen(null); };
      const filters = ['allSessions', 'live', ...(official(settings) ? ['notPriced'] : []), 'failed'];
      const pageButton = (text, dest) => button(t(text), () => { setOpen(null); setPage(dest); },
        { disabled: dest < 0 || dest >= pages });
      const cell = (content, className) => h('td', { className }, content);
      return h('div', { ref: sectionRef, className: 'ts-card ts-sessions' },
        div('ts-between', heading(t('sessionDetail') + ' · ' + fmtInt(rows.length)),
          button(t('export'), () => exportSessions(data, settings, rows), { disabled: !rows.length })),
        div('ts-controls',
          h('input', { type: 'search', 'aria-label': t('search'), placeholder: t('search'), value: query,
            onChange: e => change(setQuery)(e.target.value) }),
          h(Select, { label: t('modelFilter'), value: selectedModel, onChange: change(onModelFilterChange),
            options: [['', t('model') + ' · ' + t('all')], ...data.models.map(m => [m.model, m.model])] }),
          h(Select, { label: t('filter'), value: activeFilter, options: filters.map(k => [k, t(k)]), onChange: change(setFilter) }),
          h(Select, { label: t('sort'), value: sort, onChange: change(setSort),
            options: [
              ['total', t('byTotal')], ['cost', t('byCost')], ['updatedAt', t('byRecent')],
              ['createdAt', t('byCreated')], ['cacheRate', t('byCache')], ['peakInput', t('byContext')],
            ] })),
        rows.length ? div('ts-table-wrap', h('table', { 'aria-label': t('sessionDetail') },
          h('thead', null, h('tr', null, ...['title', 'model', 'recent', 'requests', 'totalTokens', 'share', 'cost'].map(key =>
            h('th', { key, scope: 'col' }, t(key))))),
          h('tbody', null, shown.map(s => {
            const share = s.total / (data.totals.total || 1);
            const expanded = open === s.id;
            const isActive = s.id === activeSessionId;
            return h(React.Fragment, { key: s.id },
              h('tr', { className: isActive ? 'ts-row-active' : undefined },
                cell(div('ts-title-cell',
                  button(div('ts-truncate', (expanded ? '− ' : '+ ') + (s.title || s.id),
                    div('ts-note ts-truncate', s.id.slice(0, 18),
                      isActive ? span('ts-pill ts-pill-inline', t('currentBadge')) : null,
                      s.live ? ' · ' + t('live') : '',
                      s.seeded ? ' · seed' : '', s.error ? span('ts-error', ' · ' + t('failed')) : null)),
                  () => setOpen(expanded ? null : s.id), { className: 'ts-link', 'aria-expanded': expanded, title: s.title ?? s.id }),
                  onFocusSession && !isActive ? button(t('inspectSession'), () => onFocusSession(s.id),
                    { className: 'ts-focus-btn', 'aria-label': t('inspectSession') + ' ' + (s.title || s.id) }) : null)),
                cell(h('div', { className: 'ts-truncate', title: s.mainModel }, s.mainModel), 'ts-muted'),
                cell(fmtDate(s.updatedAt), 'ts-muted'), cell(fmtInt(s.requests)), cell(h('b', { title: fmtInt(s.total) }, fmtTokens(s.total))),
                cell(div('ts-share', h(Meter, { ratio: share }), pct(share))),
                cell(div('', costLabel(data, settings, s), official(settings) && s.unpriced > 0 && s.unpriced !== s.total
                  ? div('ts-warn', t('partial')) : null))),
              expanded ? h('tr', null, h('td', { colSpan: 7 }, h(SessionDetail, { data, settings, session: s }))) : null);
          })))) : div('ts-empty', t('noMatch'), data.sessions.length ? button(t('clear'), clear) : null),
        pages > 1 ? div('ts-pages', pageButton('previous', current - 1),
          h('span', { 'aria-live': 'polite' }, (current + 1) + ' / ' + pages), pageButton('next', current + 1)) : null);
    }

    function PriceInputs({ model, draft, setDraft }) {
      const enabled = hasPrice(draft, model);
      const rates = priceFor(draft, model);
      const update = newRates => {
        const prices = { ...draft.prices, [model]: newRates };
        if (!newRates) delete prices[model];
        setDraft({ ...draft, prices });
      };
      return div('ts-prices',
        div('ts-between', h('b', null, model === '*' ? t('defaultPrice') : model),
          model !== '*' ? button(enabled ? t('inherit') : t('override'), () => update(enabled ? null : { ...rates })) : null),
        enabled ? div('ts-inputs', ...priceKeys.map(k => h('label', { key: k }, t(k),
          h('input', { type: 'number', min: 0, step: 'any', required: true, value: rates[k],
            onChange: e => update({ ...rates, [k]: e.target.value === '' ? '' : Number(e.target.value) }) })))) : null);
    }

    function EnglishRates({ rates }) {
      const date = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      const prices = p => 'input ' + p.input + ' · cache read ' + (p.cacheHit ?? p.cacheRead) + ' · output ' + p.output;
      return div('ts-note', 'Rates per million tokens. Cache writes use the input rate. DeepSeek peak hours in this snapshot are weekdays 01:00–04:00 and 06:00–10:00 UTC, excluding listed holidays.',
        ...rates.map(rule => div('ts-source', h('b', null, rule.label + ' · ' + rule.currency),
          ...rule.periods.map(p => div('', p.from ? 'From ' + date(p.from) : '', p.to ? 'Before ' + date(p.to) : '',
            p.flat ? div('', prices(p.flat)) : div('', 'Peak · ' + prices(p.peak), div('', 'Off-peak · ' + prices(p.offPeak))))))));
    }

    function Sources({ pricing }) {
      const { fx, entries, notes } = pricing;
      return h('details', { className: 'ts-sources' },
        h('summary', null, t('priceSources') + ' · ' + pricing.fetchedAt),
        div('ts-note', fx.asOf + ' · USD/CAD ' + fx.usdCad + ' · CNY/CAD ' + fx.cnyCad + ' · ', h('a', { href: fx.url, target: '_blank', rel: 'noreferrer' }, fx.source)),
        lang() === 'en' && pricing.rates ? h(EnglishRates, { rates: pricing.rates }) : null,
        ...entries.map(e => div('ts-source',
          h('b', null, e.models),
          lang() === 'zh' ? div('ts-note', e.vendor + ' · ' + e.period + ' · ' + e.prices,
            e.peakRule && e.peakRule !== '—' ? div('', e.peakRule) : null) : null,
          e.url ? h('a', { href: e.url, target: '_blank', rel: 'noreferrer' }, lang() === 'zh' ? e.source : new URL(e.url).hostname)
            : span('ts-warn', t('notPriced')))),
        lang() === 'zh' ? notes.map((note, i) => h('p', { key: i }, note)) : div('ts-note', t('estimates'), ' ', t('unknownCosts')));
    }

    function Settings({ draft, setDraft, data, save }) {
      const [error, setError] = useState(null);
      const custom = !official(draft);
      const submit = e => {
        e.preventDefault();
        if (!valid(draft.budget) || (custom && (!draft.currency.trim()
          || Object.values(draft.prices).some(rates => priceKeys.some(k => !valid(rates[k])))))) {
          setError(t('invalidPrice'));
          return;
        }
        const next = { ...draft, currency: draft.currency.trim() || '$' };
        try { window.localStorage.setItem(LS_KEY, JSON.stringify(next)); }
        catch { setError(t('saveFail')); return; }
        save(next);
      };
      return h('form', { className: 'ts-card ts-settings', onSubmit: submit,
        onKeyDown: e => { if (e.key === 'Escape') setDraft(null); } },
      div('ts-between', heading(t('settings')), span('ts-note', t('preview'))),
      div('ts-toolbar', h(Choices, { label: t('priceMode'), value: draft.mode,
        options: [['official', t('officialPrices')], ['custom', t('customPrices')]],
        onChange: mode => setDraft({ ...draft, mode }) })),
      div('ts-controls', h('label', null, t('budget') + ' (' + currencyOf(draft) + ')',
        h('input', { type: 'number', min: 0, step: 'any', required: true, value: draft.budget,
          onChange: e => setDraft({ ...draft, budget: e.target.value === '' ? '' : Number(e.target.value) }) })),
      custom ? h('label', null, t('currency'), h('input', { type: 'text', maxLength: 12, required: true,
        value: draft.currency, onChange: e => setDraft({ ...draft, currency: e.target.value }) })) : null,
      span('ts-note', t('budgetHint'))),
      custom ? div('ts-custom', div('ts-note', t('per1m') + ' · ' + t('priceHint')),
        h(PriceInputs, { model: '*', draft, setDraft }),
        data.models.filter(m => m.model !== '*').map(m => h(PriceInputs, { key: m.model, model: m.model, draft, setDraft })))
        : h(Sources, { pricing: data.pricing }),
      error ? h('div', { role: 'alert', className: 'ts-error' }, error) : null,
      div('ts-row ts-actions', h('button', { type: 'submit', className: 'ts-primary' }, t('save')),
        button(t('close'), () => setDraft(null)), button(t('reset'), () => setDraft(DEFAULT_SETTINGS))));
    }

    const Usage = React.memo(function Usage({
      data, settings, compact, activeSession, sessionMode, onUnpin, onInspectLatest,
      flipped, onFlip, onFocusSession, flipTriggerRef,
    }) {
      const [modelFilter, setModelFilter] = useState('');
      const sessionsRef = useRef(null);
      const jumpModel = model => {
        setModelFilter(model);
        sessionsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      };
      return h(React.Fragment, null,
        h(Summary, { data, settings, activeSession, sessionMode, onUnpin, onInspectLatest, flipped, onFlip, flipTriggerRef }),
        div('ts-analysis',
          h(Trend, { data, settings, compact }),
          h(ModelList, { data, settings, onFilterModel: compact ? null : jumpModel })),
        compact
          ? h(TopSessions, { data, settings, activeSessionId: activeSession?.id ?? null, onFocusSession })
          : h(Sessions, {
            data, settings, activeSessionId: activeSession?.id ?? null, onFocusSession,
            modelFilter, onModelFilterChange: setModelFilter, sectionRef: sessionsRef,
          }));
    }, (before, after) => before.data.sessions === after.data.sessions && before.settings === after.settings
      && before.compact === after.compact && before.lang === after.lang
      && before.activeSession === after.activeSession && before.sessionMode === after.sessionMode
      && before.flipped === after.flipped);

    function Dashboard({ compact, sessionId: propSessionId }) {
      const root = useRef(null);
      const flipTriggerRef = useRef(null);
      const { data, error, settings, refreshMs } = useStats(root);
      const hostSessionId = useHostSessionId(propSessionId);
      const [pinnedId, setPinnedId] = useState(null);
      const [flippedForId, setFlippedForId] = useState(null);
      const [draft, setDraft] = useState(null);
      const [saved, setSaved] = useState(false);
      const [copied, setCopied] = useState(false);
      const editButton = useRef(null);
      const indexing = data?.indexing;
      const busy = indexing && !indexing.done && !indexing.error;

      // Resolve active session:
      // 1. User-pinned session (clicked Focus in list)
      // 2. Host-reported current session (sidebar.right.pane.tab / sessions.list mainView / dsh.sessions.current)
      // 3. Most recently active `live` session as graceful fallback
      const { activeSession, sessionMode } = useMemo(() => {
        const list = data?.sessions ?? [];
        if (!list.length) return { activeSession: null, sessionMode: null };
        if (pinnedId) {
          const hit = list.find(s => s.id === pinnedId);
          if (hit) return { activeSession: hit, sessionMode: 'pinned' };
        }
        if (hostSessionId) {
          const hit = list.find(s => s.id === hostSessionId);
          if (hit) return { activeSession: hit, sessionMode: 'host' };
        }
        let latestLive = null;
        for (const s of list) {
          if (s.live && (!latestLive || (s.updatedAt || 0) > (latestLive.updatedAt || 0))) latestLive = s;
        }
        if (latestLive) return { activeSession: latestLive, sessionMode: 'live' };
        return { activeSession: null, sessionMode: null };
      }, [data?.sessions, pinnedId, hostSessionId]);

      // Derived synchronously: switching to a different session immediately shows its front face.
      const activeId = activeSession?.id ?? null;
      const flipped = activeId !== null && flippedForId === activeId;
      useEffect(() => {
        if (flippedForId !== null && flippedForId !== activeId) setFlippedForId(null);
      }, [activeId, flippedForId]);
      const setFlipped = next => setFlippedForId(prev => {
        const current = activeId !== null && prev === activeId;
        const want = typeof next === 'function' ? next(current) : next;
        return want ? activeId : null;
      });

      // Clear stale pin when host switches to a new explicit session
      useEffect(() => {
        if (hostSessionId && pinnedId && hostSessionId !== pinnedId) setPinnedId(null);
      }, [hostSessionId]);

      // Lightweight keyboard shortcuts: F to flip hero card, R to refresh
      useEffect(() => {
        const onKey = e => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const tag = e.target?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
          if ((e.key === 'f' || e.key === 'F') && activeId) {
            e.preventDefault();
            if (flipTriggerRef.current) flipTriggerRef.current();
            else setFlippedForId(prev => (prev === activeId ? null : activeId));
          } else if (e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            load();
          }
        };
        const el = root.current;
        el?.addEventListener('keydown', onKey);
        return () => el?.removeEventListener('keydown', onKey);
      }, [activeId]);

      const focusSession = id => {
        setPinnedId(id);
        setFlipped(false);
        root.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
      };
      const inspectLatest = () => {
        const list = data?.sessions ?? [];
        if (!list.length) return;
        const latest = list.reduce((best, s) => ((s.updatedAt || 0) > (best.updatedAt || 0) ? s : best), list[0]);
        focusSession(latest.id);
      };
      const copySummary = async () => {
        if (!data) return;
        try {
          await navigator.clipboard.writeText(buildMarkdownSummary(data, draft ?? settings, activeSession));
          setCopied(true);
        } catch { /* clipboard unavailable */ }
      };

      const toggle = () => { setSaved(false); setDraft(draft ? null : settings); };
      const save = next => {
        publish({ settings: next });
        setDraft(null);
        setSaved(true);
        editButton.current?.focus();
      };
      useEffect(() => {
        if (!saved) return;
        const id = setTimeout(() => setSaved(false), 3000);
        return () => clearTimeout(id);
      }, [saved]);
      useEffect(() => {
        if (!copied) return;
        const id = setTimeout(() => setCopied(false), 2500);
        return () => clearTimeout(id);
      }, [copied]);
      return h('div', { ref: root, className: 'ts-root' + (compact ? ' ts-compact' : ''), lang: lang() },
        div('ts-content',
          div('ts-between ts-header',
            div('ts-row', h(compact ? 'h2' : 'h1', null, t('panel')),
              data ? span('ts-note', t('updatedAt') + ' ' + fmtDate(data.generatedAt, true)) : null,
              saved ? h('span', { className: 'ts-ok', role: 'status' }, t('saved')) : null,
              copied ? h('span', { className: 'ts-ok', role: 'status' }, t('copied')) : null),
            div('ts-row',
              compact ? null : h('label', { className: 'ts-auto' }, t('auto'),
                h(Select, { label: t('auto'), value: refreshMs,
                  options: [0, 3000, 5000, 15000, 30000].map(ms => [ms, ms ? ms / 1000 + t('seconds') : t('off')]),
                  onChange: value => { publish({ refreshMs: Number(value) }); schedule(); } })),
              !compact && data ? button(copied ? t('copied') : t('copySummary'), copySummary) : null,
              button(error ? t('retry') : t('refresh'), load),
              !compact && data ? button(t('settings'), toggle, { ref: editButton, 'aria-expanded': !!draft }) : null)),
          busy ? h('div', { role: 'status', className: 'ts-status' },
            t('indexing') + ' ' + indexing.scanned + ' / ' + indexing.total,
            h(Meter, { ratio: indexing.scanned / (indexing.total || 1) })) : null,
          error || indexing?.error ? h('div', { role: 'alert', className: 'ts-error ts-status' },
            error ? t('error') + ' · ' + error : t('listError'), data ? ' · ' + t('lastGood') : '') : null,
          indexing?.failed > 0 ? h('div', { role: 'status', className: 'ts-warn ts-status' },
            t('readError') + ' (' + indexing.failed + ')') : null,
          data ? h(React.Fragment, null,
            draft ? h(Settings, { data, draft, setDraft, save }) : null,
            compact ? button(t('openFull'), openPanel, { className: 'ts-wide' }) : null,
            h(Usage, {
              data, settings: draft ?? settings, compact, lang: lang(),
              activeSession, sessionMode,
              onUnpin: () => setPinnedId(null),
              onInspectLatest: inspectLatest,
              flipped, onFlip: setFlipped,
              onFocusSession: focusSession,
              flipTriggerRef,
            }),
            h(System, { cpu: data.cpu, gpu: data.gpu }),
            div('ts-note ts-footer', t('estimates'), official(draft ?? settings) ? ' · ' + t('priceDate') + ' ' + data.pricing.fetchedAt : ''))
            : error ? null : h('div', { role: 'status', className: 'ts-status' }, t('loading'))));
    }
    const StatsPage = props => h(Dashboard, { compact: false, sessionId: props?.sessionId });
    const SidebarStats = props => h(Dashboard, { compact: true, sessionId: props?.sessionId ?? props?.tab?.sessionId });


    // Scope all controls and layouts to this plugin, including its narrow
    // tab inside a wide Harness window. Native theme aliases take priority.
    const STYLES = `
.ts-root {
  --ts-bg: var(--dsw-alias-bg-base, #f6f8fa);
  --ts-surface: var(--dsw-alias-bg-layer-1, #fff);
  --ts-soft: var(--dsw-alias-bg-layer-2, #eff3f6);
  --ts-line: var(--dsw-alias-border-l1, #dce3e9);
  --ts-edge: var(--dsw-alias-border-l2, #c8d1d9);
  --ts-fg: var(--dsw-alias-label-primary, #172534);
  --ts-muted: var(--dsw-alias-label-secondary, #566779);
  --ts-brand: var(--dsw-alias-brand-primary, #2864cc);
  --ts-error: var(--dsw-alias-state-error-primary, #bb303b);
  --ts-warn: color-mix(in srgb, var(--ts-fg) 56%, #d88c17);
  --ts-pos: color-mix(in srgb, var(--ts-fg) 42%, #0e8a78);
  --ts-teal: #169c8a;
  --ts-gold: #dc9d35;
  --ts-purple: #9470d6;
  container: tokenstats / inline-size;
  background: var(--ts-bg); color: var(--ts-fg); font-size: 13px; line-height: 1.5;
  height: 100%; width: 100%; min-width: 0; overflow-y: auto; font-variant-numeric: tabular-nums;
}
.ts-root, .ts-root * { box-sizing: border-box }
.ts-root :is(h1,h2,p) { margin: 0; color: inherit; line-height: 1.4 }
.ts-root h1 { font-size: 21px; font-weight: 700; letter-spacing: -.025em }
.ts-root h2 { font-size: 15px; font-weight: 650 }
.ts-root :is(button,select,input) {
  font: inherit; color: var(--ts-fg); background: var(--ts-surface); border: 1px solid var(--ts-edge);
  border-radius: 7px; padding: 6px 10px; line-height: 18px; min-height: 32px; font-size: 12px;
  min-width: 0; max-width: 100%; margin: 0;
}
.ts-root :is(button,summary,select) { cursor: pointer }
.ts-root button:hover:not(:disabled), .ts-root select:hover { background: var(--ts-soft); border-color: var(--ts-brand) }
.ts-root button:disabled { cursor: default; opacity: .5 }
.ts-root :focus-visible { outline: 2px solid var(--ts-brand); outline-offset: 2px }
.ts-root a { color: var(--ts-brand); text-decoration: underline }
.ts-root label { font-size: 12px; color: var(--ts-muted); min-width: 0 }
.ts-root label input { display: block; margin-top: 4px; width: 100% }
.ts-root input::placeholder { color: var(--ts-muted); opacity: 1 }
.ts-root .ts-wide { width: 100% }
.ts-root .ts-primary, .ts-root .ts-primary:hover:not(:disabled) { background: #195baa; color: white; border-color: transparent }
.ts-root .ts-primary:hover:not(:disabled) { background: #104781 }
.ts-root .ts-auto { display: flex; gap: 6px; align-items: center }
.ts-root .ts-header { padding: 2px 0 6px }
.ts-content { margin: 0 auto; max-width: 1440px; padding: 24px; display: grid; gap: 16px; grid-template-columns: minmax(0,1fr) }
.ts-card { min-width: 0; background: var(--ts-surface); border: 1px solid var(--ts-line); padding: 20px; border-radius: 12px; overflow-wrap: anywhere }
.ts-row, .ts-between, .ts-nowrap, .ts-toolbar, .ts-controls, .ts-pages { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0 }
.ts-between, .ts-nowrap { justify-content: space-between }
.ts-nowrap { flex-wrap: nowrap }
.ts-muted, .ts-note, .ts-label { color: var(--ts-muted) }
.ts-note, .ts-label { font-size: 12px; font-weight: 400 }
.ts-note-sm { font-size: 12px; margin-top: 2px }
.ts-label { display: block }
.ts-error { color: var(--ts-error) }
.ts-warn { color: var(--ts-warn); font-size: 12px }
.ts-pos { color: var(--ts-pos); font-weight: 550 }
.ts-ok { color: var(--ts-fg); font-size: 12px }
.ts-truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.ts-footer { text-align: center; overflow-wrap: anywhere }
.ts-overview, .ts-analysis { display: grid; grid-template-columns: minmax(0, 1.82fr) minmax(310px, 1fr); gap: 16px }
.ts-large, .ts-large-back, .ts-spend strong { font-size: clamp(25px,3cqi,38px); font-weight: 680; letter-spacing: -.035em; line-height: 1.25 }
.ts-large, .ts-large-back, .ts-spend { margin: 8px 0 12px }
.ts-spend strong { font-size: clamp(23px,2.5cqi,32px) }
.ts-spend .ts-label { display: inline; font-size: 14px }
.ts-totals { display: flex; flex-direction: column }
.ts-flip-stage { perspective: 2200px; min-width: 0; display: grid }
.ts-flip-card { display: grid; min-width: 0; transform-style: preserve-3d; transition: transform .52s cubic-bezier(.22,1,.36,1) }
.ts-flip-card.ts-flipped { transform: rotateY(180deg) }
.ts-flip-face { grid-area: 1 / 1; backface-visibility: hidden; -webkit-backface-visibility: hidden; cursor: pointer; transition: border-color .2s ease, box-shadow .2s ease }
.ts-flip-face:hover { border-color: color-mix(in srgb, var(--ts-brand) 48%, var(--ts-line)); box-shadow: 0 4px 18px -6px color-mix(in srgb, var(--ts-brand) 16%, transparent) }
.ts-flip-back { transform: rotateY(180deg) }
.ts-session-hero { border-color: color-mix(in srgb, var(--ts-teal) 36%, var(--ts-line)) }
.ts-card-head { gap: 8px; margin-bottom: 2px }
.ts-head-right { gap: 6px; justify-content: flex-end }
.ts-session-heading { gap: 7px }
.ts-session-sub { gap: 8px; margin-top: 4px }
.ts-session-title { font-size: 13px; font-weight: 560; color: var(--ts-fg); flex: 1 1 140px }
.ts-session-empty { padding: 10px 0 14px }
.ts-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ts-teal); flex-shrink: 0; box-shadow: 0 0 0 3px color-mix(in srgb, var(--ts-teal) 24%, transparent); animation: ts-pulse 2.2s ease-in-out infinite }
@keyframes ts-pulse { 0%,100% { opacity: 1; transform: scale(1) } 50% { opacity: .6; transform: scale(.86) } }
.ts-root .ts-flip-btn { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; min-height: 26px; font-size: 11px; font-weight: 600; border-radius: 999px; background: var(--ts-soft); border: 1px solid var(--ts-line); color: var(--ts-fg) }
.ts-root .ts-flip-btn:hover:not(:disabled) { border-color: var(--ts-brand); color: var(--ts-brand) }
.ts-flip-ico { flex-shrink: 0; transition: transform .3s ease }
.ts-root .ts-flip-btn:hover .ts-flip-ico { transform: rotate(90deg) }
.ts-root .ts-ghost-btn { padding: 2px 8px; min-height: 24px; font-size: 11px; background: transparent; border: 1px solid var(--ts-line); color: var(--ts-muted); border-radius: 6px }
.ts-root .ts-ghost-btn:hover:not(:disabled) { color: var(--ts-fg); border-color: var(--ts-brand) }
.ts-pill { display: inline-flex; align-items: center; font-size: 11px; font-weight: 600; line-height: 1.4; padding: 1px 7px; border-radius: 999px; background: var(--ts-soft); border: 1px solid var(--ts-line); color: var(--ts-fg); white-space: nowrap }
.ts-pill-pos, .ts-pill-live { color: var(--ts-pos); border-color: color-mix(in srgb, var(--ts-teal) 35%, var(--ts-line)); background: color-mix(in srgb, var(--ts-teal) 10%, var(--ts-surface)) }
.ts-pill-warn { color: var(--ts-warn); border-color: color-mix(in srgb, var(--ts-gold) 45%, var(--ts-line)) }
.ts-pill-err { color: var(--ts-error); border-color: color-mix(in srgb, var(--ts-error) 45%, var(--ts-line)) }
.ts-pill-inline { margin-left: 5px; padding: 0 5px; font-size: 10px }
.ts-card-foot { margin-top: 8px; align-items: flex-start }
.ts-flip-hint { font-size: 11px; color: var(--ts-muted); margin-left: auto; padding-top: 2px }
.ts-session-breakdown { display: grid; gap: 5px; margin-top: 6px }
.ts-session-model-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 3px 0; border-top: 1px solid var(--ts-line); font-size: 12px }
.ts-metric-val { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap }
.ts-delta { font-size: 11px; font-weight: 600; padding: 0 5px; border-radius: 4px; background: var(--ts-soft); color: var(--ts-muted) }
.ts-delta-up { color: var(--ts-warn) }
.ts-delta-down { color: var(--ts-pos) }
.ts-stack, .ts-meter { height: 6px; border-radius: 4px; overflow: hidden; background: var(--ts-soft); display: flex }
.ts-stack { height: 9px; margin-bottom: 12px; flex-shrink: 0 }
.ts-stack i + i { box-shadow: inset 1px 0 var(--ts-surface) }
.ts-meter i { display: block; background: var(--ts-brand); border-radius: inherit }
.ts-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-bottom: 16px; align-items: baseline; font-size: 12px; color: var(--ts-muted) }
.ts-legend b { font-weight: 600; color: var(--ts-fg) }
.ts-legend i, .ts-label i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; margin-right: 5px }
.ts-metrics, .ts-system-stats { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 12px }
.ts-metrics { border-top: 1px solid var(--ts-line); padding-top: 16px; margin-top: auto }
.ts-metric strong, .ts-system-stat strong { display: block; font-size: 20px; font-weight: 650; letter-spacing: -.02em; line-height: 1.6 }
.ts-budget .ts-meter { margin-bottom: 12px; height: 9px }
.ts-budget > .ts-between { margin-bottom: 4px }
.ts-more { margin-top: 0 }
.ts-more .ts-row { margin-top: 4px }
.ts-divider { border-top: 1px solid var(--ts-line); margin: 12px 0 }
.ts-toolbar, .ts-controls { margin: 16px 0 }
.ts-root .ts-choices { display: inline-flex; gap: 2px; padding: 3px; border-radius: 8px; background: var(--ts-soft); flex-wrap: wrap }
.ts-root .ts-choices button { background: none; border: 1px solid transparent; font-weight: 500; padding: 3px 9px; min-height: 26px; color: var(--ts-muted); border-radius: 6px }
.ts-root .ts-choices button[aria-pressed=true] { background: var(--ts-surface); color: var(--ts-fg); border-color: var(--ts-line); font-weight: 650; box-shadow: 0 1px 2px #0000000d }
.ts-range-summary { margin-bottom: 16px; gap: 12px; align-items: baseline }
.ts-range-summary strong { font-size: 21px; letter-spacing: -.02em }
.ts-trend { display: flex; flex-direction: column }
.ts-chart { display: grid; grid-template-columns: auto minmax(0,1fr); grid-template-rows: 1fr auto; gap: 10px; font-size: 11px;
  color: var(--ts-muted); min-height: 176px; flex: 1; padding-top: 6px }
.ts-axis, .ts-ticks { display: flex; justify-content: space-between; line-height: 1 }
.ts-axis { flex-direction: column; align-items: flex-end; margin: -5px 0; max-width: 88px }
.ts-ticks { grid-column: 2 }
.ts-bars { position: relative; display: flex; cursor: crosshair; border-block: 1px solid var(--ts-line);
  background: linear-gradient(transparent calc(50% - .5px),var(--ts-line) calc(50% - .5px),var(--ts-line) calc(50% + .5px),transparent calc(50% + .5px)) }
.ts-avg-line { position: absolute; left: 0; right: 0; border-top: 1.5px dashed color-mix(in srgb, var(--ts-fg) 38%, transparent); pointer-events: none; z-index: 1 }
.ts-bars i { flex: 1; display: flex; align-items: flex-end; justify-content: center; position: relative; z-index: 1 }
.ts-bars i b { width: 69%; max-width: 44px; border-radius: 3px 3px 0 0; opacity: .84 }
.ts-bars .ts-selected { background: var(--ts-soft) }
.ts-bars .ts-selected b { opacity: 1 }
.ts-tip { position: absolute; top: -12px; max-width: min(100%,380px); pointer-events: none; padding: 6px 10px; border-radius: 6px; color: var(--ts-surface); background: var(--ts-fg); font-size: 12px; z-index: 3 }
.ts-list { max-height: 300px; overflow-y: auto; margin: 12px -4px -4px; padding: 0 4px 4px }
.ts-models summary { display: block; list-style: none; padding: 7px 0; font-size: 12px }
.ts-models summary:hover b { text-decoration: underline }
.ts-models summary b { font-size: 13px; font-weight: 600 }
.ts-models summary b::before { content: '›'; display: inline-block; margin-right: 6px; color: var(--ts-muted) }
.ts-models details[open] summary b::before { transform: rotate(90deg) }
.ts-models .ts-meter { margin-block: 6px }
.ts-models .ts-nowrap span { white-space: nowrap }
.ts-models details[open] { padding-bottom: 8px }
.ts-model-act { margin-top: 6px }
.ts-top { display: grid; grid-template-columns: 20px 1fr auto; gap: 6px; padding: 8px 6px; border-bottom: 1px solid var(--ts-line); align-items: center }
.ts-root .ts-top-btn { width: 100%; border: none; border-bottom: 1px solid var(--ts-line); border-radius: 6px; background: transparent; text-align: left; font-size: 12px }
.ts-root .ts-top-btn:hover:not(:disabled) { background: var(--ts-soft); border-color: var(--ts-line) }
.ts-root .ts-top-active { background: color-mix(in srgb, var(--ts-teal) 10%, var(--ts-surface)) }
.ts-top-title { gap: 5px; flex-wrap: nowrap }
.ts-right { text-align: right }
.ts-controls input[type=search] { flex: 1 1 190px; max-width: 420px }
.ts-controls select { text-overflow: ellipsis; max-width: min(100%, 220px) }
.ts-table-wrap { overflow-x: auto; margin-inline: -4px; padding: 0 4px }
.ts-root table { border-collapse: collapse; width: 100%; font-size: 12px; text-align: right; white-space: nowrap }
.ts-root :is(td,th) { padding: 10px 8px; border-bottom: 1px solid var(--ts-line); font-weight: 400 }
.ts-root th { color: var(--ts-muted); background: var(--ts-soft) }
.ts-root :is(td,th):nth-child(-n+3) { text-align: left }
.ts-root td:nth-child(2) .ts-truncate { max-width: min(24cqi,250px) }
.ts-title-cell { display: flex; align-items: center; gap: 6px; min-width: 0 }
.ts-root .ts-link { padding: 0; background: none; border: none; flex: 1 1 auto; max-width: min(26cqi,340px); font-size: 13px; text-align: left }
.ts-root .ts-link:hover:not(:disabled) { background: none; text-decoration: underline }
.ts-root .ts-link .ts-note { font-size: 11px }
.ts-root .ts-focus-btn { padding: 2px 7px; min-height: 24px; font-size: 11px; border-radius: 5px; color: var(--ts-muted); background: transparent; border: 1px solid var(--ts-line); flex-shrink: 0 }
.ts-root .ts-focus-btn:hover:not(:disabled) { color: var(--ts-brand); border-color: var(--ts-brand); background: var(--ts-soft) }
.ts-root tbody tr:hover { background: color-mix(in srgb, var(--ts-soft) 65%, transparent) }
.ts-root tbody tr.ts-row-active { background: color-mix(in srgb, var(--ts-teal) 9%, var(--ts-surface)) }
.ts-share { display: flex; gap: 8px; align-items: center; justify-content: flex-end; color: var(--ts-muted) }
.ts-share .ts-meter { width: 56px }
.ts-detail { white-space: normal; display: grid; gap: 6px; max-width: 85cqi }
.ts-pages { justify-content: flex-end; color: var(--ts-muted); margin-top: 12px; font-size: 12px; gap: 14px }
.ts-empty { min-height: 144px; display: flex; align-items: center; justify-content: center; gap: 12px; color: var(--ts-muted) }
.ts-settings .ts-controls { align-items: flex-end; gap: 12px }
.ts-actions { margin-top: 16px }
.ts-prices, .ts-source { padding: 10px 0; border-bottom: 1px solid var(--ts-line) }
.ts-inputs { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 12px; margin-top: 8px }
.ts-custom, .ts-sources { max-height: 40vh; overflow: auto; padding: 4px; margin: 0 -4px }
.ts-sources { font-size: 12px }
.ts-sources summary { font-size: 13px; color: var(--ts-fg); margin-bottom: 8px }
.ts-system-body { display: grid; grid-template-columns: 2fr 1fr; align-items: center; gap: 16px; margin-block: 12px }
.ts-system svg { width: 100%; height: 84px }
.ts-gpu svg { height: 40px }
.ts-gpu { display: grid; gap: 8px; margin: 0 0 12px }
.ts-status { padding: 12px; border-radius: 8px; background: var(--ts-surface); overflow-wrap: anywhere }
.ts-status .ts-meter { margin-top: 8px }
@media (prefers-reduced-motion: reduce) {
  .ts-flip-card, .ts-flip-face, .ts-flip-ico { transition: none }
  .ts-live-dot { animation: none }
}
@container tokenstats (max-width: 990px) {
  .ts-content { padding: 16px; gap: 12px }
  .ts-overview, .ts-analysis { grid-template-columns: minmax(0,1.6fr) minmax(260px,1fr); gap: 12px }
  .ts-card { padding: 16px }
  .ts-metrics { grid-template-columns: 1fr 1fr }
  .ts-system-body { grid-template-columns: minmax(0,1fr) }
  .ts-root td:nth-child(2) .ts-truncate { max-width: 145px }
  .ts-share .ts-meter { display: none }
  .ts-root .ts-choices button { padding-inline: 6px }
}
@container tokenstats (max-width: 760px) {
  .ts-overview, .ts-analysis { grid-template-columns: minmax(0,1fr) }
  .ts-root .ts-link { max-width: 180px }
  .ts-controls select { flex: 1 1 120px; max-width: 100% }
  .ts-system-stats, .ts-inputs { grid-template-columns: repeat(2,minmax(0,1fr)) }
}
@container tokenstats (max-width: 520px) {
  .ts-content { padding: 12px; gap: 10px }
  .ts-card { padding: 12px; border-radius: 10px }
  .ts-root h1 { font-size: 18px }
  .ts-root h2 { font-size: 14px }
  .ts-root .ts-header { gap: 10px }
  .ts-root .ts-choices button { padding-inline: 5px }
  .ts-chart { min-height: 138px }
  .ts-ticks span:nth-child(2), .ts-ticks span:nth-child(4) { display: none }
  .ts-note, .ts-label, .ts-warn { font-size: 11px }
  .ts-metric strong, .ts-system-stat strong { font-size: 17px }
  .ts-legend { gap: 4px 10px }
  .ts-controls input[type=search] { flex-basis: 100%; max-width: 100% }
  .ts-controls select { flex: 1 1 86px }
  .ts-top { font-size: 12px }
  .ts-range-summary { margin-bottom: 10px }
  .ts-root .ts-auto { gap: 4px }
  .ts-root :is(button,select) { padding-inline: 7px }
  .ts-root :is(th,td):is(:nth-child(2),:nth-child(3),:nth-child(4),:nth-child(6)) { display: none }
  .ts-root .ts-link { max-width: 34cqi; font-size: 12px }
  .ts-root .ts-focus-btn { display: none }
  .ts-flip-hint { display: none }
  .ts-head-right { justify-content: flex-start }
  .ts-root :is(th,td) { padding-inline: 4px }
  .ts-root table { font-size: 11px }
}
`;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        CTX = ctx;
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: () => t('panel'),
        }, StatsIcon));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID,
        }, StatsPage));

        ctx.effect(() => {
          const el = document.createElement('style');
          el.dataset.plugin = 'token-stats';
          el.textContent = STYLES;
          document.head.appendChild(el);
          return () => el.remove();
        }, 'token-stats styles');

        // Right sidebar tab: prefer the betterSidebar service (this
        // profile's right column), fall back to the native right sidebar
        // when it never appears. Same registration pattern paper-reader
        // ships and verifies in this profile.
        let disposeBetter = null;
        let disposeNative = null;
        let nativeTimer = null;
        const mountBetter = () => {
          const svc = safeGet('betterSidebar');
          if (!svc || disposeBetter) return;
          if (disposeNative) { try { disposeNative(); } catch { /* ignore */ } disposeNative = null; }
          if (nativeTimer) { clearTimeout(nativeTimer); nativeTimer = null; }
          disposeBetter = svc.registerTab({
            id: 'token-stats:main',
            title: () => t('panel'),
            description: () => t('tabDesc'),
            icon: StatsIcon,
            order: 66,
            single: true,
            component: SidebarStats,
          });
        };
        const mountNative = () => {
          if (disposeBetter || disposeNative) return;
          const sidebar = safeGet('sidebarRight');
          const tabs = safeGet('sidebarRightTabs');
          if (!sidebar || !tabs) return;
          try {
            const disposeType = tabs.register({
              id: 'token-stats:main',
              kind: 'token-stats:main',
              keepMounted: true,
              priority: 'extension',
              title: () => t('panel'),
              guide: [{ id: 'token-stats', order: 66, title: () => t('panel'), icon: StatsIcon }],
            });
            const disposeBody = ctx.slots.register({
              name: 'sidebar.right.pane.tab',
              key: 'token-stats:main',
              inject: (sessionId) => ({ ctx, sessionId: typeof sessionId === 'string' ? sessionId : sessionId?.sessionId }),
            }, SidebarStats);
            disposeNative = () => {
              try { disposeBody(); } catch { /* ignore */ }
              try { disposeType(); } catch { /* ignore */ }
            };
          } catch { /* native registration unavailable */ }
        };
        ctx.effect(() => {
          mountBetter();
          let off = null;
          try {
            off = ctx.on('internal/service', (name) => {
              if (name === 'betterSidebar') mountBetter();
            });
          } catch { off = null; }
          nativeTimer = setTimeout(mountNative, 2500);
          return () => {
            if (off) off();
            if (nativeTimer) clearTimeout(nativeTimer);
            if (disposeBetter) { try { disposeBetter(); } catch { /* ignore */ } disposeBetter = null; }
            if (disposeNative) { try { disposeNative(); } catch { /* ignore */ } disposeNative = null; }
          };
        }, 'token-stats right sidebar registration');
      },
    };
  },
});
