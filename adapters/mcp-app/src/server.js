/**
 * MCP App (SEP-1865) stdio server for @jiashengfu/token-stats.
 * Exposes `open_token_stats` (with Antigravity aux_pane + global entrypoints),
 * `get_token_stats_summary`, and app-only `ts_*` tools over stdio JSON-RPC.
 * NEVER write non-protocol output to stdout.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { createTokenStatsService } from './service.js';

const APP_URI = 'ui://token-stats/app.html';
const HERE = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  let explicitDataDir = process.env.PLUGIN_DATA || process.env.TOKEN_STATS_DATA_DIR || '';
  const result = {
    dataDir: '',
    host: 'generic',
    antigravityDir: process.env.TOKEN_STATS_ANTIGRAVITY_DIR || join(homedir(), '.gemini', 'antigravity'),
    dshDir: process.env.TOKEN_STATS_DSH_DIR || join(homedir(), '.dsh'),
    museDir: process.env.TOKEN_STATS_MUSE_DIR || join(homedir(), '.muse-harness'),
    enableTelemetry: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--data-dir=')) explicitDataDir = arg.slice('--data-dir='.length);
    else if (arg === '--data-dir' && argv[i + 1]) explicitDataDir = argv[++i];
    else if (arg.startsWith('--host=')) result.host = arg.slice('--host='.length);
    else if (arg === '--host' && argv[i + 1]) result.host = argv[++i];
    else if (arg.startsWith('--antigravity-dir=')) result.antigravityDir = arg.slice('--antigravity-dir='.length);
    else if (arg === '--antigravity-dir' && argv[i + 1]) result.antigravityDir = argv[++i];
    else if (arg.startsWith('--dsh-dir=')) result.dshDir = arg.slice('--dsh-dir='.length);
    else if (arg === '--dsh-dir' && argv[i + 1]) result.dshDir = argv[++i];
    else if (arg.startsWith('--muse-dir=')) result.museDir = arg.slice('--muse-dir='.length);
    else if (arg === '--muse-dir' && argv[i + 1]) result.museDir = argv[++i];
    else if (arg === '--no-telemetry') result.enableTelemetry = false;
  }
  result.dataDir = explicitDataDir || join(homedir(), '.token-stats-mcp');
  return result;
}

function resolveAppHtmlPath() {
  const candidates = [
    process.env.TOKEN_STATS_APP_HTML,
    join(HERE, 'app.html'),
    resolve(HERE, '..', 'dist', 'app.html'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(`Token Stats app.html not found (checked: ${candidates.join(', ')})`);
}

function okResult(structuredContent, text) {
  return {
    content: [{ type: 'text', text: text ?? JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function errResult(err) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text', text: `Error: ${message}` }],
  };
}

const args = parseArgs(process.argv.slice(2));
const service = createTokenStatsService({
  dataDir: args.dataDir,
  antigravityDir: args.antigravityDir,
  dshDir: args.dshDir,
  museDir: args.museDir,
  enableTelemetry: args.enableTelemetry,
});

const server = new McpServer({
  name: 'token-stats',
  version: '1.9.0',
});

registerAppResource(
  server,
  'Token Stats Dashboard',
  APP_URI,
  {
    description: 'Interactive bilingual Token Stats dashboard: token breakdown, monthly budget, trend charts, per-model/session tables, CSV export, and CPU/GPU telemetry.',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await readFile(resolveAppHtmlPath(), 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  },
);

registerAppTool(
  server,
  'open_token_stats',
  {
    title: 'Token Stats · Token 统计',
    description: 'Open the interactive Token Stats dashboard to inspect real local token usage, cache hit rate, model cost estimates, monthly budget forecasts, session breakdown, CSV exports, and CPU/GPU telemetry.',
    inputSchema: {
      source: z.enum(['antigravity', 'dsh', 'muse', 'all']).optional().describe('Optional data source: antigravity, dsh (DeepSeek Harness), muse (Muse Harness), or all.'),
      range: z.enum(['hourly', '7', '30', '90', '180', 'all']).optional().describe('Optional initial trend range.'),
      query: z.string().optional().describe('Optional initial session search query.'),
      model: z.string().optional().describe('Optional initial model filter.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Token 统计', hideFloatingComposer: true },
          { type: 'global', title: 'Token 统计' },
        ],
      },
    },
  },
  async ({ source, range, query, model } = {}) => {
    try {
      const summary = await service.getSummary({ source, days: 30, limit: 8 });
      return okResult(
        {
          host: args.host,
          initialSource: source || summary.structured.activeSource,
          initialRange: range || '',
          initialQuery: query || '',
          initialModel: model || '',
          summary: summary.structured,
        },
        summary.markdown,
      );
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'get_token_stats_summary',
  {
    title: 'Get Token Stats Summary',
    description: 'Return a text and structured summary of real local token usage, cache hit rate, top models, and top sessions without opening the UI.',
    inputSchema: {
      source: z.enum(['antigravity', 'dsh', 'muse', 'all']).optional().describe('Data source: antigravity, dsh, muse, or all.'),
      days: z.number().int().min(1).max(3650).optional().describe('Summary window in days (default 30).'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum models and sessions to list (default 10).'),
    },
  },
  async ({ source, days = 30, limit = 10 } = {}) => {
    try {
      const summary = await service.getSummary({ source, days, limit });
      return okResult(summary.structured, summary.markdown);
    } catch (err) {
      return errResult(err);
    }
  },
);

function registerAppOnlyTool(name, description, inputSchema, handler) {
  registerAppTool(
    server,
    name,
    {
      title: name,
      description,
      inputSchema,
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['app'],
        },
      },
    },
    async (input) => {
      try {
        const data = await handler(input || {});
        return okResult(data);
      } catch (err) {
        return errResult(err);
      }
    },
  );
}

registerAppOnlyTool(
  'ts_get_stats',
  'Fetch full or incremental Token Stats payload for the UI.',
  {
    source: z.enum(['antigravity', 'dsh', 'muse', 'all']).optional(),
    revision: z.string().optional(),
    force: z.boolean().optional(),
  },
  ({ source, revision, force }) => service.getStats({ source, revision, force }),
);

registerAppOnlyTool(
  'ts_get_settings',
  'Load persisted Token Stats pricing and budget settings.',
  {},
  () => service.getSettings(),
);

const rateSchema = z.object({
  input: z.number().finite().min(0),
  cacheRead: z.number().finite().min(0),
  cacheWrite: z.number().finite().min(0),
  output: z.number().finite().min(0),
});

registerAppOnlyTool(
  'ts_save_settings',
  'Validate and persist Token Stats pricing, budget, source, and refresh settings.',
  {
    mode: z.enum(['official', 'custom']),
    currency: z.string().min(1).max(12),
    budget: z.number().finite().min(0),
    prices: z.record(z.string(), rateSchema),
    source: z.enum(['antigravity', 'dsh', 'muse', 'all']).optional(),
    refreshMs: z.number().finite().min(0).optional(),
  },
  (input) => service.saveSettings(input),
);

registerAppOnlyTool(
  'ts_export_csv',
  'Export filtered sessions as an RFC-4180 CSV string with formula-injection protection.',
  {
    source: z.enum(['antigravity', 'dsh', 'muse', 'all']).optional(),
    query: z.string().optional(),
    model: z.string().optional(),
    filter: z.enum(['allSessions', 'live', 'notPriced', 'failed']).optional(),
    sort: z.enum(['total', 'cost', 'updatedAt', 'createdAt']).optional(),
    lang: z.string().optional(),
  },
  (input) => service.exportCsv(input),
);

function shutdown() {
  service.dispose();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('close', () => {
  service.dispose();
});

const transport = new StdioServerTransport();
await server.connect(transport);
