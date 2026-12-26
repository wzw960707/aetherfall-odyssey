import { affixes, archiveIds, archonIds, blessings } from './progression';
import type { Checkpoint, SaveData } from './types';

export const KEY = 'aetherfall-save-v1';
export const MAX_RANK = 5;
// Each loaded profile can replace only the snapshot it last read or wrote.
const snapshots = new WeakMap<SaveData, string | null>();
const ids = ['sky', 'crystal', 'ember'] as const;
const defaults: SaveData = {
  version: 1,
  shards: 0,
  level: 0,
  xp: 0,
  bestCombo: 0,
  upgrades: {},
  discovered: [],
  equipped: [],
  supplies: { heal: 0, shock: 0 },
  badges: [],
  records: { wave: 0, score: 0, floor: 0, rush: [] },
  cleared: [],
  bestTimes: {},
  veteran: [],
  archives: [],
  affixesSeen: [],
  blessingsSeen: [],
  blessingsTaken: [],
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
  daily: { stamp: '', score: 0, completed: false, wave: 0 },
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
    hits: count(input.hits),
    dodges: count(input.dodges),
    guards: input.guards === true,
    camp: Number.isInteger(input.camp) && input.camp! >= -1 && input.camp! < 64 ? input.camp : undefined,
    switches: Array.isArray(input.switches) ? indices(input.switches) : undefined,
    opened: indices(input.opened),
    broken: indices(input.broken),
  };
}

// Keep the v1 key so existing profiles retain purchased regions and relics.
export function loadSave(backup?: string): SaveData {
  const save = structuredClone(defaults);
  try {
    const raw = backup ?? localStorage.getItem(KEY);
    if (backup === undefined) snapshots.set(save, raw);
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
    save.equipped = choices(data.equipped, save.discovered).slice(0,2);
    save.supplies.heal = count(data.supplies?.heal, 99);
    save.supplies.shock = count(data.supplies?.shock, 99);
    const records = data.records;
    save.records = {
      wave: count(records?.wave), floor: count(records?.floor), score: count(records?.score),
      rush: Array.isArray(records?.rush) ? records.rush.map(t => bounded(t,1e8)).filter(t=>t>0).sort((a,b)=>a-b).slice(0,10) : [],
    };
    save.cleared = choices(data.cleared, ids);
    save.veteran = choices(data.veteran, ids);
    save.archives = choices(data.archives, [...archiveIds,...archonIds]);
    save.affixesSeen = choices(data.affixesSeen, Object.keys(affixes));
    const blessingIds=Object.keys(blessings);
    save.blessingsTaken=choices(data.blessingsTaken,blessingIds);
    const seen=choices(data.blessingsSeen,blessingIds);
    save.blessingsSeen=blessingIds.filter(key=>seen.includes(key)||save.blessingsTaken.includes(key));
    if (Array.isArray(data.achievements)) {
      save.achievements = [
        ...new Set(data.achievements.filter((a) => typeof a === 'string' && /^[a-z]{1,24}$/.test(a))),
      ].slice(0, 64);
    }
    save.badges = choices(data.badges, save.achievements).slice(0,3);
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
      save.daily = { stamp: d.stamp, completed: d.completed === true, score: count(d.score), wave: count(d.wave) };
      save.records.score = Math.max(save.records.score, save.daily.score);
      save.records.wave = Math.max(save.records.wave, save.daily.wave);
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
  if (save.daily.stamp !== stamp) save.daily = { stamp, score: 0, completed: false, wave: 0 };
  return save;
}

// Parse into a separate profile. Import only after confirmation and a successful
// storage write, so a corrupt backup or a second tab cannot replace live play.
export function readBackup(text: string) {
  if (!text || text.length > 512_000) throw new Error('存档大小无效');
  const data = JSON.parse(text);
  if (data?.version !== 1 || !Number.isInteger(data.level) || !Number.isFinite(data.shards) ||
      !Array.isArray(data.cleared) || !Array.isArray(data.discovered) || !data.settings ||
      typeof data.settings !== 'object' || !Array.isArray(data.achievements))
    throw new Error('不是有效的以太坠落存档');
  return loadSave(text);
}

export function applyBackup(save: SaveData, imported: SaveData) {
  if (saveChangedElsewhere(save)) return false;
  try {
    const raw = JSON.stringify(imported);
    localStorage.setItem(KEY,raw);
    const settings = Object.assign(save.settings, imported.settings);
    delete save.checkpoint;
    Object.assign(save, imported, {settings});
    snapshots.set(save,raw);
    return true;
  } catch {
    return false;
  }
}
