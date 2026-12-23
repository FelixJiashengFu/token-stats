/**
 * Local session log scanners for Antigravity, DeepSeek Harness, and Muse Harness.
 * Reuses the root stats-core.js fold/aggregate engine and stats-pricing.js official price tables.
 */
import { existsSync } from 'node:fs';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

function tokens(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function foldAntigravitySample(state, { time, model, usage }) {
  if (!usage) {
    foldEvent(state, { time, type: 'user/message' });
    foldEvent(state, { time, type: 'turn/start' });
    return;
  }
  foldEvent(state, {
    time, type: 'assistant/message', data: { message: { source: { model } }, usage },
  });
}

// Both editions write a compact and a full view of the same transcript.
// Prefer the compact view, including when a full view is also available.
async function findTranscript(dir) {
  for (const name of ['transcript.jsonl', 'transcript_full.jsonl']) {
    const path = join(dir, name);
    try {
      const info = await stat(path);
      if (info.isFile()) return { path, info };
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

async function readBytes(fh, offset, count) {
  const buf = Buffer.allocUnsafe(count);
  let done = 0;
  while (done < count) {
    const { bytesRead } = await fh.read(buf, done, count - done, offset + done);
    if (!bytesRead) throw new Error('Transcript changed during read');
    done += bytesRead;
  }
  return buf;
}

// A replacement can grow the file without changing its inode. Validate the
// previous boundary before resuming, without retaining chat text in the cache.
async function readTranscript(path, info, prev) {
  const fh = await open(path, 'r');
  try {
    let offset = 0;
    let bytes;
    if (typeof zlib.crc32 === 'function' && prev?.complete && prev.path === path && prev.ino === info.ino && info.size > prev.size) {
      const check = Math.min(4096, prev.size);
      const start = prev.size - check;
      bytes = await readBytes(fh, start, info.size - start);
      if (zlib.crc32(bytes.subarray(0, check)) === prev.boundary) offset = prev.size;
      else if (start > 0) bytes = undefined;
    }
    bytes ??= await readBytes(fh, 0, info.size);
    return {
      appended: offset > 0,
      data: bytes.subarray(bytes.length - (info.size - offset)),
      boundary: zlib.crc32?.(bytes.subarray(-4096)),
    };
  } finally {
    await fh.close();
  }
}

export class AntigravityScanner {
  constructor(antigravityDir, sourceId = 'antigravity') {
    this.rootDir = antigravityDir;
    this.sourceId = sourceId;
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
      // Opening a checkpointed WAL database in read-only mode can still create
      // -wal/-shm files, or fail on a read-only mount. Only use immutable mode
      // while the file is stable and there is no outstanding journal to read.
      const hasJournal = () => existsSync(dbPath + '-wal') || existsSync(dbPath + '-journal');
      const before = hasJournal() ? null : await stat(dbPath);
      if (!before && !existsSync(dbPath + '-shm')) return map;
      const uri = before ? pathToFileURL(dbPath).href + '?immutable=1' : dbPath;
      db = new DatabaseSync(uri, { readOnly: true });
      const available = new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(r => r.name));
      if (!available.has('conversation_id')) return map;
      // A preview may contain the user's actual prompt. Never select it, even
      // when the title is empty, or read the FTS index and conversation bodies.
      const fields = ['conversation_id', 'title', 'last_modified_time', 'status', 'parent_conversation_id', 'agent_name'];
      const columns = fields.filter(field => available.has(field)).join(', ');
      const rows = db.prepare('SELECT ' + columns + ' FROM conversation_summaries').all();
      if (before) {
        const after = await stat(dbPath);
        if (hasJournal() || before.ino !== after.ino || before.mtimeMs !== after.mtimeMs || before.size !== after.size) return map;
      }
      for (const row of rows) {
        const id = row?.conversation_id;
        if (typeof id !== 'string' || !id) continue;
        const explicitTitle = cleanTitleText(row.title, 140);
        const agent = cleanTitleText(row.agent_name, 40);
        const title = explicitTitle || (agent ? `[${agent}] ${id.slice(0, 8)}` : null);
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

  applyAntigravityLine(log, ev, lineIdx, fallbackTime) {
    if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return;
    const ts = typeof ev.created_at === 'string' ? Date.parse(ev.created_at) : 0;
    const timed = Number.isFinite(ts) && ts > 0;
    const time = timed ? ts : fallbackTime;
    if (timed && (!log.createdAt || ts < log.createdAt)) log.createdAt = ts;
    if (timed && ts > log.lastActivityAt) log.lastActivityAt = ts;
    let sample;
    if (ev.type === 'USER_INPUT') {
      sample = { time };
    } else {
      // Antigravity's input is uncached. Its reported cache hits can be
      // larger than input and must be counted independently.
      const inputTokens = tokens(ev.input_tokens);
      const cacheReadTokens = tokens(ev.cache_read_tokens);
      const cacheWriteTokens = tokens(ev.cache_write_tokens);
      const outputTokens = tokens(ev.output_tokens);
      if (!(inputTokens || cacheReadTokens || cacheWriteTokens || outputTokens)) return;
      const model = cleanTitleText(ev.model, 200)
        || (ev.type === 'CHECKPOINT' ? 'antigravity/checkpoint' : 'unknown');
      const reasoningTokens = Math.min(outputTokens, tokens(ev.reasoning_tokens));
      sample = { time, model, usage: { inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, reasoningTokens } };
    }
    // A repeated step can correct an earlier report. Keep separate requests
    // for different timestamps, different types and different conversations.
    const key = timed && Number.isSafeInteger(ev.step_index) && typeof ev.type === 'string'
      ? JSON.stringify([ev.step_index, ev.type, ev.created_at]) : lineIdx;
    if (log.samples.has(key)) log.replay = true;
    log.samples.set(key, sample);
    if (!log.replay) foldAntigravitySample(log.state, sample);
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
        let transcript;
        try {
          transcript = await findTranscript(join(brainDir, id, '.system_generated', 'logs'));
        } catch {
          // A locked transcript must not prevent the rest from refreshing.
          transcript = { path: null, info: {} };
        }
        if (!transcript) continue;
        const { path: transcriptPath, info: st } = transcript;
        seen.add(id);

        const meta = metaMap.get(id) ?? null;
        const live = meta?.live ?? ((Date.now() - st.mtimeMs) < 30_000);
        const prev = this.cache.get(id);
        const fileUnchanged = Boolean(
          prev
          && prev.complete
          && prev.path === transcriptPath
          && prev.mtimeMs === st.mtimeMs
          && prev.size === st.size
          && prev.ino === st.ino,
        );

        if (fileUnchanged) {
          const nextSig = meta?.metaSig ?? '';
          if (prev.metaSig !== nextSig || prev.state.live !== live) {
            prev.metaSig = nextSig;
            prev.state.title = meta?.title ?? null;
            prev.state.live = live;
            prev.state.parent = meta?.parent ?? false;
            prev.state.lastActivityAt = Math.max(prev.lastActivityAt || Math.floor(st.mtimeMs), meta?.lastModifiedMs || 0);
            prev.state._rev = (prev.state._rev ?? 0) + 1;
            changed = true;
          }
          continue;
        }

        let entry;
        try {
          if (!transcriptPath) throw new Error('Transcript unavailable');
          const { appended, data, boundary } = await readTranscript(transcriptPath, st, prev);
          const log = appended ? { ...prev } : {
            samples: new Map(), state: createSessionState({ id }, priceSample),
            createdAt: 0, lastActivityAt: 0, lineCount: 0, malformed: false,
          };
          const combined = log.pendingBytes?.length ? Buffer.concat([log.pendingBytes, data]) : data;
          const { lines, tail } = splitUtf8LinesWithTail(combined);
          const fallbackTime = Math.floor(st.mtimeMs);
          for (const line of lines) {
            if (!line.trim()) continue;
            let ev;
            try { ev = JSON.parse(line); } catch { log.malformed = true; continue; }
            this.applyAntigravityLine(log, ev, log.lineCount++, fallbackTime);
          }

          let nextPending = tail;
          if (tail.length > 0) {
            // Handle trailing line without newline if it is already complete JSON.
            let ev;
            try {
              ev = JSON.parse(tail.toString('utf8'));
              nextPending = Buffer.alloc(0);
            } catch {
              // Incomplete line mid-write; keep in pendingBytes until next append.
            }
            if (ev) this.applyAntigravityLine(log, ev, log.lineCount++, fallbackTime);
          }

          // Ordinary appends are already folded. Only a corrected step needs
          // to rebuild model, hour and peak counters from compact metadata.
          if (log.replay) {
            log.state = createSessionState({ id }, priceSample);
            for (const sample of log.samples.values()) foldAntigravitySample(log.state, sample);
            log.replay = false;
          }
          const state = log.state;
          state.source = this.sourceId;
          state.createdAt = log.createdAt || Math.floor(st.birthtimeMs || st.mtimeMs);
          state.lastActivityAt = Math.max(log.lastActivityAt || fallbackTime, meta?.lastModifiedMs || 0);
          state.title = meta?.title ?? null;
          state.live = live;
          state.parent = meta?.parent ?? false;
          state.complete = true;
          state.error = log.malformed ? 'Malformed transcript row' : null;
          state._rev = (prev?.state?._rev ?? 0) + 1;

          entry = {
            ...log,
            path: transcriptPath,
            boundary,
            mtimeMs: st.mtimeMs,
            size: st.size,
            ino: st.ino,
            pendingBytes: nextPending,
            metaSig: meta?.metaSig ?? '',
            complete: true,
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
