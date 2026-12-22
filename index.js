/**
 * Host half of @jiashengfu/token-stats.
 *
 * Aggregates token usage from sessionQuery snapshots and live readEvents
 * ranges (the same logs the host tokenUsage projection folds), samples
 * host-process and system CPU, and serves one
 * JSON document at `GET /token-stats/v1/stats` for the client half.
 *
 * No mock data: every number is folded from `assistant/message` /
 * `assistant/attempt` usage samples in the user's own session logs.
 * Cost IS computed here, per usage sample, with the official vendor
 * price that was in effect at that sample's own timestamp (see
 * stats-pricing.js for the sourced price tables, incl. DeepSeek
 * peak/off-peak). Models without a public official price are reported
 * as unpriced tokens, never silently estimated. The client may still
 * offer a custom-price recalculation for comparison.
 */
import * as os from 'node:os';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { execFile } from 'node:child_process';
import {
  buildAggregate,
  dayKey,
  createSessionState,
  foldEvent,
} from './stats-core.js';
import { priceSample, basisFor, currencyFor, PRICING_INFO, FX } from './stats-pricing.js';

export const inject = ['sessionQuery', 'sessions', 'webServer'];

const ROUTE = '/token-stats/v1/stats';
const CPU_SAMPLE_MS = 2000;
const CPU_HISTORY = 180; // 6 minutes at 2s

function osCpuTimes() {
  let idle = 0;
  let total = 0;
  const cpus = os.cpus();
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total, cores: Math.max(1, cpus.length) };
}

class CpuSampler {
  constructor() {
    this.prevOs = osCpuTimes();
    this.prevProc = process.cpuUsage();
    this.prevAt = Date.now();
    this.samples = [];
    this.now = null;
    this.sample();
  }

  sample() {
    const at = Date.now();
    const elapsed = Math.max(1, at - this.prevAt);
    const osNow = osCpuTimes();
    const osTotalDelta = osNow.total - this.prevOs.total;
    const osIdleDelta = osNow.idle - this.prevOs.idle;
    const sysPct = osTotalDelta > 0 ? 100 * (1 - osIdleDelta / osTotalDelta) : 0;

    const proc = process.cpuUsage(this.prevProc);
    const procMs = (proc.user + proc.system) / 1000;
    const { cores } = osNow;
    // Percent of total machine capacity (100% = every core busy).
    const procPct = (procMs / elapsed) * 100 / cores;

    const mem = process.memoryUsage();
    const total = os.totalmem();
    const free = os.freemem();
    this.now = {
      at,
      sysPct: round2(sysPct),
      procPct: round2(procPct),
      procPctOfCore: round2((procMs / elapsed) * 100),
      cores,
      loadavg: os.loadavg().map(round2),
      memSys: { total, free, used: total - free },
      memProc: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
      procUptimeSec: Math.floor(process.uptime()),
      sysUptimeSec: Math.floor(os.uptime()),
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      node: process.version,
      pid: process.pid,
    };
    this.samples.push({ at, sysPct: this.now.sysPct, procPct: this.now.procPct, rss: mem.rss });
    if (this.samples.length > CPU_HISTORY) this.samples.splice(0, this.samples.length - CPU_HISTORY);
    this.prevOs = osNow;
    this.prevProc = process.cpuUsage();
    this.prevAt = at;
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * GPU sampler (macOS, no privileges needed): reads IOAccelerator
 * PerformanceStatistics via ioreg — Device Utilization %, renderer /
 * tiler utilization, in-use (unified) memory. Chip name/core count come
 * from system_profiler once. On any failure the sampler stays silent
 * (gpu: null) and the client hides the GPU strip.
 */
class GpuSampler {
  constructor() {
    this.now = null;
    this.samples = [];
    this.busy = false;
    this.info = null; // { name, cores }
    this.sample();
  }

  sample() {
    // ioreg/system_profiler are macOS-only; elsewhere the GPU strip
    // simply stays hidden (now === null), everything else is portable.
    if (process.platform !== 'darwin' || this.busy) return;
    this.busy = true;
    execFile('ioreg', ['-r', '-c', 'IOAccelerator', '-l', '-w0'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      this.busy = false;
      if (err || typeof stdout !== 'string') return;
      try {
        const stats = [...stdout.matchAll(/"PerformanceStatistics"\s*=\s*\{([^}]*)\}/g)]
          .map((m) => {
            const get = (key) => {
              const hit = new RegExp(`"${key}"\\s*=\\s*([0-9]+)`).exec(m[1]);
              return hit ? Number(hit[1]) : 0;
            };
            return {
              util: get('Device Utilization %'),
              renderer: get('Renderer Utilization %'),
              tiler: get('Tiler Utilization %'),
              memInUse: get('In use system memory'),
              memAlloc: get('Alloc system memory'),
            };
          })
          .filter((s) => s.memAlloc > 0 || s.util > 0);
        if (stats.length === 0) return;
        const best = stats.reduce((a, b) => (b.util > a.util || (b.util === a.util && b.memAlloc > a.memAlloc) ? b : a));
        const at = Date.now();
        this.now = { at, ...best, name: this.info?.name ?? null, cores: this.info?.cores ?? null };
        this.samples.push({ at, util: best.util });
        if (this.samples.length > CPU_HISTORY) this.samples.splice(0, this.samples.length - CPU_HISTORY);
      } catch { /* keep last good sample */ }
    });
    if (this.info === null) {
      this.info = {}; // mark requested; filled asynchronously below
      execFile('system_profiler', ['SPDisplaysDataType'], { timeout: 5000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err || typeof stdout !== 'string') return;
        const name = /Chipset Model:\s*(.+)/.exec(stdout)?.[1]?.trim() ?? null;
        const coresRaw = /Total Number of Cores:\s*([0-9]+)/.exec(stdout)?.[1];
        this.info = { name, cores: coresRaw ? Number(coresRaw) : null };
        if (this.now !== null) { this.now.name = name; this.now.cores = this.info.cores; }
      });
    }
  }
}

// Opt-in dashboard representation. A single model has exactly the
// session's buckets, so no second copy or local working path is needed.
function dashboardRow(s) {
  return {
    id: s.id, title: s.title, mainModel: s.mainModel, seeded: s.seeded, live: s.live,
    createdAt: s.createdAt, updatedAt: s.updatedAt, error: s.error,
    turns: s.turns, userMessages: s.userMessages, requests: s.requests,
    lastInput: s.lastInput, peakInput: s.peakInput,
    buckets: s.buckets, total: s.total, unpriced: s.unpriced,
    cny: s.cny, usd: s.usd, cnyProxy: s.cnyProxy, usdProxy: s.usdProxy,
    cnySaved: s.cnySaved, usdSaved: s.usdSaved,
    models: s.models.length === 1 ? undefined : s.models,
  };
}

// A session is append-only for the lifetime of the live object. Do not
// retain the Session itself: it also owns the user's full conversation log.
class SessionAggregator {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
    this.dirty = new Set();
    this.snapshot = null;
    this.totalListed = 0;
    this.indexingDone = false;
    this.indexingStartedAt = Date.now();
    this.lastRefreshAt = 0;
    this.lastError = null;
    this.refreshing = null;
    this.abort = new AbortController();
  }

  refresh() {
    if (!this.refreshing) {
      this.refreshing = this.runRefresh()
        .then(() => { this.lastError = null; })
        .catch(() => { this.lastError = 'Session listing failed'; })
        .finally(() => {
          this.refreshing = null;
          this.lastRefreshAt = Date.now();
        });
    }
    return this.refreshing;
  }

  async runRefresh() {
    const { signal } = this.abort;
    const records = await this.ctx.sessionQuery.listSessions(signal);
    const seen = new Set();
    this.totalListed = records.length;
    for (const record of records) {
      if (signal.aborted) return;
      const id = record?.header?.id;
      if (typeof id !== 'string' || !id || seen.has(id)) continue;
      seen.add(id);
      const prev = this.cache.get(id);
      let session;
      try { session = this.ctx.sessions.get(id); } catch { /* fall back to query */ }
      const live = !!session || record.live === true;
      const seq = Number.isSafeInteger(session?.seq) ? session.seq : -1;
      const canReadRange = seq >= 0 && typeof session.readEvents === 'function'
        && Number.isSafeInteger(session.inheritedEventCount);
      const sameSource = prev?.complete && prev.live === live
        && prev.createdAt === (record.header.createdAt ?? 0)
        && prev.persisted === (record.persisted !== false)
        && prev.formatStatus === record.formatStatus
        && (canReadRange
          ? prev.source?.deref() === session && prev.inherited === session.inheritedEventCount
          : !prev.source);
      if (sameSource && (!live || (seq >= 0 && seq === prev.liveSeq))) continue;

      const alreadyFailed = prev?.error && prev.live === live;
      const state = await this.scan(record.header, canReadRange ? session : null, seq, sameSource ? prev : null)
        .catch(() => {
          // Preserve the last good counters on transient failures. An
          // incomplete entry always replays from scratch on the next pass.
          const failed = prev ?? createSessionState(record.header, priceSample);
          failed.error = 'Session read failed';
          failed.complete = false;
          return failed;
        });
      state.live = live;
      state.liveSeq = seq;
      state.persisted = record.persisted !== false;
      state.formatStatus = record.formatStatus;
      this.cache.set(id, state);
      if (!alreadyFailed || !state.error) this.dirty.add(id);
      await new Promise(resolve => setImmediate(resolve));
    }
    this.totalListed = seen.size;
    for (const id of this.cache.keys()) {
      if (!seen.has(id)) {
        this.cache.delete(id);
        this.dirty.add(id);
      }
    }
    this.indexingDone = true;
  }

  async scan(header, session, seq, prev) {
    if (session) {
      const inherited = session.inheritedEventCount;
      // Capture the upper bound before awaiting. Events appended during the
      // read belong to the next pass. Restores and shorter logs start fresh.
      const append = prev && seq >= prev.foldedCount;
      const from = append ? prev.foldedCount : inherited;
      const events = await session.readEvents(from, seq);
      if (!Array.isArray(events) || from < 0 || events.length !== seq - from) {
        throw new Error('Incomplete session range');
      }
      const state = append ? prev : createSessionState(header, priceSample);
      for (const event of events) foldEvent(state, event);
      state.source = new WeakRef(session);
      state.inherited = inherited;
      state.foldedCount = seq;
      state.complete = true;
      return state;
    }

    // Older hosts only expose full snapshots. Rebuilding here also handles
    // a live-to-persisted handoff including its last, previously unseen tail.
    const { events, inheritedEventCount = 0 } = await this.ctx.sessionQuery.readSession(header.id);
    if (!Array.isArray(events) || !Number.isSafeInteger(inheritedEventCount)
        || inheritedEventCount < 0 || inheritedEventCount > events.length) throw new Error('Invalid snapshot');
    const state = createSessionState(header, priceSample);
    for (let i = inheritedEventCount; i < events.length; i++) foldEvent(state, events[i]);
    state.foldedCount = events.length;
    state.complete = true;
    return state;
  }

  build(now) {
    const aggregate = buildAggregate(this.cache.values(), now);
    for (const row of aggregate.models) {
      row.basis = basisFor(row.model);
      row.currency = currencyFor(row.model);
    }
    const totalTokens = aggregate.totals.total;
    const unpricedTokens = aggregate.totals.unpriced;
    const cnyTotal = aggregate.totals.cny + aggregate.totals.cnyProxy;
    const usdTotal = aggregate.totals.usd + aggregate.totals.usdProxy;
    const { sessions, generatedAt, ...summary } = aggregate;
    const previous = this.snapshot?.revision;
    const changed = previous && this.dirty.size < Math.max(1, sessions.length / 2)
      ? {
          base: previous,
          upsert: sessions.filter(s => this.dirty.has(s.id)),
          remove: [...this.dirty].filter(id => !this.cache.has(id)),
        }
      : null;
    this.snapshot = {
      day: dayKey(generatedAt),
      revision: randomUUID(),
      sessions,
      changed,
      failed: sessions.filter(s => s.error).length,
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
    this.dirty.clear();
  }

  // The old v1 response is still the default. An opt-in client may reuse
  // one exact revision or patch its sessions from the previous one. A
  // restart, missed revision, or large edit falls back to a full snapshot.
  response(headers, cpu, gpu) {
    const revision = headers?.['x-token-stats-revision'];
    const dashboard = headers?.['x-token-stats-view'] === 'dashboard';
    const now = Date.now();
    if (!this.snapshot || this.dirty.size || this.snapshot.day !== dayKey(now)) this.build(now);
    const snap = this.snapshot;
    const meta = {
      generatedAt: now,
      revision: snap.revision,
      cpu: { now: cpu.now, series: cpu.samples },
      gpu: { now: gpu.now, series: gpu.samples },
      indexing: {
        done: this.indexingDone,
        refreshing: !!this.refreshing,
        failed: snap.failed,
        scanned: this.cache.size,
        total: this.totalListed,
        startedAt: this.indexingStartedAt,
        lastRefreshAt: this.lastRefreshAt,
        error: this.lastError,
      },
    };
    if (revision === snap.revision) return JSON.stringify({ ...meta, unchanged: true });
    if (snap.changed && revision === snap.changed.base) {
      const changes = dashboard
        ? { ...snap.changed, upsert: snap.changed.upsert.map(dashboardRow) } : snap.changed;
      return JSON.stringify({ ...meta, ...snap.summary, pricing: snap.pricing, changes });
    }
    // Serialize large, unchanged lists only once. Both fragments are JSON
    // objects produced by JSON.stringify, with disjoint top-level keys.
    const key = dashboard ? 'dashboardPrefix' : 'prefix';
    snap[key] ??= JSON.stringify({
      ...snap.summary,
      pricing: snap.pricing,
      sessions: dashboard ? snap.sessions.map(dashboardRow) : snap.sessions,
    }).slice(0, -1);
    return snap[key] + ',' + JSON.stringify(meta).slice(1);
  }
}

export function apply(ctx) {
  const aggregator = new SessionAggregator(ctx);
  const cpu = new CpuSampler();
  const gpu = new GpuSampler();

  // Start indexing immediately so the first panel open is warm.
  aggregator.refresh();

  ctx.effect(() => {
    const timer = setInterval(() => { cpu.sample(); gpu.sample(); }, CPU_SAMPLE_MS);
    return () => { clearInterval(timer); aggregator.abort.abort(); };
  });

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE,
    handler: async (req, res) => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ error: 'method not allowed' }));
          return;
        }
        const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
        if (req.method === 'HEAD') {
          res.writeHead(200, headers);
          res.end();
          return;
        }
        // Never block panel open on a cold index. On a warm refresh, give a
        // short append time to settle so a manual refresh sees it immediately.
        const pass = aggregator.refresh();
        if (aggregator.indexingDone) {
          let timer;
          await Promise.race([pass, new Promise(resolve => { timer = setTimeout(resolve, 150); })]);
          clearTimeout(timer);
        }
        const body = aggregator.response(req.headers, cpu, gpu);
        res.writeHead(200, headers);
        res.end(body);
      } catch (error) {
        try {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ error: 'Statistics unavailable' }));
        } catch { /* socket already gone */ }
      }
    },
  }));

  ctx.logger?.info?.(`token-stats: serving real session statistics at ${ROUTE}`);
}
