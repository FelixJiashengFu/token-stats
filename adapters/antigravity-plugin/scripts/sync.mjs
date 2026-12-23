import { cp, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = resolve(HERE, '..');
const MCP_DIST = resolve(PLUGIN_DIR, '..', 'mcp-app', 'dist');
const ROOT_ICON = resolve(PLUGIN_DIR, '..', '..', 'icon.svg');
const TARGET_LIVE = process.env.ANTIGRAVITY_PLUGIN_DIR
  || join(homedir(), '.gemini', 'config', 'plugins', 'token-stats');

await mkdir(join(PLUGIN_DIR, 'dist'), { recursive: true });
await mkdir(join(PLUGIN_DIR, 'assets'), { recursive: true });

for (const file of ['server.mjs', 'app.html']) {
  await cp(join(MCP_DIST, file), join(PLUGIN_DIR, 'dist', file), { force: true });
}
await cp(ROOT_ICON, join(PLUGIN_DIR, 'assets', 'logo.svg'), { force: true });

await mkdir(TARGET_LIVE, { recursive: true });
for (const item of ['mcp_config.json', 'assets', 'skills']) {
  await cp(join(PLUGIN_DIR, item), join(TARGET_LIVE, item), { recursive: true, force: true });
}
await mkdir(join(TARGET_LIVE, 'dist'), { recursive: true });
for (const file of ['app.html', 'server.mjs']) {
  try {
    await cp(join(PLUGIN_DIR, 'dist', file), join(TARGET_LIVE, 'dist', file), { force: true });
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      throw new Error(`Cannot replace ${file}. Close the Token Stats MCP server and rerun the sync.`, { cause: err });
    } else {
      throw err;
    }
  }
}

// Only advertise the new version after both runtime files have been copied.
await cp(join(PLUGIN_DIR, 'plugin.json'), join(TARGET_LIVE, 'plugin.json'), { force: true });
console.log(`Synced Antigravity plugin to ${PLUGIN_DIR} and ${TARGET_LIVE}`);
