import type { Checkpoint, SaveData } from './types';

export const KEY = 'aetherfall-save-v1';
export const MAX_RANK = 5;
// Each loaded profile can replace only the snapshot it last read or wrote.
const snapshots = new WeakMap<SaveData, string | null>();
const ids = ['sky', 'crystal', 'ember'] as const;
const kinds = ['sentinel', 'stalker', 'warden', 'boss'] as const;
const defaults: SaveData = {
  version: 1,
  shards: 0,
  level: 0,
  xp: 0,
  bestCombo: 0,
  upgrades: {},
  discovered: [],
  cleared: [],
  bestTimes: {},
  veteran: [],
  archives: [],
  achievements: [],
  settings: {
    music: 0.38,
    sfx: 0.65,
    sensitivity: 1,
    quality: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'balanced' : 'high',
    motion: true,
    muted: false,
    invertY: false,
  },
  daily: { stamp: '', score: 0, completed: false },
  dailyWins: 0,
};

function bounded(value: unknown, max: number, fallback = 0, min = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}
function count(value: unknown, max = 1e9) {
  return Math.floor(bounded(value, max));
}
function choices<T extends string>(value: unknown, options: readonly T[]) {
  return options.filter((item) => Array.isArray(value) && value.includes(item));
}
function indices(value: unknown) {
  return Array.isArray(value)
    ? [...new Set<number>(value.filter((i) => Number.isInteger(i) && i >= 0 && i < 64))]
    : [];
}
function parseCheckpoint(
  input: Partial<Checkpoint> | null | undefined,
  level: number,
): Checkpoint | undefined {
  if (!input || !Number.isInteger(input.index) || input.index! < 0 || input.index! > level) return;
  return {
    index: input.index!,
    activated: indices(input.activated),
    damaged: indices(input.damaged),
    defeated: indices(input.defeated),
    enemyHealth: Array.isArray(input.enemyHealth)
      ? input.enemyHealth.slice(0, 64).map((n) => count(n, 10000))
      : undefined,
    missingHealth: count(input.missingHealth, 999),
    collected: indices(input.collected),
    score: count(input.score),
    elapsed: bounded(input.elapsed, 1e8),
    deaths: count(input.deaths),
    falls: count(input.falls),
    peak: count(input.peak, 99),
  };
}

// Keep the v1 key so existing profiles retain purchased regions and relics.
export function loadSave(): SaveData {
  const save = structuredClone(defaults);
  try {
    const raw = localStorage.getItem(KEY);
    snapshots.set(save, raw);
    if (!raw) return save;
    const data = JSON.parse(raw) as Partial<SaveData>;
    if (!data || typeof data !== 'object') return save;
    save.level = count(data.level, 2);
    save.xp = count(data.xp);
    save.shards = count(data.shards);
    save.bestCombo = count(data.bestCombo, 99);
    save.dailyWins = count(data.dailyWins);
    for (const key of ['core', 'edge', 'flux', 'echo'] as const) {
      const rank = count(data.upgrades?.[key], MAX_RANK);
      if (rank) save.upgrades[key] = rank;
    }
    save.discovered = choices(data.discovered, ids);
    save.cleared = choices(data.cleared, ids);
    save.veteran = choices(data.veteran, ids);
    save.archives = choices(data.archives, kinds);
    if (Array.isArray(data.achievements)) {
      save.achievements = [
        ...new Set(data.achievements.filter((a) => typeof a === 'string' && /^[a-z]{1,24}$/.test(a))),
      ].slice(0, 64);
    }
    for (const id of ids) {
      const time = bounded(data.bestTimes?.[id], 1e8);
      if (time) save.bestTimes[id] = time;
    }
    save.checkpoint = parseCheckpoint(data.checkpoint, save.level);
    const s = save.settings;
    const input = data.settings;
    s.music = bounded(input?.music, 1, s.music);
    s.sfx = bounded(input?.sfx, 1, s.sfx);
    s.sensitivity = bounded(input?.sensitivity, 2, s.sensitivity, 0.4);
    if (input?.quality === 'high' || input?.quality === 'balanced' || input?.quality === 'low') s.quality = input.quality;
    for (const key of ['motion', 'muted', 'invertY'] as const) {
      if (typeof input?.[key] === 'boolean') s[key] = input[key];
    }
    const d = data.daily;
    if (typeof d?.stamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.stamp)) {
      save.daily = { stamp: d.stamp, completed: d.completed === true, score: count(d.score) };
    }
  } catch {
    /* In-memory play is available even when storage is blocked. */
  }
  return save;
}
export function saveChangedElsewhere(save: SaveData): boolean {
  try {
    return snapshots.has(save) && snapshots.get(save) !== localStorage.getItem(KEY);
  } catch {
    return false;
  }
}
export function saveGame(save: SaveData): boolean {
  try {
    if (saveChangedElsewhere(save)) return false;
    const raw = JSON.stringify(save);
    localStorage.setItem(KEY, raw);
    snapshots.set(save, raw);
    return true;
  } catch {
    return false;
  }
}
export function resetSave(save = loadSave()): SaveData {
  if (saveChangedElsewhere(save)) return save;
  const fresh = structuredClone(defaults);
  // AudioDirector keeps a reference to this settings object.
  const settings = Object.assign(save.settings, fresh.settings);
  Object.assign(save, fresh, { settings });
  delete save.checkpoint;
  saveGame(save);
  return save;
}
export function todayStamp(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
export function dailySeed(date = new Date()): number {
  const text = todayStamp(date);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
export function ensureDaily(save: SaveData, date = new Date()): SaveData {
  const stamp = todayStamp(date);
  if (save.daily.stamp !== stamp) save.daily = { stamp, score: 0, completed: false };
  return save;
}
