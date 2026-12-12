import type { EnemyType } from './types';
import { clamp, lerp, randRange, roundRectPath } from '../core/utils';

export interface ZombieConfig {
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  score: number;
}

export const ZOMBIE_CONFIG: Record<EnemyType, ZombieConfig> = {
  walker: { hp: 70, speed: 54, radius: 15, damage: 9, score: 100 },
  runner: { hp: 42, speed: 116, radius: 13, damage: 7, score: 150 },
  brute: { hp: 225, speed: 41, radius: 24, damage: 20, score: 350 },
  boss: { hp: 1250, speed: 38, radius: 32, damage: 30, score: 2500 },
};

const SHIRTS = ['#4c513c', '#453f35', '#3d463c', '#554b3c', '#3a3f33'];
const SKINS = ['#90997f', '#a29c85', '#7f8974', '#969080', '#858c75'];
const PANTS = ['#2d3032', '#33372c', '#3c342c'];

let ambientCounter = 0;

export class Zombie {
  readonly type: EnemyType;
  readonly ambient: boolean;
  x: number;
  y: number;
  radius: number;
  maxHp: number;
  hp: number;
  speed: number;
  damage: number;
  scoreValue: number;
  angle = 0;
  walkPhase: number;
  wobble: number;
  attackTimer = 0;
  attackAnim = 0;
  hitFlash = 0;
  dying = false;
  deathTimer = 0;
  knockX = 0;
  knockY = 0;
  alive = true;
  wanderTimer = 0;
  wanderAngle = 0;
  seed: number;
  shirt: string;
  skin: string;
  pants: string;
  spawnAlpha = 1;
  burningTimer = 0;
  burnTick = 0;
  burnDamage = 0;

  constructor(
    type: EnemyType,
    x: number,
    y: number,
    hpScale = 1,
    speedScale = 1,
    ambient = false,
  ) {
    const cfg = ZOMBIE_CONFIG[type];
    this.type = type;
    this.ambient = ambient;
    this.x = x;
    this.y = y;
    this.radius = cfg.radius;
    this.maxHp = Math.round(cfg.hp * hpScale);
    this.hp = this.maxHp;
    this.speed = cfg.speed * speedScale;
    this.damage = cfg.damage;
    this.scoreValue = cfg.score;
    this.walkPhase = Math.random() * Math.PI * 2;
    this.wobble = Math.random() * Math.PI * 2;
    this.attackTimer = randRange(Math.random, 0, 0.5);
    this.angle = Math.random() * Math.PI * 2;
    this.seed = Math.random();
    this.shirt = SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
    this.skin = SKINS[Math.floor(Math.random() * SKINS.length)];
    this.pants = PANTS[Math.floor(Math.random() * PANTS.length)];
    if (type === 'runner') {
      this.skin = '#a6a08e';
      this.shirt = '#4a4038';
    }
    if (type === 'brute') {
      this.skin = '#7d7c6a';
      this.shirt = '#37342c';
    }
    if (type === 'boss') {
      this.skin = '#777c70';
      this.shirt = '#292d2b';
    }
    ambientCounter++;
  }

  get healthRatio(): number {
    return clamp(this.hp / this.maxHp, 0, 1);
  }

  draw(ctx: CanvasRenderingContext2D, time: number): void {
    const dyingT = this.dying ? clamp(1 - this.deathTimer / 0.7, 0, 1) : 0;
    const alpha = this.dying ? 1 - dyingT : 1;
    const scale = this.type === 'boss' ? 1.85 : this.type === 'brute' ? 1.42 : this.type === 'runner' ? 0.9 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(
      this.x + 2,
      this.y + 5,
      this.radius * 0.9,
      this.radius * 0.68,
      this.angle,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    ctx.translate(this.x, this.y);
    if (this.dying) {
      ctx.rotate(this.angle + dyingT * 0.9);
      ctx.scale(1 + dyingT * 0.12, 1 - dyingT * 0.28);
    } else {
      ctx.rotate(this.angle);
    }
    ctx.scale(scale, scale);

    const walk = this.dying ? 0 : Math.sin(this.walkPhase);
    const swing = walk * 3.2;
    const sway = this.dying ? 0 : Math.sin(this.wobble + time * 1.7) * 1.2;
    const reach = this.type === 'runner' ? 3 : 0;
    const attackPush = this.attackAnim * 4;

    // legs
    ctx.fillStyle = this.pants;
    roundRectPath(ctx, -12 + swing * 0.45, -8 + sway * 0.4, 12, 6.4, 3);
    ctx.fill();
    roundRectPath(ctx, -12 - swing * 0.45, 2 - sway * 0.4, 12, 6.4, 3);
    ctx.fill();
    ctx.fillStyle = '#191b17';
    roundRectPath(ctx, -13 + swing * 0.45, -7.4 + sway * 0.4, 5, 5, 2);
    ctx.fill();
    roundRectPath(ctx, -13 - swing * 0.45, 2.6 - sway * 0.4, 5, 5, 2);
    ctx.fill();

    // legs torn cloth
    ctx.fillStyle = 'rgba(20,22,18,0.5)';
    ctx.beginPath();
    ctx.moveTo(-7, -8);
    ctx.lineTo(-2, -4);
    ctx.lineTo(-6, -2);
    ctx.closePath();
    ctx.fill();

    // reaching arms (drawn behind torso)
    const armLen = this.type === 'boss' ? 30 : this.type === 'brute' ? 22 : this.type === 'runner' ? 20 : 17;
    const armSwing = this.dying ? 0 : Math.sin(this.walkPhase * 1.0 + 1.2) * 2.2;
    ctx.strokeStyle = this.skin;
    ctx.lineWidth = this.type === 'boss' ? 8 : this.type === 'brute' ? 5.5 : 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(8 + reach + attackPush, 10 + armSwing);
    ctx.lineTo(armLen + reach + attackPush, 7 + armSwing - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(8 + reach + attackPush, -11 - armSwing);
    ctx.lineTo(armLen + reach + attackPush, -8 - armSwing + 2);
    ctx.stroke();

    // hands
    ctx.fillStyle = this.skin;
    ctx.beginPath();
    ctx.arc(armLen + reach + attackPush, 6.6 + armSwing - 2, 2.3, 0, Math.PI * 2);
    ctx.arc(armLen + reach + attackPush, -7.6 - armSwing + 2, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // torso
    const bodyGrad = ctx.createLinearGradient(-8, -10, 8, 10);
    bodyGrad.addColorStop(0, this.shirt);
    bodyGrad.addColorStop(1, this.type === 'boss' ? '#171b1b' : this.type === 'brute' ? '#241f1a' : '#2e332a');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.type === 'boss' ? 19 : this.type === 'brute' ? 14 : 11, this.type === 'boss' ? 21 : this.type === 'brute' ? 15 : 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // torn shirt edges
    ctx.fillStyle = 'rgba(15,18,14,0.4)';
    ctx.beginPath();
    ctx.moveTo(2, -10);
    ctx.lineTo(8, -6);
    ctx.lineTo(4, -3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-5, 5);
    ctx.lineTo(1, 8);
    ctx.lineTo(-4, 10);
    ctx.closePath();
    ctx.fill();

    // exposed ribs / wound
    ctx.fillStyle = 'rgba(110,12,18,0.75)';
    ctx.beginPath();
    ctx.ellipse(1, 4, 4.4, 3, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-5, -5, 2.6, 2, -0.5, 0, Math.PI * 2);
    ctx.fill();

    // backpack straps (walker)
    if (this.type === 'walker') {
      ctx.strokeStyle = 'rgba(20,22,17,0.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(2, -2);
      ctx.moveTo(-6, 8);
      ctx.lineTo(2, 2);
      ctx.stroke();
    }

    // brute shoulder armour
    if (this.type === 'brute') {
      ctx.fillStyle = '#3d4038';
      roundRectPath(ctx, -3, -16, 12, 7, 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRectPath(ctx, -2, -15.4, 10, 1.4, 0.7);
      ctx.fill();
      ctx.fillStyle = '#24261f';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(-1 + i * 4, -12.5, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      // chest plate
      ctx.fillStyle = 'rgba(52,55,48,0.85)';
      roundRectPath(ctx, -2, -6, 8, 12, 2);
      ctx.fill();
    }

    if (this.type === 'boss') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#3a403b';
      roundRectPath(ctx, -10, -20, 17, 10, 3);
      ctx.fill();
      roundRectPath(ctx, -10, 10, 17, 10, 3);
      ctx.fill();
      ctx.fillStyle = '#a8322e';
      ctx.fillRect(-8, -18, 12, 2);
      ctx.fillRect(-8, 16, 12, 2);
      ctx.fillStyle = '#171b1b';
      roundRectPath(ctx, -2, -10, 13, 20, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,83,63,.7)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-2, -10, 13, 20);
      ctx.restore();
    }

    // neck
    ctx.fillStyle = '#6f745f';
    ctx.beginPath();
    ctx.ellipse(7, 0, 3.4, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // head
    const headX = this.type === 'boss' ? 17 : this.type === 'brute' ? 12 : 10.5;
    const headR = this.type === 'boss' ? 12 : this.type === 'brute' ? 8.6 : this.type === 'runner' ? 6.3 : 7.2;
    const headGrad = ctx.createRadialGradient(headX - 2, -2, 1, headX, 0, headR + 2);
    headGrad.addColorStop(0, this.skin);
    headGrad.addColorStop(0.65, this.type === 'brute' ? '#6d6b5b' : '#7d846d');
    headGrad.addColorStop(1, '#535945');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(headX, 0, headR + 1.4, headR, 0, 0, Math.PI * 2);
    ctx.fill();

    // matted hair
    ctx.fillStyle = 'rgba(24,26,21,0.72)';
    ctx.beginPath();
    ctx.ellipse(headX - 3.5, -2.2, headR * 0.75, headR * 0.55, 0.4, 0, Math.PI * 2);
    ctx.fill();

    // blood around mouth
    ctx.fillStyle = 'rgba(116,12,18,0.8)';
    ctx.beginPath();
    ctx.ellipse(headX + 4, 2.2, 3.2, 2.1, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // face / jaw
    ctx.fillStyle = 'rgba(30,32,26,0.55)';
    ctx.beginPath();
    ctx.ellipse(headX + 4.5, 0.5, 2.4, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // glowing eyes
    const glow = this.type === 'boss' ? 1.25 : this.type === 'runner' ? 1 : this.type === 'brute' ? 0.85 : 0.7;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = this.type === 'boss' || this.type === 'runner' ? '#ff2a35' : '#ff5a2a';
    ctx.globalAlpha = 0.85 * glow;
    ctx.beginPath();
    ctx.arc(headX + 3.2, -3.3, 1.5, 0, Math.PI * 2);
    ctx.arc(headX + 3.2, 3.3, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.2 * glow;
    ctx.beginPath();
    ctx.arc(headX + 3.2, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // brute helmet scrap
    if (this.type === 'brute') {
      ctx.fillStyle = '#33352f';
      ctx.beginPath();
      ctx.arc(headX - 2, 0, headR * 0.9, Math.PI * 0.55, Math.PI * 1.45);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // hit flash
    if (this.hitFlash > 0) {
      const f = clamp(this.hitFlash / 0.12, 0, 1);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = f * 0.55;
      ctx.fillStyle = '#ffd9c7';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(headX, 0, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
    }

    ctx.restore();

    if (this.burningTimer > 0 && !this.dying) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.82, this.burningTimer * 0.45);
      ctx.fillStyle = '#ff7a24';
      ctx.beginPath();
      ctx.ellipse(this.x, this.y - 5, this.radius * 0.9, this.radius * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath();
      ctx.arc(this.x + Math.sin(time * 16 + this.seed * 9) * 5, this.y - this.radius * 0.55, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // health bar
    if (!this.ambient && !this.dying && (this.hp < this.maxHp || this.type === 'boss')) {
      const w = this.type === 'boss' ? 76 : this.type === 'brute' ? 38 : 28;
      const y = this.y - this.radius - (this.type === 'boss' ? 23 : 14);
      ctx.save();
      ctx.globalAlpha = 0.95;
      if (this.type === 'boss') {
        ctx.textAlign = 'center';
        ctx.font = '700 8px "Share Tech Mono", monospace';
        ctx.fillStyle = '#ff655b';
        ctx.fillText('ALPHA // THREAT', this.x, y - 5);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(this.x - w / 2, y, w, this.type === 'boss' ? 6 : 3);
      const ratio = this.healthRatio;
      ctx.fillStyle = ratio > 0.5 ? '#c1121f' : '#ff3b45';
      ctx.fillRect(this.x - w / 2, y, w * ratio, this.type === 'boss' ? 6 : 3);
      ctx.restore();
    }
  }
}
