import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAggregate, createSessionState, dayKey, foldEvent, streamUsage } from '../stats-core.js';
import { basisFor, currencyFor, priceSample, isDeepSeekPeak } from '../stats-pricing.js';

process.env.TZ = 'America/New_York';
const now = new Date(2026, 11, 10, 12).getTime();
const usage = (inputTokens) => ({ inputTokens, outputTokens: 10, reasoningTokens: 5, cacheReadTokens: 20, cacheWriteTokens: 3 });
const chunk = n => ({ type: 'chunk', chunk: { type: 'usage', usage: usage(n) } });
const msg = (turn, n, time = now, model = 'deepseek-flash') => ({
  type: 'assistant/message', time, data: { turn, step: 0, usage: usage(n), message: { source: { provider: 'test', model } } },
});
function aggregate(events, at = now) {
  const state = createSessionState({ id: 's', createdAt: events[0]?.time }, priceSample);
  events.forEach((e, seq) => foldEvent(state, { seq, ...e }));
  return buildAggregate([state], at);
}

test('last packed or legacy stream usage wins, reasoning is included in output', () => {
  assert.deepEqual(streamUsage([null, { usage: usage(2) }, chunk(4), { type: 'text-chunks' }]), usage(4));
  assert.deepEqual(streamUsage([{ data: { usage: usage(4) } }]), usage(4));
  const a = aggregate([{ type: 'assistant/attempt', time: now, data: { stream: [chunk(4)] } }]);
  assert.equal(a.totals.total, 37);
  assert.equal(a.totals.reasoning, 5);
  assert.equal(a.totals.unpriced, 37);
});

test('replacement moves request, model, money and time buckets together', () => {
  const a = aggregate([msg(1, 300, now - 86400000, 'other'), msg(1, 50)]);
  assert.equal(a.totals.requests, 1);
  assert.equal(a.totals.total, 83);
  assert.equal(a.totals.unpriced, 0);
  assert.ok(a.totals.cny > 0);
  for (const rows of [a.daily, a.hourly, a.models, a.sessions[0].models, a.windows.today.models]) {
    assert.equal(rows.length, 1);
    assert.equal(rows[0].requests, 1);
    assert.equal(rows[0].total, 83);
    assert.equal(rows[0].cny, a.totals.cny);
  }
  assert.equal(a.models[0].model, 'test/deepseek-flash');
});

test('an explicit retry closes the replacement slot for that step only', () => {
  const retry = turn => ({ type: 'llm/retry-started', data: { turn, step: 0 } });
  const a = aggregate([msg(2, 300), retry(1), msg(2, 50), retry(2), msg(2, 40)]);
  assert.equal(a.totals.requests, 2);
  assert.equal(a.totals.total, 156);
});

test('message source overrides request header; null usage falls back to stream', () => {
  const a = aggregate([
    { type: 'request/header', data: { header: { config: { provider: 'proxy', model: 'deepseek-flash' } } } },
    msg(0, 45, now, 'other'),
    { type: 'assistant/message', time: now, data: { turn: 1, step: 0, usage: null, stream: [chunk(70)] } },
  ]);
  assert.equal(a.totals.unpriced, 78);
  assert.ok(a.totals.cnyProxy > 0);
  assert.equal(a.totals.total, 181);
  assert.equal(a.daily[0].models.length, 2);
});

test('day, hour and month carry their actual model mix for custom prices', () => {
  const a = aggregate([msg(1, 70, now - 40 * 86400000, 'a'), msg(2, 80, now - 86400000, 'b'), msg(3, 90, now, 'c')]);
  for (const row of [a.windows.today, a.hourly.at(-1), a.daily.at(-1)]) {
    assert.deepEqual(row.models.map(m => [m.model, m.input]), [['test/c', 90]]);
  }
  assert.equal(a.windows.monthToDate.models.reduce((s, m) => s + m.input, 0), 170);
  assert.equal(a.windows.last7d.requests, 2);
});

test('local date boundaries survive spring and fall DST transitions', () => {
  for (const [end, start] of [[new Date(2026, 2, 9, 0, 30), '2026-03-03'], [new Date(2026, 10, 2, 23, 30), '2026-10-27']]) {
    const a = aggregate([msg(1, 1, +end - 86400000)], +end);
    assert.equal(a.windows.last7d.from, start);
    assert.equal(a.counts.activeToday, 0);
  }
  assert.equal(aggregate([msg(1, 1, now - 14 * 3600000)]).counts.activeToday, 0);
});

test('all history includes older days and windows exclude gaps and out-of-range events', () => {
  const a = aggregate(Array.from({ length: 210 }, (_, i) => msg(i, 1, now - i * 86400000)));
  assert.equal(a.daily.length, 210);
  assert.equal(a.windows.last30d.requests, 30);
  assert.equal(a.windows.last7d.requests, 7);
  assert.equal(a.windows.today.day, dayKey(now));
  assert.equal(a.hourly.length, 72);
});

test('legacy samples with no step or seq remain distinct; malformed usage cannot erase a sample', () => {
  const s = createSessionState({ id: 's' });
  const e = { type: 'assistant/message', time: now, data: { usage: usage(5) } };
  foldEvent(s, e);
  foldEvent(s, e);
  foldEvent(s, msg(1, 12));
  foldEvent(s, { type: 'assistant/message', time: now, data: { turn: 1, step: 0, usage: null } });
  assert.equal(s.requests, 3);
  assert.equal(s.buckets.input, 22);
});

test('pricing snapshot boundaries keep unpriced usage and proxy costs separate', () => {
  const b = { input: 1000000, output: 0, cacheRead: 0, cacheWrite: 0 };
  const at = s => Date.parse(s + 'Z');
  assert.equal(isDeepSeekPeak(at('2026-11-02T01:00')), true);
  assert.equal(isDeepSeekPeak(at('2026-11-02T04:00')), false);
  assert.equal(isDeepSeekPeak(at('2026-10-01T01:00')), false);
  assert.equal(priceSample('deepseek-flash', at('2026-09-10T03:59'), b).unpriced, 1000000);
  assert.equal(priceSample('proxy/deepseek-flash', at('2026-11-02T01:00'), b).cnyProxy, 2);
  assert.equal(priceSample('google/gemini-3.8-flash', at('2027-01-01T00:00'), b).usd, 1.5);
});

test('Antigravity thinking-level aliases use the dated underlying Gemini API price', () => {
  const b = { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 0 };
  const cases = [
    ['gemini-4-argon', '2026-10-13', ['low', 'medium', 'high'], 2, 0.10, 10],
    ['gemini-4-hydrogen', '2026-11-12', ['low', 'medium', 'high', 'xhigh'], 1.50, 0.075, 7.50],
    ['gemini-4-neon', '2026-11-18', ['low', 'medium', 'high', 'xhigh'], 3, 0.15, 15],
    ['gemini-helium', '2026-12-18', ['minimal', 'low', 'medium', 'high', 'xhigh'], 1.50, 0.075, 7.50],
  ];
  for (const [id, from, levels, input, cache, output] of cases) {
    const start = Date.parse(from);
    assert.equal(basisFor(`google/${id}`), 'official-direct');
    assert.equal(priceSample(`google/${id}`, start, b).usd, input + cache + output);
    for (const level of levels) {
      const alias = `${id}-${level}`;
      assert.equal(basisFor(alias), 'official-underlying-proxy');
      assert.equal(currencyFor(alias), 'USD');
      assert.equal(priceSample(alias, start - 1, b).unpriced, 3e6);
      const value = priceSample(alias, start, b);
      assert.equal(value.usdProxy, input + cache + output);
      assert.equal(value.usd, 0);
      assert.equal(value.unpriced, 0);
      assert.equal(value.usdSaved, input - cache);
    }
  }
  assert.equal(priceSample('gemini-4-argon-high', Date.parse('2026-12-01') - 1, b).usdProxy, 12.1);
  assert.equal(priceSample('gemini-4-argon-high', Date.parse('2026-12-01'), b).usdProxy, 24.2);
  assert.equal(priceSample('gemini-4-argon-high', Date.parse('2026-12-15'), b).unpriced, 3e6);
  for (const id of ['gemini-4-hydrogen-tiered-high', 'gemini-4-neon-experimental', 'gemini-pro-orchestrator-neon']) {
    assert.equal(basisFor(id), null);
    assert.equal(priceSample(id, Date.parse('2026-12-22'), b).unpriced, 3e6);
  }
});

test('cache savings reflect exact peak/off-peak and flat input-minus-cache differentials', () => {
  const b = { input: 0, output: 0, cacheRead: 1000000, cacheWrite: 0 };
  const at = s => Date.parse(s + 'Z');
  // DeepSeek flash peak: input 2 - cacheHit 0.04 = 1.96 CNY/M; off-peak: 1 - 0.02 = 0.98 CNY/M
  const peak = priceSample('deepseek/deepseek-flash', at('2026-11-02T01:00'), b);
  assert.ok(Math.abs(peak.cnySaved - 1.96) < 1e-9);
  assert.equal(peak.usdSaved, 0);
  const offPeak = priceSample('deepseek/deepseek-flash', at('2026-11-02T04:00'), b);
  assert.ok(Math.abs(offPeak.cnySaved - 0.98) < 1e-9);
  // Gemini 3.8 flash: input 0.75 - cacheRead 0.075 = 0.675 USD/M
  const gem = priceSample('google/gemini-3.8-flash', at('2026-11-02T04:00'), b);
  assert.ok(Math.abs(gem.usdSaved - 0.675) < 1e-9);
  assert.equal(gem.cnySaved, 0);
  // Unpriced model saves 0
  assert.equal(priceSample('meta/muse-ember', at('2026-11-02T04:00'), b).usdSaved, 0);
});

test('per-session lastInput and peakInput survive replacements and retries accurately', () => {
  const retry = turn => ({ type: 'llm/retry-started', data: { turn, step: 0 } });
  // Turn 1: input 300 + cacheRead 20 + cacheWrite 3 = 323, replaced by input 50 -> context 73
  // Turn 2: input 500 -> context 523, retried then succeeded with input 100 -> context 123 (peak stays 523)
  const a = aggregate([
    msg(1, 300),
    msg(1, 50),
    msg(2, 500),
    retry(2),
    msg(2, 100),
  ]);
  assert.equal(a.sessions[0].lastInput, 123);
  assert.equal(a.sessions[0].peakInput, 523);
  assert.ok(a.sessions[0].cnySaved > 0);
  assert.equal(a.totals.cnySaved, a.sessions[0].cnySaved);
});

