export type LevelId = 'sky' | 'crystal' | 'ember';
export type EnemyKind = 'sentinel' | 'stalker' | 'warden' | 'weaver' | 'sniper' | 'crawler' | 'tempest' | 'mimic' | 'boss';
export type ArchiveId = EnemyKind | 'phantom' | 'colossus';
export type Mode = 'hub' | 'story' | 'daily' | 'veteran' | 'tower' | 'rush';
export type Supply = 'heal' | 'shock';
export type Boss = 'ash' | 'phantom' | 'colossus';
export type Drop = 'overload' | 'haste' | 'shield';
export type Upgrade = 'core' | 'edge' | 'flux' | 'echo';
export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Checkpoint {
  index: number;
  activated: number[];
  damaged?: number[];
  defeated: number[];
  enemyHealth?: number[];
  missingHealth?: number;
  collected: number[];
  score: number;
  elapsed: number;
  deaths: number;
  falls: number;
  peak: number;
  hits?: number;
  dodges?: number;
  guards?: boolean;
  camp?: number;
  switches?: number[];
  opened?: number[];
  broken?: number[];
}
export interface SaveData {
  version: 1;
  shards: number;
  level: number;
  xp: number;
  bestCombo: number;
  upgrades: Partial<Record<Upgrade, number>>;
  discovered: LevelId[];
  equipped: LevelId[];
  supplies: Record<Supply,number>;
  badges: string[];
  records: { wave: number; score: number; floor: number; rush: number[] };
  cleared: LevelId[];
  bestTimes: Partial<Record<LevelId, number>>;
  veteran: LevelId[];
  archives: ArchiveId[];
  affixesSeen: string[];
  blessingsSeen: string[];
  blessingsTaken: string[];
  achievements: string[];
  checkpoint?: Checkpoint;
  settings: {
    music: number;
    sfx: number;
    sensitivity: number;
    quality: 'high' | 'balanced' | 'low';
    motion: boolean;
    muted: boolean;
    invertY: boolean;
  };
  daily: { stamp: string; score: number; completed: boolean; wave: number };
  dailyWins: number;
}
