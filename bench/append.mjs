// Measure one new event in a long live log. Like the Harness full snapshot
// API, readSession returns detached events. readEvents borrows immutable rows.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as tick } from 'node:timers/promises';

const { apply } = await import(pathToFileURL(resolve(process.argv[2] ?? '.', 'index.js')));
const time = Date.now();
const event = seq => ({ seq, time, type: 'assistant/message', data: { turn: seq, step: 0,
  usage: { inputTokens: 1000, outputTokens: 100 },
} });
const records = Array.from({ length: 2000 }, (_, i) => ({ header: { id: String(i), createdAt: time }, live: i === 0 }));
const events = Array.from({ length: 10000 }, (_, i) => event(i));
let read = 0;
const live = {
  inheritedEventCount: 0,
  get seq() { return events.length; },
  async readEvents(from, to) { read += to - from; return events.slice(from, to); },
};
let handler;
const off = [];
const ctx = {
  sessions: { get(id) { return id === '0' ? live : undefined; } },
  sessionQuery: {
    async listSessions() { return records; },
    async readSession(id) {
      if (id !== '0') return { events: [event(0)] };
      read += events.length;
      return { events: structuredClone(events) };
    },
  },
  effect(fn) { off.push(fn()); },
  webServer: { register(route) { handler = route.handler; } },
};
let revision;
async function get() {
  let body;
  await handler({ method: 'GET', headers: { 'x-token-stats-revision': revision, 'x-token-stats-view': 'dashboard' } }, {
    writeHead(status) { assert.equal(status, 200); }, end(value) { body = value; },
  });
  const result = JSON.parse(body);
  revision = result.revision;
  return { bytes: Buffer.byteLength(body), total: result.totals?.total };
}
try {
  apply(ctx);
  for (let i = 0; i < records.length + 4; i++) await tick();
  const init = await get();
  assert.equal(init.total, (events.length + records.length - 1) * 1100);
  await tick();
  const ms = [];
  let sample;
  for (let i = 0; i < 24; i++) {
    read = 0;
    events.push(event(events.length));
    const expected = (events.length + records.length - 1) * 1100;
    const start = performance.now();
    let { total, bytes } = await get();
    // The old server replies with the previous snapshot and folds behind
    // it. Count the second GET needed to actually observe the new total.
    if (total !== expected) {
      await tick();
      const next = await get();
      bytes += next.bytes;
      total = next.total;
    }
    assert.equal(total, expected);
    if (i >= 3) ms.push(performance.now() - start);
    sample = { bytes, eventsRead: read };
    await tick();
  }
  ms.sort((a, b) => a - b);
  console.log(JSON.stringify({ medianMs: +ms[10].toFixed(3), p95Ms: +ms[19].toFixed(3), ...sample }));
} finally {
  for (const dispose of off) dispose?.();
}
