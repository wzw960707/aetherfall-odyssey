import type { Checkpoint, Mode, Point, SaveData } from './types';
import {
  clamp,
  contains,
  dist,
  distance,
  layout,
  LEVELS,
  point,
  spawn,
  waveFor,
  type Foe,
  type Floor,
  type Layout,
  type Node,
} from './levels';
import { award, medals, stats, type Medal } from './progression';
import { dailySeed, ensureDaily, todayStamp } from './save';
import { advanceFoes, createEnemy, type Enemy } from './opponents';

export { LEVELS };
export type Effect =
  | 'slash'
  | 'smash'
  | 'cast'
  | 'hit'
  | 'kill'
  | 'dash'
  | 'perfect'
  | 'hurt'
  | 'jump'
  | 'land'
  | 'pickup'
  | 'break'
  | 'phase'
  | 'threat'
  | 'finish'
  | 'return';
export type Event = { effect: Effect; at: Point; value?: number };
export type Bolt = Point & { v: Point; life: number; friendly: boolean; damage: number };
export type Hazard = Point & {
  radius: number;
  remaining: number;
  duration: number;
  damage: number;
  owner: Enemy;
};
export const STEP = 1 / 60;
const angle = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);
export const forward = (yaw: number) => point(Math.sin(yaw), 0, -Math.cos(yaw));
const stepDown = (v: number, dt: number) => Math.max(0, v - dt);
function has(keys: Set<string>, a: string, b: string) {
  return Number(keys.has(a) || keys.has(b));
}

export class AetherfallGame {
  readonly level;
  readonly world: Layout;
  readonly keys = new Set<string>();
  readonly stick = { x: 0, z: 0 };
  readonly player = { ...spawn };
  readonly velocity = point(0, 0, 0);
  readonly enemies: Enemy[] = [];
  readonly bolts: Bolt[] = [];
  readonly hazards: Hazard[] = [];
  readonly seed: number;
  readonly stamp: string;
  readonly activated: number[] = [];
  readonly events: Event[] = [];
  readonly notices: string[] = [];
  dirty = true;
  paused = false;
  finished = false;
  wave = 1;
  intermission = 0;
  elapsed = 0;
  score = 0;
  falls = 0;
  deaths = 0;
  peak = 0;
  health: number;
  stamina = 100;
  attributes;
  yaw = 0;
  pitch = 0.38;
  zoom = 6.3;
  facing = 0;
  ground: Floor | null;
  gliding = false;
  jumps = 0;
  dashTimer = 0;
  dashCooldown = 0;
  invulnerable = 0;
  evadeTimer = 0;
  hurtFlash = 0;
  hitStop = 0;
  combo = 0;
  comboTimer = 0;
  chain = 0;
  attackCooldown = 0;
  attackTime = 0;
  attackDuration = 0;
  heavyCooldown = 0;
  charge = 0;
  projectileCooldown = 0;
  target: Enemy | null = null;
  safe = { ...spawn };
  private jumpBuffer = 0;
  private coyote = 0.1;
  private actionBuffer = 0;
  private attackType: 'Q' | 'F' | 'R' = 'Q';
  private lastAttack = -5;
  private accumulator = 0;

  constructor(
    readonly save: SaveData,
    readonly index: number,
    readonly mode: Mode = 'story',
    date = new Date(),
    resume = false,
  ) {
    this.stamp = todayStamp(date);
    this.seed = dailySeed(date);
    this.level = LEVELS[index];
    this.attributes = stats(save);
    this.health = this.maxHealth;
    this.world = layout(index, mode === 'daily');
    this.ground = this.world.floors[0];
    if (mode === 'daily') {
      ensureDaily(save, date);
      this.addWave();
    } else {
      this.world.foes.forEach((f) => this.spawnEnemy(f));
      if (resume && mode === 'story' && save.checkpoint?.index === index) this.restore(save.checkpoint);
    }
    this.syncPlatforms();
  }
  get maxHealth() {
    return this.attributes.maxHealth;
  }
  get boss() {
    return this.enemies.find((e) => e.kind === 'boss' && !e.dead);
  }
  get aliveEnemies() {
    return this.enemies.filter((e) => !e.dead).length;
  }
  get required() {
    return this.index === 0 ? 3 : this.index === 1 ? 5 : 1;
  }
  get current() {
    if (this.mode === 'daily') return this.enemies.filter((e) => e.dead).length;
    if (this.index === 2) return this.boss ? 0 : 1;
    return this.world.nodes.filter((n) => n.kind !== 'ore' && !n.hp).length;
  }
  get ready() {
    return this.mode !== 'daily' && this.current === this.required;
  }
  get objective(): { label: string; hint: string; pos: Point; count: string } {
    const pos = this.player;
    if (this.mode === 'daily') {
      const next = this.nearest(this.enemies.filter((e) => !e.dead));
      return {
        label: '每日猎场 · 第 ' + this.wave + ' / 3 波',
        hint: this.intermission ? '准备下一波' : '清除所有敌人',
        pos: next ?? pos,
        count: this.current + ' / 12',
      };
    }
    // From the second plate a straight line to the north bank misses the bridge.
    const bridge = this.world.floors.find((f) => f.bridge && f.active);
    if (
      bridge &&
      pos.z > bridge.z + bridge.d / 2 &&
      Math.abs(pos.x - bridge.x) > bridge.w / 2 - 0.8
    ) {
      return {
        label: this.ready ? '穿过星门' : this.level.objective,
        hint: '先向中央靠拢，到达光桥入口',
        pos: point(bridge.x, bridge.y, bridge.z + bridge.d / 2 + 1.3),
        count: this.ready ? '已开启' : this.current + ' / ' + this.required,
      };
    }
    if (this.ready)
      return { label: '穿过星门', hint: '靠近星门按 E 完成远征', pos: this.world.portal, count: '已开启' };
    const targets = this.world.nodes.filter((n) => n.kind !== 'ore' && n.hp);
    const nav = this.index === 0 ? targets[0] : this.nearest(targets);
    const foe = this.boss;
    const hint =
      this.index === 0
        ? this.current === 2
          ? '沿光桥向北，站上 Ⅲ 号踏板'
          : '沿金色标记，站上 ' + ['Ⅰ', 'Ⅱ', 'Ⅲ'][this.current] + ' 号踏板'
        : this.index === 1
          ? '空格二段跳登台，按 F 破矿'
          : '红圈落下前冲刺，避开弹幕';
    return {
      label: this.level.objective,
      hint,
      pos: nav ?? foe ?? this.world.portal,
      count: foe ? Math.ceil((100 * foe.hp) / foe.maxHp) + '%' : this.current + ' / ' + this.required,
    };
  }
  get interactionKey() {
    if (this.mode === 'daily') return;
    if (this.closeTo(this.world.portal)) return this.ready ? 'KeyE' : undefined;
    if (this.resonantPlate) return 'KeyE';
    if (this.world.nodes.some(n => n.kind !== 'plate' && n.hp && this.closeTo(n, 2.5))) return 'KeyF';
  }
  get prompt() {
    if (this.mode === 'daily') return '';
    if (this.closeTo(this.world.portal)) return this.ready ? 'E　穿过星门' : '星门封印中 · 请先完成主线';
    const near = this.world.nodes.find((n) => n.hp && this.closeTo(n, 2.5));
    if (!near) return '';
    if (near.kind === 'plate') {
      if (near !== this.world.nodes[this.current])
        return '先激活 ' + ['Ⅰ', 'Ⅱ', 'Ⅲ'][this.current] + ' 号风脉塔';
      return this.resonantPlate ? '站上踏板 或 按 E 共鸣' : '站上踏板';
    }
    return 'F　击碎' + (near.kind === 'night' ? '夜晶' : '共振矿簇');
  }
  private closeTo(p: Point, r = 2.1) {
    return dist(this.player, p) <= r && Math.abs(this.player.y - p.y) < 1.45;
  }
  private get resonantPlate() {
    const n = this.world.nodes[this.current];
    return n?.kind === 'plate' && this.ground && this.closeTo(n) ? n : undefined;
  }
  private nearest<T extends Point>(list: T[]): T | undefined {
    return list.reduce<T | undefined>(
      (a, b) => (!a || distance(b, this.player) < distance(a, this.player) ? b : a),
      undefined,
    );
  }
  private spawnEnemy(f: Foe) {
    this.enemies.push(createEnemy(f, this.enemies.length, this.mode === 'veteran' ? 1.45 : 1));
  }
  private addWave() {
    waveFor(this.seed, this.wave).forEach((f) => this.spawnEnemy(f));
    this.notice('每日猎场 · 第 ' + this.wave + ' 波');
  }
  refresh() {
    const old = this.maxHealth;
    this.attributes = stats(this.save);
    this.health = clamp(this.health + this.maxHealth - old, 0, this.maxHealth);
  }
  private reward(shards: number, xp: number) {
    this.save.shards += shards;
    this.save.xp += xp;
    this.refresh();
    this.dirty = true;
  }
  private earn(key: Medal) {
    if (award(this.save, key)) {
      this.notice('成就 · ' + medals[key][0] + '　+20 星屑');
      this.dirty = true;
    }
  }
  notice(message: string) {
    this.notices.push(message);
  }
  emit(effect: Effect, at: Point = this.player, value?: number) {
    this.events.push({ effect, at: point(at.x, at.y, at.z), value });
  }
  private restore(c: Checkpoint) {
    for (const i of c.damaged ?? []) {
      const node = this.world.nodes[i];
      if (node?.hp > 1) node.hp = 1;
    }
    for (const i of c.activated) {
      const node = this.world.nodes[i];
      if (!node || (node.kind === 'plate' && i !== this.current)) continue;
      node.hp = 0;
      this.activated.push(i);
      if (node.kind !== 'ore') this.safe = point(node.x, node.y, node.z);
    }
    for (const i of c.defeated) {
      const foe = this.enemies[i];
      if (foe) {
        foe.dead = true;
        foe.hp = 0;
      }
    }
    this.health = clamp(this.maxHealth - (c.missingHealth ?? 0), 1, this.maxHealth);
    this.enemies.forEach((foe, i) => {
      const hp = c.enemyHealth?.[i];
      if (!foe.dead && hp && hp <= foe.maxHp) {
        foe.hp = hp;
        if (foe.kind === 'boss') {
          foe.phase = hp <= Math.round(foe.maxHp / 3) ? 3 : hp <= Math.round((foe.maxHp * 2) / 3) ? 2 : 1;
        }
      }
    });
    for (const i of c.collected) if (this.world.items[i]) this.world.items[i].taken = true;
    this.score = c.score;
    this.elapsed = c.elapsed;
    this.deaths = c.deaths;
    this.falls = c.falls;
    this.peak = c.peak;
    this.reposition();
  }
  checkpoint() {
    if (this.mode !== 'story' || this.finished) return;
    const { elapsed, score, falls, deaths, peak } = this;
    this.save.checkpoint = {
      index: this.index,
      missingHealth: this.maxHealth - this.health,
      enemyHealth: this.enemies.map((e) => e.hp),
      activated: [...this.activated],
      damaged: this.world.nodes.flatMap((n, i) => (n.kind !== 'plate' && n.hp === 1 ? [i] : [])),
      defeated: this.enemies.flatMap((e, i) => (e.dead ? [i] : [])),
      collected: this.world.items.flatMap((item, i) => (item.taken ? [i] : [])),
      score,
      elapsed,
      falls,
      deaths,
      peak,
    };
  }
  private finish(date: Date) {
    if (this.finished) return;
    this.finished = true;
    this.releaseInputs();
    const { save, level } = this;
    if (this.mode === 'daily') {
      this.score += Math.max(
        0,
        3000 - Math.round(this.elapsed * 10) - this.deaths * 500 - this.falls * 100,
      );
      ensureDaily(save, date);
      if (this.stamp === save.daily.stamp) {
        if (!save.daily.completed) {
          save.dailyWins++;
          this.reward(120, 100);
        }
        save.daily.completed = true;
        save.daily.score = Math.max(save.daily.score, this.score);
      }
      this.earn('daily');
    } else {
      if (this.mode === 'story') {
        delete save.checkpoint;
        save.level = Math.max(save.level, Math.min(this.index + 1, LEVELS.length - 1));
        if (!save.cleared.includes(level.id)) {
          save.cleared.push(level.id);
          this.reward(100, 100);
        }
        if (save.cleared.length === 3) this.earn('journey');
        save.bestTimes[level.id] = Math.min(save.bestTimes[level.id] ?? Infinity, this.elapsed);
      } else {
        if (!save.veteran.includes(level.id)) {
          save.veteran.push(level.id);
          this.reward(150, 150);
        }
        if (save.veteran.length === 3) this.earn('veteran');
      }
      if (!this.falls && !this.deaths) this.earn('clean');
    }
    this.reward(30, 40);
    this.emit('finish');
  }
  releaseInputs() {
    this.keys.clear();
    this.stick.x = this.stick.z = 0;
    this.charge = this.jumpBuffer = this.actionBuffer = 0;
  }
  press(key: string) {
    if (this.finished || this.paused || this.keys.has(key)) return;
    this.keys.add(key);
    switch (key) {
      case 'KeyE':
        this.interact();
        break;
      case 'Space':
        this.jumpBuffer = 0.15;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.dash();
        break;
      case 'KeyF':
        if (!this.heavyCooldown && this.stamina >= 18) this.charge = 0.001;
        break;
      case 'KeyR':
        this.queue('R');
        break;
      case 'Mouse0':
      case 'KeyQ':
        this.queue('Q');
        break;
      case 'Tab':
        this.target = this.target
          ? null
          : (this.nearest(this.enemies.filter((e) => !e.dead && dist(this.player, e) < 22)) ?? null);
        this.notice(this.target ? '锁定目标' : '自由视角');
        break;
    }
  }
  release(key: string, cancelled = false) {
    if (cancelled && key === 'KeyF') this.charge = 0;
    if (key === 'KeyF' && this.charge && !this.paused && !this.finished) this.queue('F');
    this.keys.delete(key);
  }
  private queue(type: 'Q' | 'F' | 'R') {
    if (this.attackType === 'F' && this.actionBuffer) return;
    this.actionBuffer = type === 'F' ? 0.55 : 0.17;
    this.attackType = type;
  }
  private interact() {
    if (this.mode === 'daily') return;
    if (this.closeTo(this.world.portal)) {
      if (this.ready) this.finish(new Date());
      else this.notice('星门仍受封印');
      return;
    }
    const n = this.resonantPlate;
    if (n) this.activate(n);
  }
  private activate(n: Node) {
    n.hp = 0;
    this.activated.push(this.world.nodes.indexOf(n));
    if (n.kind !== 'ore') this.safe = point(n.x, n.y, n.z);
    this.emit(n.kind === 'plate' ? 'pickup' : 'break', n);
    this.reward(n.kind === 'ore' ? 18 : 12, 15);
    this.syncPlatforms();
    this.notice(
      this.ready
        ? '封印解除 · 星门开启'
        : n.kind === 'plate'
          ? this.current === 2
            ? '光桥已升起 · 向北前进'
            : '风脉塔已激活'
          : n.kind === 'night'
            ? '夜晶已采集'
            : '矿簇破碎 · +18 星屑',
    );
  }

  private direction() {
    const x = this.stick.x + has(this.keys, 'KeyD', 'ArrowRight') - has(this.keys, 'KeyA', 'ArrowLeft');
    const z = this.stick.z + has(this.keys, 'KeyW', 'ArrowUp') - has(this.keys, 'KeyS', 'ArrowDown');
    const k = Math.max(1, Math.hypot(x, z));
    const f = forward(this.yaw);
    return point((f.x * z - f.z * x) / k, 0, (f.z * z + f.x * x) / k);
  }
  private dash() {
    if (this.dashCooldown || this.stamina < 25) return;
    let dir = this.direction();
    if (!dir.x && !dir.z) dir = forward(this.yaw);
    const speed = 17 / Math.hypot(dir.x, dir.z);
    this.velocity.x = dir.x * speed;
    this.velocity.z = dir.z * speed;
    this.facing = Math.atan2(dir.x, -dir.z);
    this.dashTimer = 0.16;
    this.dashCooldown = this.attributes.dash;
    this.stamina -= 25;
    this.invulnerable = Math.max(this.invulnerable, 0.24);
    this.evadeTimer = 0.14;
    this.emit('dash');
  }
  private performAttack() {
    const key = this.attackType;
    this.actionBuffer = 0;
    const power = clamp(this.charge / 0.9, 0, 1);
    if (key === 'F') this.charge = 0;
    const ranged = key === 'R',
      heavy = key === 'F';
    if (ranged && (this.stamina < 12 || this.projectileCooldown)) return;
    if (heavy && (this.stamina < 18 || this.heavyCooldown)) return;
    const p = this.player;
    const dir = this.direction();
    const facing = dir.x || dir.z ? Math.atan2(dir.x, -dir.z) : this.yaw;
    const range = ranged ? 24 : heavy ? 3.8 : 2.95;
    const available = this.enemies.filter(
      (e) =>
        !e.dead &&
        dist(p, e) < range + (e.kind === 'boss' ? 0.8 : 0) &&
        (ranged || Math.abs(e.y - p.y) < 2.1),
    );
    const aim =
      this.target && available.includes(this.target)
        ? this.target
        : (this.nearest(
            available.filter((e) => Math.cos(angle(p, e) - facing) > (ranged ? 0.55 : -0.15)),
          ) ?? (ranged ? undefined : this.nearest(available)));
    this.facing = aim ? angle(p, aim) : facing;
    if (ranged) {
      this.stamina -= 12;
      this.projectileCooldown = 0.58;
      this.attackCooldown = 0.2;
      const at = point(p.x, p.y + 1, p.z);
      const f = forward(this.facing);
      const goal = aim ? point(aim.x, aim.y + 1, aim.z) : point(at.x + f.x * 20, at.y, at.z + f.z * 20);
      this.shoot(at, goal, Math.round(34 * this.attributes.shot), true, 24);
      this.emit('cast');
      return;
    }
    if (heavy) {
      this.stamina -= 18;
      this.heavyCooldown = 1.05;
      this.chain = 0;
    } else {
      this.chain = this.elapsed - this.lastAttack < 0.85 ? (this.chain % 3) + 1 : 1;
      this.lastAttack = this.elapsed;
    }
    this.attackDuration = this.attackTime = heavy ? 0.48 : this.chain === 3 ? 0.4 : 0.255;
    this.attackCooldown = this.attackTime;
    this.emit(heavy ? 'smash' : 'slash', p, this.chain);
    const damage = Math.round(
      (heavy ? 39 + power * 46 : [0, 19, 23, 34][this.chain]) * this.attributes.melee,
    );
    for (const e of available) {
      if (heavy || Math.cos(angle(p, e) - this.facing) > (this.chain === 3 ? -0.6 : 0.05))
        this.strike(e, damage, heavy);
    }
    for (const n of this.world.nodes) {
      if (n.hp && n.kind !== 'plate' && this.closeTo(n, range)) {
        n.hp -= heavy ? 2 : 1;
        this.dirty = true;
        if (n.hp <= 0) this.activate(n);
        else this.emit('hit', n);
      }
    }
  }
  shoot(at: Point, goal: Point, damage: number, friendly = false, speed = 9) {
    const d = distance(goal, at) || 1;
    this.bolts.push({
      x: at.x,
      y: at.y,
      z: at.z,
      v: point(((goal.x - at.x) * speed) / d, ((goal.y - at.y) * speed) / d, ((goal.z - at.z) * speed) / d),
      damage,
      friendly,
      life: friendly ? 1.35 : 3.6,
    });
  }
  private strike(e: Enemy, damage: number, heavy = false) {
    if (e.dead || e.transition > 0) return;
    if (e.kind === 'warden' && !e.stun && !heavy && Math.cos(angle(e, this.player) - e.facing) > 0.1)
      damage = Math.ceil(damage * 0.45);
    if (heavy && e.kind === 'warden') {
      e.stun = 1.15;
      e.action = null;
      e.cooldown = 1.3;
      this.notice('重卫破甲');
    }
    const boss = e.kind === 'boss';
    const floor = boss ? Math.round(((3 - e.phase) * e.maxHp) / 3) : 0;
    const dealt = Math.min(e.hp - floor, damage);
    e.hp -= dealt;
    e.flash = 0.13;
    e.alert = true;
    this.combo = Math.min(99, this.combo + 1);
    this.comboTimer = 2.35;
    this.peak = Math.max(this.combo, this.peak);
    this.save.bestCombo = Math.max(this.peak, this.save.bestCombo);
    if (this.combo >= 8) this.earn('chain');
    this.score += dealt * 2 + this.combo * 3;
    this.dirty = true;
    this.hitStop = heavy ? 0.085 : 0.045;
    this.emit('hit', point(e.x, e.y + (boss ? 1.25 : 0), e.z), dealt);
    if (e.hp <= 0) {
      e.dead = true;
      if (this.target === e) this.target = null;
      this.score += boss ? 1000 : 100;
      this.reward(boss ? 140 : 12, boss ? 100 : 20);
      if (!this.save.archives.includes(e.kind)) this.save.archives.push(e.kind);
      this.earn('strike');
      if (this.save.archives.length === 4) this.earn('scholar');
      this.emit('kill', e);
      if (boss) {
        this.notice('执政官已陨落 · 星门开启');
        this.bolts.length = 0;
        this.hazards.length = 0;
      }
    } else if (boss && e.hp === floor) {
      e.phase++;
      e.sequence = 0;
      e.action = null;
      e.transition = 1.15;
      e.cooldown = 1.2;
      this.notice(e.phase === 2 ? '第二形态 · 流焰弹幕' : '最终形态 · 熔火天降');
      this.emit('phase', e, e.phase);
    }
  }
  hurt(damage: number) {
    if (this.paused || this.finished || damage <= 0) return;
    if (this.invulnerable > 0) {
      if (this.evadeTimer > 0) {
        this.evadeTimer = 0;
        this.stamina = Math.min(100, this.stamina + 20);
        this.dashCooldown = 0;
        this.emit('perfect');
        this.earn('dodge');
        this.notice('完美闪避 · 冲刺重置');
      }
      return;
    }
    const hit = Math.round(damage * (this.mode === 'veteran' ? 1.4 : 1));
    this.health = Math.max(0, this.health - hit);
    this.dirty = true;
    this.invulnerable = 0.7;
    this.hurtFlash = 0.3;
    this.combo = 0;
    this.emit('hurt', this.player, hit);
    if (!this.health) this.recover(true);
  }
  private reposition() {
    Object.assign(this.player, this.safe);
    Object.assign(this.velocity, point(0, 0, 0));
    this.ground =
      this.world.floors.find((f) => contains(f, this.safe) && Math.abs(f.y - this.safe.y) < 0.1) ?? null;
    this.yaw = this.facing = 0;
    this.pitch = 0.38;
    this.jumps = this.dashTimer = this.evadeTimer = this.combo = this.attackTime = this.hitStop = 0;
    this.attackCooldown = this.heavyCooldown = this.projectileCooldown = this.dashCooldown = 0;
    this.lastAttack = -5;
    this.gliding = false;
    this.target = null;
    this.releaseInputs();
    this.invulnerable = 2;
  }
  recover(death = false) {
    if (this.finished) return;
    if (death) {
      this.deaths++;
      this.health = this.maxHealth;
      this.stamina = 100;
      if (this.boss) {
        const boss = this.boss;
        boss.hp = Math.round((boss.maxHp * (4 - boss.phase)) / 3);
        boss.alert = false;
        boss.x = boss.home.x;
        boss.z = boss.home.z;
        boss.y = boss.home.y;
        boss.transition = 0;
      }
    } else {
      this.falls++;
      this.health = Math.max(1, this.health - 10);
    }
    this.reposition();
    this.hazards.length = this.bolts.length = 0;
    for (const e of this.enemies) {
      e.action = null;
      e.cooldown = 2;
      if (dist(e, this.player) < 5) {
        e.x = e.home.x;
        e.z = e.home.z;
      }
    }
    this.emit('return');
    this.notice(death ? '核心重启 · 回到检查点' : '回到安全点 · 生命 −10');
    this.dirty = true;
  }
  private syncPlatforms() {
    for (const f of this.world.floors) {
      if (f.bridge) f.active = this.current >= 2;
      if (!(f.lift || f.travel)) continue;
      const oldY = f.y,
        oldX = f.x;
      f.y = f.base.y + f.lift * Math.sin(this.elapsed * 1.45);
      f.x = f.base.x + f.travel * Math.sin(this.elapsed * 0.95);
      if (f === this.ground) {
        this.player.x += f.x - oldX;
        this.player.y += f.y - oldY;
      }
    }
  }
  private move(dt: number) {
    const d = this.direction(),
      p = this.player,
      v = this.velocity;
    if (this.target && dist(this.target, p) > 26) this.target = null;
    if (this.target) {
      const delta = angle(p, this.target) - this.yaw;
      this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-10 * dt));
    } else {
      this.yaw += (Number(this.keys.has('KeyC')) - Number(this.keys.has('KeyZ'))) * dt * 2.35;
    }
    if (!this.dashTimer) {
      const speed = this.charge ? 3.7 : 6.8;
      const k = 1 - Math.exp(-(this.ground ? 21 : 12) * dt);
      v.x += (d.x * speed - v.x) * k;
      v.z += (d.z * speed - v.z) * k;
      if (!this.attackTime) {
        if (this.target) this.facing = angle(p, this.target);
        else if (d.x || d.z) this.facing = Math.atan2(d.x, -d.z);
      }
    }
    this.coyote = this.ground ? 0.11 : stepDown(this.coyote, dt);
    if (this.jumpBuffer && (this.coyote || this.jumps < 2)) {
      this.jumps = this.coyote ? 1 : 2;
      v.y = this.jumps === 1 ? 9.4 : 8.8;
      this.ground = null;
      this.coyote = this.jumpBuffer = 0;
      this.emit('jump', p, this.jumps);
    }
    this.jumpBuffer = stepDown(this.jumpBuffer, dt);
    const oldY = p.y,
      oldX = p.x,
      oldZ = p.z;
    const holdingGlide = !this.ground && this.keys.has('Space') && v.y < 0;
    this.gliding = holdingGlide && this.stamina > 0;
    if (this.gliding) v.y = Math.max(-1.6, v.y);
    else v.y -= 22 * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    // Stop at the face of a raised terrace until the player jumps. Moving lifts
    // are one-way so they cannot pin a player against a neighbouring island.
    for (const tile of this.world.floors) {
      if (
        tile.lift ||
        tile.travel ||
        tile === this.ground ||
        tile.y <= p.y + (this.ground ? 0.42 : 0.045) ||
        !contains(tile, p, 0.09)
      )
        continue;
      if (Math.abs(oldX - tile.x) > tile.w / 2 + 0.09) {
        p.x = oldX;
        v.x = 0;
      }
      if (Math.abs(oldZ - tile.z) > tile.d / 2 + 0.09) {
        p.z = oldZ;
        v.z = 0;
      }
    }
    // Land on the highest crossed surface, including shallow bridge steps.
    let ground: Floor | null = null;
    for (const tile of this.world.floors) {
      if (!contains(tile, p, 0.12) || v.y > 0) continue;
      if (
        oldY >= tile.y - (this.ground ? 0.42 : 0.045) &&
        p.y <= tile.y + 0.001 &&
        (!ground || tile.y > ground.y)
      )
        ground = tile;
    }
    if (ground) {
      if (v.y < -6) this.emit('land');
      p.y = ground.y;
      v.y = 0;
      this.jumps = 0;
      this.gliding = false;
    }
    this.ground = ground;
    if (p.y < -4) {
      this.recover();
      return;
    }
    // Holding glide at zero must not alternate recharge and lift every few frames.
    const energyRate = holdingGlide && !ground ? -12 : this.charge || this.dashTimer ? 0 : this.attributes.energy;
    this.stamina = clamp(this.stamina + energyRate * dt, 0, 100);
    if (!this.stamina) this.gliding = false;
    const next = this.world.nodes[this.current];
    if (ground && next?.kind === 'plate' && this.closeTo(next, 1.24)) this.activate(next);
    for (const item of this.world.items) {
      if (
        item.taken ||
        distance(item, p) > this.attributes.reach ||
        (item.kind === 'health' && this.health >= this.maxHealth)
      )
        continue;
      item.taken = true;
      if (item.kind === 'health') {
        this.health = Math.min(this.maxHealth, this.health + 35);
        this.notice('核心修复 · 生命恢复');
      } else if (item.kind === 'relic' && !this.save.discovered.includes(this.level.id)) {
        this.save.discovered.push(this.level.id);
        this.reward(65, 50);
        this.notice('发现隐藏遗物 · ' + this.level.treasure);
        if (this.save.discovered.length === 3) this.earn('explorer');
      } else {
        this.reward(12, 5);
        this.notice('星屑 +12');
      }
      this.emit('pickup', item);
      this.dirty = true;
    }
  }

  private projectiles(dt: number) {
    const p = this.player;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      if (!b) break;
      b.life -= dt;
      b.x += b.v.x * dt;
      b.y += b.v.y * dt;
      b.z += b.v.z * dt;
      if (b.friendly) {
        const hit = this.enemies.find(
          (e) =>
            !e.dead &&
            dist(e, b) < (e.kind === 'boss' ? 1.45 : 0.85) &&
            b.y > e.y - 0.25 &&
            b.y < e.y + (e.kind === 'boss' ? 3.8 : 2.2),
        );
        if (hit) {
          this.strike(hit, b.damage);
          b.life = 0;
        }
      } else if (dist(b, p) < 0.68 && Math.abs(b.y - p.y - 0.9) < 1) {
        this.hurt(b.damage);
        b.life = 0;
      }
      if (b.life <= 0) this.bolts.splice(i, 1);
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (!h) break;
      h.remaining -= dt;
      if (h.remaining <= 0 || h.owner.dead) {
        this.hazards.splice(i, 1);
        if (!h.owner.dead) {
          this.emit('smash', h, -1);
          if (dist(p, h) <= h.radius && Math.abs(p.y - h.y) < 1.4) this.hurt(h.damage);
        }
      }
    }
  }
  // Fixed substeps keep collision, charge and dodge windows consistent across frame rates.
  advance(seconds: number, date?: Date) {
    if (this.paused || this.finished) return;
    this.accumulator += Math.min(Math.max(seconds, 0), 0.25);
    while (this.accumulator + 1e-10 >= STEP && !this.finished) {
      this.accumulator -= STEP;
      this.step(STEP, date);
    }
  }
  private step(dt: number, date?: Date) {
    if (this.hitStop > 0) {
      this.hitStop = stepDown(this.hitStop, dt);
      return;
    }
    this.elapsed += dt;
    if (this.charge && this.keys.has('KeyF')) this.charge = Math.min(0.9, this.charge + dt);
    if (!this.actionBuffer && (this.keys.has('KeyQ') || this.keys.has('Mouse0')) && !this.charge)
      this.queue('Q');
    if (this.actionBuffer && !this.attackCooldown && !this.dashTimer) this.performAttack();
    this.syncPlatforms();
    this.move(dt);
    advanceFoes(this, dt);
    this.projectiles(dt);
    for (const timer of [
      'attackTime',
      'actionBuffer',
      'attackCooldown',
      'dashTimer',
      'dashCooldown',
      'projectileCooldown',
      'heavyCooldown',
      'evadeTimer',
      'invulnerable',
      'hurtFlash',
      'comboTimer',
    ] as const) {
      this[timer] = stepDown(this[timer], dt);
    }
    if (!this.comboTimer) this.combo = 0;
    if (!this.actionBuffer && !this.keys.has('KeyF')) this.charge = 0;
    if (this.mode === 'daily' && !this.aliveEnemies) {
      if (this.wave === 3) {
        this.finish(date ?? new Date());
        return;
      }
      if (!this.intermission) {
        this.bolts.length = 0;
        this.intermission = 2.4;
        this.notice('波次清除 · 核心修复');
        this.health = Math.min(this.maxHealth, this.health + 20);
      }
      this.intermission = stepDown(this.intermission, dt);
      if (!this.intermission) {
        this.wave++;
        this.addWave();
      }
    }
  }
}
