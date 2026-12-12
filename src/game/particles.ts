import { clamp, randRange } from '../core/utils';

type ParticleType = 'blood' | 'chunk' | 'spark' | 'smoke' | 'casing' | 'dust' | 'ember' | 'ring';

interface Particle {
  type: ParticleType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  drag: number;
  rot: number;
  spin: number;
  color?: string;
  add: boolean;
}

/** Pooled, quality-scaled particle system with soft-sprite rendering. */
export class ParticleSystem {
  private particles: Particle[] = [];
  private softSprite: HTMLCanvasElement;
  private multiplier: number;
  private cap = 700;

  constructor(qualityMultiplier = 1) {
    this.multiplier = qualityMultiplier;
    this.cap = Math.round(700 * qualityMultiplier);
    this.softSprite = this.makeSoftSprite();
  }

  setQuality(multiplier: number): void {
    this.multiplier = multiplier;
    this.cap = Math.round(700 * multiplier);
    while (this.particles.length > this.cap) this.particles.shift();
  }

  private makeSoftSprite(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return c;
  }

  private push(p: Particle): void {
    if (this.particles.length >= this.cap) this.particles.shift();
    this.particles.push(p);
  }

  private amount(n: number): number {
    return Math.max(1, Math.round(n * this.multiplier));
  }

  blood(x: number, y: number, dirX: number, dirY: number, amount = 10, speed = 150): void {
    const count = this.amount(amount);
    for (let i = 0; i < count; i++) {
      const angle = Math.atan2(dirY, dirX) + randRange(Math.random, -0.9, 0.9);
      const v = randRange(Math.random, speed * 0.25, speed);
      const life = randRange(Math.random, 0.22, 0.55);
      this.push({
        type: 'blood',
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life,
        maxLife: life,
        size: randRange(Math.random, 1.6, 4.6),
        drag: 3.6,
        rot: 0,
        spin: 0,
        add: false,
      });
    }
    if (this.multiplier > 0.6) {
      for (let i = 0; i < this.amount(3); i++) {
        const angle = randRange(Math.random, 0, Math.PI * 2);
        const v = randRange(Math.random, 30, 130);
        const life = randRange(Math.random, 0.16, 0.4);
        this.push({
          type: 'chunk',
          x,
          y,
          vx: Math.cos(angle) * v,
          vy: Math.sin(angle) * v,
          life,
          maxLife: life,
          size: randRange(Math.random, 2.5, 5.5),
          drag: 4.2,
          rot: 0,
          spin: 0,
          add: false,
        });
      }
    }
  }

  sparks(x: number, y: number, dirX: number, dirY: number, amount = 6, color?: string): void {
    const count = this.amount(amount);
    for (let i = 0; i < count; i++) {
      const angle = Math.atan2(dirY, dirX) + randRange(Math.random, -1.1, 1.1);
      const v = randRange(Math.random, 90, 340);
      const life = randRange(Math.random, 0.1, 0.3);
      this.push({
        type: 'spark',
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life,
        maxLife: life,
        size: randRange(Math.random, 0.7, 1.8),
        drag: 4.5,
        rot: 0,
        spin: 0,
        color: color ?? (Math.random() > 0.4 ? '#ffcf7a' : '#ff9a3c'),
        add: true,
      });
    }
  }

  smoke(x: number, y: number, amount = 2, size = 10, tint = '180,180,170'): void {
    const count = this.amount(amount);
    for (let i = 0; i < count; i++) {
      const life = randRange(Math.random, 0.5, 1.2);
      const v = randRange(Math.random, 8, 34);
      const angle = randRange(Math.random, 0, Math.PI * 2);
      this.push({
        type: 'smoke',
        x: x + randRange(Math.random, -4, 4),
        y: y + randRange(Math.random, -4, 4),
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - 14,
        life,
        maxLife: life,
        size: randRange(Math.random, size * 0.5, size),
        drag: 1.2,
        rot: 0,
        spin: randRange(Math.random, -0.6, 0.6),
        color: tint,
        add: false,
      });
    }
  }

  casing(x: number, y: number, dirX: number, dirY: number): void {
    if (this.multiplier < 0.45) return;
    const angle = Math.atan2(dirY, dirX) + Math.PI / 2 + randRange(Math.random, -0.5, 0.5);
    const v = randRange(Math.random, 80, 160);
    const life = randRange(Math.random, 0.5, 0.9);
    this.push({
      type: 'casing',
      x,
      y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v,
      life,
      maxLife: life,
      size: randRange(Math.random, 1.4, 2.1),
      drag: 3.2,
      rot: randRange(Math.random, 0, Math.PI * 2),
      spin: randRange(Math.random, -14, 14),
      color: '#c9a55a',
      add: false,
    });
  }

  dust(x: number, y: number, amount = 2): void {
    const count = this.amount(amount);
    for (let i = 0; i < count; i++) {
      const life = randRange(Math.random, 0.35, 0.7);
      const angle = randRange(Math.random, 0, Math.PI * 2);
      const v = randRange(Math.random, 10, 40);
      this.push({
        type: 'dust',
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life,
        maxLife: life,
        size: randRange(Math.random, 4, 10),
        drag: 2,
        rot: 0,
        spin: 0,
        color: '120,112,95',
        add: false,
      });
    }
  }

  ember(x: number, y: number, amount = 1): void {
    const count = this.amount(amount);
    for (let i = 0; i < count; i++) {
      const life = randRange(Math.random, 0.8, 2.2);
      this.push({
        type: 'ember',
        x: x + randRange(Math.random, -10, 10),
        y: y + randRange(Math.random, -8, 8),
        vx: randRange(Math.random, -12, 12),
        vy: randRange(Math.random, -42, -16),
        life,
        maxLife: life,
        size: randRange(Math.random, 0.7, 2.1),
        drag: 0.4,
        rot: 0,
        spin: 0,
        color: Math.random() > 0.5 ? '#ffae3a' : '#ff6a2a',
        add: true,
      });
    }
  }

  ring(x: number, y: number, size = 12, color = 'rgba(255,255,255,0.5)'): void {
    this.push({
      type: 'ring',
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.35,
      maxLife: 0.35,
      size,
      drag: 0,
      rot: 0,
      spin: 0,
      color,
      add: true,
    });
  }

  update(dt: number): void {
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) {
        ps.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-p.drag * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.rot += p.spin * dt;
      if (p.type === 'ember') p.vx += Math.sin(p.life * 6 + p.x) * 4 * dt;
      if (p.type === 'smoke') p.size += dt * 14;
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    let additive = false;
    for (const p of this.particles) {
      const t = clamp(p.life / p.maxLife, 0, 1);
      if (p.add !== additive) {
        ctx.globalCompositeOperation = p.add ? 'lighter' : 'source-over';
        additive = p.add;
      }
      switch (p.type) {
        case 'blood': {
          ctx.globalAlpha = t * 0.85;
          ctx.fillStyle = '#7e0b12';
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.size, p.size * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'chunk': {
          ctx.globalAlpha = t * 0.9;
          ctx.fillStyle = '#6b070d';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'spark': {
          ctx.globalAlpha = t;
          ctx.strokeStyle = p.color ?? '#ffb03a';
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.018, p.y - p.vy * 0.018);
          ctx.stroke();
          break;
        }
        case 'smoke':
        case 'dust': {
          ctx.globalAlpha = t * (p.type === 'smoke' ? 0.2 : 0.16);
          ctx.drawImage(this.softSprite, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
          break;
        }
        case 'casing': {
          ctx.globalAlpha = Math.min(1, t * 2);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color ?? '#c9a55a';
          ctx.fillRect(-p.size, -p.size * 0.35, p.size * 2.2, p.size * 0.7);
          ctx.restore();
          break;
        }
        case 'ember': {
          ctx.globalAlpha = t * 0.9;
          ctx.fillStyle = p.color ?? '#ff9a3c';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'ring': {
          const progress = 1 - t;
          ctx.globalAlpha = t * 0.7;
          ctx.strokeStyle = p.color ?? 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size + progress * 34, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  clear(): void {
    this.particles.length = 0;
  }

  get count(): number {
    return this.particles.length;
  }
}
