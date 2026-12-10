import type { PickupType } from './types';
import { roundRectPath } from '../core/utils';

export class Pickup {
  readonly type: PickupType;
  x: number;
  y: number;
  life = 30;
  maxLife = 30;
  bobSeed = Math.random() * Math.PI * 2;
  collected = false;

  constructor(type: PickupType, x: number, y: number) {
    this.type = type;
    this.x = x;
    this.y = y;
  }

  update(dt: number): void {
    this.life -= dt;
    if (this.life <= 0) this.collected = true;
  }

  draw(ctx: CanvasRenderingContext2D, time: number): void {
    const bob = Math.sin(time * 2.1 + this.bobSeed) * 2.2;
    const fade = this.life < 5 ? 0.45 + 0.55 * Math.abs(Math.sin(time * 6)) : 1;
    const accent = this.type === 'ammo' ? '#ffb03a' : '#ff4455';

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(this.x, this.y);

    // glow pool
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 44);
    glow.addColorStop(0, this.type === 'ammo' ? 'rgba(255,176,58,0.22)' : 'rgba(255,60,80,0.18)');
    glow.addColorStop(1, 'rgba(255,176,58,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, 44, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // ground ring
    ctx.strokeStyle = this.type === 'ammo' ? 'rgba(255,176,58,0.34)' : 'rgba(255,68,85,0.3)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 6, 18, 8, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.translate(0, bob);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(2, 10, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // crate body
    if (this.type === 'ammo') {
      ctx.fillStyle = '#2a2e25';
      roundRectPath(ctx, -15, -10, 30, 21, 2.5);
      ctx.fill();
      ctx.fillStyle = '#3b4232';
      roundRectPath(ctx, -14, -9, 28, 11, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-12, -4.5);
      ctx.lineTo(12, -4.5);
      ctx.stroke();
      // yellow band + stencil
      ctx.fillStyle = '#c99b32';
      ctx.fillRect(-13, -1, 26, 1.6);
      ctx.fillStyle = '#ffe3a0';
      ctx.font = '600 6px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('5.56', 0, 7.6);
      // bullets icon
      ctx.fillStyle = accent;
      for (let i = -1; i <= 1; i++) {
        roundRectPath(ctx, i * 4 - 1.2, -7.2, 2.4, 5, 1);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = '#cfd3ca';
      roundRectPath(ctx, -14, -9, 28, 19, 2.5);
      ctx.fill();
      ctx.fillStyle = '#e9ece4';
      roundRectPath(ctx, -13, -8, 26, 9, 2);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(-2.2, -2, 4.4, 11);
      ctx.fillRect(-7.5, 2.2, 15, 4.4);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, -14, -9, 28, 19, 2.5);
      ctx.stroke();
    }

    // marker light
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = this.type === 'ammo' ? 'rgba(255,176,58,0.9)' : 'rgba(255,70,90,0.9)';
    ctx.beginPath();
    ctx.arc(0, -13, 1.8 + Math.sin(time * 4 + this.bobSeed) * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}
