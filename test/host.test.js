import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { apply } from '../index.js';

const message = (seq, inputTokens = 10) => ({
  seq, time: Date.now(), type: 'assistant/message',
  data: { turn: seq, step: 0, usage: { inputTokens, outputTokens: 0 } },
});
function fixture(t, n = 5) {
  const records = Array.from({ length: n }, (_, i) => ({ header: { id: 's' + i }, persisted: true }));
  const data = new Map(records.map(({ header }) => [header.id, { events: [message(0)] }]));
  const reads = [];
  const live = new Map();
  const off = [];
  let route;
  const ctx = {
    sessions: live,
    sessionQuery: {
      async listSessions() { return records; },
      async readSession(id) {
        reads.push(id);
        const snapshot = data.get(id);
        if (!snapshot) throw new Error('sensitive path');
        return snapshot;
      },
    },
    effect(fn) { off.push(fn()); },
    webServer: { register(entry) { route = entry; } },
  };
  t.after(() => { for (const dispose of off) dispose?.(); });
  async function request(method = 'GET', revision, view) {
    let body, code, headers;
    await route.handler({ method, headers: { 'x-token-stats-revision': revision, 'x-token-stats-view': view } }, {
      writeHead(status, values) { code = status; headers = values; },
      end(value) { body = value; },
    });
    return { code, headers, body, value: body && JSON.parse(body) };
  }
  async function start() {
    apply(ctx);
    assert.equal(route.path, '/token-stats/v1/stats');
    for (let i = 0; i < n + 4; i++) await tick();
    const result = await request();
    assert.equal(result.code, 200);
    return result.value;
  }
  return { ctx, live, records, reads, data, request, start };
}

test('plain v1 GET stays complete, conditional polls omit static data and HEAD does no work', async t => {
  const f = fixture(t, 100);
  const first = await f.start();
  assert.equal(first.totals.total, 1000);
  assert.equal(first.indexing.done, true);
  const poll = await f.request('GET', first.revision);
  assert.equal(poll.value.unchanged, true);
  assert.ok(poll.value.cpu.now);
  assert.equal(poll.value.sessions, undefined);
  assert.ok(Buffer.byteLength(poll.body) < 20000);
  assert.equal(poll.headers['cache-control'], 'no-store');
  assert.equal((await f.request()).value.sessions.length, 100);
  assert.equal((await f.request('GET', 'unknown')).value.sessions.length, 100);
  assert.equal(f.reads.length, 100);
  let calls = 0;
  f.ctx.sessionQuery.listSessions = async () => { calls++; return []; };
  assert.equal((await f.request('HEAD')).body, undefined);
  assert.equal((await f.request('POST')).code, 405);
  assert.equal(calls, 0);
});

test('live range reads skip the inherited prefix, append only, and reset on truncation or replacement', async t => {
  const f = fixture(t);
  const events = [message(0, 999), message(1)];
  const ranges = [];
  const session = {
    inheritedEventCount: 1,
    get seq() { return events.length; },
    async readEvents(start, end) { ranges.push([start, end]); return events.slice(start, end); },
  };
  f.live.set('s0', session);
  const first = await f.start();
  assert.equal(first.totals.total, 50);
  events.push(message(2, 11));
  const second = (await f.request('GET', first.revision)).value;
  assert.equal(second.totals.total, 61);
  assert.equal(second.changes.upsert[0].total, 21);
  assert.equal(second.changes.base, first.revision);
  assert.deepEqual(ranges, [[1, 2], [2, 3]]);
  events.pop();
  assert.equal((await f.request()).value.totals.total, 50);
  events[1] = message(1, 7);
  f.live.set('s0', { ...session });
  assert.equal((await f.request()).value.totals.total, 47);
  assert.equal(f.reads.includes('s0'), false);
  f.live.delete('s0');
  f.data.set('s0', { inheritedEventCount: 1, events: [...events, message(2, 6)] });
  const archived = (await f.request()).value;
  assert.equal(archived.totals.total, 53);
  assert.equal(archived.counts.live, 0);
  assert.equal((await f.request('GET', first.revision)).value.sessions.length, 5);
});

test('legacy snapshots support a final tail, session deletion, and an empty corpus', async t => {
  const f = fixture(t);
  f.live.set('s0', { seq: 1 });
  const first = await f.start();
  f.data.get('s0').events.push(message(1));
  f.live.get('s0').seq = 2;
  assert.equal((await f.request()).value.totals.total, 60);
  f.data.get('s0').events.push(message(2));
  f.live.clear();
  const cold = (await f.request()).value;
  assert.equal(cold.totals.total, 70);
  f.records.shift();
  const result = (await f.request('GET', cold.revision)).value;
  assert.deepEqual(result.changes.remove, ['s0']);
  assert.equal(result.totals.total, 40);
  f.records.length = 0;
  assert.equal((await f.request('GET', first.revision)).value.sessions.length, 0);
});

test('read and listing failures recover, retain last counters, and do not expose exception contents', async t => {
  const f = fixture(t, 1);
  f.live.set('s0', { seq: 1 });
  await f.start();
  f.data.clear();
  f.live.get('s0').seq++;
  const failed = await f.request();
  assert.equal(failed.value.indexing.failed, 1);
  assert.equal(failed.value.totals.total, 10);
  assert.ok(!failed.body.includes('sensitive'));
  assert.equal((await f.request('GET', failed.value.revision)).value.unchanged, true);
  f.data.set('s0', { events: [message(0), message(1)] });
  assert.equal((await f.request()).value.totals.total, 20);
  f.ctx.sessionQuery.listSessions = async () => { throw new Error('sensitive path'); };
  const listed = await f.request();
  assert.ok(listed.value.indexing.error);
  assert.ok(!listed.body.includes('sensitive'));
  f.ctx.sessionQuery.listSessions = async () => f.records;
  const good = (await f.request()).value;
  assert.equal(good.indexing.error, null);
  assert.equal(good.indexing.failed, 0);
  assert.equal(good.totals.total, 20);
});

test('concurrent requests share the same cold pass and report progress', async t => {
  const f = fixture(t);
  let resume;
  let calls = 0;
  f.ctx.sessionQuery.listSessions = () => {
    calls++;
    return new Promise(resolve => { resume = resolve; });
  };
  apply(f.ctx);
  const partials = await Promise.all([f.request(), f.request()]);
  assert.ok(partials.every(r => !r.value.indexing.done && r.value.indexing.refreshing));
  assert.equal(calls, 1);
  resume(f.records);
  for (let i = 0; i < 9; i++) await tick();
  assert.equal(f.reads.length, 5);
});

test('known model with an unsupported time period appears in coverage', async t => {
  const f = fixture(t, 1);
  const e = message(0);
  e.time = Date.UTC(2025, 4, 1);
  e.data.message = { source: { provider: 'test', model: 'deepseek-flash' } };
  f.data.get('s0').events = [e, { ...e, seq: 1, time: Date.UTC(2026, 11, 1), data: { ...e.data, turn: 1 } }];
  const result = await f.start();
  assert.equal(result.pricing.coverage.unpricedModels[0].tokens, 10);
  assert.equal(result.pricing.coverage.unpricedModels[0].requests, 1);
  assert.equal(result.pricing.coverage.pricedShare, 0.5);
});

test('midnight invalidates cached windows even with no incoming events', async t => {
  let now = new Date(2026, 10, 30, 23, 59, 50).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(t, 1);
  const before = await f.start();
  assert.equal(before.windows.today.total, 10);
  now += 20000;
  const after = (await f.request('GET', before.revision)).value;
  assert.notEqual(after.revision, before.revision);
  assert.equal(after.windows.today.total, 0);
  assert.equal(after.windows.last7d.total, 10);
  assert.equal(after.windows.monthToDate.total, 0);
  assert.equal(after.counts.activeToday, 0);
  assert.equal(f.reads.length, 1);
});

test('a growing log is read through the captured seq, and incomplete ranges retry without double counting', async t => {
  const f = fixture(t, 1);
  const events = [message(0)];
  let broken = false;
  const session = {
    get seq() { return events.length; }, inheritedEventCount: 0,
    async readEvents(from, to) {
      if (to === 1) events.push(message(1));
      if (broken) return [];
      return events.slice(from, to);
    },
  };
  f.live.set('s0', session);
  const result = await f.start();
  assert.equal(result.totals.total, 20);
  events.push(message(2));
  broken = true;
  const failed = (await f.request()).value;
  assert.equal(failed.indexing.failed, 1);
  assert.equal(failed.totals.total, 20);
  broken = false;
  const recovered = (await f.request()).value;
  assert.equal(recovered.indexing.failed, 0);
  assert.equal(recovered.totals.total, 30);
  assert.equal(recovered.totals.requests, 3);
});

test('listing a live session without a seq does not freeze its totals', async t => {
  const f = fixture(t, 1);
  f.records[0].live = true;
  const start = await f.start();
  assert.equal(start.counts.live, 1);
  f.data.get('s0').events.push(message(1));
  assert.equal((await f.request()).value.totals.total, 20);
});

test('dashboard view omits paths and duplicate single-model buckets without changing plain v1', async t => {
  const f = fixture(t);
  f.records[0].header.cwd = 'private-folder';
  f.live.set('s0', { seq: 1 });
  const first = await f.start();
  const small = await f.request('GET', undefined, 'dashboard');
  assert.equal(small.value.sessions[0].models, undefined);
  assert.ok(!small.body.includes('private-folder'));
  assert.deepEqual(first.totals, small.value.totals);
  f.live.get('s0').seq++;
  f.data.get('s0').events.push(message(1));
  const patch = await f.request('GET', small.value.revision, 'dashboard');
  assert.equal(patch.value.changes.upsert[0].total, 20);
  assert.ok(!patch.body.includes('private-folder'));
  const legacy = (await f.request()).value;
  assert.equal(legacy.sessions[0].cwd, 'private-folder');
  assert.equal(legacy.sessions[0].models[0].total, 20);
});
