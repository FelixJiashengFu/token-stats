/**
 * Pure fold/aggregate core for @jiashengfu/token-stats.
 *
 * Folds durable session-log events (the same `{ seq, time, type, data }`
 * envelopes the harness TokenMeter projection consumes) into per-session
 * token buckets, per-day / per-hour buckets and per-model buckets.
 *
 * Token accounting mirrors the official `tokenUsage` projection:
 * - a usage sample comes from `assistant/message` (`data.usage`) or from the
 *   last usage chunk embedded in an `assistant/attempt` stream;
 * - consecutive samples for the same turn/step REPLACE the previous sample
 *   unless llm/retry-started closed that attempt;
 * - a session's total is input + cacheRead + cacheWrite + output; reasoning
 *   tokens are a subset of output and are reported separately, never added.
 */

export function zeroBuckets() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
}

export function bucketsOfUsage(usage) {
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return {
    input: n(usage?.inputTokens),
    output: n(usage?.outputTokens),
    cacheRead: n(usage?.cacheReadTokens),
    cacheWrite: n(usage?.cacheWriteTokens),
    reasoning: n(usage?.reasoningTokens),
  };
}

export function totalOf(b) {
  return b.input + b.output + b.cacheRead + b.cacheWrite;
}

function addInto(target, buckets, sign) {
  target.input += sign * buckets.input;
  target.output += sign * buckets.output;
  target.cacheRead += sign * buckets.cacheRead;
  target.cacheWrite += sign * buckets.cacheWrite;
  target.reasoning += sign * buckets.reasoning;
}

function bucketCell(map, key) {
  let cell = map.get(key);
  if (cell === undefined) {
    cell = emptyCell();
    map.set(key, cell);
  }
  return cell;
}

/** Accumulate a priced sample ({cny, usd, cnyProxy, usdProxy, cnySaved, usdSaved, unpriced}). */
function addPriced(target, priced, sign) {
  target.cny += sign * priced.cny;
  target.usd += sign * priced.usd;
  target.cnyProxy += sign * priced.cnyProxy;
  target.usdProxy += sign * priced.usdProxy;
  target.cnySaved += sign * (priced.cnySaved ?? 0);
  target.usdSaved += sign * (priced.usdSaved ?? 0);
  target.unpriced += sign * priced.unpriced;
}

/** Last usage sample embedded in an assistant stream, mirroring TokenMeter. */
export function streamUsage(stream) {
  if (!Array.isArray(stream)) return undefined;
  for (let i = stream.length - 1; i >= 0; i--) {
    const record = stream[i];
    // Current Harness packs raw chunks. Older logs used flat envelopes.
    const usage = record?.chunk?.usage ?? record?.usage ?? record?.data?.usage;
    if (Number.isFinite(usage?.inputTokens)) return usage;
  }
}

export function usageOfEvent(event) {
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined;
  const usage = event.data?.usage;
  if (event.type === 'assistant/message' && Number.isFinite(usage?.inputTokens)) return usage;
  return streamUsage(event.data?.stream);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Local-time day key `YYYY-MM-DD` for an epoch-ms timestamp. */
export function dayKey(time) {
  const d = time instanceof Date ? time : new Date(time);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local-time hour key `YYYY-MM-DDTHH` for an epoch-ms timestamp. */
export function hourKey(time) {
  const d = new Date(time);
  return `${dayKey(d)}T${pad2(d.getHours())}`;
}

export function createSessionState(header, pricer) {
  return {
    pricer: typeof pricer === 'function' ? pricer : null,
    cny: 0,
    usd: 0,
    cnyProxy: 0,
    usdProxy: 0,
    cnySaved: 0,
    usdSaved: 0,
    unpriced: 0,
    id: header.id,
    title: null,
    createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
    cwd: typeof header.cwd === 'string' ? header.cwd : '',
    parent: typeof header.parentSession === 'string' && header.parentSession !== '',
    seeded: header.isSeeded === true,
    live: false,
    persisted: true,
    lastActivityAt: 0,
    events: 0,
    turns: 0,
    userMessages: 0,
    requests: 0,
    lastInput: 0,
    peakInput: 0,
    buckets: zeroBuckets(),
    byHour: new Map(), // hour -> model -> cell. Days and windows roll up from this one time index.
    models: new Map(),
    lastModel: null,
    pendingModel: null,
    last: null, // { key, buckets, hour, model, priced, prevPeak } of the replaceable sample
    foldedCount: 0,
    liveSeq: -1,
    complete: false,
    error: null,
  };
}

function applyCell(map, key, sample, sign) {
  const cell = bucketCell(map, key);
  cell.requests += sign;
  if (cell.requests === 0) {
    map.delete(key);
    return;
  }
  addInto(cell, sample.buckets, sign);
  addPriced(cell, sample.priced, sign);
  if (sample.priced.unpriced > 0) cell.unpricedRequests = (cell.unpricedRequests ?? 0) + sign;
}

function applySample(state, sample, sign) {
  state.requests += sign;
  addInto(state.buckets, sample.buckets, sign);
  addPriced(state, sample.priced, sign);
  applyCell(state.models, sample.model, sample, sign);
  const group = groupFor(state.byHour, sample.hour);
  applyCell(group, sample.model, sample, sign);
  if (group.size === 0) state.byHour.delete(sample.hour);
}

function route(config) {
  if (typeof config?.model !== 'string' || !config.model) return null;
  return typeof config.provider === 'string' && config.provider
    ? config.provider + '/' + config.model : config.model;
}

function stepKey(data) {
  return Number.isInteger(data?.turn) && Number.isInteger(data?.step)
    ? data.turn + ':' + data.step : null;
}

function applyUsage(state, event, usage) {
  const buckets = bucketsOfUsage(usage);
  const time = Number.isFinite(event.time) ? event.time : 0;
  const hour = hourKey(time);
  const model = route(event.data?.message?.source) ?? state.lastModel ?? state.pendingModel ?? 'unknown';
  const key = stepKey(event.data) ?? ('seq:' + (event.seq ?? state.events));
  const contextTokens = buckets.input + buckets.cacheRead + buckets.cacheWrite;
  const priced = state.pricer !== null
    ? state.pricer(model, time, buckets)
    : { cny: 0, usd: 0, cnyProxy: 0, usdProxy: 0, cnySaved: 0, usdSaved: 0, unpriced: totalOf(buckets) };

  // A replacement can change hour, model, context size and tariff. Move the
  // request as well as all its counters; otherwise empty rows survive across midnight.
  let prevPeak = state.peakInput;
  if (state.last?.key === key) {
    applySample(state, state.last, -1);
    prevPeak = state.last.prevPeak;
  }
  state.last = { key, buckets, hour, model, priced, prevPeak };
  state.lastInput = contextTokens;
  state.peakInput = Math.max(prevPeak, contextTokens);
  applySample(state, state.last, 1);
}

/** Fold one raw session-log event into the session state (mutates state). */
export function foldEvent(state, event) {
  if (event === null || typeof event !== 'object' || typeof event.type !== 'string') return;
  state.events += 1;
  if (typeof event.time === 'number' && event.time > state.lastActivityAt) {
    state.lastActivityAt = event.time;
  }
  const data = event.data ?? {};
  switch (event.type) {
    case 'session/title': {
      if (typeof data.title === 'string' && data.title.trim() !== '') state.title = data.title;
      break;
    }
    case 'user/message':
      state.userMessages += 1;
      break;
    case 'turn/start':
      state.turns += 1;
      break;
    case 'llm/retry-started':
      if (state.last?.key === stepKey(data)) state.last = null;
      break;
    case 'request/header':
      state.lastModel = route(data.header?.config) ?? state.lastModel;
      break;
    case 'model/selection':
      state.pendingModel = route(data) ?? state.pendingModel;
      break;
    default: {
      const usage = usageOfEvent(event);
      if (usage !== undefined) applyUsage(state, event, usage);
      break;
    }
  }
}

/** Serializable per-session summary for the API payload. */
export function sessionSummary(state) {
  const models = [...state.models.entries()]
    .map(([model, cell]) => ({ model, ...cell, total: totalOf(cell) }))
    .sort((a, b) => b.total - a.total);
  return {
    id: state.id,
    title: state.title,
    createdAt: state.createdAt,
    updatedAt: state.lastActivityAt,
    cwd: state.cwd,
    parent: state.parent,
    seeded: state.seeded,
    live: state.live,
    events: state.events,
    turns: state.turns,
    userMessages: state.userMessages,
    requests: state.requests,
    lastInput: state.lastInput,
    peakInput: state.peakInput,
    buckets: { ...state.buckets },
    cny: state.cny,
    usd: state.usd,
    cnyProxy: state.cnyProxy,
    usdProxy: state.usdProxy,
    cnySaved: state.cnySaved,
    usdSaved: state.usdSaved,
    unpriced: state.unpriced,
    total: totalOf(state.buckets),
    mainModel: models.length > 0 ? models[0].model : 'unknown',
    models,
    error: state.error,
  };
}

function emptyCell() {
  return { ...zeroBuckets(), requests: 0, cny: 0, usd: 0, cnyProxy: 0, usdProxy: 0, cnySaved: 0, usdSaved: 0, unpriced: 0 };
}

function merge(target, cell) {
  addInto(target, cell, 1);
  addPriced(target, cell, 1);
  target.requests += cell.requests;
  if (cell.unpricedRequests) target.unpricedRequests = (target.unpricedRequests ?? 0) + cell.unpricedRequests;
}

function mergeModels(target, source) {
  for (const [model, cell] of source) merge(bucketCell(target, model), cell);
}

function groupFor(map, key) {
  let group = map.get(key);
  if (!group) {
    group = new Map();
    map.set(key, group);
  }
  return group;
}

function timeRow(group) {
  const sum = emptyCell();
  const models = [];
  for (const [model, cell] of group) {
    merge(sum, cell);
    models.push({ model, ...cell, total: totalOf(cell) });
  }
  return { ...sum, total: totalOf(sum), models };
}

/** The host's calendar is authoritative, including DST and month boundaries. */
export function buildAggregate(states, now) {
  const today = dayKey(now);
  const month = today.slice(0, 7);
  const dayOf = (offset) => {
    const d = new Date(now);
    d.setDate(d.getDate() - offset);
    return dayKey(d);
  };
  const weekStart = dayOf(6);
  const totals = emptyCell();
  const counts = { sessions: 0, live: 0, withUsage: 0, activeToday: 0, active7d: 0, createdThisMonth: 0 };
  const sessions = [];
  const byHour = new Map();
  const byDay = new Map();
  const byModel = new Map();
  for (const state of states) {
    addInto(totals, state.buckets, 1);
    addPriced(totals, state, 1);
    totals.requests += state.requests;
    counts.sessions++;
    if (state.live) counts.live++;
    if (state.requests > 0) counts.withUsage++;
    const activity = dayKey(state.lastActivityAt);
    if (activity === today) counts.activeToday++;
    if (activity >= weekStart && activity <= today) counts.active7d++;
    if (dayKey(state.createdAt).startsWith(month)) counts.createdThisMonth++;
    sessions.push(sessionSummary(state));
    mergeModels(byModel, state.models);
    for (const [hour, group] of state.byHour) mergeModels(groupFor(byHour, hour), group);
  }
  sessions.sort((a, b) => b.total - a.total);
  const hours = [...byHour.keys()].sort();
  for (const hour of hours) mergeModels(groupFor(byDay, hour.slice(0, 10)), byHour.get(hour));
  const hourly = hours.slice(-72).map(hour => ({ hour, ...timeRow(byHour.get(hour)) }));
  const daily = Array.from(byDay, ([day, group]) => ({ day, ...timeRow(group) }));
  const sumRange = (from) => {
    const group = new Map();
    for (const [day, rows] of byDay) {
      if (day >= from && day <= today) mergeModels(group, rows);
    }
    return { from, to: today, ...timeRow(group) };
  };
  const aggregate = timeRow(byModel);
  const models = aggregate.models.sort((a, b) => b.total - a.total);
  for (const item of models) item.share = aggregate.total ? item.total / aggregate.total : 0;
  return {
    generatedAt: now,
    totals: { ...totals, total: totalOf(totals) },
    counts,
    windows: {
      today: { day: today, ...timeRow(byDay.get(today) ?? []) },
      last7d: sumRange(weekStart),
      last30d: sumRange(dayOf(29)),
      monthToDate: { month, ...sumRange(month + '-01') },
    },
    daily, hourly, models, sessions,
  };
}
