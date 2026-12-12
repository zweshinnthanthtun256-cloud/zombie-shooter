import type { Game } from './game';
import type { Settings, Quality } from '../core/settings';
import { clamp, TAU } from '../core/utils';

interface FogLayer {
  x: number;
  y: number;
  scale: number;
  speed: number;
  alpha: number;
  drift: number;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private lightCanvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private readonly mapCanvas: HTMLCanvasElement;
  private readonly mapCtx: CanvasRenderingContext2D;
  private mapLastDraw = -1;
  private mapLastIndex = -1;
  private fogSprite: HTMLCanvasElement;
  private fogLayers: FogLayer[] = [];
  private settings: Settings;
  private dprCap = 2;
  private fogCount = 7;
  private lightScale = 0.55;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private onResize = (): void => this.resize();
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, settings: Settings) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.settings = settings;
    this.mapCanvas = document.querySelector<HTMLCanvasElement>('#map-canvas')!;
    this.mapCtx = this.mapCanvas.getContext('2d')!;
    this.lightCanvas = document.createElement('canvas');
    this.lctx = this.lightCanvas.getContext('2d')!;
    this.fogSprite = this.makeFogSprite();
    this.createFogLayers();
    this.setQuality(settings.data.quality);
    this.resize();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onResize);
      window.visualViewport.addEventListener('scroll', this.onResize);
    }
  }

  private makeFogSprite(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const blobs = [
      { x: 190, y: 220, r: 170, a: 0.24 },
      { x: 320, y: 180, r: 140, a: 0.18 },
      { x: 300, y: 330, r: 180, a: 0.2 },
      { x: 150, y: 340, r: 120, a: 0.14 },
      { x: 390, y: 300, r: 100, a: 0.12 },
    ];
    for (const b of blobs) {
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(178,194,196,${b.a})`);
      g.addColorStop(0.5, `rgba(150,168,170,${b.a * 0.45})`);
      g.addColorStop(1, 'rgba(130,150,155,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 512, 512);
    }
    return c;
  }

  private createFogLayers(): void {
    this.fogLayers = [];
    for (let i = 0; i < 9; i++) {
      this.fogLayers.push({
        x: Math.random(),
        y: Math.random(),
        scale: 0.7 + Math.random() * 1.5,
        speed: 3 + Math.random() * 9,
        alpha: 0.035 + Math.random() * 0.055,
        drift: Math.random() * TAU,
      });
    }
  }

  setQuality(quality: Quality): void {
    if (quality === 'high') {
      this.dprCap = 2;
      this.fogCount = 7;
      this.lightScale = 0.55;
    } else if (quality === 'medium') {
      this.dprCap = 1.6;
      this.fogCount = 5;
      this.lightScale = 0.44;
    } else {
      this.dprCap = 1.25;
      this.fogCount = 3;
      this.lightScale = 0.32;
    }
    if (this.w > 1 && this.h > 1) this.resize();
  }

  resize(): void {
    if (this.disposed) return;
    const viewport = window.visualViewport;
    const w = Math.max(1, Math.round(viewport?.width || document.documentElement.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(viewport?.height || document.documentElement.clientHeight || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.lightCanvas.width = Math.max(1, Math.round(w * this.lightScale));
    this.lightCanvas.height = Math.max(1, Math.round(h * this.lightScale));
  }

  render(game: Game): void {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#040607';
    ctx.fillRect(0, 0, w, h);

    const cam = game.camera;
    const zoom = cam.zoom;

    // ── world pass
    ctx.save();
    ctx.translate(w / 2 + cam.shakeX, h / 2 + cam.shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x, -cam.y);

    const halfW = w / (2 * zoom) + 120;
    const halfH = h / (2 * zoom) + 120;
    const view = { x: cam.x - halfW, y: cam.y - halfH, w: halfW * 2, h: halfH * 2 };
    game.world.drawGround(ctx, view);
    game.world.drawDecals(ctx, view);
    game.world.drawGroundProps(ctx);

    for (const p of game.pickups) p.draw(ctx, game.time);

    game.world.drawObstacles(ctx, game.time);

    // corpses / dying first for depth
    const zombies = [...game.zombies, ...game.ambientZombies];
    zombies.sort((a, b) => a.y - b.y);
    for (const z of zombies) z.draw(ctx, game.time);

    if (game.showPlayer) {
      game.player.draw(ctx, game.time);
    }

    game.bullets.forEach((b) => b.draw(ctx));
    game.particles.render(ctx);
    game.world.drawFires(ctx, game.time);

    ctx.restore();

    // ── lighting
    this.renderLighting(game);
    this.renderWarmGlows(game);
    this.renderFog(game);
    this.renderDayNightTint(game);

    // ── screen-space overlays
    if (game.flashAlpha > 0.002) {
      ctx.globalAlpha = game.flashAlpha;
      ctx.fillStyle = game.flashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }

    this.renderFloatingTexts(game);
    if (game.phase !== 'menu') {
      this.renderTargetMarker(game);
      this.renderCrosshair(game);
    }

    // Menus get a slight colour-grade; UI sits above.
    if (game.phase === 'menu') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(3,5,6,0.12)');
      g.addColorStop(0.55, 'rgba(3,5,6,0)');
      g.addColorStop(1, 'rgba(3,5,6,0.2)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    this.renderMinimap(game);
  }

  private renderDayNightTint(game: Game): void {
    const ctx = this.ctx;
    const night = 1 - game.daylight;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = game.daylight > 0.45 ? 0.025 + game.daylight * 0.035 : night * 0.13;
    ctx.fillStyle = game.daylight > 0.45 ? '#d0c8a9' : '#102038';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private renderMinimap(game: Game): void {
    const panel = document.querySelector('#hud-map');
    if (!panel?.classList.contains('is-open')) return;
    if (game.world.mapIndex !== this.mapLastIndex) {
      this.mapLastIndex = game.world.mapIndex;
      this.mapLastDraw = -1;
    }
    if (game.elapsed - this.mapLastDraw < 0.1) return;
    this.mapLastDraw = game.elapsed;

    const ctx = this.mapCtx;
    const width = this.mapCanvas.width;
    const height = this.mapCanvas.height;
    const pad = 8;
    const scale = Math.min((width - pad * 2) / 2800, (height - pad * 2) / 2000);
    const mapW = 2800 * scale;
    const mapH = 2000 * scale;
    const ox = (width - mapW) / 2;
    const oy = (height - mapH) / 2;
    const point = (x: number, y: number): { x: number; y: number } => ({ x: ox + x * scale, y: oy + y * scale });

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0b1112';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#151d1d';
    ctx.fillRect(ox, oy, mapW, mapH);
    ctx.fillStyle = '#202827';
    const roadTop = point(0, 850);
    ctx.fillRect(ox, roadTop.y, mapW, 300 * scale);
    const roadLeft = point(1200, 0);
    ctx.fillRect(roadLeft.x, oy, 400 * scale, mapH);
    ctx.strokeStyle = 'rgba(190,174,120,.2)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(ox, point(0, 1000).y);
    ctx.lineTo(ox + mapW, point(0, 1000).y);
    ctx.moveTo(point(1400, 0).x, oy);
    ctx.lineTo(point(1400, 0).x, oy + mapH);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const obstacle of game.world.obstacles) {
      const p = point(obstacle.x, obstacle.y);
      ctx.fillStyle = obstacle.kind === 'container' ? '#53604a' : obstacle.kind === 'barrier' || obstacle.kind === 'sandbag' ? '#727366' : '#343c3a';
      ctx.fillRect(p.x, p.y, Math.max(1.2, obstacle.w * scale), Math.max(1.2, obstacle.h * scale));
    }
    for (const lamp of game.world.lamps) {
      const p = point(lamp.x, lamp.y);
      ctx.fillStyle = 'rgba(255,190,90,.75)';
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }
    for (const pickup of game.pickups) {
      const p = point(pickup.x, pickup.y);
      ctx.fillStyle = pickup.type === 'ammo' ? '#ffc25e' : '#70df9a';
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }
    for (const zombie of game.zombies) {
      if (zombie.dying) continue;
      const p = point(zombie.x, zombie.y);
      ctx.beginPath();
      ctx.fillStyle = zombie.type === 'boss' ? '#ff4b43' : zombie.type === 'brute' ? '#ff834b' : '#d84148';
      ctx.arc(p.x, p.y, zombie.type === 'boss' ? 4 : zombie.type === 'brute' ? 2.8 : 1.8, 0, TAU);
      ctx.fill();
      if (zombie.type === 'boss') {
        ctx.strokeStyle = 'rgba(255,90,75,.65)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, TAU);
        ctx.stroke();
      }
    }
    const player = point(game.player.x, game.player.y);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(game.player.aim);
    ctx.fillStyle = '#6fe5d0';
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-4, -3.4);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(120,214,198,.55)';
    ctx.strokeRect(ox + .5, oy + .5, mapW - 1, mapH - 1);
  }

  // ────────────────────────────────────────────────────────────── lighting

  private renderLighting(game: Game): void {
    const l = this.lctx;
    const lw = this.lightCanvas.width;
    const lh = this.lightCanvas.height;
    const scaleX = lw / this.w;
    const scaleY = lh / this.h;
    const cam = game.camera;
    const zoom = cam.zoom;
    const w = this.w;
    const h = this.h;

    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, lw, lh);
    const night = 1 - game.daylight;
    l.fillStyle = `rgba(2,5,6,${0.34 + night * 0.52})`;
    l.fillRect(0, 0, lw, lh);
    l.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    l.globalCompositeOperation = 'destination-out';

    const toScreen = (x: number, y: number): { x: number; y: number } =>
      cam.worldToScreen(x, y, w, h);

    const punchCircle = (x: number, y: number, radius: number, strength: number): void => {
      if (radius <= 0 || strength <= 0) return;
      const g = l.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(0.55, `rgba(0,0,0,${strength * 0.72})`);
      g.addColorStop(0.85, `rgba(0,0,0,${strength * 0.28})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      l.fillStyle = g;
      l.beginPath();
      l.arc(x, y, radius, 0, Math.PI * 2);
      l.fill();
    };

    if (game.showPlayer) {
      const p = toScreen(game.player.x, game.player.y);
      // ambient personal halo
      punchCircle(p.x, p.y, 118 * zoom, 0.2 + night * 0.42);

      // flashlight cone
      const aim = game.player.aim;
      const radius = 455 * zoom;
      const spread = 0.3;
      l.save();
      l.beginPath();
      l.moveTo(p.x, p.y);
      l.arc(p.x, p.y, radius, aim - spread, aim + spread);
      l.closePath();
      const cone = l.createRadialGradient(p.x, p.y, 8, p.x, p.y, radius);
      const flashlight = 0.12 + night * 0.86;
      cone.addColorStop(0, `rgba(0,0,0,${0.98 * flashlight})`);
      cone.addColorStop(0.35, `rgba(0,0,0,${0.92 * flashlight})`);
      cone.addColorStop(0.72, `rgba(0,0,0,${0.62 * flashlight})`);
      cone.addColorStop(1, 'rgba(0,0,0,0)');
      l.fillStyle = cone;
      l.fill();
      l.restore();

      // muzzle flash
      if (game.player.muzzleFlash > 0) {
        const m = game.player.getMuzzle();
        const ms = toScreen(m.x, m.y);
        punchCircle(ms.x, ms.y, 200 * zoom, 0.92);
        punchCircle(ms.x, ms.y, 60 * zoom, 1);
      }
    }

    // lamps
    for (let i = 0; i < game.world.lamps.length; i++) {
      const lamp = game.world.lamps[i];
      const s = toScreen(lamp.x, lamp.y);
      if (s.x < -lamp.radius || s.x > w + lamp.radius || s.y < -lamp.radius || s.y > h + lamp.radius) {
        continue;
      }
      const flick = 0.9 + Math.sin(game.elapsed * (1.3 + i * 0.21) + i * 2.1) * 0.045;
      punchCircle(s.x, s.y, lamp.radius * zoom, (0.28 + night * 0.46) * flick);
    }

    // fires
    for (const fire of game.world.fires) {
      const s = toScreen(fire.x, fire.y);
      const flick = 0.86 + Math.sin(game.elapsed * 7.3 + fire.seed) * 0.12;
      punchCircle(s.x, s.y, fire.radius * 1.5 * zoom, 0.8 * flick);
    }

    // pickups
    for (const p of game.pickups) {
      if (p.life < 4 && Math.sin(game.time * 9) < 0) continue;
      const s = toScreen(p.x, p.y);
      punchCircle(s.x, s.y, 54 * zoom, 0.45);
    }

    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';

    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.lightCanvas, 0, 0, w, h);
    ctx.restore();
  }

  private renderWarmGlows(game: Game): void {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const cam = game.camera;
    const zoom = cam.zoom;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const glow = (
      x: number,
      y: number,
      radius: number,
      color: [number, number, number],
      alpha: number,
    ): void => {
      if (x < -radius || x > w + radius || y < -radius || y > h + radius) return;
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgba(${color[0]},${color[1]},${color[2]},${alpha})`);
      g.addColorStop(0.45, `rgba(${color[0]},${color[1]},${color[2]},${alpha * 0.35})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };

    for (let i = 0; i < game.world.lamps.length; i++) {
      const lamp = game.world.lamps[i];
      const s = cam.worldToScreen(lamp.x, lamp.y, w, h);
      const flick = 0.75 + Math.sin(game.elapsed * (1.1 + i * 0.19) + i) * 0.12;
      const color: [number, number, number] = lamp.warm ? [255, 182, 92] : game.world.mapIndex === 3 ? [70, 154, 255] : [220, 235, 145];
      glow(s.x, s.y, lamp.radius * zoom * 0.9, color, 0.05 * flick);
    }

    for (const fire of game.world.fires) {
      const s = cam.worldToScreen(fire.x, fire.y, w, h);
      const flick = 0.8 + Math.sin(game.elapsed * 7.3 + fire.seed) * 0.18;
      glow(s.x, s.y, fire.radius * 1.25 * zoom, [255, 118, 30], 0.1 * flick);
    }

    if (game.showPlayer && game.player.muzzleFlash > 0) {
      const m = game.player.getMuzzle();
      const s = cam.worldToScreen(m.x, m.y, w, h);
      const p = Math.min(1, game.player.muzzleFlash / 0.055);
      const color: [number, number, number] = game.player.weaponId === 'laser' ? [78, 195, 255] : game.player.weaponId === 'flame' ? [255, 126, 46] : [255, 205, 120];
      glow(s.x, s.y, 140 * zoom, color, 0.22 * p);
    }

    for (const p of game.pickups) {
      const s = cam.worldToScreen(p.x, p.y, w, h);
      const color: [number, number, number] = p.type === 'ammo' ? [255, 176, 58] : [255, 70, 90];
      glow(s.x, s.y, 46 * zoom, color, 0.09);
    }

    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  private renderFog(game: Game): void {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const cam = game.camera;
    const count = Math.min(this.fogCount, this.fogLayers.length);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < count; i++) {
      const layer = this.fogLayers[i];
      const spanW = w + 900;
      const spanH = h + 700;
      const px = ((layer.x * spanW + game.elapsed * layer.speed - cam.x * 0.22) % spanW + spanW) % spanW - 450;
      const py = ((layer.y * spanH + Math.sin(game.elapsed * 0.15 + layer.drift) * 60 - cam.y * 0.16) % spanH + spanH) % spanH - 350;
      const size = Math.max(w, h) * layer.scale;
      ctx.globalAlpha = layer.alpha;
      ctx.drawImage(this.fogSprite, px - size / 2, py - size / 2, size, size);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ────────────────────────────────────────────────────────────── overlays

  private renderFloatingTexts(game: Game): void {
    const ctx = this.ctx;
    const cam = game.camera;
    const w = this.w;
    const h = this.h;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of game.floats) {
      const s = cam.worldToScreen(f.x, f.y, w, h);
      const t = clamp(f.life / f.maxLife, 0, 1);
      const alpha = t > 0.8 ? (1 - t) / 0.2 : Math.min(1, t * 2.2);
      const size = f.size * cam.zoom * (0.94 + (1 - t) * 0.12);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = `${Math.round(size)}px "Share Tech Mono", monospace`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(f.text, s.x, s.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, s.x, s.y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private renderTargetMarker(game: Game): void {
    const target = game.autoAimTarget;
    if (!target || target.dying) return;
    const ctx = this.ctx;
    const s = game.camera.worldToScreen(target.x, target.y, this.w, this.h);
    if (s.x < 0 || s.y < 0 || s.x > this.w || s.y > this.h) return;
    const r = Math.max(18, target.radius * 1.6) * game.camera.zoom;
    const pulse = 0.55 + 0.25 * Math.sin(game.elapsed * 8);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 176, 58, ${pulse})`;
    ctx.lineWidth = 1.4;
    const seg = r * 0.4;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const cx = s.x + Math.cos(a) * r;
      const cy = s.y + Math.sin(a) * r;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * seg * 0.1, cy - Math.sin(a) * seg * 0.1);
      ctx.lineTo(cx + Math.cos(a) * seg, cy + Math.sin(a) * seg);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 1.6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb03a';
    ctx.fill();
    ctx.restore();
  }

  private renderCrosshair(game: Game): void {
    if (game.phase === 'gameover') return;
    const ctx = this.ctx;
    const cam = game.camera;
    const w = this.w;
    const h = this.h;
    const playerScreen = cam.worldToScreen(game.player.x, game.player.y, w, h);
    let tx = (game.aimTarget.x - cam.x) * cam.zoom + w / 2 + cam.shakeX;
    let ty = (game.aimTarget.y - cam.y) * cam.zoom + h / 2 + cam.shakeY;

    let dx = tx - playerScreen.x;
    let dy = ty - playerScreen.y;
    const len = Math.hypot(dx, dy);
    const min = 52;
    if (len < min) {
      if (len < 0.01) {
        dx = Math.cos(game.player.aim);
        dy = Math.sin(game.player.aim);
      } else {
        dx /= len;
        dy /= len;
      }
      tx = playerScreen.x + dx * min;
      ty = playerScreen.y + dy * min;
    }

    const spread = 7 + game.crosshairSpread * 18 + Math.abs(game.player.moving) * 3;
    const special = game.player.weaponId === 'laser' ? '84,207,255' : game.player.weaponId === 'flame' ? '255,150,74' : '240,238,230';
    ctx.save();
    ctx.strokeStyle = `rgba(${special}, 0.78)`;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'butt';

    // four ticks
    const tick = 6;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const sx = Math.cos(a);
      const sy = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(tx + sx * spread, ty + sy * spread);
      ctx.lineTo(tx + sx * (spread + tick), ty + sy * (spread + tick));
      ctx.stroke();
    }
    // corner dots
    ctx.fillStyle = 'rgba(240, 238, 230, 0.4)';
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(tx + Math.cos(a) * spread, ty + Math.sin(a) * spread, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    // center dot
    ctx.fillStyle = game.player.ammo > 0 ? game.player.weaponId === 'laser' ? 'rgba(84,207,255,.98)' : game.player.weaponId === 'flame' ? 'rgba(255,150,74,.98)' : 'rgba(255, 70, 82, 0.95)' : 'rgba(255, 176, 58, 0.95)';
    ctx.beginPath();
    ctx.arc(tx, ty, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // hitmarker
    if (game.hitmarker > 0) {
      const a = clamp(game.hitmarker / 0.18, 0, 1);
      ctx.strokeStyle = game.hitmarkerKill ? `rgba(255, 72, 82, ${a})` : `rgba(255, 250, 240, ${a})`;
      ctx.lineWidth = 2;
      const d1 = 5;
      const d2 = 12;
      for (let i = 0; i < 4; i++) {
        const ang = Math.PI / 4 + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(tx + Math.cos(ang) * d1, ty + Math.sin(ang) * d1);
        ctx.lineTo(tx + Math.cos(ang) * d2, ty + Math.sin(ang) * d2);
        ctx.stroke();
      }
    }

    // reload ring
    if (game.player.reloading) {
      const progress = game.player.reloadProgress;
      ctx.strokeStyle = 'rgba(255, 176, 58, 0.24)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(tx, ty, 27, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 194, 92, 0.95)';
      ctx.beginPath();
      ctx.arc(tx, ty, 27, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 194, 92, 0.8)';
      ctx.font = '7px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('RELOADING', tx, ty + 40);
    } else if (game.player.ammo === 0) {
      ctx.fillStyle = 'rgba(255, 70, 82, 0.85)';
      ctx.font = '8px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(game.player.reserve > 0 ? 'PRESS R TO RELOAD' : 'NO AMMO', tx, ty + 40);
    }

    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.onResize);
      window.visualViewport.removeEventListener('scroll', this.onResize);
    }
  }
}
