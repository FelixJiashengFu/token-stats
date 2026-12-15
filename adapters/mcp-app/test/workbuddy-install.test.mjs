import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function sandbox(t) {
  const home = await mkdtemp(join(tmpdir(), 'token stats 测试-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const run = (...args) => promisify(execFile)(process.execPath, [resolve('dist/workbuddy.mjs'), ...args], { env });
  return { home, run };
}

test('WorkBuddy setup installs just the requested edition, preserves other connectors and starts without repo dependencies', async t => {
  const { home, run } = await sandbox(t);
  const intl = join(home, '.workbuddy-ai');
  const cn = join(home, '.workbuddy');
  const config = join(intl, 'mcp.json');
  const other = { command: 'example', args: ['keep this'], env: { EXAMPLE: 'private-test-value' } };
  const before = JSON.stringify({ mcpServers: { other }, extra: 123 });
  await mkdir(intl);
  await writeFile(config, before);
  const preview = await run('intl', '--print');
  assert.equal(await readFile(config, 'utf8'), before);
  assert.equal(existsSync(join(home, '.token-stats-mcp')), false);
  assert.match(preview.stdout, /--host=workbuddy-ai/);
  const { stdout } = await run('intl');
  assert.doesNotMatch(stdout, /private-test-value/);
  assert.equal(existsSync(cn), false);
  const installed = JSON.parse(await readFile(config, 'utf8'));
  assert.equal(installed.extra, 123);
  assert.deepEqual(installed.mcpServers.other, other);
  const backups = (await readdir(intl)).filter(file => file.startsWith('mcp.json.bak-'));
  assert.equal(backups.length, 1);
  assert.equal(await readFile(join(intl, backups[0]), 'utf8'), before);
  await run('intl');
  assert.equal((await readdir(intl)).length, 2);
  await run('cn');
  const chinese = JSON.parse(await readFile(join(cn, 'mcp.json'), 'utf8'));
  for (const [content, host] of [[installed, 'workbuddy-ai'], [chinese, 'workbuddy']]) {
    const server = content.mcpServers['token-stats'];
    assert.equal(server.type, 'stdio');
    assert.equal(server.args[1], '--host=' + host);
    assert.ok(server.args[0].startsWith(home));
    const client = new Client({ name: 'wb-setup-test', version: '1' });
    await client.connect(new StdioClientTransport({
      ...server, cwd: home, env: { HOME: home, USERPROFILE: home },
    }));
    try {
      const summary = await client.callTool({ name: 'get_token_stats_summary', arguments: {} });
      assert.equal(summary.structuredContent.activeSource, host);
      assert.equal(summary.structuredContent.totals.total, 0);
      const res = await client.readResource({ uri: 'ui://token-stats/app.html' });
      assert.match(res.contents[0].text, /<title>Token Stats/);
    } finally {
      await client.close();
    }
  }
});

test('WorkBuddy setup does not overwrite invalid config or a different server with the same name', async t => {
  const { home, run } = await sandbox(t);
  await assert.rejects(run('unknown'), /cn.*intl/);
  const dir = join(home, '.workbuddy');
  const config = join(dir, 'mcp.json');
  await mkdir(dir);
  for (const before of ['{broken', '{"mcpServers":[]}', '{"mcpServers":{"token-stats":{"url":"https://example.test"}}}']) {
    await writeFile(config, before);
    await assert.rejects(run('cn'), /mcp.json/);
    assert.equal(await readFile(config, 'utf8'), before);
    assert.deepEqual(await readdir(dir), ['mcp.json']);
  }
});
