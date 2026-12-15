// Built alongside server.mjs and app.html. No npm dependencies are needed at install time.
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

async function replaceFile(path, content) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, content, { flag: 'wx', mode: 0o600 });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

async function nodeCommand() {
  // Prefer a stable Homebrew symlink when it resolves to this exact Node.
  if (process.platform === 'darwin') {
    for (const path of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
      if (await realpath(path).catch(() => null) === process.execPath) return path;
    }
  }
  return process.execPath;
}

async function install([edition, option, ...rest]) {
  if (!['cn', 'intl'].includes(edition) || (option && option !== '--print') || rest.length) {
    throw new Error('Usage: node workbuddy.mjs <cn|intl> [--print]');
  }
  const host = edition === 'cn' ? 'workbuddy' : 'workbuddy-ai';
  const root = join(homedir(), '.' + host);
  const path = join(root, 'mcp.json');
  const target = join(homedir(), '.token-stats-mcp', host, 'bin');
  const server = {
    type: 'stdio',
    command: await nodeCommand(),
    args: [join(option === '--print' ? here : target, 'server.mjs'), '--host=' + host],
  };
  if (option === '--print') {
    console.log(JSON.stringify({ mcpServers: { 'token-stats': server } }, null, 2));
    return;
  }

  let original;
  try {
    if (!(await lstat(path)).isFile()) throw new Error('Expected a regular file at ' + path);
    original = await readFile(path, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  let config;
  try {
    config = original === undefined ? {} : JSON.parse(original.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid JSON in ' + path);
  }
  if (!isObject(config) || ('mcpServers' in config && !isObject(config.mcpServers))) {
    throw new Error('Unexpected format in ' + path);
  }
  const servers = config.mcpServers ??= {};
  const previous = servers['token-stats'];
  if (previous !== undefined && (previous?.args?.[0] !== server.args[0] || previous?.args?.[1] !== server.args[1])) {
    throw new Error('A different token-stats connector already exists in ' + path);
  }

  const files = await Promise.all(['server.mjs', 'app.html'].map(async name => [name, await readFile(join(here, name))]));
  await mkdir(target, { recursive: true, mode: 0o700 });
  for (const [name, body] of files) await replaceFile(join(target, name), body);

  if (!previous || previous.command !== server.command) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (original !== undefined) {
      const backup = path + '.bak-' + Date.now();
      await writeFile(backup, original, { flag: 'wx', mode: 0o600 });
      console.log('Backup:', backup);
    }
    servers['token-stats'] = previous ? { ...previous, command: server.command } : server;
    await replaceFile(path, JSON.stringify(config, null, 2) + '\n');
  }
  console.log('Token Stats (' + host + ') installed. Reload the connector in WorkBuddy. Config:', path);
}

install(process.argv.slice(2)).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
