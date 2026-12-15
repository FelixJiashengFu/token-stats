/**
 * Local session log scanners for Antigravity, DeepSeek Harness, and Muse Harness.
 * Reuses the root stats-core.js fold/aggregate engine and stats-pricing.js official price tables.
 */
import { existsSync } from 'node:fs';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import {
  createSessionState,
  foldEvent,
} from '../../../stats-core.js';
import { priceSample } from '../../../stats-pricing.js';

const zstdDecompress = typeof zlib.zstdDecompress === 'function'
  ? promisify(zlib.zstdDecompress)
  : null;

function parseSqliteTimestamp(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  // Normalize SQLite datetime like "2026-12-15 01:18:00.705621+00:00" to ISO-8601 ms.
  let s = raw.trim().replace(' ', 'T');
  s = s.replace(/(\.\d{3})\d+/, '$1');
  if (!/[Zz]|[+-]\d{2}(:?\d{2})?$/.test(s)) s += 'Z';
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanTitleText(text, maxLen) {
  if (typeof text !== 'string') return '';
  return text.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function splitUtf8LinesWithTail(buf) {
  const lines = [];
  let start = 0;
  let idx = buf.indexOf(0x0a, start);
  while (idx !== -1) {
    const slice = buf.subarray(start, idx);
    if (slice.length > 0) lines.push(slice.toString('utf8'));
    start = idx + 1;
    idx = buf.indexOf(0x0a, start);
  }
  return {
    lines,
    tail: start < buf.length ? Buffer.from(buf.subarray(start)) : Buffer.alloc(0),
  };
}

function hasAnyPositiveToken(ev) {
  const fields = [ev.input_tokens, ev.output_tokens, ev.cache_read_tokens, ev.cache_write_tokens];
  let anyFinite = false;
  let anyPositive = false;
  for (const v of fields) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      anyFinite = true;
      if (v > 0) anyPositive = true;
    }
  }
  return anyFinite && anyPositive;
}

export class AntigravityScanner {
  constructor(antigravityDir) {
    this.rootDir = antigravityDir;
    this.sourceId = 'antigravity';
    this.cache = new Map();
    this.version = 0;
    this.totalListed = 0;
    this.indexingDone = false;
    this.indexingStartedAt = Date.now();
    this.lastRefreshAt = 0;
    this.lastError = null;
  }

  exists() {
    return Boolean(this.rootDir) && (
      existsSync(join(this.rootDir, 'brain'))
      || existsSync(join(this.rootDir, 'conversation_summaries.db'))
    );
  }

  async readMetadata() {
    const map = new Map();
    const dbPath = join(this.rootDir, 'conversation_summaries.db');
    if (!existsSync(dbPath)) return map;
    let db;
    try {
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(dbPath, { readOnly: true });
      const rows = db.prepare(
        'SELECT conversation_id, title, preview, last_modified_time, status, parent_conversation_id, agent_name FROM conversation_summaries',
      ).all();
      for (const row of rows) {
        const id = row?.conversation_id;
        if (typeof id !== 'string' || !id) continue;
        const explicitTitle = cleanTitleText(row.title, 140);
        const preview = cleanTitleText(row.preview, 80);
        const agent = cleanTitleText(row.agent_name, 40);
        let title = explicitTitle || null;
        if (!title && agent) {
          title = `[${agent}] ${cleanTitleText(row.preview, 60) || id.slice(0, 8)}`;
        } else if (!title && preview) {
          title = preview;
        }
        const live = row.status === 'CASCADE_RUN_STATUS_RUNNING';
        const parent = typeof row.parent_conversation_id === 'string' && row.parent_conversation_id !== '';
        const lastModifiedMs = parseSqliteTimestamp(row.last_modified_time);
        const metaSig = `${title ?? ''}\0${live ? 1 : 0}\0${parent ? 1 : 0}\0${lastModifiedMs}`;
        map.set(id, { title, live, parent, lastModifiedMs, metaSig });
      }
    } catch {
      // Degrade gracefully if sqlite DB is missing, locked, or schema differs.
    } finally {
      try { db?.close(); } catch { /* ignore */ }
    }
    return map;
  }

  applyAntigravityLine(state, line, lineIdx) {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return;
    }
    if (!ev || typeof ev !== 'object') return;
    const parsedTs = typeof ev.created_at === 'string' ? Date.parse(ev.created_at) : 0;
    const ts = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : 0;
    if (ts > 0 && (state.createdAt === 0 || ts < state.createdAt)) {
      state.createdAt = ts;
    }
    if (ev.type === 'USER_INPUT') {
      foldEvent(state, { seq: lineIdx, time: ts, type: 'user/message', data: {} });
      foldEvent(state, { seq: lineIdx, time: ts, type: 'turn/start', data: {} });
      return;
    }
    if (hasAnyPositiveToken(ev)) {
      const model = typeof ev.model === 'string' && ev.model.trim()
        ? ev.model.trim()
        : (ev.type === 'CHECKPOINT' ? 'antigravity/checkpoint' : 'unknown');
      foldEvent(state, {
        seq: lineIdx,
        time: ts,
        type: 'assistant/message',
        data: {
          message: { source: { model } },
          usage: {
            inputTokens: ev.input_tokens ?? 0,
            cacheReadTokens: ev.cache_read_tokens ?? 0,
            cacheWriteTokens: ev.cache_write_tokens ?? 0,
            outputTokens: ev.output_tokens ?? 0,
            reasoningTokens: ev.reasoning_tokens ?? 0,
          },
        },
      });
    }
  }

  async refresh() {
    if (!this.rootDir) {
      this.indexingDone = true;
      this.lastRefreshAt = Date.now();
      return false;
    }
    const brainDir = join(this.rootDir, 'brain');
    if (!existsSync(brainDir)) {
      const hadEntries = this.cache.size > 0;
      this.cache.clear();
      this.totalListed = 0;
      this.indexingDone = true;
      this.lastRefreshAt = Date.now();
      this.lastError = null;
      if (hadEntries) this.version += 1;
      return hadEntries;
    }

    let changed = false;
    try {
      const metaMap = await this.readMetadata();
      const entries = await readdir(brainDir, { withFileTypes: true });
      const seen = new Set();
      let scannedInBatch = 0;

      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const id = ent.name;
        const transcriptPath = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
        let st;
        try {
          st = await stat(transcriptPath);
        } catch {
          continue;
        }
        if (!st.isFile()) continue;
        seen.add(id);

        const meta = metaMap.get(id) ?? null;
        const prev = this.cache.get(id);
        const fileUnchanged = Boolean(
          prev
          && prev.complete
          && prev.mtimeMs === st.mtimeMs
          && prev.size === st.size
          && prev.ino === st.ino,
        );

        if (fileUnchanged) {
          const nextSig = meta?.metaSig ?? '';
          if (prev.metaSig !== nextSig) {
            prev.metaSig = nextSig;
            prev.state.title = meta?.title ?? prev.state.title;
            prev.state.live = meta?.live ?? false;
            prev.state.parent = meta?.parent ?? false;
            if (meta?.lastModifiedMs && meta.lastModifiedMs > prev.state.lastActivityAt) {
              prev.state.lastActivityAt = meta.lastModifiedMs;
            }
            prev.state._rev = (prev.state._rev ?? 0) + 1;
            changed = true;
          }
          continue;
        }

        const canAppend = Boolean(
          prev
          && prev.complete
          && prev.ino === st.ino
          && st.size >= prev.byteOffset,
        );

        let entry;
        try {
          const state = canAppend
            ? prev.state
            : createSessionState(
              {
                id,
                createdAt: 0,
                cwd: '',
                parentSession: meta?.parent ? 'parent' : '',
                isSeeded: false,
              },
              priceSample,
            );
          state.source = this.sourceId;

          const startOffset = canAppend ? prev.byteOffset : 0;
          const prevTail = canAppend ? prev.pendingBytes : Buffer.alloc(0);
          let lineIdx = canAppend ? prev.lineCount : 0;

          let newBytes = Buffer.alloc(0);
          const bytesToRead = st.size - startOffset;
          if (bytesToRead > 0) {
            const fh = await open(transcriptPath, 'r');
            try {
              const buf = Buffer.allocUnsafe(bytesToRead);
              let readTotal = 0;
              while (readTotal < bytesToRead) {
                const { bytesRead } = await fh.read(buf, readTotal, bytesToRead - readTotal, startOffset + readTotal);
                if (bytesRead === 0) break;
                readTotal += bytesRead;
              }
              newBytes = readTotal === bytesToRead ? buf : buf.subarray(0, readTotal);
            } finally {
              await fh.close();
            }
          }

          const combined = prevTail.length > 0 ? Buffer.concat([prevTail, newBytes]) : newBytes;
          const { lines, tail } = splitUtf8LinesWithTail(combined);
          for (const line of lines) {
            this.applyAntigravityLine(state, line, lineIdx++);
          }

          let nextPending = tail;
          if (tail.length > 0) {
            // Handle trailing line without newline if it is already complete JSON.
            try {
              const tailStr = tail.toString('utf8');
              JSON.parse(tailStr);
              this.applyAntigravityLine(state, tailStr, lineIdx++);
              nextPending = Buffer.alloc(0);
            } catch {
              // Incomplete line mid-write; keep in pendingBytes until next append.
            }
          }

          if (state.createdAt === 0) {
            state.createdAt = Math.floor(st.birthtimeMs || st.mtimeMs || Date.now());
          }
          if (state.lastActivityAt === 0) {
            state.lastActivityAt = Math.floor(st.mtimeMs || state.createdAt);
          }
          if (meta) {
            state.title = meta.title ?? state.title;
            state.live = meta.live;
            state.parent = meta.parent;
            if (meta.lastModifiedMs > state.lastActivityAt) {
              state.lastActivityAt = meta.lastModifiedMs;
            }
          } else {
            state.live = (Date.now() - st.mtimeMs) < 30_000;
          }
          state.complete = true;
          state.error = null;
          state._rev = (prev?.state?._rev ?? 0) + 1;

          entry = {
            mtimeMs: st.mtimeMs,
            size: st.size,
            ino: st.ino,
            byteOffset: startOffset + newBytes.length,
            pendingBytes: nextPending,
            lineCount: lineIdx,
            metaSig: meta?.metaSig ?? '',
            complete: true,
            state,
          };
          changed = true;
        } catch {
          const fallback = prev?.state ?? createSessionState({ id, createdAt: Math.floor(st.mtimeMs || 0), cwd: '' }, priceSample);
          fallback.source = this.sourceId;
          fallback.error = 'Session read failed';
          fallback.complete = false;
          fallback._rev = (prev?.state?._rev ?? 0) + 1;
          entry = {
            mtimeMs: st.mtimeMs,
            size: st.size,
            ino: st.ino,
            byteOffset: prev?.byteOffset ?? 0,
            pendingBytes: prev?.pendingBytes ?? Buffer.alloc(0),
            lineCount: prev?.lineCount ?? 0,
            metaSig: meta?.metaSig ?? '',
            complete: false,
            state: fallback,
          };
          if (!prev || prev.complete) changed = true;
        }

        this.cache.set(id, entry);
        scannedInBatch += 1;
        if (scannedInBatch % 16 === 0) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      for (const id of [...this.cache.keys()]) {
        if (!seen.has(id)) {
          this.cache.delete(id);
          changed = true;
        }
      }
      this.totalListed = seen.size;
      this.indexingDone = true;
      this.lastRefreshAt = Date.now();
      this.lastError = null;
      if (changed) this.version += 1;
      return changed;
    } catch {
      this.lastError = 'Session listing failed';
      this.lastRefreshAt = Date.now();
      return false;
    }
  }

  getStates() {
    const out = [];
    for (const entry of this.cache.values()) out.push(entry.state);
    return out;
  }

  getFailedCount() {
    let n = 0;
    for (const entry of this.cache.values()) {
      if (entry.state.error) n += 1;
    }
    return n;
  }
}

export class HarnessDiskScanner {
  constructor(rootDir, sourceId) {
    this.rootDir = rootDir;
    this.sourceId = sourceId;
    this.cache = new Map(); // filePath -> { mtimeMs, size, complete, state }
    this.version = 0;
    this.totalListed = 0;
    this.indexingDone = false;
    this.indexingStartedAt = Date.now();
    this.lastRefreshAt = 0;
    this.lastError = null;
  }

  exists() {
    return Boolean(this.rootDir) && existsSync(join(this.rootDir, 'sessions'));
  }

  async findSessionFiles() {
    const sessionsDir = join(this.rootDir, 'sessions');
    if (!existsSync(sessionsDir)) return [];
    const results = [];
    async function walk(dir, depth) {
      if (depth > 3) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = join(dir, ent.name);
        if (ent.isDirectory()) {
          await walk(full, depth + 1);
        } else if (ent.isFile() && (ent.name.endsWith('.jsonl.zstd') || ent.name.endsWith('.jsonl'))) {
          results.push(full);
        }
      }
    }
    await walk(sessionsDir, 0);
    return results;
  }

  async refresh() {
    if (!this.rootDir || !existsSync(join(this.rootDir, 'sessions'))) {
      const hadEntries = this.cache.size > 0;
      this.cache.clear();
      this.totalListed = 0;
      this.indexingDone = true;
      this.lastRefreshAt = Date.now();
      this.lastError = null;
      if (hadEntries) this.version += 1;
      return hadEntries;
    }

    let changed = false;
    try {
      const files = await this.findSessionFiles();
      const seen = new Set();
      let scannedInBatch = 0;

      for (const filePath of files) {
        let st;
        try {
          st = await stat(filePath);
        } catch {
          continue;
        }
        seen.add(filePath);
        const prev = this.cache.get(filePath);
        if (prev && prev.complete && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
          const isLive = (Date.now() - st.mtimeMs) < 30_000;
          if (prev.state.live !== isLive) {
            prev.state.live = isLive;
            prev.state._rev = (prev.state._rev ?? 0) + 1;
            changed = true;
          }
          continue;
        }

        const fallbackId = basename(dirname(filePath)) || basename(filePath);
        let entry;
        try {
          let text;
          if (filePath.endsWith('.zstd')) {
            if (!zstdDecompress) throw new Error('zstd unsupported');
            const raw = await readFile(filePath);
            text = (await zstdDecompress(raw)).toString('utf8');
          } else {
            text = await readFile(filePath, 'utf8');
          }

          const lines = text.split('\n').filter((l) => l.trim().length > 0);
          let header = { id: fallbackId, createdAt: Math.floor(st.birthtimeMs || st.mtimeMs || 0), cwd: '' };
          let eventStartIdx = 0;
          if (lines.length > 0) {
            try {
              const first = JSON.parse(lines[0]);
              if (first && typeof first === 'object' && (first.type === 'session' || typeof first.id === 'string')) {
                header = { ...header, ...first, id: first.id || fallbackId };
                eventStartIdx = 1;
              }
            } catch {
              // Fall back to treating line 0 as event if not JSON header.
            }
          }

          const inherited = Number.isSafeInteger(header.inheritedEventCount) && header.inheritedEventCount > 0
            ? header.inheritedEventCount
            : 0;
          const state = createSessionState(header, priceSample);
          state.source = this.sourceId;
          for (let i = eventStartIdx + inherited; i < lines.length; i += 1) {
            try {
              foldEvent(state, JSON.parse(lines[i]));
            } catch {
              // Ignore partially written trailing line.
            }
          }
          if (state.createdAt === 0) state.createdAt = Math.floor(st.birthtimeMs || st.mtimeMs || 0);
          if (state.lastActivityAt === 0) state.lastActivityAt = Math.floor(st.mtimeMs || state.createdAt);
          state.live = (Date.now() - st.mtimeMs) < 30_000;
          state.complete = true;
          state.error = null;
          state._rev = (prev?.state?._rev ?? 0) + 1;

          entry = { mtimeMs: st.mtimeMs, size: st.size, complete: true, state };
          changed = true;
        } catch {
          const fallback = prev?.state ?? createSessionState({ id: fallbackId, createdAt: Math.floor(st.mtimeMs || 0), cwd: '' }, priceSample);
          fallback.source = this.sourceId;
          fallback.error = 'Session read failed';
          fallback.complete = false;
          fallback._rev = (prev?.state?._rev ?? 0) + 1;
          entry = { mtimeMs: st.mtimeMs, size: st.size, complete: false, state: fallback };
          if (!prev || prev.complete) changed = true;
        }

        this.cache.set(filePath, entry);
        scannedInBatch += 1;
        if (scannedInBatch % 8 === 0) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      for (const filePath of [...this.cache.keys()]) {
        if (!seen.has(filePath)) {
          this.cache.delete(filePath);
          changed = true;
        }
      }
      this.totalListed = seen.size;
      this.indexingDone = true;
      this.lastRefreshAt = Date.now();
      this.lastError = null;
      if (changed) this.version += 1;
      return changed;
    } catch {
      this.lastError = 'Session listing failed';
      this.lastRefreshAt = Date.now();
      return false;
    }
  }

  getStates() {
    const out = [];
    for (const entry of this.cache.values()) out.push(entry.state);
    return out;
  }

  getFailedCount() {
    let n = 0;
    for (const entry of this.cache.values()) {
      if (entry.state.error) n += 1;
    }
    return n;
  }
}
