import { roundRectPath } from '../core/utils';
import type { WeaponId } from './arsenal';

export class Player {
  x = 0;
  y = 0;
  radius = 15;
  health = 100;
  maxHealth = 100;
  aim = -Math.PI / 2;
  moveAngle = 0;
  moving = 0;
  walkPhase = 0;

  speed = 258;
  stamina = 100;
  maxStamina = 100;
  dodgeTimer = 0;
  dodgeCooldown = 0;
  dodgeDirX = 0;
  dodgeDirY = 0;
  invuln = 0;

  ammo = 12;
  magSize = 12;
  reserve = 60;
  fireTimer = 0;
  reloading = false;
  reloadTimer = 0;
  reloadDuration = 1.25;

  recoil = 0;
  muzzleFlash = 0;
  hurtTimer = 0;
  regenDelay = 0;
  footstepTimer = 0;
  alive = true;
  trailTimer = 0;
  weaponId: WeaponId = 'pistol';

  constructor(x: number, y: number) {
    this.reset(x, y);
  }

  reset(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.health = this.maxHealth;
    this.aim = -Math.PI / 2;
    this.moving = 0;
    this.walkPhase = 0;
    this.stamina = this.maxStamina;
    this.dodgeTimer = 0;
    this.dodgeCooldown = 0;
    this.invuln = 0;
    this.ammo = this.magSize;
    this.reserve = 60;
    this.fireTimer = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.recoil = 0;
    this.muzzleFlash = 0;
    this.hurtTimer = 0;
    this.regenDelay = 0;
    this.alive = true;
  }

  get reloadProgress(): number {
    return this.reloading ? Math.min(1, this.reloadTimer / this.reloadDuration) : 0;
  }

  getMuzzle(): { x: number; y: number } {
    const side = 4.5;
    const forward = 33;
    const cos = Math.cos(this.aim);
    const sin = Math.sin(this.aim);
    return {
      x: this.x + cos * forward - sin * side,
      y: this.y + sin * forward + cos * side,
    };
  }

  startReload(): boolean {
    if (this.reloading || this.ammo >= this.magSize || this.reserve <= 0) return false;
    this.reloading = true;
    this.reloadTimer = 0;
    return true;
  }

  finishReload(): void {
    const need = this.magSize - this.ammo;
    const take = Math.min(need, this.reserve);
    this.ammo += take;
    this.reserve -= take;
    this.reloading = false;
    this.reloadTimer = 0;
  }

  draw(ctx: CanvasRenderingContext2D, time: number): void {
    const t = time;
    const walking = this.moving > 0.05;
    const step = walking ? Math.sin(this.walkPhase) * 4.2 : Math.sin(t * 1.4) * 0.6;
    const bob = walking ? Math.abs(Math.sin(this.walkPhase)) * 0.9 : Math.sin(t * 1.1) * 0.5;

    // Ground shadow
    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(this.x + 3, this.y + 6, 18, 13, this.aim, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(this.x, this.y - bob);
    ctx.rotate(this.aim);

    if (this.dodgeTimer > 0) {
      ctx.globalAlpha = 0.9;
    }

    const crouch = this.dodgeTimer > 0 ? 0.9 : 1;

    // Legs
    ctx.fillStyle = '#232b1e';
    roundRectPath(ctx, -13 + step * 0.5, -9, 13, 7, 3);
    ctx.fill();
    roundRectPath(ctx, -13 - step * 0.5, 2, 13, 7, 3);
    ctx.fill();
    // boots
    ctx.fillStyle = '#12150f';
    roundRectPath(ctx, -14 + step * 0.5, -8.5, 6, 6, 2);
    ctx.fill();
    roundRectPath(ctx, -14 - step * 0.5, 2.5, 6, 6, 2);
    ctx.fill();

    // Backpack
    ctx.fillStyle = '#333a28';
    roundRectPath(ctx, -16, -8, 9, 16, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRectPath(ctx, -15, -6, 1.4, 12, 1);
    ctx.fill();
    ctx.fillStyle = 'rgba(163,181,132,0.22)';
    roundRectPath(ctx, -16, -8, 3, 16, 2);
    ctx.fill();

    // Torso / tactical vest
    const bodyGrad = ctx.createLinearGradient(-4, -12, 8, 12);
    bodyGrad.addColorStop(0, '#67715a');
    bodyGrad.addColorStop(0.55, '#4b533d');
    bodyGrad.addColorStop(1, '#333a2a');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12.5 * crouch, 12 * crouch, 0, 0, Math.PI * 2);
    ctx.fill();

    // Chest plate + straps
    ctx.fillStyle = '#59624a';
    roundRectPath(ctx, 1, -7.5, 9, 15, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(1, 10);
    ctx.moveTo(-8, -2);
    ctx.lineTo(10, -2);
    ctx.stroke();
    // pouches
    ctx.fillStyle = '#3b432f';
    roundRectPath(ctx, 2.5, -10.5, 5.5, 4, 1.4);
    ctx.fill();
    roundRectPath(ctx, 2.5, 6.5, 5.5, 4, 1.4);
    ctx.fill();
    // red unit patch
    ctx.fillStyle = '#8e1219';
    roundRectPath(ctx, -5, -11.5, 4.5, 3.2, 1);
    ctx.fill();

    // Shoulders
    ctx.fillStyle = '#4d563d';
    ctx.beginPath();
    ctx.arc(0, -10.5, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 10.5, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Arms holding the rifle
    ctx.strokeStyle = '#58614a';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1, 9);
    ctx.lineTo(15, 6.5);
    ctx.moveTo(1, -9);
    ctx.lineTo(19, 1.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(1, 11);
    ctx.lineTo(15, 8.5);
    ctx.stroke();

    // Hands
    ctx.fillStyle = '#8b7d63';
    ctx.beginPath();
    ctx.arc(16.5, 6.2, 2.7, 0, Math.PI * 2);
    ctx.arc(20, 1.2, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Weapon silhouette changes with the equipped platform.
    ctx.save();
    ctx.translate(9, 4.2);
    const gunGrad = ctx.createLinearGradient(0, -4, 0, 5);
    gunGrad.addColorStop(0, '#555d59');
    gunGrad.addColorStop(0.46, '#28302e');
    gunGrad.addColorStop(1, '#111516');
    ctx.fillStyle = gunGrad;
    const pistol = this.weaponId === 'pistol';
    const shotgun = this.weaponId === 'shotgun';
    const sniper = this.weaponId === 'sniper';
    const smg = this.weaponId === 'smg';
    const carbine = this.weaponId === 'carbine';
    const laser = this.weaponId === 'laser';
    const flame = this.weaponId === 'flame';
    const barrelEnd = pistol ? 17 : shotgun ? 27 : sniper ? 38 : laser ? 34 : flame ? 28 : carbine ? 29 : smg ? 21 : 25;
    if (!pistol) {
      const stockLength = sniper ? 17 : smg ? 7 : 12;
      roundRectPath(ctx, -6 - stockLength, 0.2, stockLength + 3, 4.2, 1.4);
      ctx.fill();
      if (sniper) {
        ctx.fillStyle = '#181e1d';
        roundRectPath(ctx, -21, 0.4, 7, 5.2, 2);
        ctx.fill();
      }
    }
    const receiverW = pistol ? 11 : shotgun ? 16 : 14;
    roundRectPath(ctx, -6, -1.8, receiverW, 5.8, 1.4);
    ctx.fill();
    ctx.fillStyle = '#171d1d';
    roundRectPath(ctx, 5, 0.1, barrelEnd - 5, shotgun ? 3.5 : 2.7, 1);
    ctx.fill();
    ctx.fillStyle = '#343d39';
    roundRectPath(ctx, 6, 1.15, barrelEnd - 12, 1.8, 0.7);
    ctx.fill();
    if (shotgun) {
      ctx.fillStyle = '#111515';
      roundRectPath(ctx, 8, -1.2, barrelEnd - 9, 1.5, 0.7);
      ctx.fill();
      ctx.fillStyle = '#6f5340';
      roundRectPath(ctx, -1, 3.4, 5, 9, 2);
      ctx.fill();
    } else if (pistol) {
      ctx.fillStyle = '#171d1d';
      roundRectPath(ctx, -1, 3, 4.4, 7.5, 1.2);
      ctx.fill();
      ctx.fillStyle = '#596154';
      ctx.fillRect(2, 1, 3, 1);
    } else {
      ctx.fillStyle = '#171d1d';
      ctx.save();
      ctx.translate(0.5, 3.4);
      ctx.rotate(0.12);
      roundRectPath(ctx, 0, 0, sniper ? 4 : 4.8, sniper ? 10 : 8, 1.2);
      ctx.fill();
      ctx.restore();
    }
    if (sniper) {
      ctx.fillStyle = '#121716';
      roundRectPath(ctx, 1, -5, 13, 2.2, 1);
      ctx.fill();
      ctx.fillStyle = '#7b8b83';
      ctx.fillRect(5, -5.3, 4, .6);
    } else if (laser) {
      ctx.fillStyle = '#101b25';
      roundRectPath(ctx, -2, -4.5, 15, 3, 1);
      ctx.fill();
      ctx.fillStyle = '#54cfff';
      ctx.fillRect(4, -4.1, 5, 1.1);
      ctx.fillRect(12, -0.5, 3, 1.4);
    } else if (flame) {
      ctx.fillStyle = '#36251b';
      roundRectPath(ctx, -2, 3.2, 7, 11, 1.4);
      ctx.fill();
      ctx.fillStyle = '#ff8b38';
      ctx.fillRect(1, -3.4, 5, 1.2);
    } else if (carbine) {
      ctx.fillStyle = '#131817';
      roundRectPath(ctx, -1, -4, 11, 2.3, 1);
      ctx.fill();
      ctx.fillStyle = '#78d6c6';
      ctx.fillRect(3, -4.4, 3, .7);
      ctx.fillStyle = '#3c4945';
      ctx.fillRect(7, -2.2, 3, 1.2);
    } else {
      ctx.fillStyle = '#4b5355';
      ctx.fillRect(1, -3.2, 4.5, 1.6);
      ctx.fillStyle = '#ffb03a';
      ctx.fillRect(2.2, -3.6, 1.2, 1.1);
    }
    ctx.fillStyle = '#080b0c';
    ctx.fillRect(barrelEnd, shotgun ? -.4 : .6, 2.8, 2.1);
    ctx.restore();

    // Head + helmet
    ctx.fillStyle = '#2c3325';
    ctx.beginPath();
    ctx.arc(5.5, 0, 8.1, 0, Math.PI * 2);
    ctx.fill();
    const helmGrad = ctx.createRadialGradient(3, -3, 1, 5.5, 0, 9);
    helmGrad.addColorStop(0, '#818b70');
    helmGrad.addColorStop(0.5, '#5b654a');
    helmGrad.addColorStop(1, '#343b2b');
    ctx.fillStyle = helmGrad;
    ctx.beginPath();
    ctx.arc(5.5, 0, 7.2, 0, Math.PI * 2);
    ctx.fill();
    // helmet rim
    ctx.strokeStyle = 'rgba(210,220,195,0.25)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(5.5, 0, 6.2, -2.5, 0.4);
    ctx.stroke();
    // visor
    ctx.fillStyle = '#141a17';
    roundRectPath(ctx, 9, -4.4, 4.6, 8.8, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,176,58,0.8)';
    ctx.fillRect(11.4, -2.4, 1.3, 1.3);
    // headset
    ctx.fillStyle = '#191f19';
    roundRectPath(ctx, 1.5, -9.2, 3.2, 3, 1);
    ctx.fill();
    roundRectPath(ctx, 1.5, 6.2, 3.2, 3, 1);
    ctx.fill();

    // Muzzle flash
    if (this.muzzleFlash > 0) {
      const power = Math.min(1, this.muzzleFlash / 0.055);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(35.5, 2.1);
      const muzzleColor = this.weaponId === 'laser' ? '84,207,255' : this.weaponId === 'flame' ? '255,132,48' : '255,225,160';
      ctx.fillStyle = `rgba(${muzzleColor},${0.85 * power})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(13 * power, -5.5 * power);
      ctx.lineTo(7 * power, 0);
      ctx.lineTo(13 * power, 5.5 * power);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(${muzzleColor},${0.7 * power})`;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5 * power, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // Damage ring feedback
    if (this.hurtTimer > 0) {
      const a = Math.min(1, this.hurtTimer / 0.35);
      ctx.save();
      ctx.globalAlpha = a * 0.8;
      ctx.strokeStyle = '#ff3344';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 22 + (1 - a) * 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}
