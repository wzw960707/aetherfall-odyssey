import type { Checkpoint, Mode, Point, SaveData, Supply, Drop } from './types';
import {
  clamp,
  confine,
  ventCycle,
  contains,
  dist,
  distance,
  floorBelow,
  layout,
  LEVELS,
  point,
  spawn,
  randomSequence, rimRadius, sanctuaryLayout, type Landmark,
  waveFor,
  type Foe,
  type Floor,
  type Layout,
  type Node,
} from './levels';
import { award, medals, stats, stock, supplies, blessings, bossNames, bossSubtitles,
  duos, resonances, fullCollection, masterTitle, type Affix, type Blessing, type Medal } from './progression';
import { dailySeed, ensureDaily, todayStamp } from './save';
import { advanceFoes, createEnemy, waveWidth, type Enemy } from './opponents';

import { chooseBlessings, grade, palettes, rooms, shopPrices, rushLayout, rushOrder, towerLayout, towerRoom, veteranMods, type Room, type Decision } from './challenges';
import { campaignGoal, type Objective } from './navigation';
export { LEVELS };
export type Effect =
  | 'slash'
  | 'smash'
  | 'armorBreak'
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
  | 'return'
  | 'pulse'
  | 'fire'
  | 'wind'
  | 'lava'
  | 'roar'
  | 'warning'
  | 'guard'
  | 'parry'
  | 'plunge'
  | 'ultimate';
// Combat presentation events kept explicit so HUD, audio and view layers can
// react without reaching into simulation state.
export type Event = { effect: Effect; at: Point; value?: number };
export type Bolt = Point & { v: Point; origin?: Point; life: number; friendly: boolean; damage: number; ignore?: Enemy; delay?: number; piercing?: boolean };
export type Hazard = Point & {
  radius: number;
  remaining: number;
  duration: number;
  damage: number;
  owner: Enemy;
  shockwave?: boolean;
};
export const STEP = 1 / 60;
export const BOSS_INTRO_SECONDS = 2;
export const DPS_WINDOW = 5;
export interface BossIntro {
  name: string;
  subtitle: string;
  remaining: number;
  boss: Enemy;
}
const angle = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);
export const forward = (yaw: number) => point(Math.sin(yaw), 0, -Math.cos(yaw));
const stepDown = (v: number, dt: number) => Math.max(0, v - dt);
function has(keys: Set<string>, a: string, b: string) {
  return Number(keys.has(a) || keys.has(b));
}

export class AetherfallGame {
  readonly level;
  world: Layout;
  revision = 0;
  private readonly random: () => number;
  private readonly towerSeed: number;
  room: Room = 'fight';
  decision?: Decision;
  blessings: Partial<Record<Blessing,number>> = {};
  offers: Blessing[] = [];
  floorCleared = false;
  hubPanel?: 'map' | 'upgrade';
  eventBranch?: 'offering' | 'chest' | 'rest';
  bonusBlessing?: Blessing;
  bossIntro?: BossIntro;
  private introduced?: Enemy;
  private trainingTime=0;
  private readonly trainingHits: {time:number;damage:number}[] = [];
  private mastered: boolean;
  starLog = '';
  extraction = false;
  failed = false;
  hits = 0;
  dodges = 0;
  private clearedKills = 0;
  readonly drops: Array<Point & {kind:Drop; life:number}> = [];
  overload = 0;
  haste = 0;
  shield = false;
  updraft = false;
  private windFlight = false;
  glideWarning = false;
  /** Precision guard starts a short pre-impact window. */
  guardTimer = 0;
  guardCooldown = 0;
  guarding = false;
  parries = 0;
  /** Aether Burst charge is shared by attacks, armor breaks and perfect timing. */
  ultimateCharge = 0;
  ultimateCooldown = 0;
  plunging = false;
  private plungeLanding = false;
  guide = 0;
  airborneHold = 0;
  private gateOpen = false;
  private gateApproach?: Point;
  private lastPad?: Point;
  private reading?: Layout['secrets'][number];
  private readonly lessons = new Set<string>();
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
  perfectTime = 0;
  hostileTime = 0;
  lastDeath?: Point & { facing: number };
  /** Directional impulse applied to the player after a hit. */
  readonly knockback = point(0, 0, 0);
  hitStop = 0;
  combo = 0;
  comboTimer = 0;
  chain = 0;
  attackCooldown = 0;
  attackTime = 0;
  attackDuration = 0;
  heavyCooldown = 0;
  charge = 0;
  /** Power survives key release until the swing ends. Chain zero denotes a heavy swing. */
  attackPower = 0;
  get heavyAttack() { return this.attackTime > 0 && this.chain === 0; }
  projectileCooldown = 0;
  target: Enemy | null = null;
  safe = { ...spawn };
  private jumpBuffer = 0;
  private coyote = 0.1;
  private actionBuffer = 0;
  private attackType: 'Q' | 'F' | 'R' = 'Q';
  private lastAttack = -5;
  private lavaTimer = 0;
  private accumulator = 0;

  constructor(
    readonly save: SaveData,
    readonly index: number,
    readonly mode: Mode = 'story',
    date = new Date(),
    resume = false,
    runSeed = Math.floor(Math.random() * 0x100000000),
  ) {
    this.stamp = todayStamp(date);
    this.seed = dailySeed(date);
    this.towerSeed = runSeed;
    this.random = randomSequence(mode === 'daily' ? this.seed : runSeed);
    this.level = LEVELS[index];
    this.mastered = fullCollection(save);
    this.attributes = stats(save);
    this.health = this.maxHealth;
    this.world = mode === 'hub' ? sanctuaryLayout() : mode === 'tower' ? towerLayout(runSeed,1,this.room) :
      mode === 'rush' ? rushLayout() : layout(index, mode === 'daily');
    this.ground = this.world.floors[0];
    if(this.world.start) {
      this.safe = {...this.world.start};
      Object.assign(this.player,this.safe);
      this.zoom=8.3;
      this.pitch=.42;
    }
    if(mode==='tower') {
      this.loadTower();
    } else if(mode==='rush') {
      this.spawnRush();
    } else if (mode === 'daily') {
      ensureDaily(save, date);
      this.addWave();
    } else {
      this.world.foes.forEach((f) => this.spawnEnemy(f));
      if (resume && mode === 'story' && save.checkpoint?.index === index) this.restore(save.checkpoint);
    }
    if (mode==='veteran') this.recordAffixes();
    this.syncPlatforms();
  }
  get palette() {
    return this.mode==='hub' ? palettes.hub : this.mode==='tower' ? palettes[this.room] : undefined;
  }
  get zoneName() {
    return this.mode==='hub' ? '星守圣所' : this.mode==='tower' ? rooms[this.room] : this.level.name;
  }
  get hasMasterTitle() { return this.mastered; }
  get duos() { return resonances(this.blessings); }
  get trainingDps() {
    return this.trainingHits.reduce((sum,h)=>sum+h.damage,0) / DPS_WINDOW;
  }
  get lastTrainingHit() { return this.trainingHits.at(-1)?.damage ?? 0; }
  get dummy() { return this.enemies.find(e=>e.training); }
  get modalDecision() {
    return this.decision==='blessing' || this.decision==='ascend' || this.decision==='extract';
  }
  get maxHealth() {
    return this.attributes.maxHealth;
  }
  get ultimateReady() {
    return this.ultimateCharge >= 100 && this.ultimateCooldown <= 0;
  }
  get ultimatePercent() {
    return clamp(this.ultimateCharge, 0, 100);
  }
  get parryActive() {
    return this.guardTimer > 0;
  }
  get boss() {
    return this.enemies.find((e) => e.kind === 'boss' && !e.dead);
  }
  get guardian() {
    return this.enemies.find(e=>e.guardian && !e.dead);
  }
  get squad() {
    return this.enemies.filter(e=>(e.guardian || e.escort) && !e.dead);
  }
  get affixes(): Affix[] {
    if (this.mode==='tower' && this.room==='elite')
      return veteranMods[(Math.floor(this.wave/8)+2)%veteranMods.length];
    return this.mode==='veteran' ? veteranMods[this.index] : [];
  }
  get multiplier() {
    return this.mode==='daily' ? 1 + 0.25 * Math.floor((this.wave-1)/3) : 1;
  }
  get rating() {
    return this.failed ? 'C' : grade(this.hits,this.dodges,this.falls,this.deaths,this.peak,this.elapsed,
      this.mode==='daily'?Math.ceil(this.wave/3):this.mode==='tower'||this.mode==='rush'?this.wave:1);
  }
  get healing() {
    return this.health < this.maxHealth*0.3 ? this.nearest(this.world.items.filter(i=>i.kind==='health'&&!i.taken)) : undefined;
  }
  get hasteFactor() {
    return (this.haste>0?1.3:1) * Math.min(3,1+0.15*(this.blessings.speed??0));
  }
  get glideCost() {
    return this.save.equipped.includes('sky') ? 7.2 : 12;
  }
  get station() {
    return this.world.landmarks.find(l=>l.kind==='well');
  }
  get nearbyLandmark() {
    return this.nearest(this.world.landmarks.filter(l=>this.closeTo(l,2.45)));
  }
  landmarkName(l: Landmark) {
    if (l.used) return '已售罄';
    switch(l.kind) {
      case 'chart': return '星图台';
      case 'forge': return '锻造台';
      case 'merchant': return '星屑商人';
      case 'well': return this.room==='shop' ? '离店印记' : '静息之泉';
      case 'chest': return '右像 · 开启秘箱';
      case 'offering': return '左像 · 献祭';
      case 'blessing': return this.bonusBlessing ? blessings[this.bonusBlessing][0] : '祝福';
      default: return supplies[l.kind].name;
    }
  }
  private landmarkPrompt(l: Landmark) {
    const name=this.landmarkName(l);
    if (l.used) return name;
    switch(l.kind) {
      case 'chart': return 'E　星图台 · 世界地图与试炼';
      case 'forge': return 'E　锻造台 · 强化与遗物装配';
      case 'merchant': return '星屑商人 · 靠近展台选购，或在北侧印记离店';
      case 'well':
        if (this.ready || this.eventBranch) return '';
        return 'E　'+(this.decision?'确认 · ':'')+(this.room==='shop'?'不购物，开启星门':'放弃祭礼，恢复 60 生命');
      case 'offering':
        if (this.eventBranch) return '';
        return 'E　左像 · 献出 25 生命，获得 '+blessings[this.bonusBlessing!].join(' · ');
      case 'chest': return this.eventBranch ? '' : 'E　右像 · 唤醒噬星宝箱，击败可获 80 星屑';
      default: {
        const desc=l.kind==='blessing'?blessings[this.bonusBlessing!][1]:supplies[l.kind].description;
        return 'E　'+name+' · '+shopPrices[l.kind]+' 星屑 · '+desc;
      }
    }
  }
  get squadActive() {
    return (this.mode==='story'||this.mode==='veteran') && this.index<2 &&
      this.current===this.required && this.puzzleSolved;
  }
  private get puzzleSolved() {
    return this.world.switches.every(s=>s.hitAt!==undefined);
  }
  get livingTargets() {
    return this.enemies.filter(e=>!e.dead && !this.dormant(e));
  }
  dormant(e:Enemy) {
    return !!(e.guardian||e.escort) && !this.squadActive;
  }
  protectedByOre(e:Enemy) {
    return !e.broken && this.affixes.includes('shell') &&
      this.world.nodes.some(n=>n.kind!=='plate' && n.hp && dist(n,e)<=7);
  }
  teach(id:string, text:string) {
    if (this.lessons.has(id)) return;
    this.lessons.add(id);
    this.notice(text);
  }
  get aliveEnemies() {
    return this.enemies.filter((e) => !e.dead).length;
  }
  get required() {
    return this.index === 0 ? 3 : this.index === 1 ? 5 : 1;
  }
  get current() {
    if (this.mode === 'daily') return this.clearedKills + this.enemies.filter((e) => e.dead).length;
    if (this.index === 2) return this.boss ? 0 : 1;
    return this.world.nodes.filter((n) => n.kind !== 'ore' && !n.hp).length;
  }
  get ready() {
    if (this.mode==='daily') return this.extraction;
    if (this.mode==='tower') return this.floorCleared;
    if (this.mode==='rush'||this.mode==='hub') return false;
    return this.current === this.required && this.puzzleSolved && !this.squad.length;
  }
  get objective(): Objective {
    const pos = this.player;
    if (this.mode==='hub') {
      const [chart,forge]=this.world.landmarks;
      if (this.dummy && dist(pos,this.dummy)<4.2) return {
        label:'训练木偶',hint:'连击练习 · 红圈收拢时格挡',pos:this.dummy,count:'精准格挡 ×'+this.parries,
      };
      if(this.nearbyLandmark===forge)
        return {label:'锻造台', hint:'强化装备 · 装配核心遗物',pos:forge,count:'星守圣所'};
      return {label:'星图台 · 启程',hint:'左侧锻造 · 右侧训练',pos:chart,count:'星守圣所'};
    }
    if (this.mode === 'daily') {
      return {
        label: '每日猎场 · 第 ' + this.wave + ' 波',
        hint: this.extraction?'星门已开启 · 撤离或继续':this.intermission ? '准备下一波' : '清除所有敌人',
        pos: this.extraction ? this.world.portal : this.nearest(this.livingTargets) ?? pos,
        count: '星屑 ×' + this.multiplier,
      };
    }
    if(this.mode==='rush') return {label:'执政官连战',hint:this.intermission?'场边治疗球 · '+Math.ceil(this.intermission)+' 秒后开战':'连续击败三名首领',
      pos:this.boss??this.world.items.find(i=>!i.taken)??pos,count:this.wave+' / 3'};
    if(this.mode==='tower') {
      const trading=this.room==='shop', choosing=this.room==='event' && !this.eventBranch;
      const landmark=this.nearest(this.world.landmarks.filter(l=>!l.used && l.kind!=='merchant'));
      const hint=this.ready?'前往星门 · 登层或撤离':trading?'靠近展台购买 · 北侧印记可离店':
        choosing?'左右择一 · 北侧泉水可休息':this.eventBranch==='chest'?'击败噬星宝箱':'消灭守层敌人';
      return {label:'星环试炼 · '+rooms[this.room], hint,
        pos:this.ready?this.world.portal:landmark && (trading||choosing)?landmark:this.nearest(this.livingTargets)??pos,
        count:'第 '+this.wave+' 层'};
    }
    return campaignGoal(this);
  }
  private get nearbySecret() {
    return this.world.secrets.find(s=>(!s.opened && this.closeTo(s.chest,1.8)) || this.closeTo(s.tablet,1.8));
  }
  private get aimedSwitch() {
    if (this.target) return;
    return this.nearest(this.world.switches.filter(s=>s.hitAt===undefined &&
      dist(this.player,s)>=4 && dist(this.player,s)<=20 &&
      Math.cos(angle(this.player,s)-this.yaw)>.86));
  }
  get inscription() {
    return this.reading?.inscription;
  }
  get interactionKey() {
    if (this.nearbyLandmark) return this.prompt.startsWith('E　') ? 'KeyE' : undefined;
    if (this.closeTo(this.world.portal)) return this.ready ? 'KeyE' : undefined;
    if (this.resonantPlate || this.nearbySecret) return 'KeyE';
    if (this.aimedSwitch) return 'KeyR';
    if (this.world.nodes.some(n => n.kind !== 'plate' && n.hp && this.closeTo(n, 2.5))) return 'KeyF';
  }
  get prompt() {
    const landmark=this.nearbyLandmark;
    if (landmark) return this.landmarkPrompt(landmark);
    if (this.mode==='hub') return '';
    if(this.mode==='rush'||(this.mode==='daily'&&!this.ready)) return '';
    if (this.closeTo(this.world.portal)) return this.ready ? 'E　穿过星门' : '星门封印中 · 请先完成主线';
    const secret = this.nearbySecret;
    if (secret) return this.closeTo(secret.tablet,1.8) ?
      (this.reading ? 'E　收起碑文' : 'E　阅读石碑') : 'E　开启星屑宝箱';
    if (this.aimedSwitch) return 'R　击碎共鸣晶石';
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
    const scale = this.mode==='veteran'?1.45:this.mode==='tower'?1+(this.wave-1)*0.12:
      this.mode==='daily'?(1+0.085*(this.wave-1))*(f.kind==='boss'?1.35:1):1;
    this.enemies.push(createEnemy(f, this.enemies.length, scale));
  }
  private resetRoster() {
    this.enemies.length = this.bolts.length = this.hazards.length = 0;
    this.target = null;
    this.guide = 0;
    this.gateOpen = false;
  }
  private spawnRush() {
    this.resetRoster();
    this.spawnEnemy({kind:'boss',bossType:rushOrder[this.wave-1],...point(0,0,-8)});
    this.boss!.alert = true;
    this.beginIntro(this.boss!);
  }
  awaitingIntro(boss:Enemy) {
    return (this.mode==='story'||this.mode==='veteran') && boss.kind==='boss' && boss!==this.introduced &&
      boss.hp===boss.maxHp && !boss.action && !!this.world.arena && contains(this.world.arena,boss);
  }
  private beginIntro(boss: Enemy) {
    const type=boss.bossType??'ash';
    this.introduced=boss;
    boss.facing=angle(boss,this.player);
    boss.cooldown=Math.max(boss.cooldown,.6);
    this.bossIntro={name:bossNames[type],subtitle:bossSubtitles[type],remaining:BOSS_INTRO_SECONDS,boss};
    this.releaseInputs();
  }
  private checkMastery() {
    if (!this.mastered && fullCollection(this.save)) {
      this.mastered=true;
      this.notice('图鉴圆满 · 解锁称号「'+masterTitle+'」与星冕光环');
    }
  }
  private recordAffixes() {
    for(const key of this.affixes) if(!this.save.affixesSeen.includes(key))this.save.affixesSeen.push(key);
    this.checkMastery();
    this.dirty=true;
  }
  private grantBlessing(key:Blessing) {
    const previous=this.duos;
    if(!this.save.blessingsSeen.includes(key)) this.save.blessingsSeen.push(key);
    if(!this.save.blessingsTaken.includes(key)) this.save.blessingsTaken.push(key);
    this.blessings[key]=(this.blessings[key]??0)+1;
    this.refresh();
    this.checkMastery();
    for (const id of this.duos) if(!previous.includes(id))
      this.notice('双重共鸣 · '+duos[id].name+'　'+duos[id].effect);
    this.dirty=true;
  }
  private loadTower() {
    this.resetRoster();
    this.floorCleared = false;
    this.eventBranch=undefined;
    this.bonusBlessing=undefined;
    this.room = towerRoom(this.towerSeed,this.wave);
    if (this.room==='elite') this.recordAffixes();
    this.world = towerLayout(this.towerSeed,this.wave,this.room);
    this.world.foes.forEach(f=>this.spawnEnemy(f));
    this.drops.length=this.activated.length=0;
    this.offers = chooseBlessings(this.random);
    for(const id of this.offers) if(!this.save.blessingsSeen.includes(id))this.save.blessingsSeen.push(id);
    this.dirty=true;
    this.decision = 'blessing';
    this.reposition();
    this.revision++;
  }
  choose(action:string,date=new Date()) {
    if (!this.decision || this.finished) return false;
    switch(this.decision) {
      case 'blessing': {
        const key = this.offers.find(k=>k===action);
        if(!key) return false;
        this.grantBlessing(key);
        if(this.station) this.bonusBlessing=this.offers.find(id=>id!==key);
        break;
      }
      case 'event':
        if(action!=='rest' || this.eventBranch) return false;
        this.eventBranch='rest';
        this.health=Math.min(this.maxHealth,this.health+60);
        this.clearFloor();
        break;
      case 'shop':
        if(action==='heal'||action==='shock') {
          const item=this.world.landmarks.find(l=>l.kind===action);
          return !!item && this.buyPedestal(item);
        }
        if(action!=='leave') return false;
        this.clearFloor();
        break;
      case 'extract':
      case 'ascend':
        if (action!=='exit' && action!=='next') return false;
        // Settle the shop reward on departure so each sale deducts exactly its price.
        if(this.mode==='tower' && this.room==='shop') this.reward(15+5*this.wave,25);
        if(action==='exit') {
          this.decision=undefined;
          this.finish(date);
          return true;
        }
        if(action!=='next') return false;
        this.wave++;
        if(this.mode==='tower') {
          this.loadTower();
          return true;
        }
        this.extraction=false;
        this.addWave();
        break;
    }
    this.decision=undefined;
    this.dirty=true;
    return true;
  }
  private clearFloor() {
    if (this.floorCleared) return;
    this.floorCleared=true;
    this.save.records.floor=Math.max(this.save.records.floor,this.wave);
    if(this.wave===4)this.earn('tower');
    if (this.room!=='shop') this.reward(15+5*this.wave,25);
    this.dirty=true;
    this.notice('试炼通过 · 星门开启');
  }
  private addWave() {
    this.clearedKills=this.current;
    this.resetRoster();
    waveFor(this.seed, this.wave).forEach((f) => this.spawnEnemy(f));
    this.notice('每日猎场 · 第 ' + this.wave + ' 波');
  }
  refresh() {
    const old = this.maxHealth;
    this.attributes = stats(this.save);
    this.attributes.melee*=1+0.25*(this.blessings.blade??0);
    this.attributes.shot*=1+0.35*(this.blessings.prism??0);
    this.attributes.energy*=1+0.35*(this.blessings.vigor??0);
    this.attributes.maxHealth+=25*(this.blessings.life??0);
    this.attributes.dash=Math.max(.25,this.attributes.dash-.1*(this.blessings.blink??0));
    this.attributes.reach+=this.blessings.harvest??0;
    this.health = clamp(this.health + this.maxHealth - old, 0, this.maxHealth);
  }
  private reward(shards: number, xp: number, scale=true) {
    this.save.shards += Math.round(shards*(scale?this.multiplier:1));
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
    const camp = this.world.floors[c.camp ?? -1]?.camp;
    if (camp) this.safe = camp;
    // Reaching the fifth vein in a v1 snapshot predates the chasm.
    const switches = c.switches ?? (c.activated.includes(4) ? [0] : []);
    this.world.switches.forEach((s,i)=>{ if(switches.includes(i)) s.hitAt = -1; });
    this.world.secrets.forEach((s,i)=>s.opened = !!c.opened?.includes(i));
    this.world.pillars.forEach((s,i)=>s.broken = !!c.broken?.includes(i));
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
    if(!c.guards && this.squadActive) {
      // A portal opened in a v1 save stays open after the upgrade.
      for(const e of this.squad) { e.dead=true; e.hp=0; }
    }
    if(this.guardian && this.guardian.hp<=this.guardian.maxHp/2)this.guardian.phase=2;
    this.hits=c.hits??0;
    this.dodges=c.dodges??0;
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
      hits:this.hits, dodges:this.dodges, guards:true,
      missingHealth: this.maxHealth - this.health,
      enemyHealth: this.enemies.map((e) => e.hp),
      activated: [...this.activated],
      camp: this.world.floors.findIndex(f=>f.camp===this.safe),
      switches: this.world.switches.flatMap((s,i)=>s.hitAt===undefined ? [] : [i]),
      opened: this.world.secrets.flatMap((s,i)=>s.opened ? [i] : []),
      broken: this.world.pillars.flatMap((s,i)=>s.broken ? [i] : []),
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
          this.reward(120, 100, false);
        }
        save.daily.completed = true;
        save.daily.score = Math.max(save.daily.score, this.score);
      }
      this.save.records.score=Math.max(this.save.records.score,this.score);
      this.earn('daily');
    } else if (this.mode==='rush') {
      this.save.records.rush=[...this.save.records.rush,this.elapsed].sort((a,b)=>a-b).slice(0,10);
      this.earn('rush');
      this.reward(180,150);
    } else if(this.mode==='tower') {
      this.reward(20*this.wave,35);
    } else {
      if (this.mode === 'story') {
        const next=LEVELS[this.index+1];
        const unlock=next && save.level<=this.index;
        this.starLog='星守日志 · '+level.lore+(unlock?'　新航线已开启 · '+next.name:'');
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
    this.gateApproach = undefined;
    this.stick.x = this.stick.z = 0;
    this.charge = this.jumpBuffer = this.actionBuffer = 0;
  }
  press(key: string) {
    if (this.finished || this.paused || this.modalDecision || this.keys.has(key)) return;
    if (this.bossIntro) {
      if (this.bossIntro.boss.hp===this.bossIntro.boss.maxHp) return;
      this.bossIntro=undefined;
    }
    this.keys.add(key);
    switch (key) {
      case 'Digit1':
      case 'Digit2':
        this.consume(key==='Digit1'?'heal':'shock');
        break;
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
        if (!this.ground) {
          this.startPlunge();
        } else if (!this.heavyCooldown && (this.overload || this.stamina >= 18)) this.charge = 0.001;
        break;
      case 'KeyR':
        this.queue('R');
        break;
      case 'KeyC':
      case 'KeyV':
      case 'Mouse2':
        this.guard();
        break;
      case 'KeyX':
      case 'KeyG':
        this.triggerUltimate();
        break;
      case 'Mouse0':
      case 'KeyQ':
        this.queue('Q');
        break;
      case 'Tab':
        this.target = this.target
          ? null
          : (this.nearest(this.livingTargets.filter((e) => dist(this.player, e) < 22)) ?? null);
        this.notice(this.target ? '锁定目标' : '自由视角');
        break;
    }
  }
  release(key: string, cancelled = false) {
    if (cancelled && key === 'KeyF') this.charge = 0;
    if (key === 'KeyF' && this.charge && !this.plunging && !this.paused && !this.finished) this.queue('F');
    if (key === 'KeyC' || key === 'KeyV' || key === 'Mouse2') this.guarding = false;
    this.keys.delete(key);
  }
  private guard() {
    if (this.guardCooldown > 0 || this.plunging) return;
    this.guardTimer = .2;
    this.guarding = true;
    this.guardCooldown = .28;
    this.emit('guard');
  }
  /** Public entry point for deterministic tests and accessibility controls. */
  precisionParry(from?: Enemy) {
    if (this.guardTimer <= 0) return false;
    const source = from ?? this.enemies.find(e => !e.dead && e.action && dist(e, this.player) < 3.4);
    if (!source) return false;
    const melee = source.action?.kind === 'lunge' || source.action?.kind === 'slam' ||
      source.action?.kind === 'quake' || source.action?.kind === 'crawlerPulse';
    if (!melee) return false;
    source.action = null;
    source.stagger = 0;
    source.broken = Math.max(source.broken, 4);
    source.stun = Math.max(source.stun, 1.35);
    source.cooldown = 1.6;
    this.parries++;
    this.health=Math.min(this.maxHealth,this.health+12*(this.blessings.riposte??0));
    if (this.duos.includes('mirror')) this.shield=true;
    this.guardTimer = 0;
    this.guarding = false;
    this.ultimateCharge = Math.min(100, this.ultimateCharge + 24);
    this.emit('parry', this.player, 24);
    this.emit('armorBreak', source, 1);
    for (const foe of this.livingTargets) {
      if (foe === source || dist(foe, this.player) > 6 || foe.transition) continue;
      foe.stagger = Math.max(0, foe.stagger - 42);
      foe.broken = Math.max(foe.broken, 3);
      foe.stun = Math.max(foe.stun, .75);
      foe.action = null;
      this.emit('armorBreak', foe, 1);
    }
    this.notice('精准格挡 · 反制破甲');
    return true;
  }
  private startPlunge() {
    if (this.plunging || this.ground) return;
    this.plunging = this.plungeLanding = true;
    this.charge = 0;
    this.actionBuffer = 0;
    this.attackCooldown = .16;
    this.gliding = false;
    this.velocity.y = -25;
    this.emit('plunge', this.player, 1);
  }
  private plungeShockwave() {
    const at = point(this.player.x, this.player.y, this.player.z);
    const comet = this.blessings.comet??0;
    const radius = 5.2+comet;
    this.emit('plunge', at, radius);
    for (const foe of this.livingTargets) {
      if (foe.transition || dist(foe, at) > radius) continue;
      this.strike(foe, 32+16*comet, true, 'fire', point(foe.x - at.x, 0, foe.z - at.z));
      foe.broken = Math.max(foe.broken, 3.5);
      foe.stun = Math.max(foe.stun, .8);
    }
    for (const node of this.world.nodes) {
      if (node.kind !== 'plate' && node.hp && dist(node, at) <= radius) {
        node.hp = 0;
        this.activate(node);
      }
    }
    this.smashCover(at, radius);
  }
  /** Trigger the equipped relic's Aether Burst. */
  triggerUltimate() {
    if (!this.ultimateReady) return false;
    const relic = this.save.equipped[0];
    this.ultimateCharge = 0;
    this.ultimateCooldown = 3;
    const targets = this.livingTargets.filter(e => dist(e, this.player) <= 11 && !e.transition);
    this.emit('ultimate', this.player, relic === 'sky' ? 1 : relic === 'crystal' ? 2 : relic === 'ember' ? 3 : 0);
    if (relic === 'sky') {
      this.emit('wind', this.player, 11);
      for (const foe of targets) {
        const d = Math.max(.1, dist(foe, this.player));
        foe.knockback.x = (this.player.x - foe.x) / d * 8;
        foe.knockback.z = (this.player.z - foe.z) / d * 8;
        foe.stun = Math.max(foe.stun, .35);
        for (let i = 0; i < 3; i++) this.strike(foe, 13, false, 'fire');
      }
    } else if (relic === 'crystal') {
      const shots = targets.length ? targets : [undefined];
      for (const foe of shots.slice(0, 6)) {
        const goal = foe ? point(foe.x, foe.y + 1, foe.z) : point(this.player.x, this.player.y + 1, this.player.z - 8);
        this.shoot(point(this.player.x, this.player.y + 1, this.player.z), goal, 38, true, 18);
      }
    } else if (relic === 'ember') {
      this.pulse(this.player, 9, true);
      for (const foe of targets) foe.burn = Math.max(foe.burn, 5);
    } else {
      this.pulse(this.player, 8);
      for (const foe of targets) {
        foe.stagger = 0;
        foe.broken = Math.max(foe.broken, 3);
      }
    }
    this.notice(relic === 'sky' ? '以太爆发 · 旋风牵引' : relic === 'crystal' ? '以太爆发 · 陨星齐射' : relic === 'ember' ? '以太爆发 · 太阳新星' : '以太爆发 · 星爆');
    return true;
  }
  /** Shared damage hook for archetype reactions and external combat tools. */
  damageEnemy(enemy: Enemy, amount: number, source?: Point) {
    this.strike(enemy, amount, false, 'fire', source);
  }
  private queue(type: 'Q' | 'F' | 'R') {
    if (this.attackType === 'F' && this.actionBuffer) return;
    this.actionBuffer = type === 'F' ? 0.55 : 0.17;
    this.attackType = type;
  }
  private buyPedestal(l:Landmark) {
    const key=l.kind;
    if(l.used || (key!=='heal' && key!=='shock' && key!=='blessing')) return false;
    if(this.save.shards<shopPrices[key]) {
      this.notice('星屑不足');
      return false;
    }
    if(key==='blessing') {
      this.save.shards-=shopPrices[key];
      this.grantBlessing(this.bonusBlessing!);
    } else if(!stock(this.save,key,true)) {
      this.notice('补给已满');
      return false;
    }
    this.notice('已购入 · '+this.landmarkName(l));
    l.used=true;
    this.emit('pickup',l);
    this.dirty=true;
    return true;
  }
  private interact() {
    const l=this.nearbyLandmark;
    if(l && this.interactionKey==='KeyE') {
      switch(l.kind) {
        case 'chart': this.hubPanel='map'; break;
        case 'forge': this.hubPanel='upgrade'; break;
        case 'well':
          if(this.decision) this.choose(this.room==='shop'?'leave':'rest');
          else this.decision=this.room==='shop'?'shop':'event';
          break;
        case 'offering':
          if(this.health<=25) {this.notice('需要保留至少 1 点生命');break;}
          this.health-=25;
          this.eventBranch='offering';
          this.grantBlessing(this.bonusBlessing!);
          this.emit('pickup',l);
          this.notice('祭礼 · '+blessings[this.bonusBlessing!][0]);
          this.clearFloor();
          break;
        case 'chest':
          this.eventBranch='chest';
          this.spawnEnemy({kind:'mimic',...point(0,0,-2)});
          this.emit('threat',l);
          this.notice('封印解除 · 噬星宝箱现身');
          break;
        default:
          if(this.buyPedestal(l)) this.clearFloor();
      }
      return;
    }
    if(this.mode==='hub') return;
    if(this.mode==='rush') return;
    if (this.closeTo(this.world.portal)) {
      if(this.ready && this.mode==='tower') this.decision='ascend';
      else if(this.ready && this.mode==='daily') this.decision='extract';
      else if (this.ready) this.finish(new Date());
      else this.notice('星门仍受封印');
      return;
    }
    const secret = this.nearbySecret;
    if (secret) {
      if (this.closeTo(secret.tablet,1.8)) {
        this.reading = this.reading ? undefined : secret;
      } else {
        secret.opened = true;
        this.emit('pickup',secret.chest);
        this.reward(75,35);
        this.notice('隐藏宝箱 · 星屑 +75');
      }
      return;
    }
    const n = this.resonantPlate;
    if (n) this.activate(n);
  }
  private activate(n: Node) {
    n.hp = 0;
    this.activated.push(this.world.nodes.indexOf(n));
    if(n.kind!=='plate')this.drop(n);
    if(n.kind==='ore')this.pulse(n,6);
    if (n.kind !== 'ore') this.safe = point(n.x, n.y, n.z);
    this.emit(n.kind === 'plate' ? 'pickup' : 'break', n);
    this.reward(n.kind === 'ore' ? 18 : 12, 15);
    this.syncPlatforms();
    if(n.kind!=='ore' && this.squadActive && this.squad.length) {
      this.notice('星门卫队现身 · 击退精英重卫与双巡弋者');
      return;
    }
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

  private consume(key:Supply) {
    if (this.mode==='hub') return;
    if(!this.save.supplies[key]){
      this.notice('补给已用尽 · 在角色与遗物中补充');
      return;
    }
    if(key==='heal') {
      if(this.health>=this.maxHealth) return;
      this.health=Math.min(this.maxHealth,this.health+Math.ceil(this.maxHealth/2));
      this.emit('pickup');
      this.notice('应急修复 · 恢复生命');
    } else {
      this.pulse(this.player,9);
      this.notice('以太震荡 · 范围破甲');
    }
    this.save.supplies[key]--;
    this.dirty=true;
  }
  private pulse(at:Point, radius:number, flame=false) {
    this.emit(flame?'fire':'pulse',at,radius);
    for(const e of this.livingTargets) {
      if(distance(e,at)>radius || e.transition) continue;
      e.revealed=3;
      if(flame) {
        e.burn=3;
        this.strike(e,22,false,'fire');
      } else {
        e.broken=4;
        if (e.kind!=='boss') {
          e.action=null;
          e.stun=2;
          e.cooldown=2.3;
        }
      }
    }
  }
  private drop(at:Point) {
    if(this.random()>=0.38)return;
    if(this.drops.length===16)this.drops.shift();
    const kind=(['overload','haste','shield'] as const)[Math.floor(this.random()*3)];
    this.drops.push({...point(at.x,at.y,at.z),kind,life:20});
  }
  private powerups(dt:number) {
    for(let i=this.drops.length-1;i>=0;i--) {
      const d=this.drops[i];
      d.life-=dt;
      if(d.life<=0) {this.drops.splice(i,1); continue;}
      if (distance(d,this.player)>this.attributes.reach || d.life>19.65)continue;
      this.drops.splice(i,1);
      if(d.kind==='overload')this.overload=8;
      if(d.kind==='haste')this.haste=10;
      if(d.kind==='shield')this.shield=true;
      this.emit('pickup',d);
      this.notice({overload:'过载核心 · 8 秒技能免耗',haste:'迅捷印记 · 10 秒攻速 +30%',shield:'星辉护盾 · 抵挡一次伤害'}[d.kind]);
    }
    for(const e of this.enemies){
      if(e.dead||!e.burn)continue;
      const before=Math.ceil(e.burn);
      e.burn=stepDown(e.burn,dt);
      if(Math.ceil(e.burn)<before)this.strike(e,7,false,'fire');
    }
  }
  private direction() {
    const x = this.stick.x + has(this.keys, 'KeyD', 'ArrowRight') - has(this.keys, 'KeyA', 'ArrowLeft');
    const z = this.stick.z + has(this.keys, 'KeyW', 'ArrowUp') - has(this.keys, 'KeyS', 'ArrowDown');
    const k = Math.max(1, Math.hypot(x, z));
    const f = forward(this.yaw);
    return point((f.x * z - f.z * x) / k, 0, (f.z * z + f.x * x) / k);
  }
  private dash() {
    if (this.dashCooldown || (!this.overload && this.stamina < 25)) return;
    let dir = this.direction();
    if (!dir.x && !dir.z) dir = forward(this.yaw);
    const speed = 17 / Math.hypot(dir.x, dir.z);
    this.velocity.x = dir.x * speed;
    this.velocity.z = dir.z * speed;
    this.facing = Math.atan2(dir.x, -dir.z);
    this.dashTimer = 0.16;
    this.dashCooldown = this.attributes.dash;
    if(!this.overload)this.stamina -= 25;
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
    if (ranged && ((!this.overload && this.stamina < 12) || this.projectileCooldown)) return;
    if (heavy && ((!this.overload && this.stamina < 18) || this.heavyCooldown)) return;
    const p = this.player;
    const dir = this.direction();
    const facing = dir.x || dir.z ? Math.atan2(dir.x, -dir.z) : this.yaw;
    const range = ranged ? 24 : heavy ? 3.8 : 2.95;
    const available = this.livingTargets.filter(
      (e) =>
        !e.dead &&
        dist(p, e) < range + (e.kind === 'boss' ? 0.8 : 0) &&
        (ranged || e.kind === 'tempest' || Math.abs(e.y - p.y) < 2.1),
    );
    const aim =
      this.target && available.includes(this.target)
        ? this.target
        : (this.nearest(
            available.filter((e) => Math.cos(angle(p, e) - facing) > (ranged ? 0.55 : -0.15)),
          ) ?? (ranged ? undefined : this.nearest(available)));
    const crystal = ranged && this.aimedSwitch;
    this.facing = crystal ? angle(p,crystal) : aim ? angle(p,aim) : facing;
    if (ranged) {
      if(!this.overload)this.stamina -= 12;
      this.projectileCooldown = 0.58/this.hasteFactor;
      this.attackCooldown = 0.2/this.hasteFactor;
      const at = point(p.x, p.y + 1, p.z);
      const f = forward(this.facing);
      const goal = crystal || (aim ? point(aim.x, aim.y + 1, aim.z) : point(at.x + f.x * 20, at.y, at.z + f.z * 20));
      this.shoot(at, goal, Math.round(34 * this.attributes.shot), true, 24);
      this.emit('cast');
      return;
    }
    if (heavy) {
      if(!this.overload)this.stamina -= 18;
      this.heavyCooldown = 1.05/this.hasteFactor;
      this.chain = 0;
    } else {
      this.chain = this.elapsed - this.lastAttack < 0.85 ? (this.chain % 3) + 1 : 1;
      this.lastAttack = this.elapsed;
    }
    this.attackPower = heavy ? power : 0;
    this.attackDuration = this.attackTime = (heavy ? 0.48 : this.chain === 3 ? 0.4 : 0.255)/this.hasteFactor;
    if(!heavy && !this.ground && this.save.equipped.includes('sky')) this.airborneHold=0.09;
    this.attackCooldown = this.attackTime;
    this.emit(heavy ? 'smash' : 'slash', p, heavy ? power : this.chain);
    const damage = Math.round(
      (heavy ? 39 + power * 46 : [0, 19, 23, 34][this.chain]) * this.attributes.melee +
      (heavy && power>=.75 && this.duos.includes('impact') ? 32 : 0) +
      (!heavy && this.chain===3 ? 20*(this.blessings.finisher??0) : 0),
    );
    if (aim && !heavy && this.chain===3 && this.duos.includes('nova')) {
      this.shoot(point(p.x,p.y+1,p.z),point(aim.x,aim.y+1,aim.z),Math.round(22*this.attributes.shot),true,26);
      this.emit('cast');
    }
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
  shoot(at: Point, goal: Point, damage: number, friendly = false, speed = 9, delay = 0, ignore?:Enemy) {
    const d = distance(goal, at) || 1;
    this.bolts.push({
      x: at.x,
      y: at.y,
      z: at.z,
      v: point(((goal.x - at.x) * speed) / d, ((goal.y - at.y) * speed) / d, ((goal.z - at.z) * speed) / d),
      damage,
      friendly, delay, ignore, origin: friendly && !ignore ? {...at} : undefined,
      life: friendly ? 1.35 : 3.6,
    });
  }
  private strike(e: Enemy, damage: number, heavy = false, source:'melee'|'shot'|'fire'='melee', travel?: Point) {
    if (e.dead || e.transition > 0) return;
    e.revealed=3;
    if(this.protectedByOre(e))damage=Math.ceil(damage*0.6);
    if(e.shielded)damage=Math.ceil(damage*.58);
    if(e.broken)damage=Math.round(damage*1.2);
    if (source==='shot' && this.blessings.ember)
      e.burn=Math.max(e.burn,2*this.blessings.ember);
    if (!e.training && e.kind === 'warden' && !e.broken && !e.stun && !heavy && source!=='fire' && Math.cos(angle(e, this.player) - e.facing) > 0.1) {
      damage = Math.ceil(damage * 0.45);
      if(source==='melee')this.teach('armor','按住 [F] 蓄力重击破甲，或闪避至背后攻击');
    }
    if (!e.training && heavy && e.kind === 'warden') {
      e.stun = 1.15;
      e.broken=2;
      e.action = null;
      e.cooldown = 1.3;
      this.emit('armorBreak', e, this.attackPower);
      this.notice('重卫破甲');
    }
    if (heavy && e.kind === 'crawler') {
      e.crawlerLaunched = true;
      e.stun = Math.max(e.stun, .55);
      // Keep its countdown alive so the launched pulse detonates against foes.
      if (!e.action) e.cooldown = .4;
    }
    if (e.kind === 'tempest' && source === 'shot') {
      e.grounded = 2;
      e.stun = Math.max(e.stun, 2);
      e.y = floorBelow(this.world.floors, e)?.y ?? this.ground?.y ?? e.y;
      e.action = null;
      e.aiState = 'grounded';
      this.emit('armorBreak', e, 2);
      this.notice('风暴飞灵坠地 · 破绽出现');
    }
    const poiseDamage = heavy ? damage * 1.35 * (1+.5*(this.blessings.hammer??0)) : source === 'shot' ? damage * .72 : damage * .9;
    e.stagger = Math.max(0, e.stagger - poiseDamage);
    if (!e.stagger && !e.dead) {
      e.stun = Math.max(e.stun, heavy ? 1.15 : .72);
      e.broken = Math.max(e.broken, heavy ? 2.4 : 1.6);
      if (!(e.kind === 'crawler' && e.crawlerLaunched && e.action?.kind === 'crawlerPulse')) e.action = null;
      e.aiState = 'staggered';
      e.stagger = Math.max(0, e.maxStagger * .18);
      this.emit('armorBreak', e, poiseDamage);
      this.ultimateCharge = Math.min(100, this.ultimateCharge + 12);
    }
    const boss = e.kind === 'boss';
    const floor = boss ? Math.round(((3 - e.phase) * e.maxHp) / 3) : e.guardian && e.phase===1 ? Math.floor(e.maxHp/2) : 0;
    const dealt = e.training ? damage : Math.min(e.hp - floor, damage);
    if (!e.training) e.hp -= dealt;
    e.flash = 0.13;
    e.alert = true;
    this.combo = Math.min(99, this.combo + 1);
    this.comboTimer = 2.35;
    this.peak = Math.max(this.combo, this.peak);
    this.ultimateCharge = Math.min(100, this.ultimateCharge + (heavy ? 12 : source === 'shot' ? 7 : 8)
      + 4*(this.blessings.focus??0));
    this.hitStop = heavy ? 0.085 : 0.045;
    this.emit('hit', point(e.x, e.y + (boss ? 1.25 : 0), e.z), dealt);
    if (e.training) {
      this.trainingHits.push({time:this.trainingTime,damage:dealt});
      return;
    }
    this.save.bestCombo = Math.max(this.peak, this.save.bestCombo);
    if (this.combo >= 8) this.earn('chain');
    this.score += dealt * 2 + this.combo * 3;
    this.dirty = true;
    // Ricochets and fast projectiles can strike from behind the target.
    const awayX = travel?.x ?? e.x - this.player.x, awayZ = travel?.z ?? e.z - this.player.z;
    const away = Math.hypot(awayX, awayZ);
    const impulse = boss ? (heavy ? 1.1 : .45) : heavy ? 5.4 : source === 'fire' ? 1.1 : 2.1;
    e.knockback.x = (away ? awayX / away : Math.sin(this.facing)) * impulse;
    e.knockback.z = (away ? awayZ / away : -Math.cos(this.facing)) * impulse;
    if (e.hp <= 0) {
      e.dead = true;
      if (this.target === e) this.target = null;
      this.score += boss ? 1000 : 100;
      this.reward((boss ? 140 : e.kind==='mimic' ? 80 : 12)+4*(this.blessings.harvest??0), boss ? 100 : 20);
      if (e.kind==='mimic') this.notice('秘箱战利品 · 星屑 +80');
      const entry=e.bossType==='phantom'||e.bossType==='colossus'?e.bossType:e.kind;
      if (!this.save.archives.includes(entry)) this.save.archives.push(entry);
      this.checkMastery();
      this.earn('strike');
      if (this.save.archives.length === 6) this.earn('scholar');
      this.emit('kill', e);
      this.drop(e);
      this.health=Math.min(this.maxHealth,this.health+8*(this.blessings.drain??0)+
        (this.duos.includes('renewal')?Math.ceil(this.maxHealth*.05):0));
      if(e.guardian)this.earn('guardian');
      if((e.guardian||e.escort)&&this.ready)this.notice('卫队已击败 · 星门开启');
      if (boss) {
        this.notice(this.mode==='story'||this.mode==='veteran'?'执政官已陨落 · 星门开启':'首领已击败');
        this.bolts.length = 0;
        this.hazards.length = 0;
      }
    } else if ((boss||e.guardian) && e.hp === floor) {
      e.phase++;
      e.sequence = 0;
      e.action = null;
      e.transition = 1.15;
      e.cooldown = 1.2;
      this.notice(e.guardian?'重卫狂暴 · 注意突进':
        e.bossType==='phantom'?'幻影增多 · 避开交叉火力':e.bossType==='colossus'?'震波强化 · 起跳躲避':
        e.phase === 2 ? '第二形态 · 流焰弹幕' : '最终形态 · 熔火天降');
      this.emit('phase', e, e.phase);
      if (boss) this.emit('roar', e, e.phase);
    }
  }
  hurt(damage: number, from?: Point) {
    if (this.mode==='hub' || this.paused || this.finished || damage <= 0) return;
    if (this.guardTimer > 0 && from && this.enemies.includes(from as Enemy)) {
      if (this.precisionParry(from as Enemy)) return;
    }
    if (this.invulnerable > 0) {
      if (this.evadeTimer > 0) {
        this.evadeTimer = 0;
        this.stamina = Math.min(100, this.stamina + 20);
        this.dashCooldown = 0;
        this.perfectTime = .36;
        this.emit('perfect');
        this.dodges++;
        this.overload=Math.max(this.overload,3*(this.blessings.tide??0));
        if (this.duos.includes('vortex')) this.pulse(this.player,6);
        this.ultimateCharge = Math.min(100, this.ultimateCharge + 18);
        this.dirty=true;
        if(this.save.equipped.includes('ember')) this.pulse(this.player,5,true);
        this.earn('dodge');
        this.notice('完美闪避 · 冲刺重置');
      }
      return;
    }
    if(this.shield){
      this.shield=false;
      this.invulnerable=.7;
      this.emit('pickup');
      this.notice('星辉护盾 · 已抵挡');
      return;
    }
    this.hits++;
    const hit = Math.round(damage * Math.max(.4,1-.12*(this.blessings.aegis??0)) * (this.mode === 'veteran' ? 1.4 :
      this.mode==='daily'||this.mode==='tower'?1+0.05*(this.wave-1):1));
    this.health = Math.max(0, this.health - hit);
    this.dirty = true;
    this.invulnerable = 0.7;
    this.hurtFlash = 0.3;
    const source = from ?? this.enemies.find(e => e.action);
    const dx = source ? this.player.x - source.x : 0;
    const dz = source ? this.player.z - source.z : 0;
    const length = Math.hypot(dx, dz);
    const impulse = hit >= 20 ? 4.5 : 2.4;
    this.knockback.x = (length ? dx / length : -Math.sin(this.facing)) * impulse;
    this.knockback.z = (length ? dz / length : Math.cos(this.facing)) * impulse;
    this.combo = 0;
    this.emit('hurt', this.player, hit);
    if (!this.health) this.recover(true);
  }
  private reposition() {
    this.lastPad = this.reading = undefined;
    Object.assign(this.player, this.safe);
    Object.assign(this.velocity, point(0, 0, 0));
    this.ground =
      this.world.floors.find((f) => contains(f, this.safe) && Math.abs(f.y - this.safe.y) < 0.1) ?? null;
    this.yaw = this.facing = 0;
    this.pitch = 0.38;
    this.jumps = this.dashTimer = this.evadeTimer = this.combo = this.attackTime = this.hitStop = 0;
    this.attackCooldown = this.heavyCooldown = this.projectileCooldown = this.dashCooldown = 0;
    this.lastAttack = -5;
    this.attackPower = this.hurtFlash = this.perfectTime = 0;
    this.guardTimer = this.guardCooldown = 0;
    this.guarding = false;
    this.plunging = this.plungeLanding = false;
    this.gliding = this.glideWarning = this.updraft = this.windFlight = false;
    this.airborneHold=0;
    this.target = null;
    this.releaseInputs();
    this.invulnerable = 2;
    this.knockback.x = this.knockback.z = 0;
  }
  recover(death = false) {
    if (this.finished) return;
    if(this.mode==='hub') {
      this.reposition();
      this.trainingHits.length=0;
      return;
    }
    if (death) {
      this.deaths++;
      this.lastDeath = { ...this.player, facing: this.facing };
      if(this.mode==='tower'||this.mode==='rush'){
        this.failed=this.finished=this.dirty=true;
        this.releaseInputs();
        return;
      }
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
      e.flash = e.knockback.x = e.knockback.z = 0;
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
      if(f.brittle && f.steppedAt!==undefined) {
        const age=this.elapsed-f.steppedAt;
        if(age>=6.5-1e-8){
          f.steppedAt=undefined;
          f.active=true;
          f.y=f.base.y;
        } else if(age>=2.5-1e-8) {
          f.active=false;
          f.y=f.base.y-Math.min(8, Math.pow(Math.max(0,age-2.5),2)*16);
          if(f===this.ground)this.ground=null;
        }
      }
      if (f.bridge) {
        if (f.requires !== undefined) f.active = this.current >= f.requires;
        else {
          const hit = this.world.switches[0].hitAt;
          f.descent = hit === undefined ? 0 : clamp((this.elapsed-hit)/.85,0,1);
          f.active = f.descent === 1;
        }
      }
      if (f.ferry) {
        const oldZ = f.z;
        // A dwell at either end leaves time to walk on or off without jumping.
        f.z = f.base.z + f.ferry * clamp(1.32 * Math.sin(this.elapsed * .88),-1,1);
        if (f === this.ground) this.player.z += f.z - oldZ;
      }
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
  get crosswind() {
    const f=this.ground,p=this.player;
    if(!f || !this.affixes.includes('wind'))return 0;
    const edge=f.radius ? f.radius-dist(f,p) : Math.min(f.w/2-Math.abs(p.x-f.x),f.d/2-Math.abs(p.z-f.z));
    return clamp(1-edge/1.35,0,1)*Math.sin(this.elapsed*1.7)*2.8;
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
      this.yaw += -Number(this.keys.has('KeyZ')) * dt * 2.35;
    }
    if (this.dashTimer) this.gateApproach = undefined;
    else {
      let speed = this.charge ? 3.7 : 6.8;
      // Keep braking while the original input is held. Rechecking the bearing
      // every frame makes a slightly off-centre approach accelerate past the
      // gate as the bearing swings sideways. A deliberate turn releases it.
      const gate=this.world.portal, input=Math.hypot(d.x,d.z);
      if (input && this.ground && this.ready && this.closeTo(gate,2.5)) {
        const dx=gate.x-p.x, dz=gate.z-p.z, range=Math.hypot(dx,dz);
        if (this.gateApproach && d.x*this.gateApproach.x+d.z*this.gateApproach.z < .88*input)
          this.gateApproach=undefined;
        if (!this.gateApproach && dx*d.x+dz*d.z > .62*range*input)
          this.gateApproach=point(d.x/input,0,d.z/input);
        if (this.gateApproach) {
          speed=Math.min(speed,Math.max(0,range-.85)*2.7);
          d.x=dx*input/(range || 1);
          d.z=dz*input/(range || 1);
        }
      } else this.gateApproach=undefined;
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
      // Height is proportional to squared takeoff speed. Compensate for the
      // semi-implicit gravity step before applying the height multiplier.
      const halfStep=11*dt;
      v.y = this.jumps === 1 ? 9.4 : this.save.equipped.includes('sky') ?
        halfStep+(8.8-halfStep)*Math.sqrt(1.15) : 8.8;
      this.ground = null;
      this.coyote = this.jumpBuffer = 0;
      this.emit('jump', p, this.jumps);
    }
    this.jumpBuffer = stepDown(this.jumpBuffer, dt);
    const oldY = p.y,
      oldX = p.x,
      oldZ = p.z;
    const holdingGlide = !this.ground && this.keys.has('Space') && (v.y < 0 || this.updraft);
    this.gliding = holdingGlide && this.stamina > 0;
    const wasUpdraft = this.updraft;
    const wind = this.gliding && this.world.winds.find(w=>
      p.y>=w.y && p.y<w.y+w.height && dist(p,w)<w.radius);
    this.updraft = !!wind;
    if (this.updraft && !wasUpdraft) this.emit('wind', p, 1);
    if(wind) {
      this.windFlight = !!wind.takeoff;
      v.y = Math.min(this.windFlight ? 7 : 5.4, Math.max(1,v.y)+dt*(this.windFlight ? 24 : 19));
      this.teach('wind','上升气流 · 按住跳跃随风升高，暂不消耗动能');
    } else if (this.gliding) {
      // After a column, settle onto a glide slope even if the first falling
      // frame was near zero. Partial thumb input should still reach the bank.
      const sink=clamp(Math.hypot(v.x,v.z)*1.6/6.8,.9,1.6);
      v.y = this.windFlight ? Math.max(-sink,v.y-22*dt) : Math.max(-1.6,v.y);
    } else if(this.airborneHold && v.y<=0)v.y=0;
    else v.y -= 22 * dt;
    const drift=this.crosswind;
    // Integrate the impulse once, independently of input acceleration.
    const decay = Math.exp(-dt * 12);
    p.x += (v.x + drift) * dt + this.knockback.x * (1 - decay) / 12;
    p.y += v.y * dt;
    p.z += v.z * dt + this.knockback.z * (1 - decay) / 12;
    this.knockback.x *= decay;
    this.knockback.z *= decay;
    const sanctuary=this.world.floors[0];
    confine(p, this.world.bounds, v);
    this.resolveCover(p,.38);
    // Keep the player outside solid props, but let them slide around the
    // plinths or vault them. The well is a floor inlay, not a physical wall.
    for (const l of this.world.landmarks) {
      if(l.kind==='well' || p.y>l.y+1.6) continue;
      this.separate(p,l,l.kind==='merchant'?1.05:1.24);
    }
    if (this.mode==='hub' && this.dummy) this.separate(p,this.dummy,.94);
    if(sanctuary.sanctuary && sanctuary.radius) {
      const r=dist(p,sanctuary),limit=rimRadius(sanctuary,p)-.65;
      if(r>limit) {
        const nx=(p.x-sanctuary.x)/r,nz=(p.z-sanctuary.z)/r;
        p.x=sanctuary.x+nx*limit;
        p.z=sanctuary.z+nz*limit;
        const out=Math.max(0,nx*v.x+nz*v.z);
        v.x-=nx*out;
        v.z-=nz*out;
      }
    }
    // Stop at the face of a raised terrace until the player jumps. Moving lifts
    // are one-way so they cannot pin a player against a neighbouring island.
    for (const tile of this.world.floors) {
      if (
        tile.lift ||
        tile.travel || tile.ferry ||
        tile === this.ground ||
        tile.y <= p.y + (this.ground ? 0.42 : 0.045) ||
        !contains(tile, p, 0.09)
      )
        continue;
      if (tile.radius && dist(point(oldX,p.y,oldZ),tile)>tile.radius+.09) {
        p.x=oldX;
        p.z=oldZ;
        v.x=v.z=0;
        continue;
      }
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
      this.windFlight = this.gliding = false;
    }
    if (ground?.camp && ground !== this.ground && !contains(ground,this.safe)) {
      this.safe = ground.camp;
      this.dirty = true;
      this.notice('安全点已记录');
    }
    this.ground = ground;
    if (ground && this.plungeLanding) {
      this.plungeLanding = false;
      this.plunging = false;
      this.plungeShockwave();
    }
    if (ground) {
      const pad = this.world.pads.find(s=>dist(p,s)<=s.radius && Math.abs(p.y-s.y)<.1);
      if (pad && pad!==this.lastPad) {
        this.emit('wind',pad,1);
        this.emit('jump',pad,2);
        this.teach('pad','以太跳板 · 在空中控制方向，按住跳跃滑翔');
        this.coyote = this.jumpBuffer = 0;
        this.jumps = 1;
        v.y = pad.speed;
        this.ground = null;
      }
      // Require leaving the pad on foot before another launch. Landing
      // straight back on it cannot start an endless series of jumps.
      this.lastPad = pad;
    }
    if ((this.decision==='event'||this.decision==='shop') && this.nearbyLandmark!==this.station)
      this.decision=undefined;
    if (this.reading && !this.closeTo(this.reading.tablet,1.8)) this.reading = undefined;
    if(ground?.brittle && ground.steppedAt===undefined) {
      ground.steppedAt=this.elapsed;
      this.notice('浮石裂解 · 2.5 秒内离开');
    }
    if (p.y < -4) {
      this.recover();
      return;
    }
    // Holding glide at zero must not alternate recharge and lift every few frames.
    const energyRate = holdingGlide && !ground ? this.updraft ? 0 : -this.glideCost : this.charge || this.dashTimer ? 0 : this.attributes.energy;
    this.stamina = clamp(this.stamina + energyRate * dt, 0, 100);
    if (!this.stamina) this.gliding = false;
    const warning=this.gliding && !this.updraft && this.stamina<=this.glideCost;
    if(warning && !this.glideWarning)this.emit('warning');
    this.glideWarning=warning;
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

  private separate(p:Point, center:Point, gap:number) {
    const d=dist(p,center);
    if(d>=gap) return;
    // Tangential nudge avoids wedging on a pedestal exactly on the centreline.
    const a=Math.atan2(p.x-center.x,p.z-center.z);
    const offset=Math.abs(Math.sin(a))<.01 ? .055 : 0;
    p.x=center.x+Math.sin(a+offset)*gap;
    p.z=center.z+Math.cos(a+offset)*gap;
  }
  resolveCover(p: Point, radius: number) {
    for (const c of this.world.pillars) {
      if (c.broken || p.y>=c.y+c.height || p.y<c.y-.2) continue;
      const d = dist(p,c);
      if (d >= radius+c.radius) continue;
      p.x = c.x + (d ? (p.x-c.x)/d : 1)*(radius+c.radius);
      p.z = c.z + (d ? (p.z-c.z)/d : 0)*(radius+c.radius);
    }
  }
  smashCover(at: Point, radius: number) {
    for (const c of this.world.pillars) {
      if (c.broken || dist(at,c) > radius+c.radius) continue;
      c.broken = true;
      this.dirty = true;
      this.emit('break',c);
    }
  }
  private vents() {
    for (const vent of this.world.vents) {
      const {phase,cycle} = ventCycle(vent,this.elapsed);
      if (dist(this.player,vent)>vent.radius+3) continue;
      if (phase==='warning') this.teach('vent','地裂泛红 · 离开光圈躲避喷发');
      if (phase!=='eruption' || vent.lastHit===cycle || dist(this.player,vent)>vent.radius ||
          this.player.y<vent.y-.25 || this.player.y>vent.y+2.8) continue;
      vent.lastHit = cycle;
      this.hurt(vent.kind==='lava' ? 18 : 12,vent);
    }
  }

  private projectiles(playerDt: number, hostileDt: number) {
    const p = this.player;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      if (!b) break;
      const dt = b.friendly ? playerDt : hostileDt;
      if(b.delay && b.delay>0){b.delay=stepDown(b.delay,dt);continue;}
      b.life -= dt;
      b.x += b.v.x * dt;
      b.y += b.v.y * dt;
      b.z += b.v.z * dt;
      const cover = this.world.pillars.find(c=>!c.broken && dist(b,c)<c.radius+.14 &&
        b.y>=c.y && b.y<=c.y+c.height);
      if (cover) {
        this.emit('hit',b);
        this.bolts.splice(i,1);
        continue;
      }
      if (b.friendly) {
        const crystal = this.world.switches.find(s=>s.hitAt===undefined && b.origin &&
          dist(b.origin,s)>=4 && distance(s,b)<1.1);
        if (crystal) {
          crystal.hitAt = this.elapsed;
          this.emit('break',crystal);
          this.notice('共鸣晶石破碎 · 光桥降下');
          this.dirty = true;
          this.bolts.splice(i,1);
          continue;
        }
        const hit = this.enemies.find(
          (e) =>
            !e.dead && !this.dormant(e) && b.ignore!==e &&
            dist(e, b) < (e.kind === 'boss' ? 1.45 : 0.85) &&
            b.y > e.y - 0.25 &&
            b.y < e.y + (e.kind === 'boss' ? 3.8 : 2.2),
        );
        if (hit) {
          this.strike(hit, b.damage,false,'shot',b.v);
          if(!b.ignore && this.save.equipped.includes('crystal')) {
            const next=this.livingTargets.filter(e=>e!==hit && distance(hit,e)<=9)
              .sort((a,c)=>distance(a,hit)-distance(c,hit))[0];
            if(next)this.shoot(point(hit.x,hit.y+1,hit.z),point(next.x,next.y+1,next.z),Math.ceil(b.damage*.7),true,26,0,hit);
          }
          b.life = 0;
        }
      } else if (dist(b, p) < 0.68 && Math.abs(b.y - p.y - 0.9) < 1) {
        this.hurt(b.damage, point(p.x - b.v.x, p.y, p.z - b.v.z));
        b.life = 0;
      }
      if (b.life <= 0) this.bolts.splice(i, 1);
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (!h) break;
      h.remaining -= hostileDt;
      if(h.shockwave) {
        if(!h.owner.dead && Math.abs(dist(p,h)-h.radius*(1-h.remaining/h.duration))<waveWidth &&
            Math.abs(p.y-h.y)<1 && h.damage>0) {
          this.hurt(h.damage, h);
          h.damage=0;
        }
        if(h.remaining<=0||h.owner.dead)this.hazards.splice(i,1);
        continue;
      }
      if (h.remaining <= 0 || h.owner.dead) {
        this.hazards.splice(i, 1);
        if (!h.owner.dead) {
          this.emit('smash', h, -1);
          if (h.owner.kind==='boss') this.smashCover(h,h.radius);
          if (dist(p, h) <= h.radius && Math.abs(p.y - h.y) < 1.4) this.hurt(h.damage, h);
        }
      }
    }
  }
  // Fixed substeps keep collision, charge and dodge windows consistent across frame rates.
  advance(seconds: number, date?: Date) {
    if (this.paused || this.finished || this.modalDecision) return;
    this.accumulator += Math.min(Math.max(seconds, 0), 0.25);
    while (this.accumulator + 1e-10 >= STEP && !this.finished && !this.modalDecision) {
      this.accumulator -= STEP;
      this.step(STEP, date);
    }
  }
  private step(dt: number, date?: Date) {
    // Start at the last approach to the arena, before the first telegraph.
    // Never cut away during an attack already in flight or a resumed boss phase.
    const boss=this.boss;
    if (boss && this.awaitingIntro(boss) && (dist(this.player,boss)<=14.5 ||
        this.bolts.some(b=>b.friendly && dist(b,boss)<4))) this.beginIntro(boss);
    const intro=this.bossIntro;
    if (intro) {
      const engaged=!boss || boss!==intro.boss || boss.hp<boss.maxHp || boss.action ||
        boss.cooldown<=0 || this.bolts.some(b=>!b.friendly) || this.hazards.length;
      if (!engaged) {
        intro.remaining-=dt;
        if (intro.remaining<1e-8) this.bossIntro=undefined;
        return;
      }
      this.bossIntro=undefined;
    }
    // Count hit-stop in the live five-second window. Pausing stops this clock.
    if (this.mode==='hub') {
      this.trainingTime+=dt;
      while(this.trainingHits.length && this.trainingHits[0].time<=this.trainingTime-DPS_WINDOW+1e-8)
        this.trainingHits.shift();
    }
    if (this.hitStop > 0) {
      this.hitStop = stepDown(this.hitStop, dt);
      return;
    }
    this.elapsed += dt;
    this.lavaTimer -= dt;
    if (this.boss?.bossType === 'ash' && this.lavaTimer <= 0) {
      this.emit('lava', this.boss, 1);
      this.lavaTimer = 1.15;
    }
    if (this.charge && this.keys.has('KeyF')) this.charge = Math.min(0.9, this.charge + dt*this.hasteFactor);
    if (!this.actionBuffer && (this.keys.has('KeyQ') || this.keys.has('Mouse0')) && !this.charge)
      this.queue('Q');
    if (this.actionBuffer && !this.attackCooldown && !this.dashTimer) this.performAttack();
    this.syncPlatforms();
    this.move(dt);
    this.vents();
    this.powerups(dt);
    // Slow threats only. Controls, i-frames and the run clock stay in real time.
    const hostileDt = dt * (1 - .72 * Math.min(1, this.perfectTime / .16));
    this.hostileTime += hostileDt;
    advanceFoes(this, hostileDt);
    this.projectiles(dt, hostileDt);
    for (const timer of [
      'airborneHold','overload','haste','guide',
      'attackTime',
      'actionBuffer',
      'attackCooldown',
      'dashTimer',
      'dashCooldown',
      'guardTimer',
      'guardCooldown',
      'ultimateCooldown',
      'projectileCooldown',
      'heavyCooldown',
      'evadeTimer',
      'invulnerable',
      'hurtFlash',
      'perfectTime',
      'comboTimer',
    ] as const) {
      this[timer] = stepDown(this[timer], dt);
    }
    if (!this.comboTimer) this.combo = 0;
    if (!this.guardTimer) this.guarding = false;
    if (!this.actionBuffer && !this.keys.has('KeyF')) this.charge = 0;
    if (!this.aliveEnemies && !this.finished) {
      if (this.mode==='tower' && (!this.station || this.eventBranch==='chest')) this.clearFloor();
      if (this.mode==='rush' && this.wave===3) this.finish(date??new Date());
      else if ((this.mode==='daily' && !this.extraction)||this.mode==='rush') {
        if(!this.intermission) {
          this.bolts.length=this.hazards.length=0;
          this.health=Math.min(this.maxHealth,this.health+20);
          if(this.mode==='daily') {
            const save=this.save;
            ensureDaily(save,date??new Date());
            if(save.daily.stamp===this.stamp) {
              save.daily.wave=Math.max(save.daily.wave,this.wave);
              save.daily.score=Math.max(save.daily.score,this.score);
            }
            save.records.wave=Math.max(save.records.wave,this.wave);
            save.records.score=Math.max(save.records.score,this.score);
            if(this.wave===6)this.earn('endless');
            this.dirty=true;
            this.extraction=this.wave%3===0;
          }
          if(this.mode==='rush') {
            for(const orb of this.world.items)orb.taken=true;
            const orb=this.world.items[this.wave-1];
            // Use the nearest edge with a three-metre safety margin.
            const p=this.player;
            const {x,z,w,d} = this.world.floors[0];
            if(w/2-Math.abs(p.x-x)<=d/2-Math.abs(p.z-z)) {
              orb.x=x+(p.x<x?-1:1)*(w/2-3);
              orb.z=clamp(p.z,z-d/2+4,z+d/2-4);
            } else {
              orb.x=clamp(p.x,x-w/2+4,x+w/2-4);
              orb.z=z+(p.z<z?-1:1)*(d/2-3);
            }
            orb.taken=false;
            this.notice('首领击破 · 场边治疗球已刷新');
          } else this.notice(this.extraction?'星门开启 · 可撤离结算或继续挑战':'战斗结束 · 核心修复');
          if(!this.extraction)this.intermission=this.mode==='rush'?4.5:2.4;
        }
        if (this.intermission) {
          this.intermission=stepDown(this.intermission,dt);
          if(!this.intermission) {
            this.wave++;
            if(this.mode==='rush')this.spawnRush();
            else this.addWave();
          }
        }
      }
    }
    if(this.ready && !this.gateOpen) {
      this.guide=3;
      this.gateOpen=true;
    }
  }
}
