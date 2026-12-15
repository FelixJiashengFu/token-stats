/**
 * Persistent settings storage for the Token Stats MCP App.
 * Persists user pricing/budget/source preferences in <dataDir>/settings.json
 * because MCP App iframes use ephemeral isolated origins without reliable localStorage.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { SOURCE_LABELS } from './source-catalog.js';

export const VALID_SOURCES = new Set(Object.keys(SOURCE_LABELS));
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PRICE_FIELDS = ['input', 'cacheRead', 'cacheWrite', 'output'];

export const DEFAULT_SETTINGS = {
  mode: 'official',
  currency: '$',
  budget: 50,
  prices: {
    '*': { input: 0.3, cacheRead: 0.03, cacheWrite: 0.3, output: 1.2 },
  },
  source: 'antigravity',
  refreshMs: 15000,
};

const isNonNegFinite = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

function cloneDefaultPrices() {
  return { '*': { ...DEFAULT_SETTINGS.prices['*'] } };
}

export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS, prices: cloneDefaultPrices() };
  }
  const prices = cloneDefaultPrices();
  if (raw.prices && typeof raw.prices === 'object') {
    for (const [key, rates] of Object.entries(raw.prices)) {
      if (FORBIDDEN_KEYS.has(key) || !rates || typeof rates !== 'object') continue;
      if (PRICE_FIELDS.every((k) => isNonNegFinite(rates[k]))) {
        Object.defineProperty(prices, key, {
          value: {
            input: rates.input,
            cacheRead: rates.cacheRead,
            cacheWrite: rates.cacheWrite,
            output: rates.output,
          },
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
  }
  const currency = typeof raw.currency === 'string' && raw.currency.trim()
    ? raw.currency.trim().slice(0, 12)
    : DEFAULT_SETTINGS.currency;
  return {
    mode: raw.mode === 'custom' ? 'custom' : 'official',
    currency,
    budget: isNonNegFinite(raw.budget) ? raw.budget : DEFAULT_SETTINGS.budget,
    prices,
    source: VALID_SOURCES.has(raw.source) ? raw.source : DEFAULT_SETTINGS.source,
    refreshMs: isNonNegFinite(raw.refreshMs) ? Math.floor(raw.refreshMs) : DEFAULT_SETTINGS.refreshMs,
  };
}

export function validateSettings(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Settings must be an object');
  }
  if (input.mode !== undefined && input.mode !== 'official' && input.mode !== 'custom') {
    throw new Error('Invalid pricing mode');
  }
  if (!isNonNegFinite(input.budget)) {
    throw new Error('Budget must be a non-negative finite number');
  }
  const currency = typeof input.currency === 'string' ? input.currency.trim() : '';
  if (!currency || currency.length > 12) {
    throw new Error('Currency symbol must be 1 to 12 non-empty characters');
  }
  if (input.source !== undefined && !VALID_SOURCES.has(input.source)) {
    throw new Error('Invalid source selection');
  }
  if (input.refreshMs !== undefined && !isNonNegFinite(input.refreshMs)) {
    throw new Error('Refresh interval must be a non-negative number');
  }
  if (!input.prices || typeof input.prices !== 'object' || !input.prices['*']) {
    throw new Error('Default price entry "*" is required');
  }
  for (const [key, rates] of Object.entries(input.prices)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error('Invalid model key');
    if (!rates || typeof rates !== 'object') throw new Error(`Invalid rate table for ${key}`);
    for (const field of PRICE_FIELDS) {
      if (!isNonNegFinite(rates[field])) {
        throw new Error(`Invalid non-negative rate for ${key}.${field}`);
      }
    }
  }
  return normalizeSettings(input);
}

export async function loadSettings(dataDir, defaultSource = DEFAULT_SETTINGS.source) {
  const filePath = join(dataDir, 'settings.json');
  try {
    const raw = await readFile(filePath, 'utf8');
    const saved = JSON.parse(raw);
    return normalizeSettings({ source: defaultSource, ...saved });
  } catch {
    return normalizeSettings({ source: defaultSource });
  }
}

export async function saveSettings(dataDir, input) {
  const validated = validateSettings(input);
  await mkdir(dataDir, { recursive: true });
  const target = join(dataDir, 'settings.json');
  const tmp = join(dataDir, `settings.${randomUUID()}.tmp`);
  await writeFile(tmp, JSON.stringify(validated, null, 2), 'utf8');
  await rename(tmp, target);
  return validated;
}
