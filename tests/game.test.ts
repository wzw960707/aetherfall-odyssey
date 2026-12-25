import { describe, it, expect } from 'vitest';
import { AetherfallGame, STEP } from '../src/game';
import { point, waveFor } from '../src/levels';
import { loadSave } from '../src/save';
import { buy, cost, stats } from '../src/progression';
import { createEnemy } from '../src/opponents';

const run = (index = 0) => new AetherfallGame(loadSave(), index);
function sim(g: AetherfallGame, frames: number) {
  for (let i = 0; i < frames; i++) g.advance(STEP);
}
function tap(g: AetherfallGame, key: string) {
  g.press(key);
  g.release(key);
}
function dummy(g: AetherfallGame) {
  const foe = createEnemy({ kind: 'sentinel', x: 0, y: 0, z: 12 }, 0, 5);
  foe.stun = 30;
  g.enemies.splice(0, g.enemies.length, foe);
  return foe;
}
describe('movement and timing', () => {
  it('resolves identical input at 30, 60 and 120 fps in camera space', () => {
    const result = [30, 60, 120].map((rate) => {
      const g = run();
      g.yaw = Math.PI / 2;
      g.press('KeyW');
      for (let i = 0; i < rate; i++) g.advance(1 / rate);
      expect(g.player.z).toBeCloseTo(14);
      expect(g.player.x).toBeGreaterThan(6);
      return g.player;
    });
    expect(result[1]).toEqual(result[0]);
    expect(result[2]).toEqual(result[0]);
  });
  it('splits jump edges, stops a third jump and glides only while held', () => {
    const g = run();
    g.press('Space');
    sim(g, 20);
    expect(g.jumps).toBe(1);
    g.release('Space');
    tap(g, 'Space');
    sim(g, 10);
    expect(g.jumps).toBe(2);
    const v = g.velocity.y;
    g.press('Space');
    sim(g, 1);
    expect(g.velocity.y).toBeLessThan(v);
    sim(g, 22);
    expect(g.gliding).toBe(true);
    expect(g.stamina).toBeLessThan(100);
    g.release('Space');
    sim(g, 50);
    expect(g.jumps).toBe(0);
    expect(g.player.y).toBe(0);
  });
  it('lands from above and follows a moving platform in both axes', () => {
    const g = run();
    const f = g.world.floors[3];
    Object.assign(g.player, point(f.x, 3.1, f.z));
    g.ground = null;
    sim(g, 26);
    expect(g.ground).toBe(f);
    const dx = g.player.x - f.x;
    sim(g, 44);
    expect(g.player.x - f.x).toBeCloseTo(dx);
    expect(g.player.y).toBeCloseTo(f.y);
  });
  it('stops gliding at zero energy even when jump stays held', () => {
    const g = run();
    g.press('Space');
    sim(g, 28);
    expect(g.gliding).toBe(true);
    g.stamina = 0.1;
    sim(g, 24);
    expect(g.gliding).toBe(false);
    expect(g.velocity.y).toBeLessThan(-6);
    sim(g, 18);
    expect(g.ground).toBeTruthy();
    expect(g.stamina).toBeGreaterThan(0);
  });
  it('only offers resonance when E can activate the ordered plate', () => {
    const g = run();
    Object.assign(g.player, point(-6, 0, 11.4));
    expect(g.prompt).not.toContain('按 E');
    g.player.z = 11;
    g.ground = null;
    expect(g.prompt).not.toContain('按 E');
    g.ground = g.world.floors[0];
    expect(g.prompt).toContain('按 E');
    tap(g, 'KeyE');
    expect(g.current).toBe(1);
  });
  it('recovers from a fall at the activated checkpoint and clears stale input', () => {
    const g = run();
    Object.assign(g.player, point(-6, 0, 9));
    g.advance(STEP);
    g.press('KeyW');
    g.player.y = -5;
    g.advance(STEP);
    expect(g.falls).toBe(1);
    expect(g.health).toBe(90);
    expect(g.keys.size).toBe(0);
    expect(g.player).toEqual(point(-6, 0, 9));
    expect(g.velocity).toEqual(point(0, 0, 0));
    sim(g, 130);
    g.hurt(200);
    expect(g.deaths).toBe(1);
    expect(g.health).toBe(g.maxHealth);
    expect(g.player).toEqual(g.safe);
  });
  it('blocks exits until the ordered puzzle is solved and ignores actions during pause', () => {
    const g = run();
    Object.assign(g.player, point(0, 0.7, -17));
    tap(g, 'KeyE');
    expect(g.finished).toBe(false);
    Object.assign(g.player, point(6, 0, 3));
    sim(g, 2);
    tap(g, 'KeyE');
    expect(g.current).toBe(0);
    expect(g.world.floors[2].active).toBe(false);
    const before = g.elapsed;
    g.paused = true;
    tap(g, 'ShiftLeft');
    tap(g, 'KeyF');
    tap(g, 'KeyE');
    sim(g, 5);
    expect(g.stamina).toBe(100);
    expect(g.elapsed).toBe(before);
  });
});
describe('combat', () => {
  it('grants 0.24s of dodge invulnerability and charges once per cooldown', () => {
    const g = run();
    tap(g, 'ShiftLeft');
    expect(g.invulnerable).toBeCloseTo(0.24);
    tap(g, 'ShiftRight');
    expect(g.stamina).toBe(75);
    sim(g, 12);
    g.hurt(10);
    expect(g.health).toBe(100);
    sim(g, 3);
    g.hurt(10);
    expect(g.health).toBe(90);
    tap(g, 'ShiftLeft');
    expect(g.dashTimer).toBe(0);
  });
  it('rewards one perfect dodge per window and protects against repeated damage', () => {
    const g = run();
    tap(g, 'ShiftLeft');
    sim(g, 4);
    g.hurt(28);
    g.hurt(22);
    expect(g.health).toBe(100);
    expect(g.dashCooldown).toBe(0);
    expect(g.stamina).toBe(95);
    expect(g.save.achievements).toContain('dodge');
    expect(g.save.shards).toBe(20);
    sim(g, 16);
    g.hurt(5);
    g.hurt(8);
    expect(g.health).toBe(95);
  });
  it('counts actual hits, not button presses, with a three-strike chain and hit stop', () => {
    const g = run();
    g.press('KeyQ');
    sim(g, 20);
    expect(g.combo).toBe(0);
    g.release('KeyQ');
    sim(g, 65);
    const foe = dummy(g);
    g.press('KeyQ');
    sim(g, 1);
    expect(g.hitStop).toBeGreaterThan(0);
    const time = g.elapsed;
    sim(g, 1);
    expect(g.elapsed).toBe(time);
    sim(g, 43);
    g.release('KeyQ');
    expect(foe.maxHp - foe.hp).toBe(19 + 23 + 34);
    expect(g.combo).toBe(3);
    expect(g.save.bestCombo).toBe(3);
    sim(g, 160);
    expect(g.combo).toBe(0);
  });
  it('applies charge on release and breaks a warden windup', () => {
    const g = run();
    const e = dummy(g);
    e.kind = 'warden';
    e.stun = 0;
    e.cooldown = 1;
    g.press('KeyF');
    sim(g, 62);
    expect(e.hp).toBe(e.maxHp);
    expect(e.action?.kind).toBe('slam');
    g.release('KeyF');
    sim(g, 1);
    expect(e.hp).toBe(e.maxHp - 85);
    expect(e.action).toBeNull();
    expect(e.stun).toBeGreaterThan(1);
  });
  it('aims ranged shots at body height and prevents duplicate hits', () => {
    const g = run();
    const e = dummy(g);
    e.z = 2;
    e.y = 1.5;
    tap(g, 'KeyR');
    sim(g, 40);
    expect(e.hp).toBe(e.maxHp - 34);
    expect(g.bolts).toHaveLength(0);
  });
  it('telegraphs the three distinct enemy attacks and allows a sidestep', () => {
    for (const [kind, action] of [
      ['sentinel', 'bolt'],
      ['stalker', 'lunge'],
      ['warden', 'slam'],
    ] as const) {
      const g = run();
      const e = dummy(g);
      e.kind = kind;
      e.stun = e.cooldown = 0;
      sim(g, 1);
      expect(e.action?.kind).toBe(action);
      g.press('KeyD');
      sim(g, 77);
      expect(g.health).toBe(100);
    }
  });
  it('gates boss damage at both phase transitions and unlocks the gate on death', () => {
    const g = run(2),
      boss = g.boss!;
    g.enemies.splice(0, 2);
    boss.z = 12;
    boss.stun = 100;
    g.press('KeyQ');
    const phases = new Set<number>();
    let blocked = 0;
    for (let i = 0; i < 620 && g.boss; i++) {
      sim(g, 1);
      phases.add(boss.phase);
      if (boss.transition) {
        blocked++;
        expect(boss.hp).toBe((4 - boss.phase) * 140);
      }
    }
    expect([...phases]).toEqual([1, 2, 3]);
    expect(blocked).toBeGreaterThan(120);
    expect(boss.dead).toBe(true);
    expect(g.ready).toBe(true);
    expect(g.finished).toBe(false);
  });
  it('creates fan volleys and timed, avoidable meteors', () => {
    const g = run(2),
      boss = g.boss!;
    g.enemies.splice(0, 2);
    boss.z = 5;
    boss.phase = 2;
    boss.cooldown = 0;
    sim(g, 1);
    expect(boss.action?.kind).toBe('fan');
    sim(g, 46);
    expect(g.bolts.length).toBe(5);
    g.bolts.length = 0;
    boss.phase = 3;
    boss.sequence = boss.cooldown = 0;
    sim(g, 37);
    expect(g.hazards).toHaveLength(5);
    sim(g, 66);
    expect(g.health).toBeLessThan(100);
  });
});
describe('persistence and economy', () => {
  it('upgrades modify actual stats, stop at max rank and never overspend', () => {
    const g = run(),
      s = g.save;
    expect(buy(s, 'edge')).toBe(false);
    s.shards = 20000;
    for (const k of ['edge', 'core', 'flux', 'echo'] as const) {
      for (let i = 0; i < 5; i++) {
        const pre = s.shards,
          price = cost(s, k);
        expect(buy(s, k)).toBe(true);
        expect(s.shards).toBe(pre - price);
      }
      expect(buy(s, k)).toBe(false);
    }
    g.refresh();
    expect(g.health).toBe(175);
    expect(g.attributes.dash).toBeCloseTo(0.5);
    expect(stats(s).reach).toBeCloseTo(2.4);
    expect(stats(s).energy).toBeGreaterThan(26);
    const e = dummy(g);
    tap(g, 'KeyQ');
    sim(g, 1);
    expect(e.maxHp - e.hp).toBe(30);
    sim(g, 20);
    tap(g, 'KeyR');
    sim(g, 10);
    expect(e.maxHp - e.hp).toBe(98);
  });
  it('keeps health drops for later and prevents checkpoint reward duplication', () => {
    const g = run();
    const health = g.world.items.find((i) => i.kind === 'health')!;
    Object.assign(g.player, point(health.x, 0, health.z));
    sim(g, 1);
    expect(health.taken).toBe(false);
    g.health = 70;
    sim(g, 1);
    expect(health.taken).toBe(true);
    expect(g.health).toBe(100);
    Object.assign(g.player, point(-6, 0, 9));
    sim(g, 1);
    g.checkpoint();
    const balance = g.save.shards;
    const next = new AetherfallGame(g.save, 0, 'story', new Date(), true);
    sim(next, 1);
    expect(next.save.shards).toBe(balance);
    expect(next.current).toBe(1);
    expect(next.player).toEqual(next.safe);
    expect(next.world.items.find((i) => i.kind === 'health')!.taken).toBe(true);
  });
  it('produces repeatable daily waves and isolates campaign saves', () => {
    expect(waveFor(18, 2)).toEqual(waveFor(18, 2));
    expect(waveFor(19, 2)).not.toEqual(waveFor(18, 2));
    const g = run();
    g.checkpoint();
    const cp = structuredClone(g.save.checkpoint);
    const date = new Date('2026-12-25T08:00Z');
    const daily = new AetherfallGame(g.save, 0, 'daily', date);
    daily.checkpoint();
    expect(g.save.checkpoint).toEqual(cp);
    expect(daily.enemies.length).toBe(3);
  });
});

describe('traversal and combat restoration', () => {
  it('saves a half-mined crystal and rewards only its final hit after resuming', () => {
    const g = run(1);
    g.dirty = false;
    Object.assign(g.player, point(-6, 0, 11));
    tap(g, 'KeyQ');
    sim(g, 1);
    expect(g.world.nodes[0].hp).toBe(1);
    expect(g.dirty).toBe(true);
    g.checkpoint();
    const next = new AetherfallGame(g.save, 1, 'story', new Date(), true);
    expect(next.current).toBe(0);
    expect(next.world.nodes[0].hp).toBe(1);
    expect(next.save.shards).toBe(0);
    Object.assign(next.player, point(-6, 0, 11));
    tap(next, 'KeyQ');
    sim(next, 1);
    expect(next.current).toBe(1);
    expect(next.save.shards).toBe(12);
  });
  it('prevents walking into the face of a tall crystal terrace and permits jumping up', () => {
    const g = run(1);
    Object.assign(g.player, point(7, 0, 5.9));
    g.press('KeyW');
    sim(g, 36);
    expect(g.player.z).toBeGreaterThan(5);
    expect(g.falls).toBe(0);
    expect(g.ground).toBe(g.world.floors[0]);
    tap(g, 'Space');
    sim(g, 44);
    expect(g.player.y).toBeCloseTo(1.6);
  });
  it('resumes damaged enemies, the correct phase and the player’s missing health', () => {
    const g = run(2);
    g.boss!.hp = 280;
    g.health = 63;
    g.enemies[1].hp = 44;
    g.checkpoint();
    g.save.upgrades.core = 1;
    const next = new AetherfallGame(g.save, 2, 'story', new Date(), true);
    expect(next.boss!.hp).toBe(280);
    expect(next.boss!.phase).toBe(2);
    expect(next.enemies[1].hp).toBe(44);
    expect(next.health).toBe(78);
  });
  it('keeps keyboard and pointer attacks independent when one is released', () => {
    const g = run();
    const e = dummy(g);
    g.press('KeyQ');
    g.press('Mouse0');
    g.release('Mouse0');
    sim(g, 46);
    expect(e.hp).toBe(e.maxHp - 76);
  });
});
