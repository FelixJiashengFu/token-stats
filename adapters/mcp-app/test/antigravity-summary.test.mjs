import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTokenStatsService } from '../src/service.js';

const now = new Date(2026, 11, 15, 12).getTime();
const custom = {
  mode: 'custom', currency: '¥', budget: 45,
  prices: {
    '*': { input: 2, cacheRead: 1, cacheWrite: 2, output: 4 },
    special: { input: 8, cacheRead: 2, cacheWrite: 8, output: 10 },
  },
};

async function fixture(t) {
  t.mock.method(Date, 'now', () => now);
  const base = await mkdtemp(join(tmpdir(), 'token-stats-summary-'));
  const desktop = join(base, 'desktop');
  const cli = join(base, 'cli');
  const wb = join(base, 'wb');
  const service = createTokenStatsService({
    host: 'antigravity', enableTelemetry: false, dataDir: join(base, 'data'),
    antigravityDir: desktop, antigravityCliDir: cli, workbuddyDir: wb,
  });
  t.after(async () => {
    service.dispose();
    await rm(base, { recursive: true, force: true });
  });
  async function log(id, entries, root = desktop) {
    const dir = join(root, 'brain', id, '.system_generated', 'logs');
    await mkdir(dir, { recursive: true });
    const lines = entries.map((entry, step_index) => JSON.stringify({
      type: 'PLANNER_RESPONSE', status: 'DONE', step_index, created_at: new Date(now).toISOString(),
      model: 'unlisted', ...entry,
    }));
    await writeFile(join(dir, 'transcript.jsonl'), lines.join('\n') + '\n');
  }
  return { service, log, cli, wb };
}

test('Antigravity summary matches custom dashboard pricing, monthly budget pace, context and cache savings', async t => {
  const { service, log } = await fixture(t);
  await log('session-a', [
    { input_tokens: 1_000_000, created_at: new Date(2026, 10, 30, 12).toISOString() },
    { input_tokens: 1_000_000, cache_read_tokens: 3_000_000, output_tokens: 500_000 },
    { model: 'special', input_tokens: 1_000_000, cache_read_tokens: 1_000_000, output_tokens: 1_000_000 },
  ]);
  await service.saveSettings(custom);
  const { structured, markdown } = await service.getSummary({ hostSessionId: 'session-a' });
  assert.equal(structured.focusedSession.id, 'session-a');
  assert.equal(structured.focusedSession.lastInput, 2_000_000);
  assert.equal(structured.focusedSession.peakInput, 4_000_000);
  assert.equal(structured.focusedSession.cost, 29);
  assert.equal(structured.focusedSession.saved, 9);
  assert.equal(structured.pricing.totalCost, 29);
  assert.equal(structured.pricing.todayCost, 27);
  assert.equal(structured.pricing.coverage.unpricedTokens, 0);
  assert.deepEqual(structured.pricing.monthlyBudget, {
    status: 'projectedOver', amount: 27, projected: 27 * 31 / 15,
    dailyAvg: 27 / 15, remaining: 18, dailyBudgetLeft: 18 / 16, cacheSaved: 9, unpriced: 0,
  });
  assert.match(markdown, /预计超支.*日均 ¥1.80.*预计月底 ¥55.80.*本月缓存已省 ¥9.00/);
  assert.match(markdown, /当前上下文 2.00M，峰值上下文 4.00M/);
  assert.match(markdown, /Antigravity 成本.*积分扣除以客户端为准/);
  await service.saveSettings({ ...custom, budget: 0 });
  const off = (await service.getSummary()).structured.pricing.monthlyBudget;
  assert.equal(off.status, 'off');
  assert.equal(off.dailyBudgetLeft, null);
  assert.equal(off.remaining, null);
});

test('Unpriced tokens are not reported as free and partial pricing is disclosed', async t => {
  const { service, log } = await fixture(t);
  await log('unknown', [{ input_tokens: 10, cache_read_tokens: 90 }]);
  const { structured, markdown } = await service.getSummary({ sessionId: 'unknown' });
  assert.equal(structured.pricing.monthlyBudget.status, 'unpriced');
  assert.equal(structured.pricing.monthlyBudget.projected, null);
  assert.equal(structured.pricing.totalCost, null);
  assert.equal(structured.focusedSession.cost, null);
  assert.equal(structured.focusedSession.saved, null);
  assert.equal(structured.topModels[0].cost, null);
  assert.match(markdown, /未计价用量不计入/);
  assert.doesNotMatch(markdown, /CA\$0\.00|节奏正常|预计月底/);
  await log('known', [{ model: 'gemini-3.8-flash', input_tokens: 1_000_000, cache_read_tokens: 1_000_000 }]);
  const mixed = await service.getSummary();
  assert.match(mixed.markdown, /仅按已计价部分估算/);
  assert.equal(mixed.structured.pricing.monthlyBudget.unpriced, 100);
  assert.ok(mixed.structured.pricing.monthlyBudget.amount > 0);
  assert.ok(mixed.structured.pricing.monthlyBudget.cacheSaved > 0);
});

test('Only selected sources are indexed, and host focus never falls through to unrelated sources', async t => {
  const { service, log, cli, wb } = await fixture(t);
  await log('shared', [{ input_tokens: 10 }]);
  await log('shared', [{ input_tokens: 20 }], cli);
  await log('cli-only', [{ input_tokens: 30 }], cli);
  await mkdir(join(wb, 'projects', 'test'), { recursive: true });
  await writeFile(join(wb, 'projects', 'test', 'wb-only.jsonl'), JSON.stringify({
    type: 'message', role: 'assistant', sessionId: 'wb-only', timestamp: now,
    providerData: { model: 'demo', usage: { inputTokens: 50, outputTokens: 2 } },
  }));
  for (const result of [(await service.getSummary()).structured, await service.getStats({ force: true })]) {
    assert.equal(result.counts.sessions, 1);
    assert.ok(result.sources.filter(s => s.id !== 'antigravity').every(s => s.sessions == null));
  }
  const cliView = await service.getSummary({ source: 'antigravity-cli', hostSessionId: 'shared' });
  assert.equal(cliView.structured.focusedSession.total, 20);
  assert.equal(cliView.structured.focusedSession.source, 'antigravity-cli');
  const all = async args => service.getSummary({ source: 'all', hostSessionId: 'shared', ...args });
  const combined = await all();
  assert.equal(combined.structured.counts.sessions, 4);
  assert.equal(combined.structured.focusedSession.id, 'antigravity:shared');
  assert.equal((await all({ sessionId: 'antigravity-cli:shared' })).structured.focusedSession.total, 20);
  assert.equal((await all({ hostSessionId: 'cli-only' })).structured.focusedSession.total, 30);
  for (const args of [{ sessionId: 'missing' }, { sessionId: 'shared' }, { hostSessionId: 'wb-only' }]) {
    const missing = await all(args);
    assert.equal(missing.structured.focusedSession, null);
    assert.match(missing.markdown, /未找到指定会话/);
  }
  assert.equal((await service.getSummary()).structured.focusedSession, null);
});

test('CSV follows cache and peak context sorts, including cache writes in the denominator', async t => {
  const { service, log } = await fixture(t);
  await log('most-total', [{ input_tokens: 20, output_tokens: 1000 }]);
  await log('most-cache', [{ input_tokens: 5, cache_read_tokens: 80, cache_write_tokens: 15 }]);
  await log('largest-context', [{ input_tokens: 200 }, { input_tokens: 10 }]);
  const unpriced = await service.exportCsv({ sort: 'cacheRate' });
  assert.match(unpriced.csv.split('\r\n')[1], /"100","100","80",""$/);
  await service.saveSettings(custom);
  const byCache = await service.exportCsv({ sort: 'cacheRate', lang: 'en' });
  const [headers, first] = byCache.csv.split('\r\n');
  assert.match(headers, /"Latest context","Peak context","Cache hit rate \(%\)","Cache saved"/);
  assert.match(first, /"most-cache".*"100","100","80","0.00008"$/);
  const byPeak = await service.exportCsv({ sort: 'peakInput' });
  assert.match(byPeak.csv.split('\r\n')[1], /"largest-context".*"10","200","0","0"$/);
});

test('Empty custom-priced windows return finite zero amounts', async t => {
  const { service } = await fixture(t);
  await service.saveSettings(custom);
  const summary = await service.getSummary();
  assert.equal(summary.structured.pricing.monthlyBudget.amount, 0);
  assert.equal(summary.structured.pricing.todayCost, 0);
  assert.doesNotMatch(summary.markdown, /NaN|Infinity/);
});
