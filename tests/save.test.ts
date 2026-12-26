import { describe, expect, it, beforeEach } from 'vitest';
import { applyBackup, readBackup, dailySeed, ensureDaily, loadSave, resetSave, saveGame, todayStamp } from '../src/save';

const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
    clear: () => memory.clear(),
  },
});

beforeEach(() => {
  localStorage.clear();
});

describe('save system', () => {
  it('creates a stable default profile', () => {
    const save = loadSave();
    expect(save.version).toBe(1);
    expect(save.level).toBe(0);
    expect(save.settings.quality).toBe('high');
  });
  it('round trips progress and keeps nested defaults', () => {
    const save = loadSave();
    save.shards = 123;
    save.upgrades.edge = 2;
    localStorage.setItem('aetherfall-save-v1', JSON.stringify(save));
    const loaded = loadSave();
    expect(loaded.shards).toBe(123);
    expect(loaded.upgrades.edge).toBe(2);
    expect(loaded.settings.sfx).toBeGreaterThan(0);
  });
  it('resets progress', () => {
    const save = loadSave();
    save.shards = 9;
    localStorage.setItem('aetherfall-save-v1', JSON.stringify(save));
    expect(resetSave().shards).toBe(0);
    expect(loadSave().shards).toBe(0);
  });
  it('rejects writes from an older tab, including stale progress after a reset', () => {
    const first = loadSave();
    const other = loadSave();
    first.shards = 123;
    expect(saveGame(first)).toBe(true);
    first.shards++;
    expect(saveGame(first)).toBe(true);
    other.settings.muted = true;
    expect(saveGame(other)).toBe(false);
    expect(loadSave().shards).toBe(124);
    resetSave();
    expect(saveGame(first)).toBe(false);
    expect(loadSave().shards).toBe(0);
  });
  it('rotates daily state and keeps the seed deterministic', () => {
    const save = loadSave();
    ensureDaily(save, new Date('2026-12-25T12:00:00Z'));
    expect(save.daily.stamp).toBe('2026-12-25');
    expect(todayStamp(new Date('2026-12-25T23:59:59Z'))).toBe('2026-12-25');
    expect(dailySeed(new Date('2026-12-25T12:00:00Z'))).toBe(dailySeed(new Date('2026-12-25T12:00:00Z')));
    expect(dailySeed(new Date('2026-12-25T12:00:00Z'))).not.toBe(
      dailySeed(new Date('2026-12-26T12:00:00Z')),
    );
  });
});

describe('save recovery and migration', () => {
  it('accepts legacy v1 records and bounds invalid nested data', () => {
    localStorage.setItem(
      'aetherfall-save-v1',
      JSON.stringify({
        level: 8,
        shards: -20,
        xp: 149,
        bestCombo: 'NaN',
        discovered: ['sky', 'sky', 'unknown'],
        upgrades: { edge: 8, core: -8 },
        settings: { music: 12, quality: 'bogus', sensitivity: -1 },
        checkpoint: { index: 11 },
      }),
    );
    const data = loadSave();
    expect(data.level).toBe(2);
    expect(data.xp).toBe(149);
    expect(data.shards).toBe(0);
    expect(data.bestCombo).toBe(0);
    expect(data.discovered).toEqual(['sky']);
    expect(data.upgrades).toEqual({ edge: 5 });
    expect(data.settings.music).toBe(1);
    expect(data.settings.sensitivity).toBe(0.4);
    expect(data.settings.quality).toBe('high');
    expect(data.checkpoint).toBeUndefined();
  });
  it('recovers defaults for truncated JSON without sharing references', () => {
    localStorage.setItem('aetherfall-save-v1', '{');
    const a = loadSave();
    a.settings.sfx = 0;
    a.achievements.push('daily');
    const b = loadSave();
    expect(b.settings.sfx).toBeGreaterThan(0);
    expect(b.achievements).toEqual([]);
  });
  it('persists partial encounters and strips unsafe checkpoint indices', () => {
    localStorage.setItem(
      'aetherfall-save-v1',
      JSON.stringify({
        level: 2,
        checkpoint: {
          index: 2,
          activated: [0, -1, 0, 88],
          defeated: [1],
          missingHealth: 12,
          enemyHealth: [18, 0, 280],
        },
      }),
    );
    const c = loadSave().checkpoint!;
    expect(c.activated).toEqual([0]);
    expect(c.missingHealth).toBe(12);
    expect(c.enemyHealth).toEqual([18, 0, 280]);
  });
});

describe('portable progression',()=>{
  it('round-trips equipped slots, consumables, badges, records and a partial guard encounter',()=>{
    const save=loadSave();
    const ref=save.settings;
    const data=structuredClone(save);
    data.discovered=['sky','ember'];data.equipped=['sky','ember'];
    data.supplies={heal:4,shock:8};data.badges=['rush'];data.achievements=['rush'];
    data.records={floor:8,wave:26,score:12456,rush:[16.42,22]};
    data.checkpoint={index:0,activated:[0,1,2],collected:[],defeated:[4],peak:5,elapsed:41,
      guards:true,hits:4,dodges:1,falls:0,deaths:0,score:40};
    const backup=readBackup(JSON.stringify(data));
    expect(applyBackup(save,backup)).toBe(true);
    expect(save.settings).toBe(ref);
    expect(loadSave()).toEqual(backup);
    expect(loadSave().checkpoint?.hits).toBe(4);
    expect(loadSave().records.rush).toEqual([16.42,22]);
  });
  it('rejects invalid imports and never overwrites another tab',()=>{
    const save=loadSave();save.shards=25;saveGame(save);
    for(const bad of ['{','{}','null','{"version":2}', ' '.repeat(513000)])expect(()=>readBackup(bad)).toThrow();
    const other=loadSave();other.shards=30;saveGame(other);
    expect(applyBackup(save,readBackup(JSON.stringify(save)))).toBe(false);
    expect(loadSave().shards).toBe(30);
  });
  it('bounds imported items, prevents unowned relics and sorts the local top ten',()=>{
    const s=loadSave();
    const clean=readBackup(JSON.stringify({...s,discovered:['sky'],equipped:['ember','sky','sky'],
      supplies:{shock:-1,heal:800},records:{rush:[3,2,1,7,4,5,6,8,9,10,12,-1,'abc']}}));
    expect(clean.supplies).toEqual({heal:99,shock:0});
    expect(clean.equipped).toEqual(['sky']);
    expect(clean.records.rush).toEqual([1,2,3,4,5,6,7,8,9,10]);
  });
});

it('migrates old profiles and filters duplicate or unknown collection entries',()=>{
  const s=loadSave();
  expect(s.blessingsSeen).toEqual([]);
  const backup=readBackup(JSON.stringify({...s,archives:['phantom','colossus','boss','ghost'],
    blessingsSeen:['blade','blade','fake'],blessingsTaken:['life','life','fake']}));
  expect(backup.archives).toEqual(['boss','phantom','colossus']);
  expect(backup.blessingsSeen).toEqual(['blade','life']);
  expect(backup.blessingsTaken).toEqual(['life']);
});
