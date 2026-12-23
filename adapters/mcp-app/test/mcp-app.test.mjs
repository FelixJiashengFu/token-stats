import assert from 'node:assert/strict';
import { appendFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as zlib from 'node:zlib';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const zstdCompress = promisify(zlib.zstdCompress);
const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '..', 'dist');

async function setupFixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'ts-mcp-test-'));
  t.after(() => rm(base, { recursive: true, force: true }));

  const dataDir = join(base, 'data');
  const agyDir = join(base, 'antigravity');
  const dshDir = join(base, 'dsh');
  const museDir = join(base, 'muse');

  await mkdir(join(agyDir, 'brain', 'agy-conv-1', '.system_generated', 'logs'), { recursive: true });
  await mkdir(join(agyDir, 'brain', 'agy-conv-2', '.system_generated', 'logs'), { recursive: true });
  await mkdir(join(agyDir, 'brain', 'agy-conv-3', '.system_generated', 'logs'), { recursive: true });
  await mkdir(join(dshDir, 'sessions', 'ws1', 'dsh-sess-1'), { recursive: true });
  await mkdir(join(museDir, 'sessions', 'ws1', 'muse-sess-1'), { recursive: true });

  // 1. Antigravity SQLite conversation_summaries.db
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id text PRIMARY KEY,
      title text NOT NULL DEFAULT "",
      preview text NOT NULL DEFAULT "",
      step_count integer NOT NULL DEFAULT 0,
      last_modified_time datetime NOT NULL,
      workspace_uris text NOT NULL DEFAULT "",
      status text NOT NULL DEFAULT "",
      source text NOT NULL DEFAULT "",
      project_id text NOT NULL DEFAULT "",
      agent_name text NOT NULL DEFAULT "",
      parent_conversation_id text NOT NULL DEFAULT ""
    );
  `);
  const insert = db.prepare(`
    INSERT INTO conversation_summaries (conversation_id, title, preview, step_count, last_modified_time, status, agent_name, parent_conversation_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insert.run('agy-conv-1', '=SUM(1,2)', 'Preview 1', 4, '2026-12-14 20:00:00.000000+00:00', 'CASCADE_RUN_STATUS_RUNNING', '', '');
  insert.run('agy-conv-2', '', 'Research subagent run', 2, '2026-12-14 19:00:00.000000+00:00', 'CASCADE_RUN_STATUS_IDLE', 'research', 'agy-conv-1');
  insert.run('agy-conv-3', 'Baseline session', 'Preview 3', 2, '2026-12-14 17:00:00.000000+00:00', 'CASCADE_RUN_STATUS_IDLE', '', '');
  db.close();

  // 2. Antigravity transcripts (disjoint input_tokens + cache_read_tokens + output_tokens)
  const agyLines1 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-14T19:50:00Z' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-14T19:51:00Z',
      model: 'gemini-4-neon-xhigh',
      input_tokens: 1000,
      cache_read_tokens: 4000,
      output_tokens: 500,
    }),
    JSON.stringify({
      step_index: 2,
      type: 'CHECKPOINT',
      status: 'DONE',
      created_at: '2026-12-14T19:52:00Z',
      input_tokens: 200,
      cache_read_tokens: 300,
      output_tokens: 100,
    }),
  ].join('\n') + '\n';
  await writeFile(join(agyDir, 'brain', 'agy-conv-1', '.system_generated', 'logs', 'transcript.jsonl'), agyLines1, 'utf8');

  const agyLines2 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-14T18:50:00Z' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-14T18:51:00Z',
      model: 'gemini-4-hydrogen-xhigh',
      input_tokens: 300,
      cache_read_tokens: 700,
      output_tokens: 100,
    }),
  ].join('\n') + '\n';
  await writeFile(join(agyDir, 'brain', 'agy-conv-2', '.system_generated', 'logs', 'transcript.jsonl'), agyLines2, 'utf8');

  const agyLines3 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-14T16:50:00Z' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-14T16:51:00Z',
      model: 'gemini-4-neon-xhigh',
      input_tokens: 250,
      cache_read_tokens: 200,
      output_tokens: 50,
    }),
  ].join('\n') + '\n';
  await writeFile(join(agyDir, 'brain', 'agy-conv-3', '.system_generated', 'logs', 'transcript.jsonl'), agyLines3, 'utf8');

  // 3. DSH .jsonl.zstd compressed session log with inheritedEventCount: 1 (must be skipped)
  // Timestamp 2026-12-14T15:00:00Z is off-peak for DeepSeek (Mon 15:00 UTC -> CNY: input 1/M, cacheHit 0.02/M, output 4/M)
  const dshTime = Date.parse('2026-12-14T15:00:00Z');
  const dshLines = [
    JSON.stringify({
      type: 'session',
      version: 4,
      id: 'dsh-sess-1',
      createdAt: dshTime - 60_000,
      cwd: '/tmp/ws1',
      inheritedEventCount: 1,
    }),
    JSON.stringify({
      seq: 0,
      time: dshTime - 30_000,
      type: 'assistant/message',
      data: {
        turn: 0,
        step: 0,
        message: { source: { provider: 'deepseek', model: 'deepseek-flash' } },
        usage: { inputTokens: 999999, cacheReadTokens: 0, outputTokens: 0 },
      },
    }),
    JSON.stringify({ seq: 1, time: dshTime - 5000, type: 'session/title', data: { title: 'DSH 测试会话' } }),
    JSON.stringify({
      seq: 2,
      time: dshTime,
      type: 'assistant/message',
      data: {
        turn: 1,
        step: 0,
        message: { source: { provider: 'deepseek', model: 'deepseek-flash' } },
        usage: { inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 1_000_000 },
      },
    }),
  ].join('\n') + '\n';
  const compressed = await zstdCompress(Buffer.from(dshLines, 'utf8'));
  await writeFile(join(dshDir, 'sessions', 'ws1', 'dsh-sess-1', 'session.v4.jsonl.zstd'), compressed);

  // 4. Muse .jsonl session log
  const museTime = Date.parse('2026-12-14T16:00:00Z');
  const museLines = [
    JSON.stringify({ type: 'session', version: 4, id: 'muse-sess-1', createdAt: museTime, cwd: '/tmp/ws1' }),
    JSON.stringify({ seq: 0, time: museTime, type: 'session/title', data: { title: 'Muse 会话' } }),
    JSON.stringify({
      seq: 1,
      time: museTime,
      type: 'assistant/message',
      data: {
        turn: 1,
        step: 0,
        message: { source: { provider: 'meta', model: 'muse-ember-1.1' } },
        usage: { inputTokens: 500, cacheReadTokens: 1500, outputTokens: 250 },
      },
    }),
  ].join('\n') + '\n';
  await writeFile(join(museDir, 'sessions', 'ws1', 'muse-sess-1', 'session.v4.jsonl'), museLines, 'utf8');

  async function connectClient(host = 'antigravity') {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        join(DIST, 'server.mjs'),
        `--data-dir=${dataDir}`,
        '--host=' + host,
        '--workbuddy-dir', join(base, 'cn'),
        '--workbuddy-ai-dir=' + join(base, 'intl'),
        `--antigravity-dir=${agyDir}`,
        `--antigravity-cli-dir=${join(base, 'antigravity-cli')}`,
        `--dsh-dir=${dshDir}`,
        `--muse-dir=${museDir}`,
        '--no-telemetry',
      ],
    });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(transport);
    return client;
  }

  return { base, dataDir, agyDir, dshDir, museDir, connectClient };
}

test('MCP App initializes, exposes Antigravity entrypoints, aggregates multi-source logs, appends incrementally, persists settings, and exports safe CSV', async (t) => {
  const f = await setupFixture(t);
  const client = await f.connectClient();
  t.after(() => client.close().catch(() => {}));

  // 1. Tool metadata & resource check
  const tools = await client.listTools();
  const openTool = tools.tools.find((tool) => tool.name === 'open_token_stats');
  assert.ok(openTool, 'open_token_stats must be registered');
  assert.equal(openTool._meta?.ui?.resourceUri, 'ui://token-stats/app.html');
  assert.deepEqual(openTool._meta?.['com.google.antigravity/ui']?.entrypoints, [
    { type: 'aux_pane', title: 'Token 统计' },
    { type: 'global', title: 'Token 统计' },
  ]);

  const summaryTool = tools.tools.find((tool) => tool.name === 'get_token_stats_summary');
  assert.ok(summaryTool, 'get_token_stats_summary must be registered');

  const appOnlyNames = ['ts_get_stats', 'ts_get_settings', 'ts_save_settings', 'ts_export_csv'];
  for (const name of appOnlyNames) {
    const tool = tools.tools.find((item) => item.name === name);
    assert.ok(tool, `${name} must be registered`);
    assert.deepEqual(tool._meta?.ui?.visibility, ['app']);
  }

  const res = await client.readResource({ uri: 'ui://token-stats/app.html' });
  assert.equal(res.contents[0].mimeType, 'text/html;profile=mcp-app');
  const html = res.contents[0].text;
  assert.ok(html.length > 5000 && Buffer.byteLength(html, 'utf8') < 10 * 1024 * 1024);
  assert.equal(/<script\s+src=/i.test(html), false, 'app.html must have zero external script tags');

  // 2. open_token_stats with empty {} succeeds and stays compact (< 64 KB)
  const openRes = await client.callTool({ name: 'open_token_stats', arguments: {} });
  assert.equal(openRes.isError, undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(openRes), 'utf8') < 64 * 1024);
  assert.equal(openRes.structuredContent.initialSource, 'antigravity');

  // 3. Antigravity stats accuracy (1000+4000+500 + 200+300+100 + 300+700+100 + 250+200+50 = 7700)
  const agyStats = (await client.callTool({ name: 'ts_get_stats', arguments: { source: 'antigravity' } })).structuredContent;
  assert.equal(agyStats.totals.total, 7700);
  assert.equal(agyStats.totals.input, 1750);
  assert.equal(agyStats.totals.cacheRead, 5200);
  assert.equal(agyStats.totals.output, 750);
  assert.equal(agyStats.counts.sessions, 3);
  assert.equal(agyStats.counts.live, 1);
  assert.ok(agyStats.models.some((m) => m.model === 'antigravity/checkpoint' && m.total === 600));
  const conv2 = agyStats.sessions.find((s) => s.id === 'agy-conv-2');
  assert.equal(conv2.title, '[research] agy-conv');
  assert.ok(!JSON.stringify(agyStats).includes('Research subagent run'));

  // Conditional poll with same revision omits heavy arrays
  const unchangedRes = (await client.callTool({
    name: 'ts_get_stats',
    arguments: { source: 'antigravity', revision: agyStats.revision },
  })).structuredContent;
  assert.equal(unchangedRes.unchanged, true);
  assert.equal(unchangedRes.sessions, undefined);

  // 4. Incremental byte-range append on Antigravity transcript.jsonl
  await appendFile(
    join(f.agyDir, 'brain', 'agy-conv-1', '.system_generated', 'logs', 'transcript.jsonl'),
    `${JSON.stringify({
      step_index: 3,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-14T19:53:00Z',
      model: 'gemini-4-neon-xhigh',
      input_tokens: 500,
      cache_read_tokens: 200,
      output_tokens: 100,
    })}\n`,
    'utf8',
  );
  const deltaRes = (await client.callTool({
    name: 'ts_get_stats',
    arguments: { source: 'antigravity', revision: agyStats.revision },
  })).structuredContent;
  assert.equal(deltaRes.totals.total, 8500);
  assert.equal(deltaRes.changes.base, agyStats.revision);
  assert.equal(deltaRes.changes.upsert.length, 1);
  assert.equal(deltaRes.changes.upsert[0].id, 'agy-conv-1');
  assert.equal(deltaRes.changes.upsert[0].total, 6900);

  // 5. DSH .zstd decompression, inheritedEventCount skip, and official off-peak CNY pricing (1 + 4 = 5 CNY)
  const dshStats = (await client.callTool({ name: 'ts_get_stats', arguments: { source: 'dsh' } })).structuredContent;
  assert.equal(dshStats.totals.total, 2_000_000);
  assert.equal(dshStats.totals.cny, 5);
  assert.equal(dshStats.sessions[0].title, 'DSH 测试会话');

  // 6. Muse & All aggregation
  const museStats = (await client.callTool({ name: 'ts_get_stats', arguments: { source: 'muse' } })).structuredContent;
  assert.equal(museStats.totals.total, 2250);

  const allStats = (await client.callTool({ name: 'ts_get_stats', arguments: { source: 'all' } })).structuredContent;
  assert.equal(allStats.counts.sessions, 5);
  assert.equal(allStats.totals.total, 8500 + 2_000_000 + 2250);

  // 7. CSV export formula-injection protection
  const csvRes = (await client.callTool({
    name: 'ts_export_csv',
    arguments: { source: 'antigravity', lang: 'en' },
  })).structuredContent;
  assert.ok(csvRes.csv.startsWith('\uFEFF'));
  assert.ok(csvRes.csv.includes("'=SUM(1,2)"));

  // 8. Settings validation & persistence across restart
  const badSave = await client.callTool({
    name: 'ts_save_settings',
    arguments: {
      mode: 'custom',
      currency: '$',
      budget: -5,
      prices: { '*': { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 2 } },
    },
  });
  assert.equal(badSave.isError, true);

  const goodSave = await client.callTool({
    name: 'ts_save_settings',
    arguments: {
      mode: 'custom',
      currency: '¥',
      budget: 120,
      prices: { '*': { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 2 } },
      source: 'all',
      refreshMs: 5000,
    },
  });
  assert.equal(goodSave.isError, undefined);
  assert.equal(goodSave.structuredContent.budget, 120);
  assert.equal(goodSave.structuredContent.currency, '¥');
  assert.equal(goodSave.structuredContent.source, 'all');

  const settingsDisk = JSON.parse(await readFile(join(f.dataDir, 'settings.json'), 'utf8'));
  assert.equal(settingsDisk.budget, 120);

  // Reconnect fresh server and confirm persisted settings load cleanly
  await client.close();
  const client2 = await f.connectClient();
  t.after(() => client2.close().catch(() => {}));
  const reloaded = (await client2.callTool({ name: 'ts_get_settings', arguments: {} })).structuredContent;
  assert.equal(reloaded.budget, 120);
  assert.equal(reloaded.source, 'all');

  // 9. Model summary tool (including explicit sessionId focus)
  const summaryRes = await client2.callTool({
    name: 'get_token_stats_summary',
    arguments: { source: 'all', sessionId: 'agy-conv-1', days: 30, limit: 5 },
  });
  assert.equal(summaryRes.isError, undefined);
  assert.match(summaryRes.content[0].text, /Token Stats/);
  assert.match(summaryRes.content[0].text, /当前聚焦会话/);
  assert.equal(summaryRes.structuredContent.focusedSession?.id, 'agy-conv-1');
  assert.equal(summaryRes.structuredContent.focusedSession?.peakInput, 5000);
  assert.equal(summaryRes.structuredContent.focusedSession?.lastInput, 700);

  const openFocused = await client2.callTool({
    name: 'open_token_stats',
    arguments: { source: 'antigravity', sessionId: 'agy-conv-2' },
  });
  assert.equal(openFocused.isError, undefined);
  assert.equal(openFocused.structuredContent.initialSessionId, 'agy-conv-2');
  assert.equal(openFocused.structuredContent.summary.focusedSession?.id, 'agy-conv-2');
});

test('Antigravity passes per-call conversation IDs without leaking focus to a different pane or source', async (t) => {
  const f = await setupFixture(t);
  const client = await f.connectClient();
  t.after(() => client.close());
  const current = { 'antigravity.google/conversation_id': 'agy-conv-2', 'antigravity.google/root_conversation_id': 'agy-conv-1' };
  const call = async (name, args = {}, _meta) => {
    const result = await client.callTool({ name, arguments: args, _meta });
    assert.ok(!result.isError, result.content[0].text.slice(0, 100));
    return result.structuredContent;
  };
  const opened = await call('open_token_stats', {}, current);
  assert.equal(opened.hostSessionId, 'agy-conv-2');
  assert.equal(opened.summary.focusedSession.id, 'agy-conv-2');
  const summary = await call('get_token_stats_summary', {}, { 'antigravity.google/root_conversation_id': 'agy-conv-1' });
  assert.equal(summary.focusedSession.id, 'agy-conv-1');
  assert.equal((await call('open_token_stats', { sessionId: 'agy-conv-3' }, current)).summary.focusedSession.id, 'agy-conv-3');
  assert.equal((await call('open_token_stats')).summary.focusedSession, null);
  assert.equal((await call('open_token_stats', { source: 'muse' }, current)).hostSessionId, '');
  const dashboard = await call('ts_get_stats', {}, current);
  assert.equal(dashboard.hostSessionId, 'agy-conv-2');
  const refreshed = await call('ts_get_stats', { revision: dashboard.revision }, { 'antigravity.google/conversation_id': 'agy-conv-3' });
  assert.equal(refreshed.unchanged, true);
  assert.equal(refreshed.hostSessionId, 'agy-conv-3');
  assert.equal((await call('ts_get_stats', { revision: dashboard.revision })).hostSessionId, undefined);
  for (const sort of ['cacheRate', 'peakInput']) {
    const csv = await call('ts_export_csv', { sort });
    assert.equal(csv.rowCount, 3);
    assert.ok(csv.csv.includes('峰值上下文'));
  }
});

test('WorkBuddy stdio hosts default to their own edition, isolate other products and save the selected source', async (t) => {
  const f = await setupFixture(t);
  for (const [root, count] of [['cn', 10], ['intl', 20]]) {
    const dir = join(f.base, root, 'projects', 'sample');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'session-1.jsonl'), JSON.stringify({
      type: 'message', role: 'assistant', timestamp: Date.now(), sessionId: 'session-1',
      providerData: { model: 'demo', usage: { inputTokens: count, outputTokens: 1 } },
    }));
  }
  for (const [host, expected] of [['workbuddy', 11], ['workbuddy-ai', 21]]) {
    const client = await f.connectClient(host);
    t.after(() => client.close().catch(() => {}));
    const call = (name, args = {}) => client.callTool({ name, arguments: args });
    const open = await call('open_token_stats');
    assert.equal(open.structuredContent.initialSource, host);
    assert.equal(open.structuredContent.summary.totals.total, expected);
    assert.equal((await call('ts_get_settings')).structuredContent.source, host);
    assert.equal((await call('ts_get_stats')).structuredContent.activeSource, host);
    const both = (await call('get_token_stats_summary', { source: 'all' })).structuredContent;
    assert.deepEqual(both.sources.map(s => s.id), ['workbuddy', 'workbuddy-ai', 'all']);
    assert.equal(both.totals.total, 32);
    assert.equal((await call('ts_get_stats', { source: 'dsh' })).isError, true);
    const csv = await call('ts_export_csv', { source: 'workbuddy-ai' });
    assert.equal(csv.structuredContent.rowCount, 1);
    assert.match(csv.structuredContent.csv, /"workbuddy-ai"/);
    await client.close();
  }
  const client = await f.connectClient();
  t.after(() => client.close().catch(() => {}));
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const all = (await call('ts_get_stats', { source: 'all' })).structuredContent;
  assert.equal(all.counts.sessions, 7);
  assert.equal(all.totals.total, 7700 + 2_000_000 + 2250 + 32);
  const settings = (await call('ts_get_settings')).structuredContent;
  const save = await call('ts_save_settings', { ...settings, source: 'workbuddy-ai' });
  assert.equal(save.structuredContent.source, 'workbuddy-ai');
  await client.close();
  const next = await f.connectClient();
  t.after(() => next.close().catch(() => {}));
  const reloaded = await next.callTool({ name: 'open_token_stats', arguments: {} });
  assert.equal(reloaded.structuredContent.initialSource, 'workbuddy-ai');
});
