import type { AudioManager } from '../core/audio';
import type { Input } from '../core/input';
import type { Settings } from '../core/settings';
import { loadStats, saveStats } from '../core/settings';
import type { TouchControls } from '../core/touch';
import {
  angleDiff,
  angleLerp,
  clamp,
  damp,
  dist,
  segmentIntersectsRect,
  segmentPointDistance,
  TAU,
  type RectLike,
} from '../core/utils';
import { Bullet } from './bullet';
import { Camera } from './camera';
import { ParticleSystem } from './particles';
import { Pickup } from './pickup';
import { Player } from './player';
import { Renderer } from './renderer';
import type { EnemyType, FloatingText, GamePhase, HudState, PickupType, RunStats, WavePhase } from './types';
import { World, PLAYER_START, WORLD_H, WORLD_W } from './world';
import { Zombie } from './zombie';
import type { UI } from '../ui/ui';
import { Arsenal, type WeaponId } from './arsenal';

const DODGE_COST = 32;

const THREATS = [
  'INFECTED INBOUND',
  'THE HORDE STIRS',
  'RUNNERS DETECTED',
  'BRUTE SIGNATURE',
  'OVERRUN PROTOCOL',
  'NO EXTRACTION',
];

export class Game {
  readonly world = new World();
  readonly camera = new Camera();
  readonly player = new Player(PLAYER_START.x, PLAYER_START.y);
  readonly renderer: Renderer;
  readonly particles: ParticleSystem;

  zombies: Zombie[] = [];
  ambientZombies: Zombie[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  floats: FloatingText[] = [];

  phase: GamePhase = 'menu';
  showPlayer = false;
  aimTarget: { x: number; y: number } = { x: PLAYER_START.x + 220, y: PLAYER_START.y };
  autoAimTarget: Zombie | null = null;
  crosshairSpread = 0;
  hitmarker = 0;
  hitmarkerKill = false;
  flashAlpha = 0;
  flashColor = '#ffffff';

  time = 0;
  elapsed = 0;
  runTime = 0;
  private readonly dayNightCycleSeconds = 180;

  get daylight(): number {
    const phase = (this.runTime % this.dayNightCycleSeconds) / this.dayNightCycleSeconds;
    return 0.5 - Math.cos(phase * TAU) * 0.5;
  }

  get dayPhase(): string {
    const phase = (this.runTime % this.dayNightCycleSeconds) / this.dayNightCycleSeconds;
    if (phase < 0.12 || phase >= 0.88) return 'NIGHT';
    if (phase < 0.25) return 'DAWN';
    if (phase < 0.72) return 'DAY';
    return 'DUSK';
  }

  wave = 1;
  wavePhase: WavePhase = 'prep';
  waveTimer = 2.4;
  quota = 8;
  spawned = 0;
  maxAlive = 9;
  spawnInterval = 1.1;
  spawnTimer = 0;
  private nextWave = 1;

  score = 0;
  kills = 0;
  combo = 0;
  comboTimer = 0;
  multiplier = 1;
  shotsFired = 0;
  shotsHit = 0;

  private readonly ui: UI;
  private readonly settings: Settings;
  private readonly audio: AudioManager;
  private readonly input: Input;
  private readonly touch: TouchControls;
  private readonly arsenal: Arsenal;
  private equippedWeaponId: WeaponId;
  private readonly canvas: HTMLCanvasElement;

  private raf = 0;
  private lastTimestamp = 0;
  private deathTimer = 0;
  private emberTimer = 0;
  private growlTimer = 4;
  private dryAmmoTimer = 0;
  private lastDamageTime = -999;
  private disposed = false;
  private readonly visibilityHandler = (): void => {
    if (document.hidden && this.phase === 'playing') this.pause();
  };

  constructor(
    canvas: HTMLCanvasElement,
    ui: UI,
    settings: Settings,
    audio: AudioManager,
    input: Input,
    touch: TouchControls,
    arsenal: Arsenal,
  ) {
    this.canvas = canvas;
    this.ui = ui;
    this.settings = settings;
    this.audio = audio;
    this.input = input;
    this.touch = touch;
    this.arsenal = arsenal;
    this.equippedWeaponId = arsenal.data.selected;

    this.renderer = new Renderer(canvas, settings);
    this.particles = new ParticleSystem(this.qualityMultiplier());
    this.camera.setShakeEnabled(settings.data.shake);
    this.camera.snapTo(PLAYER_START.x, PLAYER_START.y, this.menuZoom());

    this.setupAmbient();
    this.spawnAmbientOnly();

    this.settings.onChange(() => {
      this.renderer.setQuality(this.settings.data.quality);
      this.particles.setQuality(this.qualityMultiplier());
      this.camera.setShakeEnabled(this.settings.data.shake);
    });

    document.addEventListener('visibilitychange', this.visibilityHandler);

    this.lastTimestamp = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  // ────────────────────────────────────────────────────────────── lifecycle

  private qualityMultiplier(): number {
    const q = this.settings.data.quality;
    return q === 'high' ? 1 : q === 'medium' ? 0.68 : 0.42;
  }

  private viewWidth(): number {
    return Math.max(1, this.canvas.clientWidth || window.innerWidth);
  }

  private viewHeight(): number {
    return Math.max(1, this.canvas.clientHeight || window.innerHeight);
  }

  private targetZoom(): number {
    const w = this.viewWidth();
    const h = this.viewHeight();
    return clamp(Math.sqrt(w * h) / 1200, 0.68, 1.08);
  }

  private menuZoom(): number {
    const w = this.viewWidth();
    const h = this.viewHeight();
    return clamp(Math.sqrt(w * h) / 1320, 0.7, 1.0);
  }

  private tick = (timestamp: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    let dt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    if (!Number.isFinite(dt) || dt <= 0) dt = 0.016;
    dt = Math.min(dt, 0.045);
    this.elapsed += dt;

    this.update(dt);
    this.renderer.render(this);
    this.input.endFrame();
  };

  update(dt: number): void {
    switch (this.phase) {
      case 'menu':
        this.updateMenu(dt);
        break;
      case 'playing':
        this.updatePlaying(dt);
        break;
      case 'dying':
        this.updateDying(dt);
        break;
      case 'paused':
      case 'gameover':
        this.particles.update(dt * 0.35);
        this.updateFloats(dt * 0.6);
        break;
    }
    this.hitmarker = Math.max(0, this.hitmarker - dt);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 4.2);
  }

  // ────────────────────────────────────────────────────────────── menu

  private setupAmbient(): void {
    this.ambientZombies = [];
    this.spawnAmbientOnly();
  }

  private spawnAmbientOnly(): void {
    this.ambientZombies = [];
    const types: EnemyType[] = ['walker', 'walker', 'walker', 'runner', 'walker', 'brute'];
    for (let i = 0; i < 8; i++) {
      let x = PLAYER_START.x;
      let y = PLAYER_START.y;
      for (let tries = 0; tries < 20; tries++) {
        const a = Math.random() * TAU;
        const d = 130 + Math.random() * 480;
        x = PLAYER_START.x + Math.cos(a) * d;
        y = PLAYER_START.y + Math.sin(a) * d;
        if (this.world.isFree(x, y, 26)) break;
      }
      if (!this.world.isFree(x, y, 26)) continue;
      const z = new Zombie(types[i % types.length], x, y, 1, 1, true);
      z.angle = Math.random() * TAU;
      z.wanderAngle = z.angle;
      z.wanderTimer = Math.random() * 4;
      this.ambientZombies.push(z);
    }
  }

  private updateMenu(dt: number): void {
    this.time += dt;
    const t = this.elapsed;
    const tx = PLAYER_START.x + Math.sin(t * 0.045) * 160;
    const ty = PLAYER_START.y + Math.cos(t * 0.033) * 90;
    this.camera.update(dt, tx, ty, this.viewWidth(), this.viewHeight(), WORLD_W, WORLD_H, this.menuZoom());

    for (const z of this.ambientZombies) {
      z.wanderTimer -= dt;
      const dxCenter = PLAYER_START.x - z.x;
      const dyCenter = PLAYER_START.y - z.y;
      const centerDist = Math.hypot(dxCenter, dyCenter);
      if (z.wanderTimer <= 0) {
        z.wanderTimer = 2.4 + Math.random() * 3.4;
        if (centerDist > 560) {
          z.wanderAngle = Math.atan2(dyCenter, dxCenter) + (Math.random() - 0.5) * 0.7;
        } else {
          z.wanderAngle += (Math.random() - 0.5) * 2.4;
        }
      }
      const speed = 13 + (z.type === 'runner' ? 10 : 0);
      if (Math.random() < 0.08) {
        // occasional pause
        z.walkPhase += dt * 0.6;
      } else {
        z.x += Math.cos(z.wanderAngle) * speed * dt;
        z.y += Math.sin(z.wanderAngle) * speed * dt;
        this.world.resolveCircle(z, z.radius);
        z.walkPhase += dt * 2.4;
      }
      z.angle = angleLerp(z.angle, z.wanderAngle, 1 - Math.exp(-1.6 * dt));
      z.attackAnim = 0;
    }

    this.emitAmbientEmbers(dt);
    this.particles.update(dt);
    this.updateFloats(dt);
    this.camera.setShakeEnabled(this.settings.data.shake);
  }

  // ────────────────────────────────────────────────────────────── run flow

  startRun(): void {
    void this.audio.unlock();
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.arsenal.setAmmoLoadout(this.equippedWeaponId, this.player.ammo, this.player.reserve);
    }
    this.world.clearDecals();
    this.zombies = [];
    this.bullets = [];
    this.pickups = [];
    this.floats = [];
    this.particles.clear();
    this.player.reset(PLAYER_START.x, PLAYER_START.y);
    this.applySelectedWeapon(true);
    this.phase = 'playing';
    this.showPlayer = true;
    this.time = 0;
    this.runTime = 0;
    this.score = 0;
    this.kills = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.multiplier = 1;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.hitmarker = 0;
    this.crosshairSpread = 0;
    this.lastDamageTime = -999;
    this.dryAmmoTimer = 0;
    this.emberTimer = 0;
    this.growlTimer = 4;
    this.wave = 1;
    this.prepareWave(1);
    this.wavePhase = 'prep';
    this.waveTimer = 2.4;
    this.spawnTimer = 0;
    this.deathTimer = 0;

    this.camera.snapTo(PLAYER_START.x, PLAYER_START.y, this.targetZoom());
    this.input.flush();
    this.touch.reset();
    this.ui.showGame();
    this.ui.showBanner('SECTOR 07 // OPERATION NIGHTFALL', 'WAVE 01', THREATS[0]);
    this.audio.unlock();
    this.audio.syncMusic();
    this.updateHud();
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.touch.reset();
    this.input.flush();
    this.ui.showPause();
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.input.flush();
    this.touch.reset();
    this.ui.hidePause();
    this.lastTimestamp = performance.now();
  }

  togglePause(): void {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  goToMenu(): void {
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.arsenal.setAmmoLoadout(this.equippedWeaponId, this.player.ammo, this.player.reserve);
    }
    this.phase = 'menu';
    this.showPlayer = false;
    this.zombies = [];
    this.bullets = [];
    this.pickups = [];
    this.floats = [];
    this.particles.clear();
    this.player.reset(PLAYER_START.x, PLAYER_START.y);
    this.touch.reset();
    this.input.flush();
    this.spawnAmbientOnly();
    this.camera.snapTo(PLAYER_START.x, PLAYER_START.y, this.menuZoom());
    this.ui.showMenu();
    this.ui.syncStats();
  }

  // ────────────────────────────────────────────────────────────── waves

  private prepareWave(wave: number): void {
    const regularQuota = 8 + (wave - 1) * 3 + Math.floor(wave * wave * 0.12);
    this.quota = regularQuota + (wave % 5 === 0 ? 1 : 0);
    this.spawned = 0;
    this.maxAlive = Math.min(30, 6 + wave * 2);
    this.spawnInterval = Math.max(0.3, 1.12 - (wave - 1) * 0.055);
    this.spawnTimer = 0.5;
  }

  private beginSpawning(): void {
    this.wavePhase = 'spawning';
    this.spawnTimer = 0.4;
    this.audio.waveHorn();
    const bossWave = this.wave % 5 === 0;
    this.ui.showBanner(
      bossWave ? 'SECTOR 07 // PRIORITY TARGET' : `SECTOR 07 // THREAT LEVEL ${'■'.repeat(Math.min(5, Math.ceil(this.wave / 2)))}`,
      bossWave ? 'BOSS WAVE' : `WAVE ${String(this.wave).padStart(2, '0')}`,
      bossWave ? 'ALPHA CLASS INFECTED DETECTED' : THREATS[Math.min(THREATS.length - 1, Math.floor((this.wave - 1) / 2))],
    );
  }

  private updateWave(dt: number): void {
    switch (this.wavePhase) {
      case 'prep': {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) this.beginSpawning();
        break;
      }
      case 'spawning': {
        this.spawnTimer -= dt;
        const alive = this.aliveCount();
        if (this.spawned < this.quota && this.spawnTimer <= 0 && alive < this.maxAlive) {
          this.spawnZombie();
          this.spawned++;
          this.spawnTimer = this.spawnInterval;
        }
        if (this.spawned >= this.quota) this.wavePhase = 'active';
        break;
      }
      case 'active': {
        if (this.spawned >= this.quota && this.zombies.length === 0) this.clearWave();
        break;
      }
      case 'intermission': {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) {
          this.wave++;
          this.prepareWave(this.wave);
          this.beginSpawning();
        }
        break;
      }
    }
  }

  private clearWave(): void {
    this.wavePhase = 'intermission';
    this.waveTimer = 5;
    const bonus = 150 * this.wave;
    const coinBonus = 100 * this.wave;
    this.score += bonus;
    this.arsenal.earn(coinBonus);
    this.ui.showBanner(
      `WAVE ${String(this.wave).padStart(2, '0')} CLEARED`,
      'SECTOR SECURE',
      'NEXT ASSAULT IN 5',
    );
    this.ui.showToast(`SECTOR BONUS +${bonus} · +${coinBonus} COINS`, 1800);
    this.addFloat(this.player.x, this.player.y - 42, `+${coinBonus} COINS`, '#ffb03a', 14, 1.5);
    this.updateHud();
    this.audio.waveClear();
    this.spawnPickup('ammo', this.player.x + (Math.random() - 0.5) * 100, this.player.y + (Math.random() - 0.5) * 100);
    if (this.player.health < 60) {
      this.spawnPickup('medkit', this.player.x + (Math.random() - 0.5) * 120, this.player.y + (Math.random() - 0.5) * 120);
    }
  }

  private spawnZombie(): void {
    const w = this.wave;
    const isBoss = w % 5 === 0 && this.spawned === this.quota - 1;
    let type: EnemyType = isBoss ? 'boss' : 'walker';
    if (!isBoss && w >= 5 && Math.random() < Math.min(0.3, 0.13 + (w - 5) * 0.022)) {
      type = 'brute';
    } else if (!isBoss && w >= 3 && Math.random() < Math.min(0.52, 0.24 + (w - 3) * 0.035)) {
      type = 'runner';
    }
    const hpScale = type === 'boss' ? 1 + Math.max(0, w - 5) * 0.13 : 1 + (w - 1) * 0.085;
    const speedScale = type === 'boss' ? 1 + Math.max(0, w - 5) * 0.012 : 1 + Math.min(0.5, (w - 1) * 0.022);
    const view = this.viewRect();
    const minDist = Math.max(560, Math.hypot(view.w, view.h) * 0.52);
    let spawn = this.world.findSpawn(this.player.x, this.player.y, minDist, 70, view, 80);
    if (!spawn) spawn = this.world.findSpawn(this.player.x, this.player.y, 420, 50);
    if (!spawn) return;
    const z = new Zombie(type, spawn.x, spawn.y, hpScale, speedScale);
    z.angle = Math.atan2(this.player.y - spawn.y, this.player.x - spawn.x);
    this.zombies.push(z);
    if (isBoss) {
      this.ui.showToast('ALPHA TITAN // PRIORITY TARGET', 2600);
      this.addFloat(spawn.x, spawn.y - 48, 'ALPHA TITAN', '#ff594f', 18, 1.8);
      this.camera.addTrauma(0.2);
    }
  }

  private aliveCount(): number {
    let n = 0;
    for (const z of this.zombies) if (!z.dying) n++;
    return n;
  }

  // ────────────────────────────────────────────────────────────── update loop

  private updatePlaying(dt: number): void {
    this.time += dt;
    this.runTime += dt;
    this.updateWave(dt);

    if (this.phase !== 'playing') return;

    this.updatePlayer(dt);
    this.updateBullets(dt);
    this.updateZombies(dt);

    if (this.phase !== 'playing') return;

    this.updatePickups(dt);
    this.particles.update(dt);
    this.updateFloats(dt);
    this.updateCombo(dt);
    this.updateCamera(dt);
    this.emitAmbientEmbers(dt);
    this.updateGrowls(dt);
    this.updateEmergencyAmmo(dt);

    this.player.recoil = Math.max(0, this.player.recoil - dt * 2.8);
    this.player.muzzleFlash = Math.max(0, this.player.muzzleFlash - dt);
    this.player.hurtTimer = Math.max(0, this.player.hurtTimer - dt);
    this.player.invuln = Math.max(0, this.player.invuln - dt);
    this.player.dodgeCooldown = Math.max(0, this.player.dodgeCooldown - dt);

    const spreadTarget = this.player.recoil * 0.8 + this.player.moving * 0.22;
    this.crosshairSpread = damp(this.crosshairSpread, spreadTarget, 11, dt);

    if (this.phase === 'playing') this.updateHud();
  }

  private updatePlayer(dt: number): void {
    const p = this.player;

    if (p.reloading) {
      p.reloadTimer += dt;
      if (p.reloadTimer >= p.reloadDuration) {
        p.finishReload();
        this.arsenal.setAmmoLoadout(this.equippedWeaponId, p.ammo, p.reserve);
        this.audio.reloadEnd();
      }
    }

    if (p.fireTimer > 0) p.fireTimer -= dt;
    if (p.dodgeCooldown <= 0 && p.dodgeTimer <= 0) {
      p.stamina = Math.min(p.maxStamina, p.stamina + dt * 21);
    }

    // regeneration after a lull
    if (this.time - this.lastDamageTime > 9 && p.health < p.maxHealth) {
      p.health = Math.min(p.maxHealth, p.health + dt * 3);
    }

    // dodge input
    if (this.input.wasPressed('Space')) this.dodge();
    if (this.input.wasPressed('KeyR')) this.reload();
    if (this.input.wasPressed('KeyQ')) this.cycleWeapon();
    if (this.input.wasPressed('KeyM')) this.ui.toggleMap();
    if (this.input.wasPressed('KeyP')) this.pause();

    let moveX = 0;
    let moveY = 0;
    const keyboard = this.input.getMoveVector();
    moveX = keyboard.x;
    moveY = keyboard.y;
    if (Math.hypot(this.touch.moveX, this.touch.moveY) > 0.08) {
      moveX = this.touch.moveX;
      moveY = this.touch.moveY;
    }

    if (p.dodgeTimer > 0) {
      p.dodgeTimer -= dt;
      const speed = 720;
      p.x += p.dodgeDirX * speed * dt;
      p.y += p.dodgeDirY * speed * dt;
      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        p.trailTimer = 0.025;
        this.particles.dust(p.x, p.y + 4, 2);
      }
      p.moving = 1;
      this.world.resolveCircle(p, p.radius);
    } else {
      const mag = Math.hypot(moveX, moveY);
      p.moving = mag;
      if (mag > 0.01) {
        const speed = p.speed;
        p.x += moveX * speed * dt;
        p.y += moveY * speed * dt;
        p.moveAngle = Math.atan2(moveY, moveX);
        p.walkPhase += dt * 13 * Math.min(1.2, mag);
        p.footstepTimer -= dt;
        if (p.footstepTimer <= 0) {
          p.footstepTimer = 0.18;
          this.particles.dust(p.x - moveX * 8, p.y + 7, 1);
        }
        this.world.resolveCircle(p, p.radius);
      } else {
        p.walkPhase += dt * 1.4;
      }
    }

    this.updateAim(dt);
    this.updateShooting(dt);
  }

  private updateAim(dt: number): void {
    const p = this.player;
    const w = this.viewWidth();
    const h = this.viewHeight();
    const touchAiming = this.touch.aimActive || this.touch.fireButton;
    let target: { x: number; y: number } | null = null;
    this.autoAimTarget = null;

    if (this.touch.fireButton) {
      const nearest = this.findNearestZombie(1050);
      if (nearest) {
        this.autoAimTarget = nearest;
        target = { x: nearest.x, y: nearest.y };
      }
    }
    if (!target && this.touch.aimActive) {
      target = this.camera.screenToWorld(this.touch.aimX, this.touch.aimY, w, h);
    }
    if (!target && !this.touch.fireButton && this.input.mouseMoved) {
      target = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, w, h);
    }
    if (!target) {
      target = {
        x: p.x + Math.cos(p.aim) * 240,
        y: p.y + Math.sin(p.aim) * 240,
      };
    }

    let desired = Math.atan2(target.y - p.y, target.x - p.x);

    // Touch aim assist — subtle magnetism toward nearby threats.
    if (touchAiming && !this.autoAimTarget && this.settings.data.aimAssist > 0) {
      const assist = this.settings.data.aimAssist / 100;
      const nearest = this.findNearestZombie(820);
      if (nearest) {
        const zombieAngle = Math.atan2(nearest.y - p.y, nearest.x - p.x);
        const diff = Math.abs(angleDiff(desired, zombieAngle));
        const range = 0.14 + assist * 0.18;
        if (diff < range) {
          const blend = ((range - diff) / range) * assist * 0.65;
          desired = angleLerp(desired, zombieAngle, blend);
          this.autoAimTarget = nearest;
        }
      }
    }

    const sensitivity = this.settings.data.sensitivity;
    const turnSpeed = 12 + sensitivity * 5.2;
    p.aim = angleLerp(p.aim, desired, 1 - Math.exp(-turnSpeed * dt));

    if (this.autoAimTarget) {
      this.aimTarget = { x: this.autoAimTarget.x, y: this.autoAimTarget.y };
    } else {
      this.aimTarget = target;
    }
  }

  private updateShooting(dt: number): void {
    const p = this.player;
    const firing = this.input.mouseDown || this.touch.fireButton || this.touch.aimActive;

    if (p.fireTimer <= 0 && firing && !p.reloading) {
      if (p.ammo > 0) {
        this.shoot();
      } else {
        if (p.reserve > 0) {
          this.reload();
        } else {
          if (p.fireTimer <= 0) {
            this.audio.empty();
            this.ui.showToast('NO AMMO — SCAVENGE FIELD DROPS');
            p.fireTimer = 0.5;
          }
        }
      }
    }
  }

  private shoot(): void {
    const p = this.player;
    const definition = this.arsenal.selectedWeapon;
    const stats = this.arsenal.stats(definition.id);
    p.ammo--;
    p.fireTimer = stats.interval;
    p.muzzleFlash = definition.id === 'shotgun' ? 0.095 : 0.055;
    p.recoil = Math.min(1.3, p.recoil + (definition.id === 'sniper' ? 0.62 : definition.id === 'shotgun' ? 0.5 : 0.25));
    this.shotsFired++;
    this.camera.addTrauma(definition.id === 'sniper' || definition.id === 'shotgun' ? 0.12 : 0.055);
    this.crosshairSpread = Math.min(1, this.crosshairSpread + 0.1);

    const spread = stats.spread + p.recoil * (definition.id === 'sniper' ? 0.004 : 0.014) + p.moving * 0.012;
    const muzzle = p.getMuzzle();
    for (let i = 0; i < stats.pellets; i++) {
      const pelletOffset = stats.pellets > 1
        ? ((i / (stats.pellets - 1)) - 0.5) * spread * 1.65
        : 0;
      const angle = p.aim + pelletOffset + (Math.random() - 0.5) * spread;
      const bullet = new Bullet(muzzle.x, muzzle.y, angle, stats.damage, definition.accent);
      bullet.speed = stats.projectileSpeed;
      this.bullets.push(bullet);
      if (definition.id === 'shotgun' && i < 4) {
        this.particles.sparks(muzzle.x, muzzle.y, Math.cos(angle), Math.sin(angle), 2);
      }
    }

    this.particles.sparks(muzzle.x, muzzle.y, Math.cos(p.aim), Math.sin(p.aim), definition.id === 'sniper' ? 10 : 4 + Math.round(p.recoil * 3));
    this.particles.smoke(muzzle.x, muzzle.y, definition.id === 'shotgun' ? 3 : 1, definition.id === 'sniper' ? 11 : 7, '200,190,170');
    this.particles.casing(p.x, p.y, Math.cos(p.aim), Math.sin(p.aim));
    this.audio.shoot();
    this.flashAlpha = Math.max(this.flashAlpha, definition.id === 'sniper' ? 0.045 : 0.018);
    this.flashColor = '#fff4dd';
  }

  applySelectedWeapon(refill = true): void {
    const p = this.player;
    const id = this.arsenal.data.selected;
    const stats = this.arsenal.stats(id);
    const loadout = this.arsenal.ammoLoadout(id);
    p.weaponId = id;
    p.magSize = stats.magazine;
    p.reloadDuration = stats.reload;
    if (refill) {
      p.reloading = false;
      p.reloadTimer = 0;
      p.ammo = stats.magazine;
      p.reserve = loadout.reserve;
      this.arsenal.setAmmoLoadout(id, p.ammo, p.reserve);
    } else {
      p.ammo = Math.min(p.ammo, stats.magazine);
    }
    this.equippedWeaponId = id;
  }

  selectWeapon(id: WeaponId): void {
    const changed = this.equippedWeaponId !== id;
    if (changed && (this.phase === 'playing' || this.phase === 'paused')) {
      this.arsenal.setAmmoLoadout(this.equippedWeaponId, this.player.ammo, this.player.reserve);
    }
    if (!this.arsenal.select(id)) return;
    if (changed) {
      const p = this.player;
      const stats = this.arsenal.stats(id);
      const loadout = this.arsenal.ammoLoadout(id);
      p.weaponId = id;
      p.magSize = stats.magazine;
      p.reloadDuration = stats.reload;
      p.ammo = Math.min(loadout.loaded, stats.magazine);
      p.reserve = loadout.reserve;
      p.reloading = false;
      p.reloadTimer = 0;
      this.equippedWeaponId = id;
    } else {
      this.applySelectedWeapon(false);
    }
    this.updateHud();
    if (changed) this.ui.showToast(`${this.arsenal.selectedWeapon.name.toUpperCase()} EQUIPPED`);
  }

  weaponUpgraded(id: WeaponId): void {
    if (this.equippedWeaponId !== id) return;
    this.applySelectedWeapon(false);
    this.updateHud();
  }

  buyAmmo(id: WeaponId): void {
    if (!this.arsenal.buyAmmo(id)) {
      this.ui.showToast(this.arsenal.ammoLoadout(id).reserve >= 240 ? 'RESERVE AMMO FULL' : 'INSUFFICIENT COINS');
      return;
    }
    if (this.equippedWeaponId === id) this.player.reserve = this.arsenal.ammoLoadout(id).reserve;
    this.updateHud();
    this.ui.refreshArsenal();
    this.ui.showToast(`${this.arsenal.weapon(id).name.toUpperCase()} AMMO RESTOCKED`);
  }

  cycleWeapon(): void {
    const owned = this.arsenal.data.owned;
    if (owned.length < 2) {
      this.ui.showToast('NO OTHER WEAPONS IN LOADOUT');
      return;
    }
    const index = owned.indexOf(this.arsenal.data.selected);
    this.selectWeapon(owned[(index + 1) % owned.length]);
    this.ui.refreshArsenal();
  }

  reload(): void {
    if (this.phase !== 'playing') return;
    const p = this.player;
    if (p.startReload()) {
      this.audio.reloadStart();
    } else if (p.ammo < p.magSize && p.reserve <= 0) {
      this.audio.empty();
      this.ui.showToast('NO SPARE MAGAZINES');
    } else if (p.ammo === p.magSize) {
      this.ui.showToast('MAGAZINE FULL');
    }
  }

  dodge(): void {
    if (this.phase !== 'playing') return;
    const p = this.player;
    if (p.dodgeTimer > 0 || p.dodgeCooldown > 0 || p.stamina < DODGE_COST) return;
    let dx = this.input.getMoveVector().x;
    let dy = this.input.getMoveVector().y;
    if (Math.hypot(this.touch.moveX, this.touch.moveY) > 0.1) {
      dx = this.touch.moveX;
      dy = this.touch.moveY;
    }
    if (Math.hypot(dx, dy) < 0.1) {
      dx = Math.cos(p.aim);
      dy = Math.sin(p.aim);
    }
    const len = Math.hypot(dx, dy) || 1;
    p.dodgeDirX = dx / len;
    p.dodgeDirY = dy / len;
    p.dodgeTimer = 0.19;
    p.dodgeCooldown = 0.85;
    p.stamina -= DODGE_COST;
    p.invuln = Math.max(p.invuln, 0.3);
    p.trailTimer = 0;
    this.audio.dodge();
    this.camera.addTrauma(0.14);
    this.particles.dust(p.x, p.y + 5, 6);
    this.particles.ring(p.x, p.y, 10, 'rgba(180,200,160,0.35)');
  }

  // ────────────────────────────────────────────────────────────── bullets

  private updateBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.update(dt);
      if (!b.active || b.x < 0 || b.y < 0 || b.x > WORLD_W || b.y > WORLD_H) {
        this.bullets.splice(i, 1);
        continue;
      }

      let blocked = false;
      for (const ob of this.world.obstacles) {
        if (segmentIntersectsRect(b.prevX, b.prevY, b.x, b.y, ob)) {
          this.particles.sparks(b.x, b.y, -b.dirX, -b.dirY, 5);
          this.particles.dust(b.x, b.y, 1);
          this.bullets.splice(i, 1);
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      let hit: Zombie | null = null;
      let bestDist = Infinity;
      for (const z of this.zombies) {
        if (z.dying) continue;
        const d = segmentPointDistance(b.prevX, b.prevY, b.x, b.y, z.x, z.y);
        if (d < z.radius + 2.5 && d < bestDist) {
          bestDist = d;
          hit = z;
        }
      }

      if (hit) {
        this.damageZombie(hit, b.damage, b.dirX, b.dirY);
        this.bullets.splice(i, 1);
      }
    }
  }

  private damageZombie(z: Zombie, damage: number, dirX: number, dirY: number): void {
    z.hp -= damage;
    z.hitFlash = 0.1;
    z.knockX += dirX * 26;
    z.knockY += dirY * 26;
    this.shotsHit++;
    this.hitmarker = 0.16;
    this.hitmarkerKill = false;
    this.particles.blood(z.x, z.y, dirX, dirY, 7, 130);
    this.audio.hit();
    if (this.floats.length < 34) {
      this.addFloat(
        z.x + (Math.random() - 0.5) * 14,
        z.y - 20,
        String(Math.round(damage)),
        '#f0e6cf',
        10,
        0.62,
      );
    }
    if (z.hp <= 0) this.killZombie(z);
  }

  private killZombie(z: Zombie): void {
    if (z.dying) return;
    z.dying = true;
    z.deathTimer = 0.7;
    z.hp = 0;
    this.kills++;
    this.combo++;
    this.comboTimer = 3.4;
    this.multiplier = Math.min(5, 1 + Math.floor(this.combo / 3) * 0.5);
    const points = Math.round(z.scoreValue * this.multiplier);
    const coinReward = z.type === 'boss' ? 250 : z.type === 'brute' ? 25 : z.type === 'runner' ? 14 : 10;
    this.score += points;
    this.arsenal.earn(coinReward);
    this.hitmarker = 0.3;
    this.hitmarkerKill = true;
    this.camera.addTrauma(0.17);
    this.audio.kill();
    this.world.addBlood(z.x, z.y, Math.cos(z.angle), Math.sin(z.angle), z.type === 'boss' ? 2.2 : z.type === 'brute' ? 1.4 : 1);
    this.addFloat(z.x, z.y - 30, `+${points}`, '#ffcf7a', 14, 1.05);
    this.addFloat(z.x, z.y - 48, `+${coinReward} COINS`, '#ffb03a', 10, 0.9);
    if (this.combo > 1 && this.combo % 5 === 0) {
      this.addFloat(z.x, z.y - 48, `×${this.multiplier.toFixed(1)} CHAIN`, '#ff8c1a', 11, 1.1);
      this.ui.showToast(`${this.combo} KILL CHAIN · ×${this.multiplier.toFixed(1)}`, 1200);
    }

    // loot
    const dropX = z.x + (Math.random() - 0.5) * 20;
    const dropY = z.y + (Math.random() - 0.5) * 20;
    if (z.type === 'boss') {
      this.spawnPickup('ammo', dropX, dropY);
      this.spawnPickup('medkit', dropX + 36, dropY);
    } else if (z.type === 'brute') {
      this.spawnPickup('ammo', dropX, dropY);
      if (Math.random() < 0.35) this.spawnPickup('medkit', dropX + 34, dropY);
    } else {
      if (Math.random() < 0.31) this.spawnPickup('ammo', dropX, dropY);
      if (Math.random() < 0.085) this.spawnPickup('medkit', dropX + 28, dropY);
    }
  }

  // ────────────────────────────────────────────────────────────── zombies

  private updateZombies(dt: number): void {
    const p = this.player;

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (z.dying) {
        z.deathTimer -= dt;
        if (z.deathTimer <= 0) {
          this.world.addCorpse(z.x, z.y, z.angle, z.type === 'brute' || z.type === 'boss', Math.cos(z.angle), Math.sin(z.angle));
          this.zombies.splice(i, 1);
        }
        continue;
      }

      z.hitFlash = Math.max(0, z.hitFlash - dt);
      z.attackTimer = Math.max(0, z.attackTimer - dt);
      z.attackAnim = Math.max(0, z.attackAnim - dt * 3.4);

      const dx = p.x - z.x;
      const dy = p.y - z.y;
      const distance = Math.hypot(dx, dy) || 1;
      const angleToPlayer = Math.atan2(dy, dx);
      z.angle = angleLerp(z.angle, angleToPlayer, 1 - Math.exp(-9 * dt));

      const contact = z.radius + p.radius + 4;
      const swayAmount = z.type === 'runner' ? 0.16 : z.type === 'brute' ? 0.12 : 0.3;
      const sway = Math.sin(this.time * (z.type === 'runner' ? 3.4 : 1.8) + z.wobble) * swayAmount;
      let moveAngle = angleToPlayer + sway;

      // Cheap obstacle avoidance: probe ahead and try sidestep angles so the
      // horde flows around wrecks and containers instead of grinding on them.
      if (distance > contact + 26) {
        const probeDist = z.radius + 30;
        const probeBlocked = (angle: number): boolean => {
          const px = z.x + Math.cos(angle) * probeDist;
          const py = z.y + Math.sin(angle) * probeDist;
          return !this.world.isFree(px, py, z.radius * 0.8);
        };
        if (probeBlocked(moveAngle)) {
          const side = Math.sin(z.wobble) > 0 ? 1 : -1;
          const candidates = [0.55 * side, 1.0 * side, -0.55 * side, -1.0 * side];
          for (const offset of candidates) {
            if (!probeBlocked(angleToPlayer + offset)) {
              moveAngle = angleToPlayer + offset;
              break;
            }
          }
        }
      }

      if (distance > contact - 2) {
        let speed = z.speed;
        if (distance < contact + 20) speed *= 0.7;
        z.x += Math.cos(moveAngle) * speed * dt + z.knockX * dt;
        z.y += Math.sin(moveAngle) * speed * dt + z.knockY * dt;
        z.walkPhase += dt * (5.2 + speed / 24);
      } else {
        z.walkPhase += dt * 2.2;
      }
      z.knockX *= Math.exp(-7 * dt);
      z.knockY *= Math.exp(-7 * dt);
      this.world.resolveCircle(z, z.radius);

      if (distance < contact + 2 && z.attackTimer <= 0) {
        z.attackTimer = z.type === 'runner' ? 0.8 : 1.05;
        z.attackAnim = 1;
        const dmg = Math.round(z.damage * (1 + (this.wave - 1) * 0.025));
        this.hurtPlayer(dmg, angleToPlayer, z);
      }
    }

    // separation between zombies
    for (let i = 0; i < this.zombies.length; i++) {
      const a = this.zombies[i];
      if (a.dying) continue;
      for (let j = i + 1; j < this.zombies.length; j++) {
        const b = this.zombies[j];
        if (b.dying) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const min = a.radius + b.radius;
        if (d < min) {
          const push = ((min - d) / d) * 0.5;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
  }

  private hurtPlayer(damage: number, fromAngle: number, z: Zombie): void {
    const p = this.player;
    if (p.invuln > 0 || !p.alive) return;
    p.health = Math.max(0, p.health - damage);
    p.invuln = 0.5;
    p.hurtTimer = 0.4;
    this.lastDamageTime = this.time;
    this.camera.addTrauma(0.5);
    this.ui.flashDamage();
    this.ui.flashScreen('#c1121f', 0.16);
    this.audio.hurt();
    this.particles.blood(p.x, p.y, Math.cos(fromAngle), Math.sin(fromAngle), 10, 120);
    this.addFloat(p.x, p.y - 34, `-${damage}`, '#ff4c5a', 14, 0.95);
    p.x -= Math.cos(fromAngle) * 5;
    p.y -= Math.sin(fromAngle) * 5;
    this.world.resolveCircle(p, p.radius);

    if (typeof navigator.vibrate === 'function') navigator.vibrate(28);
    if (p.health <= 0) this.die();
    void z;
  }

  // ────────────────────────────────────────────────────────────── pickups / fx

  private spawnPickup(type: PickupType, x: number, y: number): void {
    const spot = this.world.findNearbyFree(x, y, 20);
    this.pickups.push(new Pickup(type, spot.x, spot.y));
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pickup = this.pickups[i];
      pickup.update(dt);
      if (pickup.collected) {
        this.pickups.splice(i, 1);
        continue;
      }
      if (dist(p.x, p.y, pickup.x, pickup.y) < p.radius + 20) {
        this.collectPickup(pickup);
        this.pickups.splice(i, 1);
      }
    }
  }

  private collectPickup(pickup: Pickup): void {
    const p = this.player;
    if (pickup.type === 'ammo') {
      p.reserve = Math.min(240, p.reserve + 18);
      this.arsenal.setAmmoLoadout(this.equippedWeaponId, p.ammo, p.reserve);
      this.addFloat(pickup.x, pickup.y - 20, '+18 AMMO', '#ffb03a', 13, 1);
      this.ui.showToast('AMMUNITION +18', 1100);
      this.audio.pickup();
    } else {
      p.health = Math.min(p.maxHealth, p.health + 30);
      this.addFloat(pickup.x, pickup.y - 20, '+30 HP', '#8fdf8a', 13, 1);
      this.ui.showToast('MEDKIT APPLIED +30', 1100);
      this.audio.pickup();
    }
    this.particles.ring(pickup.x, pickup.y, 10, 'rgba(255,220,140,0.5)');
    this.flashAlpha = Math.max(this.flashAlpha, 0.03);
    this.flashColor = '#ffe6b0';
    this.updateHud();
  }

  private updateEmergencyAmmo(dt: number): void {
    const p = this.player;
    if (p.ammo === 0 && p.reserve === 0 && p.reloadTimer <= 0) {
      this.dryAmmoTimer += dt;
      if (this.dryAmmoTimer > 2.2) {
        this.dryAmmoTimer = 0;
        this.spawnPickup('ammo', p.x + (Math.random() - 0.5) * 140, p.y + (Math.random() - 0.5) * 140);
        this.ui.showToast('EMERGENCY CACHE DEPLOYED', 2000);
      }
    } else {
      this.dryAmmoTimer = 0;
    }
  }

  private emitAmbientEmbers(dt: number): void {
    this.emberTimer -= dt;
    if (this.emberTimer > 0) return;
    this.emberTimer = 0.11 + Math.random() * 0.16;
    const fire = this.world.fires[Math.floor(Math.random() * this.world.fires.length)];
    if (!fire) return;
    this.particles.ember(fire.x, fire.y - 4, 1);
    if (this.settings.data.quality === 'high' && Math.random() < 0.35) {
      this.particles.smoke(fire.x, fire.y - 18, 1, 14, '120,110,100');
    }
  }

  private updateGrowls(dt: number): void {
    this.growlTimer -= dt;
    if (this.growlTimer <= 0) {
      this.growlTimer = 4.5 + Math.random() * 7;
      if (this.zombies.length > 0) this.audio.growl();
    }
  }

  private updateFloats(dt: number): void {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt;
      f.y -= dt * 26;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
  }

  private addFloat(x: number, y: number, text: string, color: string, size: number, life: number): void {
    this.floats.push({ x, y, text, color, size, life, maxLife: life });
    if (this.floats.length > 50) this.floats.shift();
  }

  private updateCombo(dt: number): void {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.multiplier = 1;
      }
    }
  }

  private updateCamera(dt: number): void {
    const p = this.player;
    const lookX = Math.cos(p.aim) * 78;
    const lookY = Math.sin(p.aim) * 78;
    this.camera.update(
      dt,
      p.x + lookX,
      p.y + lookY,
      this.viewWidth(),
      this.viewHeight(),
      WORLD_W,
      WORLD_H,
      this.targetZoom(),
    );
  }

  private findNearestZombie(maxDistance: number): Zombie | null {
    let best: Zombie | null = null;
    let bestDist = maxDistance;
    for (const z of this.zombies) {
      if (z.dying) continue;
      const d = dist(this.player.x, this.player.y, z.x, z.y);
      if (d < bestDist) {
        bestDist = d;
        best = z;
      }
    }
    return best;
  }

  private viewRect(): RectLike {
    const zoom = this.camera.zoom;
    const w = this.viewWidth() / zoom;
    const h = this.viewHeight() / zoom;
    return { x: this.camera.x - w / 2, y: this.camera.y - h / 2, w, h };
  }

  // ────────────────────────────────────────────────────────────── death / end

  private die(): void {
    if (this.phase !== 'playing') return;
    const p = this.player;
    p.alive = false;
    this.phase = 'dying';
    this.deathTimer = 1.35;
    this.combo = 0;
    this.multiplier = 1;
    this.camera.addTrauma(0.9);
    this.particles.blood(p.x, p.y, 1, 0, 26, 220);
    this.world.addBlood(p.x, p.y, 0, 1, 1.8);
    this.ui.flashDamage();
    this.ui.flashScreen('#7d0610', 0.32);
    this.ui.setStateMachine('dying');
    this.touch.reset();
    this.audio.gameOver();
  }

  private updateDying(dt: number): void {
    this.deathTimer -= dt;
    this.particles.update(dt);
    this.updateFloats(dt);
    this.camera.update(
      dt,
      this.player.x,
      this.player.y,
      this.viewWidth(),
      this.viewHeight(),
      WORLD_W,
      WORLD_H,
      this.targetZoom() * 1.06,
    );
    this.flashAlpha = Math.max(this.flashAlpha, 0.05);
    this.flashColor = '#6f0710';
    if (this.deathTimer <= 0) this.finishRun();
  }

  private finishRun(): void {
    this.arsenal.setAmmoLoadout(this.equippedWeaponId, this.player.ammo, this.player.reserve);
    this.phase = 'gameover';
    this.showPlayer = false;
    const prev = loadStats();
    const newBest = this.score > prev.bestScore;
    const bestScore = Math.max(prev.bestScore, this.score);
    const meta = {
      bestScore,
      bestWave: Math.max(prev.bestWave, this.wave),
      totalKills: prev.totalKills + this.kills,
      bestTime: Math.max(prev.bestTime, this.runTime),
    };
    saveStats(meta);
    this.ui.setMeta(meta);

    const accuracy = this.shotsFired > 0 ? (this.shotsHit / this.shotsFired) * 100 : 0;
    const stats: RunStats = {
      score: this.score,
      kills: this.kills,
      wave: this.wave,
      accuracy,
      time: this.runTime,
      bestScore,
      newBest,
    };
    this.ui.showGameOver(stats);
    this.updateHud();
  }

  // ────────────────────────────────────────────────────────────── hud

  private updateHud(): void {
    const p = this.player;
    const alive = this.aliveCount();
    const remaining = Math.max(0, this.quota - this.spawned + alive);
    const killedThisWave = Math.max(0, Math.min(this.quota, this.spawned - alive));
    const progress =
      this.wavePhase === 'intermission' ? 1 : this.quota > 0 ? killedThisWave / this.quota : 0;

    let countdown = '';
    let countdownVisible = false;
    if (this.wavePhase === 'prep') {
      countdown = `HOSTILES IN ${Math.max(0, this.waveTimer).toFixed(1)}s`;
      countdownVisible = true;
    } else if (this.wavePhase === 'intermission') {
      countdown = `NEXT WAVE IN ${Math.max(0, this.waveTimer).toFixed(1)}s`;
      countdownVisible = true;
    }

    const hud: HudState = {
      health: p.health,
      maxHealth: p.maxHealth,
      stamina: p.stamina,
      ammo: p.ammo,
      magSize: p.magSize,
      reserve: p.reserve,
      reloading: p.reloading,
      reloadProgress: p.reloadProgress,
      wave: this.wave,
      kills: this.kills,
      score: this.score,
      multiplier: this.multiplier,
      hostilesRemaining: remaining,
      waveProgress: progress,
      countdown,
      countdownVisible,
      phase: this.wavePhase,
      coins: this.arsenal.data.coins,
      weaponName: this.arsenal.selectedWeapon.name,
      dayPhase: this.dayPhase,
    };
    this.ui.updateHud(hud);
  }

  get isTouchActive(): boolean {
    return this.touch.aimActive || this.touch.fireButton || this.touch.moveX !== 0 || this.touch.moveY !== 0;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.renderer.dispose();
    this.input.dispose();
    this.touch.dispose();
  }
}
