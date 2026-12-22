// Real packaged server and UI, connected via the SDK bridge and isolated synthetic logs.
// Uses the root project's Playwright install. Run after npm run build.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { build } from 'esbuild';
import { chromium } from 'playwright';

test('embedded dashboard honors the WorkBuddy host, switches editions, exports, and labels the combined view', async t => {
  const base = await mkdtemp(join(tmpdir(), 'ts-wb-ui-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  for (const [root, title, inputTokens] of [['.workbuddy', '整理实验记录', 12000], ['.workbuddy-ai', 'Review dataset', 23000]]) {
    const dir = join(base, root, 'projects', 'demo');
    await mkdir(dir, { recursive: true });
    const rows = [
      { type: 'ai-title', aiTitle: title, sessionId: 'shared', timestamp: Date.now() },
      { type: 'message', role: 'assistant', sessionId: 'shared', timestamp: Date.now(),
        providerData: { model: 'deepseek-v4.1-flash', usage: { inputTokens, outputTokens: 400, cacheReadTokens: 7000 } } },
    ];
    await writeFile(join(dir, 'shared.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'));
  }
  const client = new Client({ name: 'ui-test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [resolve('dist/server.mjs'), '--host=workbuddy-ai', '--no-telemetry'],
    env: { HOME: base, USERPROFILE: base },
  }));
  t.after(() => client.close());
  const { contents } = await client.readResource({ uri: 'ui://token-stats/app.html' });
  const sdk = await build({
    entryPoints: ['@modelcontextprotocol/ext-apps/app-bridge'], bundle: true,
    write: false, platform: 'browser', format: 'iife', globalName: 'sdk',
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 880 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(6000);
  await page.setContent('<style>body{margin:0}iframe{width:100%;height:100vh;border:0;display:block}</style><iframe sandbox="allow-scripts allow-downloads"></iframe>');
  const calls = [];
  await page.exposeFunction('callServer', async params => {
    calls.push(params);
    return client.callTool(params);
  });
  await page.addScriptTag({ content: sdk.outputFiles[0].text });
  await page.evaluate(async html => {
    const frame = document.querySelector('iframe');
    const bridge = new window.sdk.AppBridge(null, { name: 'test', version: '1' },
      { serverTools: {} }, { hostContext: { locale: 'zh-CN', theme: 'light' } });
    bridge.oncalltool = params => window.callServer(params);
    await bridge.connect(new window.sdk.PostMessageTransport(frame.contentWindow, frame.contentWindow));
    frame.srcdoc = html;
    window.bridge = bridge;
  }, contents[0].text);
  const ui = page.frameLocator('iframe');
  const sources = ui.locator('.ts-source-switch');
  const active = sources.locator('[aria-pressed=true]');
  const total = ui.locator('.ts-totals .ts-large');
  await ui.locator('.ts-totals, [role=alert]').first().waitFor();
  assert.equal(await ui.locator('[role=alert]').count(), 0, JSON.stringify({ calls, errors }));
  assert.match(await active.innerText(), /WorkBuddy 国际版/);
  assert.equal(await total.innerText(), '23,400');
  // Live session appears on front face by default; clicking flips to Total tokens and back
  assert.equal(await ui.locator('.ts-flip-card.ts-flipped').count(), 0);
  assert.match(await ui.locator('.ts-flip-front h2').innerText(), /当前会话/);
  await ui.getByRole('button', { name: '总 Token', exact: true }).click();
  assert.equal(await ui.locator('.ts-flip-card.ts-flipped').count(), 1);
  assert.equal(await total.innerText(), '23,400');
  await ui.getByRole('button', { name: '当前会话', exact: true }).click();
  assert.equal(await ui.locator('.ts-flip-card.ts-flipped').count(), 0);
  assert.equal(await sources.getByRole('button').count(), 3);
  await sources.getByRole('button', { name: /WorkBuddy 国内版/ }).click();
  await ui.getByText('12,400', { exact: true }).first().waitFor();
  assert.match(await active.innerText(), /国内版/);
  await ui.getByRole('button', { name: '导出 CSV' }).click();
  await ui.getByRole('button', { name: '复制 CSV' }).waitFor();
  assert.equal(calls.find(call => call.name === 'ts_export_csv').arguments.source, 'workbuddy');
  await sources.getByRole('button', { name: /全部/ }).click();
  await ui.getByText('35,800', { exact: true }).first().waitFor();
  assert.equal(await ui.getByRole('button', { name: '复制 CSV' }).count(), 0);
  assert.deepEqual((await ui.locator('.ts-sessions .ts-badge').allTextContents()).sort(), ['WB CN', 'WB Intl']);
  // Focus one session from the combined table -> flips hero card into Session mode (23,400), click flips to 35,800, unpin restores combined total
  await ui.locator('.ts-focus-btn').first().click();
  assert.match(await ui.locator('.ts-flip-front h2').innerText(), /已选会话/);
  assert.equal(await total.innerText(), '23,400');
  await ui.getByRole('button', { name: '总 Token', exact: true }).click();
  assert.equal(await total.innerText(), '35,800');
  await ui.getByRole('button', { name: '已选会话', exact: true }).click();
  await ui.getByRole('button', { name: '回到当前', exact: true }).click();
  assert.equal(await total.innerText(), '35,800');
  // Cache-rate trend metric works cleanly
  await ui.getByRole('button', { name: '缓存率', exact: true }).click();
  assert.match(await ui.locator('.ts-range-summary strong').innerText(), /%/);
  await ui.getByRole('button', { name: 'Token', exact: true }).click();
  if (process.env.TS_SCREEN_DIR) await page.screenshot({ path: join(process.env.TS_SCREEN_DIR, 'wb-desktop.png') });
  await ui.getByRole('button', { name: 'EN', exact: true }).click();
  assert.match(await sources.innerText(), /WorkBuddy China/);
  assert.match(await sources.innerText(), /WorkBuddy International/);
  await page.setViewportSize({ width: 355, height: 760 });
  assert.ok(await ui.locator('.ts-root').evaluate(el => el.scrollWidth <= el.clientWidth));
  if (process.env.TS_SCREEN_DIR) await page.screenshot({ path: join(process.env.TS_SCREEN_DIR, 'wb-narrow.png') });
  assert.deepEqual(errors, []);
});
