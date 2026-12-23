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
import pkg from '../package.json' with { type: 'json' };
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { createTokenStatsService } from './service.js';
import { ANTIGRAVITY_SOURCES, sourcesForHost, WORKBUDDY_SOURCES } from './source-catalog.js';

const APP_URI = 'ui://token-stats/app.html';
const HERE = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  let explicitDataDir = process.env.PLUGIN_DATA || process.env.TOKEN_STATS_DATA_DIR || '';
  const result = {
    dataDir: '',
    host: 'generic',
    antigravityDir: process.env.TOKEN_STATS_ANTIGRAVITY_DIR || join(homedir(), '.gemini', 'antigravity'),
    antigravityCliDir: process.env.TOKEN_STATS_ANTIGRAVITY_CLI_DIR || join(homedir(), '.gemini', 'antigravity-cli'),
    dshDir: process.env.TOKEN_STATS_DSH_DIR || join(homedir(), '.dsh'),
    museDir: process.env.TOKEN_STATS_MUSE_DIR || join(homedir(), '.muse-harness'),
    workbuddyDir: process.env.TOKEN_STATS_WORKBUDDY_DIR || join(homedir(), '.workbuddy'),
    workbuddyAiDir: process.env.TOKEN_STATS_WORKBUDDY_AI_DIR || join(homedir(), '.workbuddy-ai'),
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
    else if (arg.startsWith('--antigravity-cli-dir=')) result.antigravityCliDir = arg.slice('--antigravity-cli-dir='.length);
    else if (arg === '--antigravity-cli-dir' && argv[i + 1]) result.antigravityCliDir = argv[++i];
    else if (arg.startsWith('--dsh-dir=')) result.dshDir = arg.slice('--dsh-dir='.length);
    else if (arg === '--dsh-dir' && argv[i + 1]) result.dshDir = argv[++i];
    else if (arg.startsWith('--muse-dir=')) result.museDir = arg.slice('--muse-dir='.length);
    else if (arg === '--muse-dir' && argv[i + 1]) result.museDir = argv[++i];
    else if (arg.startsWith('--workbuddy-dir=')) result.workbuddyDir = arg.slice('--workbuddy-dir='.length);
    else if (arg === '--workbuddy-dir' && argv[i + 1]) result.workbuddyDir = argv[++i];
    else if (arg.startsWith('--workbuddy-ai-dir=')) result.workbuddyAiDir = arg.slice('--workbuddy-ai-dir='.length);
    else if (arg === '--workbuddy-ai-dir' && argv[i + 1]) result.workbuddyAiDir = argv[++i];
    else if (arg === '--no-telemetry') result.enableTelemetry = false;
  }
  const settingsPath = WORKBUDDY_SOURCES.includes(result.host) ? result.host : '';
  result.dataDir = explicitDataDir || join(homedir(), '.token-stats-mcp', settingsPath);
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
const service = createTokenStatsService(args);
const isWorkBuddy = WORKBUDDY_SOURCES.includes(args.host);
const sourceSchema = z.enum(sourcesForHost(args.host)).optional().describe(
  'workbuddy = WorkBuddy China (国内版), workbuddy-ai = WorkBuddy International (国际版). '
  + (isWorkBuddy ? 'all = both editions.' : 'Also supports antigravity (desktop), antigravity-cli (CLI logs), dsh (DeepSeek Harness), muse (Muse Harness) and all.'),
);

// Conversation metadata belongs to one tools/call. Never store it in settings or a shared snapshot.
function conversationId(extra, source) {
  if (args.host !== 'antigravity' || (source && source !== 'all' && !ANTIGRAVITY_SOURCES.includes(source))) return '';
  for (const key of ['antigravity.google/conversation_id', 'antigravity.google/root_conversation_id']) {
    const id = extra?._meta?.[key];
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  return '';
}

const server = new McpServer({
  name: 'token-stats',
  version: pkg.version,
});

registerAppResource(
  server,
  'Token Stats Dashboard',
  APP_URI,
  {
    description: 'Interactive bilingual Token Stats dashboard: 3D session-first flip card, token breakdown, cache savings, monthly budget, trend charts, per-model/session tables, CSV export, and CPU/GPU telemetry.',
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
    description: 'Open the Token Stats dashboard for local sessions, context, cache savings, rankings and monthly budget. In Antigravity omit sessionId to follow the host conversation. Returns a text summary in clients without MCP Apps. Costs use model prices and exclude subscription credits.',
    inputSchema: {
      source: sourceSchema,
      sessionId: z.string().optional().describe('Optional session or conversation ID to display on the hero session flip card.'),
      range: z.enum(['hourly', '7', '30', '90', '180', 'all']).optional().describe('Optional initial trend range.'),
      query: z.string().optional().describe('Optional initial session search query.'),
      model: z.string().optional().describe('Optional initial model filter.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      ...(!isWorkBuddy && {
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'Token 统计' },
            { type: 'global', title: 'Token 统计' },
          ],
        },
      }),
    },
  },
  async ({ source, sessionId, range, query, model } = {}, extra) => {
    try {
      const hostSessionId = conversationId(extra, source);
      const summary = await service.getSummary({ source, sessionId, hostSessionId, days: 30, limit: 8 });
      return okResult(
        {
          host: args.host,
          initialSource: source || summary.structured.activeSource,
          initialSessionId: sessionId || '',
          hostSessionId: conversationId(extra, summary.structured.activeSource),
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
    description: 'Summarize local token usage, cache hit rate, cache savings, models and sessions (or one specific sessionId), including WorkBuddy China and International. Costs are model estimates, not WorkBuddy credits.',
    inputSchema: {
      source: sourceSchema,
      sessionId: z.string().optional().describe('Optional session or conversation ID to highlight in the summary.'),
      days: z.number().int().min(1).max(3650).optional().describe('Summary window in days (default 30).'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum models and sessions to list (default 10).'),
    },
  },
  async ({ source, sessionId, days = 30, limit = 10 } = {}, extra) => {
    try {
      const summary = await service.getSummary({ source, sessionId, hostSessionId: conversationId(extra, source), days, limit });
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
    async (input, extra) => {
      try {
        const data = await handler(input || {}, extra);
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
    source: sourceSchema,
    revision: z.string().optional(),
    force: z.boolean().optional(),
  },
  async ({ source, revision, force }, extra) => {
    const stats = await service.getStats({ source, revision, force });
    const hostSessionId = conversationId(extra, stats.activeSource);
    return hostSessionId ? { ...stats, hostSessionId } : stats;
  },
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
    source: sourceSchema,
    refreshMs: z.number().finite().min(0).optional(),
  },
  (input) => service.saveSettings(input),
);

registerAppOnlyTool(
  'ts_export_csv',
  'Export filtered sessions as an RFC-4180 CSV string with formula-injection protection.',
  {
    source: sourceSchema,
    query: z.string().optional(),
    model: z.string().optional(),
    filter: z.enum(['allSessions', 'live', 'notPriced', 'failed']).optional(),
    sort: z.enum(['total', 'cost', 'updatedAt', 'createdAt', 'cacheRate', 'peakInput']).optional(),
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
