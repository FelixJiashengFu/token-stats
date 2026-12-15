/**
 * WorkBuddy and WorkBuddy AI store JSONL transcripts under separate homes.
 * Keep only usage, timestamps and explicit session metadata in memory.
 */
import { existsSync } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import { createSessionState, foldEvent } from '../../../stats-core.js';
import { priceSample } from '../../../stats-pricing.js';

const LOG_DIRS = ['projects', 'sessions'];
const inputFields = ['input_tokens', 'inputTokens', 'prompt_tokens', 'promptTokens'];
const outputFields = ['output_tokens', 'outputTokens', 'completion_tokens', 'completionTokens'];
const readFields = [
  'cache_read_input_tokens', 'cacheReadInputTokens', 'cacheReadTokens', 'cache_read_tokens',
  'cached_tokens', 'cachedTokens', 'prompt_cache_hit_tokens', 'cacheRead',
];
const writeFields = [
  'cache_creation_input_tokens', 'cacheCreationInputTokens', 'cacheWriteTokens',
  'cache_write_tokens', 'prompt_cache_write_tokens', 'cacheWrite',
];
const reasoningFields = ['reasoning_tokens', 'reasoningTokens', 'completion_thinking_tokens', 'thinking_tokens'];

function count(objects, keys) {
  for (const obj of objects) {
    for (const key of keys) {
      const raw = obj?.[key];
      const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
      if (Number.isSafeInteger(n) && n >= 0) return n;
    }
  }
}

function detailCount(objects, fields, details) {
  for (const obj of objects) {
    const direct = count([obj], fields);
    if (direct) return direct;
    for (const key of details) {
      const detail = obj[key];
      if (!detail) continue;
      const n = Array.isArray(detail)
        ? detail.reduce((sum, part) => sum + (count([part], fields) ?? 0), 0)
        : count([detail], fields);
      if (n) return n;
    }
  }
  return 0;
}

function usageOf(row, provider) {
  // These are overlapping representations of ONE request. Details such as
  // reasoning and cache writes may only appear in the provider's raw record.
  const records = [row.message?.usage, provider.usage, row.usage, provider.rawUsage, row.rawUsage]
    .filter(u => u && typeof u === 'object');
  if (!records.length) return null;
  const input = count(records, inputFields) ?? 0;
  const outputTokens = count(records, outputFields) ?? 0;
  const total = count(records, ['total_tokens', 'totalTokens']);
  const inputDetails = ['inputTokensDetails', 'input_tokens_details', 'prompt_tokens_details'];
  const read = detailCount(records, readFields, inputDetails);
  const write = detailCount(records, writeFields, inputDetails);
  const reasoning = detailCount(records, reasoningFields,
    ['outputTokensDetails', 'output_tokens_details', 'completion_tokens_details']);

  // WorkBuddy normally includes hits in input. The reported total distinguishes
  // providers that instead count cache writes or both cache buckets separately.
  const rawOnly = records[0] === provider.rawUsage || records[0] === row.rawUsage;
  let prompt = input + write;
  if (total === input + outputTokens) prompt = input;
  else if (total === input + read + write + outputTokens
    || (total == null && rawOnly && records[0].input_tokens != null && records[0].cache_read_input_tokens != null)) {
    prompt = input + read + write;
  }
  if (!prompt && !outputTokens) return null;
  const cacheReadTokens = Math.min(read, prompt);
  const cacheWriteTokens = Math.min(write, prompt - cacheReadTokens);
  return {
    inputTokens: prompt - cacheReadTokens - cacheWriteTokens, outputTokens,
    cacheReadTokens, cacheWriteTokens, reasoningTokens: Math.min(reasoning, outputTokens),
  };
}

function text(value, limit = 160) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';
}

function timeMs(raw) {
  const n = typeof raw === 'string' && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 8.64e15) return 0;
  return n < 1e11 ? n * 1000 : n;
}

function sampleKey(row, provider, line, time) {
  // One conversationRequestId/traceId spans many tool steps. Never use it alone.
  const messageId = provider.messageId || row.message?.id;
  if (messageId) return JSON.stringify(['message', messageId, provider.stepSeq]);
  const turn = provider.conversationRequestId || provider.traceId;
  if (turn && provider.stepSeq != null) return JSON.stringify(['step', turn, provider.stepSeq]);
  return row.id ? 'id:' + row.id : 'line:' + line + ':' + time;
}

async function readLog(path, info) {
  const samples = new Map();
  const users = new Set();
  let id, title, createdAt = 0, lastActivityAt = 0, line = 0;
  const file = await open(path, 'r');
  try {
    for await (const raw of file.readLines({ end: info.size - 1 })) {
      line++;
      let row;
      try { row = JSON.parse(raw); } catch { continue; } // includes an unfinished last line
      if (!row || typeof row !== 'object') continue;
      const provider = row.providerData ?? row.message?.providerData ?? {};
      const role = row.role ?? row.message?.role ?? row.type;
      const time = timeMs(row.timestamp ?? row.created_at ?? row.createdAt ?? row.time);
      id ||= text(row.sessionId ?? row.session_id);
      if (time && (!createdAt || time < createdAt)) createdAt = time;
      lastActivityAt = Math.max(lastActivityAt, time);
      if (row.type === 'ai-title' || row.type === 'session-meta' || row.type === 'custom-title') {
        title = text(row.customTitle ?? row.aiTitle ?? row.meta?.['codebuddy.ai/sessionTitle'] ?? row.title) || title;
      } else if (role === 'user') {
        if (!provider.skipRun && !provider.isMeta && !provider.isSummary && !provider.isCompactInternal) {
          users.add(row.id ?? provider.conversationRequestId ?? ('line:' + line + ':' + time));
        }
      } else if (role === 'assistant' || role === 'message' || row.type === 'function_call') {
        const usage = usageOf(row, provider);
        if (!usage) continue;
        const model = text(provider.model) || text(row.message?.model) || text(row.model)
          || text(provider.requestModelId) || text(provider.requestModelName) || 'unknown';
        samples.set(sampleKey(row, provider, line, time), { time: time || Math.floor(info.mtimeMs), model, usage });
      }
    }
  } finally {
    await file.close();
  }
  const stem = basename(path, '.jsonl');
  id ||= ['session', 'transcript', 'messages'].includes(stem) ? basename(dirname(path)) : stem;
  return { id, title, createdAt, lastActivityAt, users, samples };
}

function buildSession(id, parts, source) {
  const state = createSessionState({ id }, priceSample);
  state.source = source;
  const users = new Set();
  const samples = new Map();
  for (const part of parts) {
    const { log, info } = part;
    const created = log.createdAt || Math.floor(info.birthtimeMs || info.mtimeMs);
    if (!state.createdAt || created < state.createdAt) state.createdAt = created;
    state.lastActivityAt = Math.max(state.lastActivityAt, log.lastActivityAt || Math.floor(info.mtimeMs));
    state.title = log.title || state.title;
    if (part.error) state.error = 'Session read failed';
    for (const key of log.users) users.add(key);
    for (const [key, sample] of log.samples) samples.set(key, sample);
  }
  state.userMessages = state.turns = users.size;
  for (const { time, model, usage } of samples.values()) {
    foldEvent(state, { type: 'assistant/message', time, data: { message: { source: { model } }, usage } });
  }
  state.complete = !state.error;
  return state;
}

async function findLogs(dir, files, depth = 0) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  for (const ent of entries) {
    if (ent.name.startsWith('.') || ent.name === 'subagents') continue;
    const path = join(dir, ent.name);
    if (ent.isDirectory() && depth < 6) await findLogs(path, files, depth + 1);
    else if (ent.isFile() && ent.name.endsWith('.jsonl')) files.add(path);
  }
}

export class WorkBuddyScanner {
  constructor(rootDir, sourceId) {
    this.rootDir = rootDir;
    this.sourceId = sourceId;
    this.files = new Map();
    this.cache = new Map();
    this.version = 0;
    this.totalListed = 0;
    this.indexingDone = false;
    this.indexingStartedAt = Date.now();
    this.lastRefreshAt = 0;
    this.lastError = null;
  }

  exists() {
    return Boolean(this.rootDir) && LOG_DIRS.some(dir => existsSync(join(this.rootDir, dir)));
  }

  async refresh() {
    const paths = new Set();
    const files = new Map();
    const groups = new Map();
    try {
      let listingError = null;
      if (this.rootDir) {
        for (const dir of LOG_DIRS) {
          const tree = join(this.rootDir, dir);
          try {
            await findLogs(tree, paths);
          } catch {
            // A locked tree must not erase its last good counters or hide the other tree.
            listingError = 'Session listing failed';
            for (const path of this.files.keys()) {
              if (path.startsWith(tree + sep)) paths.add(path);
            }
          }
        }
      }
      // Re-read changed files only. Replaying a changed file also handles
      // truncation, in-place edits, and a previously incomplete JSON line.
      for (const path of [...paths].sort()) {
        const prev = this.files.get(path);
        let part = prev;
        try {
          const info = await stat(path);
          if (!info.isFile() || !info.size) continue;
          if (!prev || prev.error || prev.info.size !== info.size || prev.info.mtimeMs !== info.mtimeMs
            || prev.info.ino !== info.ino || prev.info.ctimeMs !== info.ctimeMs) {
            part = { info, log: await readLog(path, info) };
          }
        } catch (err) {
          if (err.code === 'ENOENT') continue;
          if (!prev) {
            listingError = 'Session read failed';
            continue;
          }
          part = { ...prev, error: true };
        }
        files.set(path, part);
        const log = part.log;
        if (!log.samples.size && !log.users.size && !log.title) continue;
        if (!groups.has(log.id)) groups.set(log.id, []);
        groups.get(log.id).push(part);
      }
      const next = new Map();
      let changed = groups.size !== this.cache.size;
      for (const [id, parts] of groups) {
        const prev = this.cache.get(id);
        const same = prev?.parts.length === parts.length && parts.every((p, i) => prev.parts[i] === p);
        const state = same ? prev.state : buildSession(id, parts, this.sourceId);
        const live = Date.now() - state.lastActivityAt < 30_000;
        if (!same || state.live !== live) {
          state.live = live;
          state._rev = this.version + 1;
          changed = true;
        }
        next.set(id, { state, parts });
      }
      this.files = files;
      this.cache = next;
      this.totalListed = next.size;
      this.indexingDone = true;
      this.lastError = listingError;
      if (changed) this.version++;
      return changed;
    } catch {
      this.lastError = 'Session listing failed';
      return false;
    } finally {
      this.lastRefreshAt = Date.now();
    }
  }

  getStates() {
    return Array.from(this.cache.values(), entry => entry.state);
  }

  getFailedCount() {
    return this.getStates().filter(state => state.error).length;
  }
}
