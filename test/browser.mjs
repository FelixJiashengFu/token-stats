// Isolated, deterministic Harness service and slot doubles. Never open real logs.
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { chromium } from 'playwright';
import { apply } from '../index.js';

process.env.TZ = 'UTC';
const now = Date.UTC(2026, 11, 14, 16, 23, 15);
Date.now = () => now;
const titles = ['整理光谱分析笔记', '前端组件性能分析', '论文检索与文献去重', '重构批量计算脚本', '排查数据导入异常',
  'Review API changes', '整理实验报告图表', '补充集成测试', 'Dashboard layout', '分子结构可视化'];
const routes = ['deepseek/deepseek-flash', 'deepseek/deepseek-v4-pro', 'google/gemini-3.8-flash', 'meta/muse-ember', 'google/gemini-3.5-flash-lite'];
function event(seq, time, model, scale) {
  const [provider, name] = model.split('/');
  return { type: 'assistant/message', seq, time, data: { turn: seq, step: 0,
    message: { source: { provider, model: name } },
    usage: { inputTokens: 4200 * scale, cacheReadTokens: 8400 * scale, outputTokens: 1700 * scale, reasoningTokens: 720 * scale } } };
}
const logs = new Map();
const records = Array.from({ length: 67 }, (_, i) => {
  const id = 'session-' + String(i + 1).padStart(3, '0');
  const age = i < 4 ? 0 : i === 66 ? 260 : (i * 13) % 56;
  const createdAt = now - 86400000 * age - 1000 * 3600 * (i % 13) - 3000000;
  const title = i === 65 ? '=SUM(1,2)' : titles[i % titles.length] + ' · ' + (i + 1);
  const events = [{ type: 'session/title', seq: 0, time: createdAt, data: { title } }];
  const n = 10 + ((i * 37) % 57);
  const model = routes[[0, 1, 0, 2, 0, 1, 0, 4, 2, 3][i % 10]];
  for (let j = 1; j <= n; j++) events.push(event(j, createdAt + j * 32000,
    i === 0 && j === 1 ? 'test/secondary' : model, 2 + (j * 11 + i * 5) % 13));
  logs.set(id, { events });
  return { header: { id, createdAt }, persisted: true };
});
const initial = records.slice();
const api = [];
const off = [];
let handler;
let online = true;
const live = { get seq() { return logs.get('session-001').events.length; } };
apply({
  webServer: { register(r) { handler = r.handler; } },
  sessions: { get(id) { return id === 'session-001' ? live : undefined; } },
  sessionQuery: { async listSessions() { return records; }, async readSession(id) { return logs.get(id); } },
  effect(fn) { off.push(fn()); },
});
for (let i = 0; i < records.length + 4; i++) await tick();
const browser = await chromium.launch();
const errors = [];

async function mount(language, width, dark, surface = 'main') {
  const page = await browser.newPage({ viewport: { width, height: 990 }, timezoneId: 'UTC', acceptDownloads: true });
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('503')) errors.push(m.text()); });
  await page.route('**/*', async route => {
    if (route.request().url() === 'http://localhost/') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="' + language +
        '"><head><title>Token Stats</title><style>body{margin:0;font-family:Segoe UI,Microsoft YaHei,sans-serif}main{height:100vh}' +
        (dark ? ':root{color-scheme:dark;--dsw-alias-bg-base:#11161e;--dsw-alias-bg-layer-1:#19212b;--dsw-alias-bg-layer-2:#253140;--dsw-alias-border-l1:#303d4e;--dsw-alias-border-l2:#435368;--dsw-alias-label-primary:#edf3fb;--dsw-alias-label-secondary:#a7b7cb;--dsw-alias-brand-primary:#70abff;--dsw-alias-state-error-primary:#ff929c}' : '') +
        '</style></head><body><main></main></body></html>' });
    }
    assert.equal(route.request().url(), 'http://localhost/token-stats/v1/stats');
    if (!online) return route.fulfill({ status: 503 });
    let body;
    await handler({ method: 'GET', headers: route.request().headers() }, {
      writeHead(status) { assert.equal(status, 200); }, end(value) { body = value; },
    });
    const result = JSON.parse(body);
    api.push(result);
    // Do not put machine-specific sample data in public screenshots.
    result.cpu = { now: { sysPct: 23, procPct: 4, cores: 8, loadavg: [1, 2, 1], procPctOfCore: 32,
      memSys: { used: 8 * 2 ** 30, total: 16 * 2 ** 30 }, memProc: { rss: 128 * 2 ** 20, heapUsed: 56 * 2 ** 20 },
      sysUptimeSec: 12000, procUptimeSec: 6000, platform: 'Test', node: 'test', pid: 1 },
    series: [{ sysPct: 6, procPct: 3 }, { sysPct: 23, procPct: 4 }] };
    await route.fulfill({ json: result });
  });
  await page.goto('http://localhost/');
  for (const script of ['react/umd/react.development.js', 'react-dom/umd/react-dom.development.js', 'axe-core/axe.min.js']) {
    await page.addScriptTag({ path: 'node_modules/' + script });
  }
  await page.evaluate(({ language, surface }) => {
    const components = {};
    const cleanup = [];
    const sessionSubs = new Set();
    let mainSessionId = null;
    const sessionsService = {
      list: {
        getSnapshot() {
          return { byId: mainSessionId ? { [mainSessionId]: { id: mainSessionId, retainedBy: { mainView: 1 } } } : {} };
        },
        subscribe(fn) { sessionSubs.add(fn); return () => sessionSubs.delete(fn); },
      },
    };
    window.setMainSession = id => {
      mainSessionId = id;
      for (const fn of sessionSubs) fn();
    };
    window.__ModuleLoader__ = {
      load(module) {
        const plugin = module.factory(name => { if (name === 'react') return window.React; });
        plugin.apply({
          locale: { getSnapshot: () => ({ active: language }) },
          slots: {
            inject(name, fn) { fn(); },
            register({ name }, component) { components[name] = component; return () => {}; },
          },
          get(name) {
            if (name === 'betterSidebar') return { registerTab(tab) { components.sidebar = tab.component; return () => {}; } };
            if (name === 'layout') return { selectPanel(id) { window.selected = id; } };
            if (name === 'sessions') return sessionsService;
          },
          effect(fn) { cleanup.push(fn()); },
          on() {},
        });
        const root = ReactDOM.createRoot(document.querySelector('main'));
        window.renderSurface = (key, props) => root.render(React.createElement(components[key], props));
        window.unmount = () => { root.unmount(); cleanup.forEach(fn => fn?.()); };
        window.renderSurface(surface);
      },
    };
  }, { language, surface });
  await page.addScriptTag({ path: 'client.js' });
  await page.waitForSelector('.ts-large');
  return page;
}

async function audit(page, label) {
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.ts-root,.ts-content,.ts-card,.ts-controls,.ts-toolbar,.ts-header'))
    .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, [], label + ' overflow ' + JSON.stringify(overflow));
  const issues = await page.evaluate(async () => (await axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  })).violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]));
  assert.deepEqual(issues, [], label + ' ' + JSON.stringify(issues));
}
const shots = process.env.TS_SHOTS;
try {
  const page = await mount('zh', 1240, true);
  const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const click = (name, scope) => btn(name, scope).click();
  if (shots) await page.screenshot({ path: shots + '/dashboard.png' });
  await page.getByLabel('自动刷新').selectOption('0');
  await audit(page, 'dark-session-front');
  // Active live session (session-001) is shown by default on front face; click flips to Total tokens
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 0);
  const sessionTotal = await page.locator('.ts-large').innerText();
  // Opening details inside the card must NOT flip the card
  await page.locator('.ts-flip-front summary').click();
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 0);
  await page.locator('.ts-flip-front summary').click();
  // Clicking the flip button rotates to the Total tokens back face
  await click('总 Token');
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 1);
  const allTotal = await page.locator('.ts-large').innerText();
  assert.notEqual(allTotal, sessionTotal);
  if (shots) {
    await page.waitForTimeout(560);
    await page.screenshot({ path: shots + '/dashboard-total.png' });
  }
  await audit(page, 'dark-total-back');
  // Clicking back flips to the session face
  await click('当前会话');
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 0);
  assert.equal(await page.locator('.ts-large').innerText(), sessionTotal);
  // Keyboard shortcut F flips smoothly
  await page.locator('.ts-flip-front .ts-flip-btn').focus();
  await page.keyboard.press('f');
  await page.locator('.ts-flip-card.ts-flipped').waitFor();
  await page.keyboard.press('f');
  await page.locator('.ts-flip-card.ts-flipped').waitFor({ state: 'detached' });
  // Host switching mainView session updates hero card and resets flip state
  await click('总 Token');
  await page.locator('.ts-flip-card.ts-flipped').waitFor();
  await page.evaluate(() => window.setMainSession('session-002'));
  await page.locator('.ts-flip-card.ts-flipped').waitFor({ state: 'detached' });
  await page.waitForFunction(() => /2/.test(document.querySelector('.ts-session-title')?.innerText || ''));
  await page.evaluate(() => window.setMainSession(null));
  await page.waitForFunction(expected => document.querySelector('.ts-large')?.innerText === expected, sessionTotal);

  await click('刷新');
  await page.waitForFunction(() => performance.getEntriesByType('resource')
    .filter(e => e.name.endsWith('/token-stats/v1/stats')).length >= 2);
  assert.equal(api.at(-1).unchanged, true);
  const before = await page.locator('.ts-large').innerText();
  const log = logs.get('session-001').events;
  log.push(event(log.length, now, routes[0], 10));
  await click('刷新');
  await page.waitForFunction(text => document.querySelector('.ts-large').innerText !== text, before);
  assert.equal(api.at(-1).changes.upsert.length, 1);
  await click('7天');
  assert.equal(await page.locator('.ts-bars i').count(), 7);
  await click('今日分时');
  assert.equal(await page.locator('.ts-bars i').count(), 24);
  const slider = page.getByRole('slider');
  await slider.press('Home');
  await slider.press('ArrowRight');
  assert.match(await slider.getAttribute('aria-valuetext'), /01:00/);
  await click('全部');
  assert.equal(await page.getByText('按月汇总').count(), 1);
  await click('估算成本');
  await click('缓存率');
  assert.match(await page.locator('.ts-range-summary strong').innerText(), /%/);
  await click('Token');
  await click('显示全部 (6)');
  await page.locator('.ts-models summary').first().click();
  await page.locator('.ts-models details[open]').waitFor();
  await page.locator('.ts-models details[open]').getByRole('button', { name: '查看相关会话' }).click();
  assert.notEqual(await page.getByLabel('按模型筛选').inputValue(), '');
  await page.getByLabel('按模型筛选').selectOption('');
  await click('收起');
  const rows = page.locator('tbody tr');
  assert.equal(await rows.count(), 15);
  // Focus a non-active session from the table onto the hero flip card, then unpin
  const focusBtn = page.locator('.ts-focus-btn').first();
  await focusBtn.click();
  assert.match(await page.locator('.ts-flip-front h2').innerText(), /已选会话/);
  await click('回到当前');
  assert.match(await page.locator('.ts-flip-front h2').innerText(), /当前会话/);
  await click('下一页');
  assert.match(await page.locator('.ts-pages').innerText(), /2 \/ 5/);
  const search = page.getByRole('searchbox');
  await search.fill('secondary');
  assert.equal(await rows.count(), 1);
  await rows.first().getByRole('button').first().click();
  assert.match(await page.locator('.ts-detail').innerText(), /test\/secondary/);
  await search.fill('not-a-real-session');
  await click('清除筛选');
  await page.getByLabel('筛选会话', { exact: true }).selectOption('live');
  assert.equal(await rows.count(), 1);
  await page.getByLabel('筛选会话', { exact: true }).selectOption('allSessions');
  await page.getByLabel('排序', { exact: true }).selectOption('peakInput');
  await page.getByLabel('排序', { exact: true }).selectOption('cacheRate');
  await page.getByLabel('排序', { exact: true }).selectOption('total');
  const dl = page.waitForEvent('download');
  await click('导出 CSV');
  const file = await dl;
  let csv = '';
  const stream = await file.createReadStream();
  stream.setEncoding('utf8');
  for await (const chunk of stream) csv += chunk;
  assert.equal(csv.split('\r\n').length, records.length + 1);
  assert.ok(csv.includes("'=SUM(1,2)"));
  assert.ok(!csv.includes('[object Object]'));
  await click('价格与预算设置');
  await click('自定义单价');
  const budget = page.locator('form input[type=number]').first();
  await budget.fill('0');
  const override = page.locator('.ts-prices').filter({ hasText: 'deepseek/deepseek-flash' });
  await click('单独设置', override);
  await override.getByLabel('输入(未缓存)').fill('5');
  assert.equal(await override.getByLabel('输出').inputValue(), '1.2');
  await click('保存');
  assert.ok(await page.getByText('未设预算').isVisible());
  const month = api.findLast(result => result.windows).windows.monthToDate;
  const expected = month.models.reduce((sum, m) => sum + (m.input * (m.model === routes[0] ? 5 : 0.3)
    + m.cacheRead * 0.03 + m.output * 1.2) / 1e6, 0);
  assert.equal(await page.locator('.ts-spend strong').innerText(), '$' + expected.toFixed(2));
  await click('价格与预算设置');
  await budget.fill('12');
  await click('取消');
  assert.ok(await page.getByText('未设预算').isVisible());
  online = false;
  await click('刷新');
  await page.getByRole('alert').waitFor();
  online = true;
  await click('重试');
  await page.getByRole('alert').waitFor({ state: 'detached' });
  await page.evaluate(() => window.renderSurface('sidebar', { sessionId: 'session-001' }));
  await page.setViewportSize({ width: 320, height: 920 });
  await btn('打开完整面板').waitFor();
  await click('打开完整面板');
  assert.equal(await page.evaluate(() => window.selected), 'token-stats');
  // Sidebar also defaults to session front and flips to Total tokens
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 0);
  if (shots) await page.screenshot({ path: shots + '/sidebar.png' });
  await audit(page, 'sidebar-front');
  await click('总 Token');
  assert.equal(await page.locator('.ts-flip-card.ts-flipped').count(), 1);
  await audit(page, 'sidebar-back');
  await page.evaluate(() => window.unmount());
  assert.equal(await page.locator('style[data-plugin]').count(), 0);
  await page.close();

  const en = await mount('en', 1440, false);
  for (const width of [1440, 1024, 768, 520, 375, 320]) {
    await en.setViewportSize({ width, height: 970 });
    if (shots) await en.screenshot({ path: shots + '/light-' + width + '.png' });
    await audit(en, 'light ' + width);
  }
  await en.getByRole('button', { name: 'Prices & budget' }).click();
  await en.locator('.ts-sources summary').click();
  assert.match(await en.locator('.ts-sources').innerText(), /Off-peak/);
  await en.getByRole('button', { name: 'Custom prices' }).click();
  await audit(en, 'mobile settings');
  await en.evaluate(() => { Storage.prototype.setItem = () => { throw Error('quota'); }; });
  await en.getByRole('button', { name: 'Save', exact: true }).click();
  await en.getByRole('alert').waitFor();
  assert.equal(await en.getByText('Saved', { exact: true }).count(), 0);
  await en.getByRole('button', { name: 'Cancel' }).click();
  await en.getByLabel('Auto-refresh').selectOption('3000');
  await en.evaluate(() => { document.querySelector('main').style.display = 'none'; });
  await en.waitForTimeout(150);
  const hidden = api.length;
  await en.waitForTimeout(3200);
  assert.equal(api.length, hidden, 'a hidden panel kept polling');
  const visibleRequest = en.waitForResponse('**/token-stats/v1/stats');
  await en.evaluate(() => { document.querySelector('main').style.display = ''; });
  await visibleRequest;
  records.length = 0;
  await en.getByRole('button', { name: 'Refresh', exact: true }).click();
  await en.getByText('No usage recorded yet').first().waitFor();
  await audit(en, 'empty');
  records.push(...initial);
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: 3D flip card, host session switch, focus/unpin, cache-rate trend, conditional refresh, updates, keyboard, sparse ranges, search, pagination, override, CSV, offline, sidebar, empty, WCAG, 320–1440px.');
} finally {
  await browser.close();
  off.forEach(dispose => dispose?.());
  if (errors.length) console.error(errors.slice(0, 4));
}
