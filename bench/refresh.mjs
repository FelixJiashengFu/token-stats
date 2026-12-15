// Run against any checkout, e.g. node bench/refresh.mjs ../baseline
import assert from 'node:assert/strict';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { apply } = await import(pathToFileURL(resolve(process.argv[2] ?? '.', 'index.js')));
const size = 2_000;
const time = new Date().setHours(12, 0, 0, 0);
const records = Array.from({ length: size }, (_, i) => ({
  header: { id: 's' + i, createdAt: time - (i % 365) * 86400000 },
  live: false,
}));
const message = (seq, time) => ({
  seq, time, type: 'assistant/message',
  data: { turn: seq, step: 0, usage: { inputTokens: 2400, cacheReadTokens: 480, outputTokens: 120 } },
});
let reads = 0;
let handler;
let indexed = 0;
const off = [];
const ctx = {
  sessions: { get() {} },
  sessionQuery: {
    async listSessions() { return records; },
    async readSession(id) {
      reads++;
      const { createdAt } = records[Number(id.slice(1))].header;
      const events = [{ seq: 0, time: createdAt, type: 'request/header',
        data: { header: { config: { provider: 'deepseek', model: 'deepseek-flash' } } } }];
      for (let j = 1; j <= 8; j++) events.push(message(j, createdAt + j * 60000));
      indexed++;
      return { events };
    },
  },
  effect(fn) { off.push(fn()); },
  webServer: { register(route) { handler = route.handler; } },
};
async function get(headers = {}) {
  let body;
  await handler({ method: 'GET', headers }, {
    writeHead(status) { assert.equal(status, 200); },
    end(value) { body = value; },
  });
  return body;
}
try {
  const start = performance.now();
  apply(ctx);
  for (let i = 0; indexed < size && i < size * 2; i++) await yieldTurn();
  assert.equal(indexed, size);
  await yieldTurn();
  const dashboard = { 'x-token-stats-view': 'dashboard' };
  const first = await get(dashboard);
  const firstMs = performance.now() - start;
  const payload = JSON.parse(first);
  assert.equal(payload.totals.total, size * 8 * 3000);
  assert.equal(payload.sessions.length, size);
  const stats = { sessions: size, firstMs: +firstMs.toFixed(2), firstBytes: Buffer.byteLength(first) };
  for (const mode of ['full', 'poll']) {
    const headers = mode === 'poll' ? { ...dashboard, 'x-token-stats-revision': payload.revision } : {};
    const times = [];
    let body;
    for (let i = 0; i < 36; i++) {
      await yieldTurn();
      const t = performance.now();
      body = await get(headers);
      if (i > 4) times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    stats[mode] = { medianMs: +times[15].toFixed(3), p95Ms: +times[29].toFixed(3), bytes: Buffer.byteLength(body) };
  }
  assert.equal(reads, size, 'unchanged sessions were rescanned');
  console.log(JSON.stringify(stats));
} finally {
  for (const dispose of off) dispose?.();
}
