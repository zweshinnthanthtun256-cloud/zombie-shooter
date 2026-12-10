import { clamp, damp } from '../core/utils';

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  shakeX = 0;
  shakeY = 0;
  private trauma = 0;
  private shakeTime = 0;
  private shakeEnabled = true;

  addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  setShakeEnabled(enabled: boolean): void {
    this.shakeEnabled = enabled;
    if (!enabled) {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  snapTo(x: number, y: number, zoom: number): void {
    this.x = x;
    this.y = y;
    this.zoom = zoom;
  }

  update(
    dt: number,
    targetX: number,
    targetY: number,
    viewW: number,
    viewH: number,
    worldW: number,
    worldH: number,
    targetZoom: number,
  ): void {
    const zoom = targetZoom;
    this.zoom = damp(this.zoom, zoom, 4, dt);
    const halfW = viewW / (2 * this.zoom);
    const halfH = viewH / (2 * this.zoom);
    const cx = worldW <= halfW * 2 ? worldW / 2 : clamp(targetX, halfW, worldW - halfW);
    const cy = worldH <= halfH * 2 ? worldH / 2 : clamp(targetY, halfH, worldH - halfH);
    this.x = damp(this.x, cx, 8, dt);
    this.y = damp(this.y, cy, 8, dt);
    this.x = worldW <= halfW * 2 ? worldW / 2 : clamp(this.x, halfW, worldW - halfW);
    this.y = worldH <= halfH * 2 ? worldH / 2 : clamp(this.y, halfH, worldH - halfH);

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.shakeTime += dt * 26;
    const amp = this.trauma * this.trauma * 24;
    if (!this.shakeEnabled || amp < 0.05) {
      this.shakeX = 0;
      this.shakeY = 0;
    } else {
      const t = this.shakeTime;
      this.shakeX = (Math.sin(t * 1.7 + 0.6) * 0.7 + Math.sin(t * 4.1) * 0.3) * amp;
      this.shakeY = (Math.cos(t * 2.1 + 1.3) * 0.7 + Math.sin(t * 5.3) * 0.3) * amp;
    }
  }

  get shaking(): number {
    return this.trauma;
  }

  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: this.x + (sx - viewW / 2 - this.shakeX) / this.zoom,
      y: this.y + (sy - viewH / 2 - this.shakeY) / this.zoom,
    };
  }

  worldToScreen(wx: number, wy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (wx - this.x) * this.zoom + viewW / 2 + this.shakeX,
      y: (wy - this.y) * this.zoom + viewH / 2 + this.shakeY,
    };
  }
}
