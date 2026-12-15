import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(HERE, '..');
const DIST_DIR = join(PKG_DIR, 'dist');

await rm(DIST_DIR, { recursive: true, force: true });
await mkdir(DIST_DIR, { recursive: true });

// 1. Bundle browser UI into a single self-contained HTML file (< 10 MiB, zero external scripts).
const uiBundle = await build({
  entryPoints: [join(PKG_DIR, 'src', 'app-entry.js')],
  bundle: true,
  write: false,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2022'],
  jsx: 'automatic',
  nodePaths: [join(PKG_DIR, 'node_modules')],
  define: { 'process.env.NODE_ENV': '"production"' },
});

const jsCode = uiBundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = [
  '<!doctype html>',
  '<html lang="zh-CN">',
  '<head>',
  '  <meta charset="utf-8">',
  '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
  '  <title>Token Stats</title>',
  '  <style>html,body,#root{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}</style>',
  '</head>',
  '<body>',
  '  <div id="root"></div>',
  `  <script>${jsCode}</script>`,
  '</body>',
  '</html>',
].join('\n');

const htmlBytes = Buffer.byteLength(html, 'utf8');
if (htmlBytes >= 10 * 1024 * 1024) {
  throw new Error(`app.html exceeds 10 MiB limit (${htmlBytes} bytes)`);
}
if (/<script\s+src=/i.test(html)) {
  throw new Error('app.html must not contain external <script src=...> tags');
}

await writeFile(join(DIST_DIR, 'app.html'), html, 'utf8');

// 2. Bundle MCP stdio server into dist/server.mjs.
await build({
  entryPoints: [join(PKG_DIR, 'src', 'server.js')],
  bundle: true,
  outfile: join(DIST_DIR, 'server.mjs'),
  platform: 'node',
  format: 'esm',
  target: ['node22'],
  external: ['node:sqlite'],
  banner: {
    js: "import { createRequire as __tsCreateRequire } from 'node:module'; const require = __tsCreateRequire(import.meta.url);",
  },
});

await copyFile(join(HERE, 'workbuddy.mjs'), join(DIST_DIR, 'workbuddy.mjs'));

const htmlSizeKb = Math.round(htmlBytes / 1024);
const serverSizeKb = Math.round((await readFile(join(DIST_DIR, 'server.mjs'))).length / 1024);
console.log(`Built mcp-app dist/: app.html (${htmlSizeKb} KB), server.mjs (${serverSizeKb} KB)`);
