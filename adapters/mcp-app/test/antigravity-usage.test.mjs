import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { buildAggregate } from '../../../stats-core.js';
import { AntigravityScanner } from '../src/sources.js';

async function fixture(t, source) {
  const root = await mkdtemp(join(tmpdir(), 'token-stats-agy-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'brain', 'conversation', '.system_generated', 'logs');
  await mkdir(dir, { recursive: true });
  return {
    root, dir, scan: new AntigravityScanner(root, source),
    transcript: join(dir, 'transcript.jsonl'),
    dbPath: join(root, 'conversation_summaries.db'),
  };
}

const user = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-01T15:00:00Z' };
const first = {
  type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-01T15:00:10Z',
  input_tokens: 20, cache_read_tokens: 400, output_tokens: 30, model: 'initial',
};
const second = {
  type: 'CHECKPOINT', step_index: 2, created_at: '2026-12-02T16:15:00Z',
  input_tokens: 200, output_tokens: 50,
};

function lines(...events) {
  return events.map(e => JSON.stringify(e)).join('\n') + '\n';
}

test('Antigravity CLI uses one transcript per conversation and replaces a full-file fallback', async (t) => {
  const { dir, transcript, scan } = await fixture(t, 'antigravity-cli');
  await writeFile(join(dir, 'transcript_full.jsonl'), lines(user, first));
  assert.equal(await scan.refresh(), true);
  assert.equal(scan.getStates()[0].source, 'antigravity-cli');
  assert.equal(scan.getStates()[0].requests, 1);
  assert.equal(scan.getStates()[0].peakInput, 420);
  await writeFile(transcript, lines(user, first, second));
  await scan.refresh();
  const [session] = scan.getStates();
  assert.equal(session.requests, 2);
  assert.equal(session.lastInput, 200);
  assert.equal(session.peakInput, 420);
  assert.equal(session.models.get('antigravity/checkpoint').requests, 1);
  assert.equal(await scan.refresh(), false);
});

test('corrections replace the same step across appends without losing other times, types or sessions', async t => {
  const { root, transcript, scan } = await fixture(t);
  const other = join(root, 'brain', 'another', '.system_generated', 'logs');
  await mkdir(other, { recursive: true });
  await writeFile(join(other, 'transcript.jsonl'), lines(user, first));
  await writeFile(transcript, lines(user, first, second));
  await scan.refresh();
  const oldRev = scan.cache.get('conversation').state._rev;
  await appendFile(transcript, lines(user, {
    ...first, input_tokens: '50', cache_read_tokens: 5, cache_write_tokens: 2, model: 'corrected',
    output_tokens: 10, reasoning_tokens: 6,
  }));
  await scan.refresh();
  const corrected = scan.cache.get('conversation').state;
  assert.ok(corrected._rev > oldRev);
  assert.equal(corrected.requests, 2);
  assert.equal(corrected.userMessages, 1);
  assert.equal(corrected.turns, 1);
  assert.equal(corrected.peakInput, 200);
  assert.equal(corrected.lastInput, 200);
  assert.equal(corrected.models.has('initial'), false);
  assert.deepEqual(corrected.buckets, { input: 250, output: 60, cacheRead: 5, cacheWrite: 2, reasoning: 6 });
  const totals = buildAggregate(scan.getStates(), Date.now());
  assert.equal(totals.totals.total, 767);
  assert.equal(totals.daily.length, 2);
  assert.equal(totals.daily[0].total, 517);
  assert.equal(totals.daily[1].total, 250);
  await appendFile(transcript, lines({ ...first, created_at: second.created_at }, { ...first, type: 'CHECKPOINT' }));
  await scan.refresh();
  assert.equal(scan.cache.get('conversation').state.requests, 4);
});

test('partial UTF-8 appends and complete lines without newline are folded once, corrupt rows are flagged', async t => {
  const { transcript, scan } = await fixture(t);
  const data = Buffer.from(JSON.stringify({ ...first, model: '测试' }));
  const cut = data.indexOf('测') + 1;
  await writeFile(transcript, data.subarray(0, cut));
  await scan.refresh();
  assert.equal(scan.getStates()[0].requests, 0);
  assert.equal(scan.getFailedCount(), 0);
  await appendFile(transcript, data.subarray(cut));
  await scan.refresh();
  assert.equal(scan.getStates()[0].models.get('测试').requests, 1);
  await appendFile(transcript, '\n' + lines(second));
  await scan.refresh();
  assert.equal(scan.getStates()[0].requests, 2);
  await appendFile(transcript, 'invalid\n');
  await scan.refresh();
  assert.equal(scan.getFailedCount(), 1);
  assert.equal(scan.getStates()[0].requests, 2);
});

test('same-size and growing replacements rebuild stale counters, live fallback expires without a write', async t => {
  const { transcript, scan } = await fixture(t);
  await writeFile(transcript, lines(first));
  await scan.refresh();
  assert.equal(scan.getStates()[0].live, true);
  t.mock.method(Date, 'now', () => scan.cache.get('conversation').mtimeMs + 60_000);
  assert.equal(await scan.refresh(), true);
  assert.equal(scan.getStates()[0].live, false);
  t.mock.restoreAll();
  await writeFile(transcript, lines({ ...first, input_tokens: 30 }));
  await utimes(transcript, 1_700_000_000, 1_700_000_000);
  await scan.refresh();
  assert.equal(scan.getStates()[0].buckets.input, 30);
  await writeFile(transcript, lines({ ...second, content: 'x'.repeat(8192) }));
  await scan.refresh();
  assert.equal(scan.getStates()[0].requests, 1);
  assert.equal(scan.getStates()[0].buckets.input, 200);
  await appendFile(transcript, lines(first));
  await scan.refresh();
  assert.equal(scan.getStates()[0].requests, 2);
  assert.equal(scan.getStates()[0].buckets.input, 220);
});

test('SQLite metadata follows WAL updates and checkpointed files without using private previews or creating sidecars', async t => {
  const { root, transcript, dbPath, scan } = await fixture(t);
  await writeFile(transcript, lines(user, first));
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA journal_mode=WAL");
    db.exec("CREATE TABLE conversation_summaries(conversation_id TEXT, title TEXT, preview TEXT, status TEXT)");
    db.exec("INSERT INTO conversation_summaries VALUES ('conversation', '', 'private prompt', 'CASCADE_RUN_STATUS_IDLE')");
    db.exec("INSERT INTO conversation_summaries VALUES ('other', 'missing log', '', 'CASCADE_RUN_STATUS_IDLE')");
    await scan.refresh();
    assert.equal(scan.getStates().length, 1);
    assert.equal(scan.getStates()[0].title, null);
    assert.equal(scan.getStates()[0].live, false);
    db.exec("UPDATE conversation_summaries SET title='Explicit title', status='CASCADE_RUN_STATUS_RUNNING'");
    await scan.refresh();
    assert.equal(scan.getStates()[0].title, 'Explicit title');
    assert.equal(scan.getStates()[0].live, true);
  } finally {
    db.close();
  }
  const files = await readdir(root);
  const fresh = new AntigravityScanner(root);
  await fresh.refresh();
  assert.equal(fresh.getStates()[0].title, 'Explicit title');
  assert.deepEqual(await readdir(root), files);
});
