import { clamp, confine, contains, dist, floorBelow, point, type Foe } from './levels';
import type { Point } from './types';
import type { AetherfallGame } from './game';

export type Pattern = 'lunge' | 'bolt' | 'slam' | 'fan' | 'meteor' | 'prism' | 'quake' |
  'weave' | 'sniper' | 'crawlerPulse' | 'windBlade';
export type EnemyAIState = 'idle' | 'approach' | 'weaving' | 'locking' | 'pulsing' | 'airborne' | 'grounded' | 'staggered';
export interface Enemy extends Foe {
  id: number;
  home: Point;
  facing: number;
  hp: number;
  maxHp: number;
  /** Poise used by heavy attacks, parries and support mechanics. */
  stagger: number;
  maxStagger: number;
  /** Current archetype state is intentionally data-only for deterministic tests and HUD. */
  aiState: EnemyAIState;
  shielded: number;
  regen: number;
  grounded: number;
  crawlerLaunched: boolean;
  lockOn: number;
  dead: boolean;
  alert: boolean;
  stun: number;
  broken: number;
  burn: number;
  revealed: number;
  cooldown: number;
  flash: number;
  /** Directional impulse left by the last strike. */
  knockback: Point;
  phase: number;
  transition: number;
  sequence: number;
  action: { kind: Pattern; at: Point; duration: number; time: number; radius: number } | null;
}
const health = { sentinel: 44, stalker: 36, warden: 82, weaver: 48, sniper: 52, crawler: 30, tempest: 58, mimic: 115, boss: 420 };
const poise = { sentinel: 34, stalker: 28, warden: 92, weaver: 42, sniper: 38, crawler: 26, tempest: 46, mimic: 65, boss: 180 };
export function createEnemy(f: Foe, id: number, scale: number): Enemy {
  const hp = Math.round((f.guardian ? 162 : health[f.kind]) * scale);
  const maxStagger = Math.round((f.guardian ? 120 : poise[f.kind]) * Math.sqrt(scale));
  return {
    ...f,
    // Older campaign layouts omit the type for the original archon.
    bossType: f.kind === 'boss' ? f.bossType ?? 'ash' : undefined,
    id,
    home: { ...f },
    facing: Math.PI,
    hp,
    maxHp: hp,
    stagger: maxStagger,
    maxStagger,
    dead: false,
    alert: false,
    stun: 0, broken: 0, burn: 0, revealed: 0,
    aiState: 'idle', shielded: 0, regen: 0, grounded: 0, crawlerLaunched: false, lockOn: 0,
    cooldown: 0.6 + id * 0.13,
    flash: 0,
    knockback: point(0, 0, 0),
    phase: 1,
    transition: 0,
    sequence: 0,
    action: null,
  };
}
const patterns: Pattern[][] = [
  ['slam', 'bolt', 'lunge'],
  ['fan', 'lunge', 'slam'],
  ['meteor', 'fan', 'slam', 'lunge'],
];
const telegraph = { lunge: 0.56, bolt: 0.65, slam: 0.88, fan: 0.74, meteor: 0.55, prism: 1.15, quake: 1.05,
  weave: .72, sniper: 1.5, crawlerPulse: 1, windBlade: .58 };
export const waveWidth=.65;
export const waveRange=16;
function begin(g: AetherfallGame, e: Enemy, kind: Pattern) {
  const p = g.player;
  const duration = telegraph[kind] * (g.affixes.includes('rapid') ? 0.76 : 1);
  const at = kind === 'slam' || kind==='quake' || kind==='crawlerPulse' ? point(e.x, e.y, e.z) : point(p.x, p.y, p.z);
  // A jump during wind-up must not suspend a ground hazard in the air.
  if (kind === 'meteor' || kind==='prism' || kind==='crawlerPulse') at.y = floorBelow(g.world.floors, p)?.y ?? e.y;
  if(e.kind==='stalker' && kind==='lunge') g.teach('lunge','猎影红线 · 命中前冲刺可完美闪避并重置冷却');
  if(kind==='prism') g.teach('prism','幻影折射 · 交叉弹幕向标记处汇聚，横移避开');
  if(kind==='quake') g.teach('quake','巨像震地 · 跳过扩散的光环');
  const radius = kind==='quake'?1.5:kind==='prism'?2:kind==='crawlerPulse'?4.2:kind==='weave'?8:kind==='sniper'?24:kind === 'slam' ? (e.kind === 'boss' ? 4.7 : 3.2) : kind === 'lunge' ? 1.55 : 0.65;
  e.action = { kind, at, duration, time: duration, radius };
  e.sequence++;
  e.aiState = kind === 'weave' ? 'weaving' : kind === 'sniper' ? 'locking' : kind === 'crawlerPulse' ? 'pulsing' : kind === 'windBlade' ? 'airborne' : 'approach';
  if (kind === 'sniper') e.lockOn = duration;
  g.emit('threat', e);
}
function resolve(g: AetherfallGame, e: Enemy) {
  const { at, kind, radius } = e.action!;
  const p = g.player;
  const boss = e.kind === 'boss';
  e.action = null;
  e.lockOn = 0;
  e.cooldown =
    (boss ? 1.55 - e.phase * 0.19 : e.kind === 'sentinel' ? 1.9 : 1.5) * (g.mode === 'veteran' ? 0.8 : 1);
  if (kind==='weave') {
    const allies = g.enemies.filter(a => a !== e && !a.dead && !g.dormant(a) && dist(a, e) <= 8);
    const ally = allies.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0];
    for (const target of allies) {
      target.shielded = Math.max(target.shielded, target === ally ? 5 : 2.5);
      target.regen = Math.max(target.regen, target === ally ? 5 : 2.5);
    }
    e.cooldown = 2.8;
    g.emit('cast', e, allies.length);
  } else if (kind==='sniper') {
    const origin = point(e.x, e.y + 1.35, e.z);
    const goal = point(p.x, p.y + .85, p.z);
    g.shoot(origin, goal, 25 + e.phase * 4, false, 31);
    const beam = g.bolts.at(-1);
    if (beam) beam.piercing = true;
    g.emit('cast', goal, 1);
  } else if (kind === 'crawlerPulse') {
    const radius = 4.2;
    if (e.crawlerLaunched) {
      g.emit('pulse', e, radius);
      for (const ally of g.enemies) {
        if (ally === e || ally.dead || g.dormant(ally) || dist(ally, e) > radius) continue;
        g.damageEnemy(ally, 18, e);
        ally.knockback.x += (ally.x - e.x) / Math.max(.1, dist(ally, e)) * 5;
        ally.knockback.z += (ally.z - e.z) / Math.max(.1, dist(ally, e)) * 5;
      }
    } else if (dist(p, e) <= radius && Math.abs(p.y - e.y) < 1.65) {
      g.hurt(18, e);
      g.emit('pulse', e, radius);
    }
    e.crawlerLaunched = false;
    e.cooldown = 1.8;
  } else if (kind === 'windBlade') {
    const origin = point(e.x, e.y - .2, e.z);
    const goal = point(p.x, p.y, p.z);
    g.shoot(origin, goal, 13, false, 16);
    g.emit('wind', e, 1);
  } else if (kind==='prism') {
    // Converging fire from alternating mirror pairs, telegraphed at the locked position.
    for (const origin of mirrors(e,at))
      g.shoot(origin,point(at.x,at.y+.9,at.z),12,false,8+e.phase);
    g.emit('cast',at,-1);
  } else if(kind==='quake') {
    const duration=1.85;
    g.hazards.push({...at,owner:e,shockwave:true,duration,remaining:duration,radius:waveRange,damage:17+e.phase*2});
    g.emit('smash',at,-1);
  } else if (kind === 'meteor') {
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI) / 2;
      const r = i === 0 ? 0 : 4.6;
      const duration = 0.92 + i * 0.14;
      g.hazards.push({
        x: at.x + Math.cos(a) * r,
        y: at.y,
        z: at.z + Math.sin(a) * r,
        radius: 2.55,
        remaining: duration,
        duration,
        damage: 24,
        owner: e,
      });
    }
  } else if (kind === 'fan' || kind === 'bolt') {
    const spread = kind === 'bolt' ? 0 : e.phase === 2 ? 2 : 3;
    const origin = point(e.x, e.y + (boss ? 1.8 : 1.05), e.z);
    const yaw = Math.atan2(at.x - e.x, e.z - at.z);
    const d = Math.max(1, dist(e, at));
    for (let i = -spread; i <= spread; i++) {
      const a = yaw + i * 0.24;
      const goal=point(e.x + Math.sin(a) * d, at.y + 0.85, e.z - Math.cos(a) * d);
      g.shoot(origin, goal, boss ? 14 : 8,false,boss ? 11 : 8);
      if(g.affixes.includes('rapid')) g.shoot(origin, goal, boss?14:8,false,boss?11:8,0.32);
    }
    g.emit('cast', e, -1);
  } else {
    if (boss) g.smashCover(at,radius);
    g.emit('smash', at, -1);
    if (dist(at, g.player) <= radius && Math.abs(g.player.y - e.y) < 1.65)
      g.hurt(boss ? 21 : e.kind === 'warden' ? 15 : 10, e);
  }
}
export function mirrors(e:Enemy, at:Point) {
  const count=2+e.phase*2;
  return Array.from({length:count},(_,i)=>{
    const a=(i*2*Math.PI)/count+e.sequence*.37;
    return point(at.x+Math.cos(a)*7, at.y+1, at.z+Math.sin(a)*7);
  });
}
function decide(e: Enemy, d: number): Pattern | null {
  switch (e.kind) {
    case 'sentinel':
      return d < 15 ? 'bolt' : null;
    case 'mimic':
      return d < 2.7 && e.sequence%2 ? 'slam' : d < 7 ? 'lunge' : null;
    case 'stalker':
      return d < 5 ? 'lunge' : null;
    case 'warden':
      if(e.guardian && e.phase===2 && d<8 && e.sequence%2===0) return 'lunge';
      return d < 2.8 ? 'slam' : null;
    case 'weaver':
      return d < 14 ? 'weave' : null;
    case 'sniper':
      return d < 25 ? 'sniper' : null;
    case 'crawler':
      return d < 2.1 ? 'crawlerPulse' : null;
    case 'tempest':
      return d < 22 ? 'windBlade' : null;
    case 'boss': {
      if(e.bossType==='phantom') return e.sequence%2===0?'prism':e.phase===3?'meteor':'fan';
      if(e.bossType==='colossus') return e.sequence%2===0?'quake':d<6?'lunge':'fan';
      const list = patterns[e.phase - 1];
      const next = list[e.sequence % list.length];
      return next === 'slam' && d > 4.5 ? 'bolt' : next === 'lunge' && d > 7 ? 'fan' : next;
    }
  }
}
function constrain(g: AetherfallGame, e: Enemy) {
  confine(e,g.world.bounds);
  g.resolveCover(e,e.kind==='boss'?1.1:.48);
}

export function advanceFoes(g: AetherfallGame, dt: number) {
  const p = g.player;
  for (const e of g.enemies) {
    if (e.dead || g.dormant(e)) continue;
    if (e.training) {
      // A fixed, non-lethal sparring partner. Keep the action until the
      // parry check has run so its last wind-up frame is still counterable.
      for (const key of ['cooldown','flash','stun','broken','revealed'] as const)
        e[key] = Math.max(0,e[key]-dt);
      if (e.stun) continue;
      const d=dist(p,e);
      e.facing=Math.atan2(p.x-e.x,e.z-p.z);
      if (e.action) {
        e.action.time-=dt;
        if (e.action.time<=0) {
          if (d<=e.action.radius && Math.abs(p.y-e.y)<1.65 && !g.precisionParry(e))
            g.emit('guard',p);
          e.action=null;
          e.cooldown=1.8;
        }
      } else if (d<3.2 && !e.cooldown) begin(g,e,'slam');
      continue;
    }
    const decay = Math.exp(-dt * 11);
    e.x += e.knockback.x * (1 - decay) / 11;
    e.z += e.knockback.z * (1 - decay) / 11;
    e.knockback.x *= decay;
    e.knockback.z *= decay;
    for (const key of ['cooldown', 'flash', 'stun', 'transition','broken','revealed','shielded','regen','grounded'] as const)
      e[key] = Math.max(0, e[key] - dt);
    e.lockOn = Math.max(0, e.lockOn - dt);
    if (e.stagger < e.maxStagger && !e.stun) e.stagger = Math.min(e.maxStagger, e.stagger + dt * (e.kind === 'boss' ? 4 : 8));
    if (e.regen > 0 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + dt * 2.2);
    if (e.grounded > 0) {
      e.aiState = 'grounded';
      e.stun = Math.max(e.stun, e.grounded);
    } else if (e.stun > 0) e.aiState = 'staggered';
    constrain(g,e);
    if (e.stun || e.transition || g.awaitingIntro(e)) continue;
    if (e.action) {
      e.action.time -= dt;
      // Move during the final windup instead of teleporting to the impact point.
      if (e.action.kind === 'lunge' && e.action.time < 0.18) {
        const u = clamp(dt / Math.max(dt, e.action.time + dt), 0, 1);
        // Preserve the telegraphed hit point, keeping the attacker's body
        // just outside the player even when they stand their ground.
        const reach = e.kind === 'boss' ? 1.85 : 1;
        e.x += (e.action.at.x - Math.sin(e.facing) * reach - e.x) * u;
        e.z += (e.action.at.z + Math.cos(e.facing) * reach - e.z) * u;
      }
      if (e.action.time <= 0) resolve(g, e);
      constrain(g,e);
      continue;
    }
    const d = dist(p, e);
    const boss = e.kind === 'boss',
      ranged = e.kind === 'sentinel' || e.kind === 'sniper' || e.kind === 'weaver',
      aerial = e.kind === 'tempest';
    if (g.mode === 'daily' || e.guardian || e.escort || d < (boss ? 16 :
      e.kind === 'sniper' || e.kind === 'weaver' || e.kind === 'tempest' ? 26 : 11)) e.alert = true;
    if (!e.alert) continue;
    e.facing = Math.atan2(p.x - e.x, e.z - p.z);
    const attack = decide(e, d);
    const covered=e.escort && g.guardian?.action && g.guardian.action.time>0.35;
    if (!covered && !e.cooldown && attack && (attack !== 'lunge' || Math.abs(e.y - p.y) < 1.65)) {
      begin(g, e, attack);
      continue;
    }
    // Constructs hover across chasms and separate to keep telegraphs visible.
    if (aerial) {
      e.y += ((p.y + 5.5 + Math.sin(g.hostileTime * 1.4 + e.id) * .6) - e.y) * Math.min(1, dt * 4);
    }
    const approach = ranged ? clamp((d - (e.kind === 'sniper' ? 14 : 7)) / 2, -1, 1) : clamp(d - (boss ? 2.6 : 1.5), -1, 1);
    // The gate escort peels to opposite sides of the player's line of sight.
    const orbit = e.escort ? (e.id%2 ? 0.72 : -0.72) : (ranged ? 0.87 : 0.28) * Math.sin(g.elapsed * 1.6 + e.id * 3);
    const speed =
      (e.kind === 'stalker' ? 3.45 : e.kind === 'crawler' ? 4.5 : boss ? 1.9 + e.phase * 0.36 : 2.15) *
      (g.mode === 'veteran' ? 1.18 : 1);
    let vx = (Math.sin(e.facing) * approach + Math.cos(e.facing) * orbit) * speed;
    let vz = (-Math.cos(e.facing) * approach + Math.sin(e.facing) * orbit) * speed;
    for (const other of g.enemies) {
      if (other === e || other.dead || g.dormant(other)) continue;
      const diff = dist(other, e);
      const force = (Math.max(0, (other.kind === 'boss' || boss ? 2.7 : 1.55) - diff) * 4) / (diff || 1);
      vx += (e.x - other.x) * force;
      vz += (e.z - other.z) * force;
    }
    e.x += vx * dt;
    e.z += vz * dt;
    constrain(g,e);
    const support = g.room==='elite' ? floorBelow(g.world.floors, e) :
      g.world.floors.find((f) => contains(f, e));
    const y = support?.y ?? g.ground?.y ?? 0;
    if (!aerial) e.y += clamp(y - e.y, -dt * 4, dt * 4);
  }
}
