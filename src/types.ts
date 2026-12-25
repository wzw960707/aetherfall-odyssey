export type LevelId = 'sky' | 'crystal' | 'ember';
export type EnemyKind = 'sentinel' | 'stalker' | 'warden' | 'boss';
export type Mode = 'story' | 'daily' | 'veteran';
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
}
export interface SaveData {
  version: 1;
  shards: number;
  level: number;
  xp: number;
  bestCombo: number;
  upgrades: Partial<Record<Upgrade, number>>;
  discovered: string[];
  cleared: LevelId[];
  bestTimes: Partial<Record<LevelId, number>>;
  veteran: LevelId[];
  archives: EnemyKind[];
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
  daily: { stamp: string; score: number; completed: boolean };
  dailyWins: number;
}
