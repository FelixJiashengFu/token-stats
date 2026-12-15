import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createTokenStatsService } from '../src/service.js';

const timestamp = Date.UTC(2026, 11, 14, 15, 0);
const jsonl = (...rows) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'token-stats-wb-'));
  const workbuddyDir = join(base, '.workbuddy');
  const workbuddyAiDir = join(base, '.workbuddy-ai');
  const service = createTokenStatsService({
    dataDir: join(base, 'data'), workbuddyDir, workbuddyAiDir, enableTelemetry: false,
  });
  t.after(async () => {
    service.dispose();
    await rm(base, { recursive: true, force: true });
  });
  async function log(root, path, text) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    return file;
  }
  return { cn: workbuddyDir, intl: workbuddyAiDir, service, log };
}

function step(id, seq, type = 'function_call') {
  return {
    type, id, timestamp: timestamp + seq * 1000, sessionId: 'shared', cwd: '/private/never-send',
    ...(type === 'message' ? { role: 'assistant' } : {}),
    message: { usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120, cache_read_input_tokens: 60 } },
    providerData: {
      model: 'deepseek-v4.1-flash', messageId: 'reply-' + seq, stepSeq: seq,
      conversationRequestId: 'same-turn', traceId: 'same-trace', reasoning: 'never-send',
      usage: { requests: 1, inputTokens: 100, outputTokens: 20, totalTokens: 120,
        inputTokensDetails: [{ cached_tokens: 60 }], outputTokensDetails: [{ reasoning_tokens: 7 }] },
      rawUsage: { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 60 },
    },
  };
}

test('WorkBuddy counts tool steps and messages once across usage mirrors, preserving each distinct step', async (t) => {
  const { cn, service, log } = await fixture(t);
  const user = { type: 'message', id: 'user', role: 'user', timestamp, sessionId: 'shared', content: 'never-send' };
  const turns = jsonl(
    { type: 'ai-title', aiTitle: '  实验   数据  ', sessionId: 'shared', timestamp },
    user, step('call', 1), step('answer', 2, 'message'), step('repeat', 1),
    { type: 'context-usage', timestamp, usage: { inputTokens: 999 } },
    { type: 'function_call_result', timestamp, usage: { outputTokens: 999 } },
  );
  await log(cn, 'projects/工作区/shared.jsonl', turns);
  await log(cn, 'sessions/shared.jsonl', turns);
  await log(cn, 'projects/工作区/shared/subagents/agent.jsonl', jsonl({ ...step('agent', 4), sessionId: 'agent' }));
  await log(cn, 'logs/debug.jsonl', jsonl(step('log', 3)));
  await log(cn, 'projects/工作区/empty.jsonl', '');
  const data = await service.getStats({ source: 'workbuddy' });
  assert.equal(data.activeSource, 'workbuddy');
  assert.equal(data.counts.sessions, 1);
  assert.equal(data.totals.total, 240);
  assert.equal(data.totals.requests, 2);
  assert.equal(data.sessions[0].turns, 1);
  assert.equal(data.sessions[0].userMessages, 1);
  assert.equal(data.sessions[0].title, '实验 数据');
  assert.equal(data.sessions[0].mainModel, 'deepseek-v4.1-flash');
  assert.equal(data.sessions[0].createdAt, timestamp);
  assert.deepEqual(data.sessions[0].buckets, { input: 80, output: 40, cacheRead: 120, cacheWrite: 0, reasoning: 14 });
  assert.equal(data.daily[0].total, 240);
  assert.ok(data.totals.cny > 0);
  assert.doesNotMatch(JSON.stringify(data), /never-send/);
});

test('WorkBuddy AI parses sessions and projects, raw provider details, seconds and ISO times, with no prompt fallback', async (t) => {
  const { intl, service, log } = await fixture(t);
  await log(intl, 'sessions/intl.jsonl', jsonl(
    { type: 'message', role: 'user', content: 'PRIVATE', timestamp: timestamp / 1000 },
    { type: 'message', role: 'assistant', id: 'a', timestamp: new Date(timestamp + 10).toISOString(),
      providerData: { requestModelId: 'new-model', usage: {
        inputTokens: 200, outputTokens: 50, totalTokens: 250, inputTokensDetails: [{ cached_tokens: 100 }],
        outputTokensDetails: [{ reasoning_tokens: 20 }],
      }, rawUsage: { cache_creation_input_tokens: 10 } } },
    { type: 'function_call', id: 'b', timestamp: timestamp + 20, providerData: { model: 'other',
      rawUsage: { prompt_tokens: '80', completion_tokens: '10', prompt_tokens_details: { cached_tokens: 30 },
        completion_tokens_details: { reasoning_tokens: 3 } } } },
  ));
  await log(intl, 'projects/p/older.jsonl', jsonl(
    { type: 'assistant', timestamp, message: { model: 'legacy', usage: {
      input_tokens: 5, output_tokens: 4, cache_read_input_tokens: 16, cache_creation_input_tokens: 2, total_tokens: 27,
    } } },
    { type: 'assistant', timestamp, model: 'legacy', usage: { input_tokens: 7, output_tokens: 2 } },
  ));
  const data = await service.getStats({ source: 'workbuddy-ai' });
  assert.equal(data.activeSource, 'workbuddy-ai');
  assert.equal(data.counts.sessions, 2);
  assert.equal(data.totals.total, 376);
  assert.equal(data.totals.unpriced, 376);
  assert.equal(data.totals.requests, 4);
  assert.equal(data.sessions[0].mainModel, 'new-model');
  assert.equal(data.sessions[0].createdAt, timestamp);
  assert.equal(data.sessions[0].updatedAt, timestamp + 20);
  assert.deepEqual(data.sessions[0].buckets, { input: 140, output: 60, cacheRead: 130, cacheWrite: 10, reasoning: 23 });
  assert.equal(data.sessions[1].total, 36);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE/);
});

test('Both editions support empty, partial, appended, rewritten and deleted logs with separate IDs, cache and exports', async (t) => {
  const { cn, intl, service, log } = await fixture(t);
  const empty = await service.getStats({ source: 'workbuddy' });
  assert.equal(empty.sources.find(s => s.id === 'workbuddy')?.available, false);
  assert.equal(empty.indexing.error, null);
  const file = await log(cn, 'projects/p/shared.jsonl', jsonl(step('cn', 1)) + '{malformed}\n{"type":');
  await log(intl, 'projects/p/shared.jsonl', jsonl(
    { type: 'ai-title', aiTitle: '=2+2', sessionId: 'shared', timestamp }, step('ai', 1),
  ));
  const all = await service.getStats({ source: 'all' });
  assert.equal(all.totals.total, 240);
  assert.deepEqual(all.sessions.map(s => s.id).sort(), ['workbuddy-ai:shared', 'workbuddy:shared']);
  assert.equal(all.sources.find(s => s.id === 'all').sessions, 2);
  assert.equal((await service.getStats({ source: 'all', revision: all.revision })).unchanged, true);
  await appendFile(file, JSON.stringify(step('later', 2)).slice('{"type":'.length));
  const after = await service.getStats({ source: 'workbuddy' });
  assert.equal(after.totals.total, 240);
  await writeFile(file, jsonl(step('rewrite', 3)));
  assert.equal((await service.getStats({ source: 'workbuddy' })).totals.total, 120);
  const csv = await service.exportCsv({ source: 'workbuddy-ai', lang: 'en' });
  assert.equal(csv.rowCount, 1);
  assert.match(csv.csv, /"workbuddy-ai","shared","'=2\+2"/);
  const summary = await service.getSummary({ source: 'workbuddy-ai' });
  assert.match(summary.markdown, /WorkBuddy/);
  assert.equal(summary.structured.totals.total, 120);
  await rm(cn, { recursive: true });
  const remaining = await service.getStats({ source: 'all' });
  assert.equal(remaining.totals.total, 120);
  assert.equal(remaining.sessions[0].id, 'shared');
  assert.equal(remaining.sessions[0].source, 'workbuddy-ai');
});

test('An edition switch with the same local ID updates the combined dashboard, even at the same scanner revision', async t => {
  const { cn, intl, service, log } = await fixture(t);
  await log(cn, 'projects/p/shared.jsonl', jsonl(step('cn', 1)));
  for (const id of ['a', 'b', 'c']) await log(cn, 'projects/p/' + id + '.jsonl', jsonl({ ...step(id, 1), sessionId: id }));
  const initial = await service.getStats({ source: 'all' });
  await rm(join(cn, 'projects/p/shared.jsonl'));
  await log(intl, 'projects/p/shared.jsonl', jsonl(step('ai-1', 1), step('ai-2', 2)));
  const delta = await service.getStats({ source: 'all', revision: initial.revision });
  const row = (delta.changes?.upsert ?? delta.sessions).find(s => s.id === 'shared');
  assert.equal(row?.source, 'workbuddy-ai');
  assert.equal(row.total, 240);
});

test('WorkBuddy distinguishes missing data and model estimates from product credits in text-only clients', async t => {
  const { cn, service, log } = await fixture(t);
  const empty = await service.getSummary({ source: 'workbuddy-ai' });
  assert.match(empty.markdown, /未找到/);
  await log(cn, 'projects/p/session-1.jsonl', jsonl(step('cn', 1)));
  const summary = await service.getSummary({ source: 'workbuddy' });
  assert.match(summary.markdown, /积分/);
  assert.deepEqual(summary.structured.indexing.failed, 0);
  assert.equal(summary.structured.indexing.error, null);
});

test('WorkBuddy preserves distinct model calls with no IDs, accepts model-only messages, and ignores invalid counters', async t => {
  const { cn, service, log } = await fixture(t);
  const record = { type: 'message', sessionId: 's', timestamp, providerData: {
    model: 'demo', usage: { inputTokens: '25', outputTokens: 5, totalTokens: 30,
      inputTokensDetails: { cached_tokens: 10 }, outputTokensDetails: [{ reasoning_tokens: 3 }] },
  } };
  await log(cn, 'projects/p/s.jsonl', jsonl(record, { ...record, type: 'message', role: 'assistant',
    usage: { inputTokens: -15, outputTokens: 'not-a-number' }, providerData: {} }));
  await log(cn, 'sessions/s.jsonl', jsonl({ ...record, timestamp: timestamp + 10 }));
  const data = await service.getStats({ source: 'workbuddy' });
  assert.equal(data.totals.requests, 2);
  assert.equal(data.totals.total, 60);
  assert.equal(data.totals.cacheRead, 20);
  assert.equal(data.totals.reasoning, 6);
});

test('A malformed path in one log tree does not block healthy sessions or leak local paths', async t => {
  const { cn, service, log } = await fixture(t);
  await log(cn, 'projects/p/shared.jsonl', jsonl(step('ok', 1)));
  await log(cn, 'sessions', 'not a directory');
  const partial = await service.getStats({ source: 'workbuddy' });
  assert.equal(partial.totals.total, 120);
  assert.ok(partial.indexing.error);
  assert.doesNotMatch(JSON.stringify(partial), /token-stats-wb-/);
  await rm(join(cn, 'sessions'));
  const recovered = await service.getStats({ source: 'workbuddy' });
  assert.equal(recovered.totals.total, 120);
  assert.equal(recovered.indexing.error, null);
});

test('WorkBuddy supports separate raw cache reads and writes, including cache-only requests', async t => {
  const { intl, service, log } = await fixture(t);
  await log(intl, 'projects/p/raw.jsonl', jsonl(
    { type: 'message', role: 'assistant', timestamp,
      providerData: { rawUsage: { input_tokens: 5, output_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 20 } } },
    { type: 'assistant', timestamp, usage: { cache_read_input_tokens: 12, total_tokens: 12 } },
    { type: 'assistant', timestamp, usage: { input_tokens: 40, output_tokens: 10, cache_read_input_tokens: 15, cache_creation_input_tokens: 5 } },
  ));
  const data = await service.getStats({ source: 'workbuddy-ai' });
  assert.equal(data.totals.requests, 3);
  assert.equal(data.totals.input, 30);
  assert.equal(data.totals.cacheRead, 67);
  assert.equal(data.totals.cacheWrite, 25);
  assert.equal(data.totals.total, 135);
});
