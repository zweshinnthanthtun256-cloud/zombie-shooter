import {
  circleIntersectsRect,
  clamp,
  mulberry32,
  pointInRect,
  pushCircleOutOfRect,
  randRange,
  rectsOverlap,
  roundRectPath,
  type RectLike,
  type Vec2,
} from '../core/utils';
import type { FireLight, LampLight, ObstacleKind, PickupType } from './types';

export const WORLD_W = 2800;
export const WORLD_H = 2000;
export const PLAYER_START = { x: 1400, y: 1000 };
export const DECAL_SCALE = 0.5;

export interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: ObstacleKind;
  variant: number;
  seed: number;
}

interface FireSource extends FireLight {
  kind: 'barrel' | 'wreck';
}

const CAR_COLORS = ['#3b4547', '#333a35', '#413a34', '#2e3739', '#3d4038', '#4a3a33'];

export class World {
  obstacles: Obstacle[] = [];
  lamps: LampLight[] = [];
  fires: FireSource[] = [];
  private ground: HTMLCanvasElement;
  mapIndex = 0;
  private readonly decal: HTMLCanvasElement;
  private dctx: CanvasRenderingContext2D;
  private rng = mulberry32(0x51a7f00d);

  constructor() {
    this.generateLayout();
    this.ground = this.renderGround();
    this.decal = document.createElement('canvas');
    this.decal.width = Math.floor(WORLD_W * DECAL_SCALE);
    this.decal.height = Math.floor(WORLD_H * DECAL_SCALE);
    this.dctx = this.decal.getContext('2d')!;
    this.dctx.setTransform(DECAL_SCALE, 0, 0, DECAL_SCALE, 0, 0);
  }

  // ────────────────────────────────────────────────────────────── layout

  private generateLayout(): void {
    const add = (
      x: number,
      y: number,
      w: number,
      h: number,
      kind: ObstacleKind,
      variant = 0,
    ): void => {
      this.obstacles.push({ x, y, w, h, kind, variant, seed: Math.floor(Math.random() * 1e9) });
    };

    // NW — checkpoint
    add(330, 250, 260, 106, 'container', 0);
    add(620, 402, 176, 42, 'sandbag');
    add(802, 396, 64, 64, 'crate');
    add(818, 484, 46, 46, 'crate', 1);
    add(560, 596, 170, 26, 'barrier');
    add(954, 590, 76, 148, 'car', 1);
    add(1040, 716, 30, 30, 'barrel');
    add(700, 500, 30, 30, 'barrel', 1);

    // NE — container yard
    add(1960, 276, 280, 108, 'container', 1);
    add(2022, 440, 214, 96, 'container', 2);
    add(1888, 522, 58, 58, 'crate', 2);
    add(2242, 602, 32, 32, 'barrel');
    add(1840, 690, 152, 76, 'car', 2);
    add(1700, 610, 26, 132, 'barrier');

    // SW — bus wreck
    add(466, 1436, 108, 252, 'bus');
    add(360, 1660, 152, 76, 'car', 3);
    add(694, 1418, 30, 30, 'barrel', 1);
    add(760, 1540, 26, 152, 'barrier');
    add(900, 1666, 62, 62, 'crate', 3);
    add(806, 1320, 150, 76, 'wreck');
    add(900, 1358, 76, 148, 'car', 4);

    // SE — burning intersection
    add(2028, 1488, 152, 76, 'wreck', 1);
    add(2212, 1596, 76, 148, 'car', 5);
    add(1882, 1358, 176, 26, 'barrier', 1);
    add(1930, 1256, 58, 58, 'crate', 4);
    add(2130, 1776, 246, 100, 'container', 0);
    add(2386, 1498, 32, 32, 'barrel');

    // Mid edges
    add(1372, 604, 152, 38, 'sandbag', 1);
    add(1608, 1356, 38, 152, 'sandbag');
    add(1080, 1244, 136, 26, 'barrier');
    add(1046, 690, 82, 52, 'crate', 5);
    add(1654, 806, 152, 76, 'car');
    add(650, 1004, 82, 52, 'crate', 6);

    // Lamps at the intersection corners + outer spots
    this.lamps = [
      { x: 1118, y: 772, radius: 250, warm: true },
      { x: 1682, y: 772, radius: 250, warm: true },
      { x: 1118, y: 1232, radius: 250, warm: true },
      { x: 1682, y: 1232, radius: 250, warm: true },
      { x: 680, y: 700, radius: 210, warm: true },
      { x: 2120, y: 700, radius: 210, warm: true },
      { x: 680, y: 1300, radius: 210, warm: true },
      { x: 2120, y: 1300, radius: 210, warm: true },
    ];

    this.fires = [
      { x: 1040, y: 730, radius: 80, seed: 1.2, kind: 'barrel' },
      { x: 700, y: 512, radius: 84, seed: 2.7, kind: 'barrel' },
      { x: 704, y: 1432, radius: 78, seed: 4.1, kind: 'barrel' },
      { x: 2052, y: 1524, radius: 130, seed: 5.6, kind: 'wreck' },
      { x: 2244, y: 614, radius: 70, seed: 7.3, kind: 'barrel' },
    ];

    // Map-specific landmarks and navigable cover, layered onto the shared combat footprint.
    if (this.mapIndex === 1) {
      add(1040, 900, 160, 30, 'barrier'); add(1600, 1070, 170, 30, 'barrier', 1);
      add(1110, 650, 78, 150, 'car', 2); add(1640, 1310, 78, 150, 'car', 3);
      this.lamps.push({ x: 940, y: 900, radius: 280, warm: false }, { x: 1840, y: 1100, radius: 280, warm: false });
    } else if (this.mapIndex === 2) {
      add(1000, 750, 250, 96, 'container', 2); add(1550, 1180, 250, 96, 'container', 1);
      add(1110, 1200, 34, 160, 'barrier'); add(1680, 700, 34, 160, 'barrier', 1);
      this.fires.push({ x: 980, y: 1220, radius: 96, seed: 8.6, kind: 'barrel' });
    } else if (this.mapIndex === 3) {
      add(960, 820, 190, 80, 'crate', 5); add(1650, 1120, 190, 80, 'crate', 6);
      add(1040, 1170, 130, 32, 'barrier', 1); add(1610, 780, 130, 32, 'barrier');
      this.lamps = this.lamps.map((lamp) => ({ ...lamp, warm: false, radius: lamp.radius * 0.72 }));
      this.lamps.push({ x: 1050, y: 1040, radius: 240, warm: false }, { x: 1750, y: 950, radius: 240, warm: false });
    }
  }

  setMap(index: number): void {
    this.mapIndex = Math.max(0, Math.min(3, Math.floor(index)));
    this.obstacles = [];
    this.lamps = [];
    this.fires = [];
    this.generateLayout();
    this.ground = this.renderGround();
    this.clearDecals();
  }

  // ────────────────────────────────────────────────────────────── ground

  private renderGround(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    const rng = mulberry32(0xdead2077);

    // Base concrete
    ctx.fillStyle = '#141918';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Concrete slabs with subtle variation
    const tile = 92;
    for (let y = 0; y < WORLD_H; y += tile) {
      for (let x = 0; x < WORLD_W; x += tile) {
        const v = Math.floor(randRange(rng, 0, 9));
        ctx.fillStyle = `rgb(${18 + v},${23 + v},${22 + v})`;
        ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
        if (rng() > 0.65) {
          ctx.fillStyle = `rgba(255,255,255,${randRange(rng, 0.008, 0.02)})`;
          ctx.fillRect(x + 4, y + 4, tile - 8, 2);
        }
        if (rng() > 0.82) {
          ctx.strokeStyle = 'rgba(5,8,8,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + randRange(rng, 5, tile - 10), y);
          ctx.lineTo(x + randRange(rng, 5, tile - 10), y + tile);
          ctx.stroke();
        }
      }
    }

    // Road bands
    const roadTop = 850;
    const roadBottom = 1150;
    const roadLeft = 1200;
    const roadRight = 1600;

    const asphalt = ctx.createLinearGradient(0, roadTop, 0, roadBottom);
    asphalt.addColorStop(0, '#0c1011');
    asphalt.addColorStop(0.5, '#0f1415');
    asphalt.addColorStop(1, '#0b0e0f');
    ctx.fillStyle = asphalt;
    ctx.fillRect(0, roadTop, WORLD_W, roadBottom - roadTop);
    ctx.fillStyle = '#0d1112';
    ctx.fillRect(roadLeft, 0, roadRight - roadLeft, WORLD_H);

    // Asphalt grain
    for (let i = 0; i < 9000; i++) {
      const onH = rng() > 0.5;
      let x: number;
      let y: number;
      if (onH) {
        x = randRange(rng, 0, WORLD_W);
        y = randRange(rng, roadTop, roadBottom);
      } else {
        x = randRange(rng, roadLeft, roadRight);
        y = randRange(rng, 0, WORLD_H);
      }
      const shade = rng() > 0.4 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.16)';
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, randRange(rng, 1, 2.4), randRange(rng, 1, 2.2));
    }

    // Sidewalk curb bands
    ctx.fillStyle = '#252c29';
    ctx.fillRect(0, roadTop - 13, WORLD_W, 13);
    ctx.fillRect(0, roadBottom, WORLD_W, 13);
    ctx.fillRect(roadLeft - 13, 0, 13, WORLD_H);
    ctx.fillRect(roadRight, 0, 13, WORLD_H);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(0, roadTop - 13, WORLD_W, 1.5);
    ctx.fillRect(0, roadBottom + 11.5, WORLD_W, 1.5);
    ctx.fillRect(roadLeft - 13, 0, 1.5, WORLD_H);
    ctx.fillRect(roadRight + 11.5, 0, 1.5, WORLD_H);

    // Lane dashes
    ctx.fillStyle = 'rgba(188,154,66,0.32)';
    for (let x = 40; x < WORLD_W; x += 128) {
      if (x > roadLeft - 70 && x < roadRight + 10) continue;
      ctx.fillRect(x, 996, 68, 5);
    }
    for (let y = 40; y < WORLD_H; y += 128) {
      if (y > roadTop - 70 && y < roadBottom + 10) continue;
      ctx.fillRect(1397, y, 5, 68);
    }
    // Edge lines
    ctx.fillStyle = 'rgba(205,208,196,0.13)';
    ctx.fillRect(0, 874, WORLD_W, 3);
    ctx.fillRect(0, 1123, WORLD_W, 3);
    ctx.fillRect(1224, 0, 3, WORLD_H);
    ctx.fillRect(1573, 0, 3, WORLD_H);

    // Crosswalks
    const crosswalk = (x: number, y: number, w: number, h: number): void => {
      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#d9dbcf';
      const stripeW = 22;
      const gap = 20;
      if (w > h) {
        for (let sx = x; sx < x + w; sx += stripeW + gap) {
          ctx.fillRect(sx, y, stripeW, h);
        }
      } else {
        for (let sy = y; sy < y + h; sy += stripeW + gap) {
          ctx.fillRect(x, sy, w, stripeW);
        }
      }
      ctx.restore();
    };
    crosswalk(1220, 788, 360, 50);
    crosswalk(1220, 1162, 360, 50);
    crosswalk(1160, 872, 50, 256);
    crosswalk(1590, 872, 50, 256);

    // Stop lines
    ctx.fillStyle = 'rgba(210,210,190,0.16)';
    ctx.fillRect(1200, 806, 12, 44);
    ctx.fillRect(1588, 806, 12, 44);

    // Manholes
    for (const [mx, my, r] of [
      [1350, 930, 16],
      [1480, 1090, 13],
      [760, 1010, 12],
      [1870, 960, 14],
      [1400, 1500, 12],
    ]) {
      ctx.fillStyle = 'rgba(5,7,7,0.7)';
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,128,116,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, r - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx - r + 3, my);
      ctx.lineTo(mx + r - 3, my);
      ctx.moveTo(mx, my - r + 3);
      ctx.lineTo(mx, my + r - 3);
      ctx.stroke();
    }

    // Puddles
    for (let i = 0; i < 22; i++) {
      const px = randRange(rng, 120, WORLD_W - 120);
      const py = randRange(rng, 120, WORLD_H - 120);
      const rx = randRange(rng, 16, 52);
      const ry = randRange(rng, 7, 22);
      const g = ctx.createRadialGradient(px, py, 1, px, py, rx);
      g.addColorStop(0, 'rgba(24,42,46,0.35)');
      g.addColorStop(0.7, 'rgba(12,24,27,0.22)');
      g.addColorStop(1, 'rgba(12,24,27,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, randRange(rng, -0.6, 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,190,190,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(px - rx * 0.15, py - ry * 0.2, rx * 0.62, ry * 0.45, 0, 0.4, 2.4);
      ctx.stroke();
    }

    // Cracks
    const drawCrack = (sx: number, sy: number, length: number, angle: number): void => {
      let x = sx;
      let y = sy;
      let a = angle;
      ctx.strokeStyle = 'rgba(4,6,6,0.55)';
      ctx.lineWidth = randRange(rng, 0.7, 1.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      const segs = Math.floor(randRange(rng, 4, 9));
      for (let i = 0; i < segs; i++) {
        a += randRange(rng, -0.5, 0.5);
        const step = length / segs;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      // hairline branch
      ctx.strokeStyle = 'rgba(4,6,6,0.3)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(a + 0.9) * length * 0.45, sy + Math.sin(a + 0.9) * length * 0.45);
      ctx.stroke();
    };
    for (let i = 0; i < 90; i++) {
      drawCrack(
        randRange(rng, 40, WORLD_W - 40),
        randRange(rng, 40, WORLD_H - 40),
        randRange(rng, 24, 130),
        randRange(rng, 0, Math.PI * 2),
      );
    }

    // Oil stains
    for (let i = 0; i < 18; i++) {
      const ox = randRange(rng, 200, WORLD_W - 200);
      const oy = randRange(rng, 200, WORLD_H - 200);
      const r = randRange(rng, 18, 60);
      const g = ctx.createRadialGradient(ox, oy, 1, ox, oy, r);
      g.addColorStop(0, 'rgba(3,5,5,0.5)');
      g.addColorStop(1, 'rgba(3,5,5,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(ox, oy, r, r * randRange(rng, 0.4, 0.8), randRange(rng, 0, 3), 0, Math.PI * 2);
      ctx.fill();
    }

    // Tire skids
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    for (let i = 0; i < 7; i++) {
      const sx = randRange(rng, 500, WORLD_W - 500);
      const sy = randRange(rng, 500, WORLD_H - 500);
      ctx.lineWidth = randRange(rng, 5, 9);
      ctx.beginPath();
      ctx.arc(sx, sy, randRange(rng, 80, 180), randRange(rng, 0, 2), randRange(rng, 3, 5.3));
      ctx.stroke();
    }

    // Blood stains (baked ambience)
    for (let i = 0; i < 34; i++) {
      const bx = randRange(rng, 120, WORLD_W - 120);
      const by = randRange(rng, 120, WORLD_H - 120);
      const r = randRange(rng, 5, 26);
      ctx.fillStyle = `rgba(${Math.floor(randRange(rng, 62, 92))},${Math.floor(randRange(rng, 6, 12))},${Math.floor(randRange(rng, 10, 16))},${randRange(rng, 0.1, 0.3)})`;
      ctx.beginPath();
      ctx.ellipse(bx, by, r, r * randRange(rng, 0.3, 0.7), randRange(rng, 0, 3), 0, Math.PI * 2);
      ctx.fill();
      for (let j = 0; j < 4; j++) {
        ctx.beginPath();
        ctx.arc(
          bx + randRange(rng, -r * 1.4, r * 1.4),
          by + randRange(rng, -r, r),
          randRange(rng, 0.8, 2.6),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }

    // Papers / debris
    for (let i = 0; i < 90; i++) {
      const px = randRange(rng, 40, WORLD_W - 40);
      const py = randRange(rng, 40, WORLD_H - 40);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(randRange(rng, 0, Math.PI * 2));
      ctx.fillStyle = `rgba(${Math.floor(randRange(rng, 120, 175))},${Math.floor(randRange(rng, 118, 165))},${Math.floor(randRange(rng, 100, 140))},${randRange(rng, 0.1, 0.26)})`;
      ctx.fillRect(-3, -2, randRange(rng, 4, 9), randRange(rng, 3, 6));
      ctx.restore();
    }

    // Weeds through concrete
    ctx.lineCap = 'round';
    for (let i = 0; i < 110; i++) {
      const wx = randRange(rng, 40, WORLD_W - 40);
      const wy = randRange(rng, 40, WORLD_H - 40);
      ctx.strokeStyle = `rgba(${Math.floor(randRange(rng, 50, 76))},${Math.floor(randRange(rng, 68, 92))},${Math.floor(randRange(rng, 38, 52))},${randRange(rng, 0.18, 0.38)})`;
      ctx.lineWidth = randRange(rng, 0.6, 1.3);
      ctx.beginPath();
      for (let b = 0; b < 3; b++) {
        ctx.moveTo(wx, wy);
        ctx.lineTo(
          wx + randRange(rng, -5, 5),
          wy - randRange(rng, 3, 11),
        );
      }
      ctx.stroke();
    }

    // Checkpoint pad & hazard strips
    ctx.save();
    ctx.fillStyle = 'rgba(62,71,56,0.14)';
    ctx.fillRect(280, 200, 660, 500);
    ctx.strokeStyle = 'rgba(200,200,180,0.06)';
    ctx.lineWidth = 2;
    ctx.strokeRect(286, 206, 648, 488);
    // hazard bars along edge
    for (let i = 0; i < 22; i++) {
      ctx.save();
      ctx.translate(300 + i * 28, 214);
      ctx.rotate(-0.5);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(198,152,50,0.25)' : 'rgba(20,22,18,0.3)';
      ctx.fillRect(0, 0, 12, 26);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(224,222,200,0.08)';
    ctx.font = '700 55px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.save();
    ctx.translate(600, 330);
    ctx.rotate(-0.04);
    ctx.fillText('CHECKPOINT 07', 0, 0);
    ctx.restore();
    ctx.fillStyle = 'rgba(190,40,42,0.14)';
    ctx.font = '700 30px "Barlow Condensed", sans-serif';
    ctx.save();
    ctx.translate(500, 650);
    ctx.rotate(-0.02);
    ctx.fillText('NO ENTRY', 0, 0);
    ctx.restore();
    ctx.restore();

    // Road stencil
    ctx.save();
    ctx.translate(1400, 1055);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(220,218,196,0.06)';
    ctx.font = '700 48px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SECTOR 07', 0, 0);
    ctx.restore();

    // Parking lines NE
    ctx.strokeStyle = 'rgba(200,204,190,0.09)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const y = 760 + i * 60;
      ctx.beginPath();
      ctx.moveTo(1750, y);
      ctx.lineTo(1850, y);
      ctx.stroke();
    }

    // Rubble clusters
    for (let i = 0; i < 60; i++) {
      const rx = randRange(rng, 40, WORLD_W - 40);
      const ry = randRange(rng, 40, WORLD_H - 40);
      const n = Math.floor(randRange(rng, 2, 8));
      for (let j = 0; j < n; j++) {
        const s = randRange(rng, 1, 5);
        ctx.fillStyle = `rgba(${Math.floor(randRange(rng, 55, 95))},${Math.floor(randRange(rng, 58, 95))},${Math.floor(randRange(rng, 52, 85))},0.5)`;
        ctx.fillRect(rx + randRange(rng, -14, 14), ry + randRange(rng, -14, 14), s, s);
      }
    }

    // World edge — quarantine wall shading
    const edge = ctx.createLinearGradient(0, 0, 0, 60);
    edge.addColorStop(0, 'rgba(0,0,0,0.8)');
    edge.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, WORLD_W, 60);
    const edge2 = ctx.createLinearGradient(0, WORLD_H, 0, WORLD_H - 60);
    edge2.addColorStop(0, 'rgba(0,0,0,0.8)');
    edge2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edge2;
    ctx.fillRect(0, WORLD_H - 60, WORLD_W, 60);
    const edge3 = ctx.createLinearGradient(0, 0, 60, 0);
    edge3.addColorStop(0, 'rgba(0,0,0,0.8)');
    edge3.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edge3;
    ctx.fillRect(0, 0, 60, WORLD_H);
    const edge4 = ctx.createLinearGradient(WORLD_W, 0, WORLD_W - 60, 0);
    edge4.addColorStop(0, 'rgba(0,0,0,0.8)');
    edge4.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edge4;
    ctx.fillRect(WORLD_W - 60, 0, 60, WORLD_H);

    // Fence posts around edge
    ctx.fillStyle = 'rgba(30,34,30,0.9)';
    for (let x = 20; x < WORLD_W; x += 64) {
      ctx.fillRect(x, 14, 5, 16);
      ctx.fillRect(x, WORLD_H - 30, 5, 16);
    }
    for (let y = 20; y < WORLD_H; y += 64) {
      ctx.fillRect(14, y, 16, 5);
      ctx.fillRect(WORLD_W - 30, y, 16, 5);
    }
    ctx.strokeStyle = 'rgba(120,120,104,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(WORLD_W, 22);
    ctx.moveTo(0, WORLD_H - 22);
    ctx.lineTo(WORLD_W, WORLD_H - 22);
    ctx.stroke();

    // Reuse the proven walkable footprint while giving each sector a readable material/light identity.
    const themeTint = ['rgba(19,28,30,0.02)', 'rgba(86,105,66,0.14)', 'rgba(43,75,82,0.20)', 'rgba(26,42,73,0.25)'][this.mapIndex];
    ctx.fillStyle = themeTint;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    if (this.mapIndex === 2 || this.mapIndex === 3) {
      ctx.save();
      ctx.globalAlpha = this.mapIndex === 2 ? 0.18 : 0.22;
      ctx.strokeStyle = this.mapIndex === 2 ? '#6d9694' : '#53a7cf';
      ctx.lineWidth = 2;
      for (let x = 420; x < WORLD_W; x += 280) {
        ctx.beginPath(); ctx.moveTo(x, 100); ctx.lineTo(x, WORLD_H - 100); ctx.stroke();
      }
      for (let y = 420; y < WORLD_H; y += 280) {
        ctx.beginPath(); ctx.moveTo(100, y); ctx.lineTo(WORLD_W - 100, y); ctx.stroke();
      }
      ctx.restore();
    }

    return c;
  }

  // ────────────────────────────────────────────────────────────── decals

  clearDecals(): void {
    this.dctx.save();
    this.dctx.setTransform(1, 0, 0, 1, 0, 0);
    this.dctx.clearRect(0, 0, this.decal.width, this.decal.height);
    this.dctx.restore();
  }

  addBlood(x: number, y: number, dirX: number, dirY: number, scale = 1): void {
    const ctx = this.dctx;
    const rng = Math.random;
    const angle = Math.atan2(dirY, dirX);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(64,5,10,0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, randRange(rng, 10, 20) * scale, randRange(rng, 6, 12) * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 10; i++) {
      const dist = randRange(rng, 8, 46) * scale;
      const off = randRange(rng, -22, 22) * scale;
      ctx.globalAlpha = randRange(rng, 0.25, 0.6);
      ctx.beginPath();
      ctx.arc(dist, off, randRange(rng, 0.8, 3.2) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  addCorpse(x: number, y: number, angle: number, brute: boolean, dirX: number, dirY: number): void {
    const ctx = this.dctx;
    this.addBlood(x, y, dirX, dirY, brute ? 1.6 : 1.1);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = 'rgba(52,48,40,0.75)';
    ctx.beginPath();
    ctx.ellipse(0, 0, brute ? 22 : 15, brute ? 14 : 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(92,88,72,0.55)';
    ctx.beginPath();
    ctx.arc(brute ? 18 : 12, 0, brute ? 8 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(58,53,44,0.6)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-6, 6);
    ctx.lineTo(brute ? -24 : -18, 13);
    ctx.moveTo(-4, -6);
    ctx.lineTo(-16, -12);
    ctx.stroke();
    ctx.restore();
  }

  // ────────────────────────────────────────────────────────────── collision

  resolveCircle(p: Vec2, radius: number): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const ob of this.obstacles) {
        pushCircleOutOfRect(p, radius, ob);
      }
    }
    p.x = clamp(p.x, radius + 24, WORLD_W - radius - 24);
    p.y = clamp(p.y, radius + 24, WORLD_H - radius - 24);
  }

  isFree(x: number, y: number, radius: number): boolean {
    if (x < radius + 30 || y < radius + 30 || x > WORLD_W - radius - 30 || y > WORLD_H - radius - 30) {
      return false;
    }
    for (const ob of this.obstacles) {
      if (circleIntersectsRect(x, y, radius, ob)) return false;
    }
    return true;
  }

  findSpawn(
    px: number,
    py: number,
    minDist: number,
    maxTries = 60,
    avoid?: RectLike,
    avoidPad = 0,
  ): Vec2 | null {
    for (let i = 0; i < maxTries; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = minDist + Math.random() * 520;
      const x = clamp(px + Math.cos(angle) * distance, 80, WORLD_W - 80);
      const y = clamp(py + Math.sin(angle) * distance, 80, WORLD_H - 80);
      if (!this.isFree(x, y, 34)) continue;
      if (avoid) {
        const pad = avoidPad;
        const test = { x: avoid.x - pad, y: avoid.y - pad, w: avoid.w + pad * 2, h: avoid.h + pad * 2 };
        if (pointInRect(x, y, test)) continue;
      }
      return { x, y };
    }
    return null;
  }

  findNearbyFree(px: number, py: number, radius: number): Vec2 {
    for (let ring = 0; ring < 8; ring++) {
      const dist = 40 + ring * 26;
      const steps = 10 + ring * 2;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2 + ring * 0.4;
        const x = px + Math.cos(a) * dist;
        const y = py + Math.sin(a) * dist;
        if (this.isFree(x, y, radius)) return { x, y };
      }
    }
    return { x: px, y: py };
  }

  getObstacleAt(x: number, y: number): Obstacle | null {
    for (const ob of this.obstacles) {
      if (pointInRect(x, y, ob)) return ob;
    }
    return null;
  }

  // ────────────────────────────────────────────────────────────── rendering

  drawGround(ctx: CanvasRenderingContext2D, view?: RectLike): void {
    if (!view) {
      ctx.drawImage(this.ground, 0, 0);
      return;
    }
    const x = clamp(Math.floor(view.x), 0, WORLD_W - 1);
    const y = clamp(Math.floor(view.y), 0, WORLD_H - 1);
    const w = clamp(Math.ceil(view.w) + 2, 1, WORLD_W - x);
    const h = clamp(Math.ceil(view.h) + 2, 1, WORLD_H - y);
    ctx.drawImage(this.ground, x, y, w, h, x, y, w, h);
  }

  drawDecals(ctx: CanvasRenderingContext2D, view?: RectLike): void {
    if (!view) {
      ctx.drawImage(this.decal, 0, 0, WORLD_W, WORLD_H);
      return;
    }
    const x = clamp(Math.floor(view.x), 0, WORLD_W - 1);
    const y = clamp(Math.floor(view.y), 0, WORLD_H - 1);
    const w = clamp(Math.ceil(view.w) + 2, 1, WORLD_W - x);
    const h = clamp(Math.ceil(view.h) + 2, 1, WORLD_H - y);
    ctx.drawImage(
      this.decal,
      x * DECAL_SCALE,
      y * DECAL_SCALE,
      w * DECAL_SCALE,
      h * DECAL_SCALE,
      x,
      y,
      w,
      h,
    );
  }

  drawGroundProps(ctx: CanvasRenderingContext2D): void {
    for (const lamp of this.lamps) {
      // pole foot
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(lamp.x + 5, lamp.y + 7, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a2f2c';
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(170,178,158,0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = lamp.warm ? '#c9b478' : this.mapIndex === 3 ? '#65baff' : '#d8e899';
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawObstacles(ctx: CanvasRenderingContext2D, time: number): void {
    for (const ob of this.obstacles) {
      switch (ob.kind) {
        case 'car':
          this.drawCar(ctx, ob, false);
          break;
        case 'wreck':
          this.drawCar(ctx, ob, true);
          break;
        case 'container':
          this.drawContainer(ctx, ob);
          break;
        case 'barrier':
          this.drawBarrier(ctx, ob);
          break;
        case 'barrel':
          this.drawBarrel(ctx, ob);
          break;
        case 'crate':
          this.drawCrate(ctx, ob);
          break;
        case 'sandbag':
          this.drawSandbags(ctx, ob);
          break;
        case 'bus':
          this.drawBus(ctx, ob);
          break;
      }
    }
    void time;
  }

  drawFires(ctx: CanvasRenderingContext2D, time: number): void {
    for (const fire of this.fires) {
      const flick = Math.sin(time * 7.3 + fire.seed) * 0.16 + Math.sin(time * 13.1 + fire.seed * 2) * 0.08;
      const size = fire.radius * 0.46;
      // charred pool
      ctx.fillStyle = 'rgba(4,4,3,0.55)';
      ctx.beginPath();
      ctx.ellipse(fire.x, fire.y + 4, size * 0.9, size * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // base glow
      const glow = ctx.createRadialGradient(fire.x, fire.y, 2, fire.x, fire.y, fire.radius);
      glow.addColorStop(0, `rgba(255,142,40,${0.26 + flick * 0.4})`);
      glow.addColorStop(0.5, 'rgba(255,90,20,0.1)');
      glow.addColorStop(1, 'rgba(255,60,10,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fire.x, fire.y, fire.radius, 0, Math.PI * 2);
      ctx.fill();

      // flame tongues
      for (let i = 0; i < 5; i++) {
        const phase = time * (5.2 + i * 0.7) + fire.seed + i * 1.7;
        const sway = Math.sin(phase) * 7;
        const lift = Math.sin(phase * 0.8) * 4;
        const h = size * (0.8 + 0.35 * Math.sin(phase * 1.3 + i));
        const w = size * (0.2 - i * 0.016);
        ctx.fillStyle = i < 2 ? 'rgba(255,196,96,0.24)' : 'rgba(255,110,32,0.2)';
        ctx.beginPath();
        ctx.ellipse(fire.x + sway - i * 3, fire.y - lift - i * 5, w, h, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // bright core
      ctx.fillStyle = `rgba(255,230,170,${0.3 + Math.abs(flick)})`;
      ctx.beginPath();
      ctx.ellipse(fire.x, fire.y + 1, size * 0.16, size * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawCar(ctx: CanvasRenderingContext2D, ob: Obstacle, wreck: boolean): void {
    const vertical = ob.h > ob.w;
    const L = Math.max(ob.w, ob.h);
    const S = Math.min(ob.w, ob.h);
    const rng = mulberry32(ob.seed);
    const base = wreck ? '#1b1c19' : CAR_COLORS[ob.variant % CAR_COLORS.length];

    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    if (vertical) ctx.rotate(Math.PI / 2);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(6, 8, L * 0.5, S * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // wheels
    ctx.fillStyle = '#0a0c0c';
    const wheelW = L * 0.14;
    const wheelH = 7;
    for (const wx of [-L * 0.3, L * 0.3]) {
      for (const wy of [-S * 0.54, S * 0.54 - wheelH]) {
        roundRectPath(ctx, wx - wheelW / 2, wy, wheelW, wheelH, 2);
        ctx.fill();
      }
    }

    // body
    const grad = ctx.createLinearGradient(0, -S / 2, 0, S / 2);
    if (wreck) {
      grad.addColorStop(0, '#252521');
      grad.addColorStop(0.5, '#151613');
      grad.addColorStop(1, '#0b0c0a');
    } else {
      grad.addColorStop(0, this.lighten(base, 18));
      grad.addColorStop(0.45, base);
      grad.addColorStop(1, this.darken(base, 22));
    }
    ctx.fillStyle = grad;
    roundRectPath(ctx, -L / 2, -S / 2, L, S, S * 0.24);
    ctx.fill();

    // bumper shading
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    roundRectPath(ctx, -L / 2 + 1, -S / 2 + 2, 7, S - 4, 3);
    ctx.fill();
    roundRectPath(ctx, L / 2 - 8, -S / 2 + 2, 7, S - 4, 3);
    ctx.fill();

    // cabin / windows
    const cabinX = -L * 0.18;
    const cabinW = L * 0.42;
    ctx.fillStyle = wreck ? 'rgba(5,6,5,0.95)' : 'rgba(10,16,18,0.92)';
    roundRectPath(ctx, cabinX, -S * 0.37, cabinW, S * 0.74, 4);
    ctx.fill();
    // windshield reflections
    if (!wreck) {
      ctx.fillStyle = 'rgba(120,150,155,0.13)';
      ctx.beginPath();
      ctx.moveTo(cabinX + 4, -S * 0.3);
      ctx.lineTo(cabinX + cabinW * 0.45, -S * 0.3);
      ctx.lineTo(cabinX + cabinW * 0.25, -S * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      roundRectPath(ctx, cabinX + 2, -S * 0.33, cabinW - 4, 2, 1);
      ctx.fill();
    } else {
      // shattered glass
      ctx.strokeStyle = 'rgba(150,180,178,0.14)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(cabinX + randRange(rng, 2, cabinW - 2), -S * 0.34);
        ctx.lineTo(cabinX + randRange(rng, 2, cabinW - 2), S * 0.34);
        ctx.stroke();
      }
    }

    // roof divider lines
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cabinX, -S * 0.4);
    ctx.lineTo(cabinX, S * 0.4);
    ctx.moveTo(cabinX + cabinW, -S * 0.4);
    ctx.lineTo(cabinX + cabinW, S * 0.4);
    ctx.stroke();

    // hood / trunk seams
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.moveTo(-L * 0.46, -S * 0.3);
    ctx.lineTo(-L * 0.46, S * 0.3);
    ctx.moveTo(L * 0.36, -S * 0.32);
    ctx.lineTo(L * 0.36, S * 0.32);
    ctx.stroke();

    // lights
    if (wreck) {
      ctx.fillStyle = 'rgba(255,90,30,0.18)';
      ctx.fillRect(L / 2 - 6, -S * 0.36, 3, 5);
      ctx.fillRect(L / 2 - 6, S * 0.25, 3, 5);
    } else {
      ctx.fillStyle = 'rgba(255,230,180,0.35)';
      ctx.fillRect(L / 2 - 5, -S * 0.4, 2.5, 5);
      ctx.fillRect(L / 2 - 5, S * 0.28, 2.5, 5);
      ctx.fillStyle = 'rgba(180,30,30,0.4)';
      ctx.fillRect(-L / 2 + 2, -S * 0.4, 2.5, 5);
      ctx.fillRect(-L / 2 + 2, S * 0.28, 2.5, 5);
    }

    // rust patches & damage
    const rustCount = wreck ? 10 : 4;
    for (let i = 0; i < rustCount; i++) {
      ctx.fillStyle = wreck ? 'rgba(255,120,40,0.055)' : `rgba(${Math.floor(randRange(rng, 80, 115))},${Math.floor(randRange(rng, 44, 60))},${Math.floor(randRange(rng, 25, 35))},${randRange(rng, 0.18, 0.38)})`;
      const rx = randRange(rng, -L * 0.44, L * 0.44);
      const ry = randRange(rng, -S * 0.42, S * 0.42);
      const rr = randRange(rng, 2, 7);
      ctx.beginPath();
      ctx.ellipse(rx, ry, rr, rr * randRange(rng, 0.4, 1), randRange(rng, 0, 3), 0, Math.PI * 2);
      ctx.fill();
    }
    // roof dust
    ctx.fillStyle = 'rgba(130,140,120,0.06)';
    ctx.beginPath();
    ctx.ellipse(-L * 0.05, 0, L * 0.2, S * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawContainer(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    const base = ob.variant % 3 === 0 ? '#4a523c' : ob.variant % 3 === 1 ? '#564230' : '#3d4140';
    const rng = mulberry32(ob.seed);
    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(-ob.w / 2 + 6, -ob.h / 2 + 8, ob.w, ob.h);

    const grad = ctx.createLinearGradient(0, -ob.h / 2, 0, ob.h / 2);
    grad.addColorStop(0, this.lighten(base, 12));
    grad.addColorStop(0.35, base);
    grad.addColorStop(1, this.darken(base, 24));
    ctx.fillStyle = grad;
    roundRectPath(ctx, -ob.w / 2, -ob.h / 2, ob.w, ob.h, 2);
    ctx.fill();

    // corrugation
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.4;
    for (let x = -ob.w / 2 + 10; x < ob.w / 2 - 4; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, -ob.h / 2 + 5);
      ctx.lineTo(x, ob.h / 2 - 5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.beginPath();
      ctx.moveTo(x + 3, -ob.h / 2 + 5);
      ctx.lineTo(x + 3, ob.h / 2 - 5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    }

    // frame edges
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-ob.w / 2 + 2, -ob.h / 2 + 2, ob.w - 4, ob.h - 4);
    ctx.fillStyle = this.darken(base, 32);
    ctx.fillRect(-ob.w / 2 + 2, -ob.h / 2 + 2, ob.w - 4, 4);
    ctx.fillRect(-ob.w / 2 + 2, ob.h / 2 - 6, ob.w - 4, 4);

    // doors on right
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ob.w / 2 - 24, -ob.h / 2 + 5);
    ctx.lineTo(ob.w / 2 - 24, ob.h / 2 - 5);
    ctx.stroke();
    ctx.fillStyle = '#1d211c';
    ctx.fillRect(ob.w / 2 - 13, -ob.h * 0.12, 3, ob.h * 0.24);
    ctx.fillRect(ob.w / 2 - 19, -ob.h * 0.12, 3, ob.h * 0.24);

    // stencil
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = '#d8d4bf';
    ctx.font = '700 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SECTOR 07', -ob.w / 2 + 20, -ob.h / 2 + 24);
    ctx.fillStyle = 'rgba(220,180,70,0.55)';
    ctx.font = '600 8px "Share Tech Mono", monospace';
    ctx.fillText('MIL-CONTAINER // 07', -ob.w / 2 + 20, -ob.h / 2 + 34);
    ctx.restore();

    // rust streaks
    for (let i = 0; i < 8; i++) {
      ctx.strokeStyle = `rgba(${Math.floor(randRange(rng, 90, 130))},${Math.floor(randRange(rng, 52, 70))},${Math.floor(randRange(rng, 28, 40))},${randRange(rng, 0.12, 0.3)})`;
      ctx.lineWidth = randRange(rng, 0.8, 2);
      const x = randRange(rng, -ob.w / 2 + 8, ob.w / 2 - 8);
      ctx.beginPath();
      ctx.moveTo(x, -ob.h / 2 + 4);
      ctx.lineTo(x + randRange(rng, -4, 4), -ob.h / 2 + randRange(rng, 14, 40));
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawBarrier(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    const horizontal = ob.w > ob.h;
    const L = Math.max(ob.w, ob.h);
    const S = Math.min(ob.w, ob.h);
    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    if (!horizontal) ctx.rotate(Math.PI / 2);

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRectPath(ctx, -L / 2 + 5, -S / 2 + 7, L, S, 4);
    ctx.fill();

    const grad = ctx.createLinearGradient(0, -S / 2, 0, S / 2);
    grad.addColorStop(0, '#6a7067');
    grad.addColorStop(0.4, '#4d534d');
    grad.addColorStop(1, '#30352f');
    ctx.fillStyle = grad;
    roundRectPath(ctx, -L / 2, -S / 2, L, S, 4);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(-L / 2 + 3, -S / 2 + 2, L - 6, 2);

    // hazard stripes
    ctx.save();
    ctx.beginPath();
    ctx.rect(-L / 2, -S / 2, L, S);
    ctx.clip();
    for (let x = -L / 2; x < L / 2; x += 26) {
      ctx.fillStyle = ob.variant % 2 === 0 ? 'rgba(204,140,30,0.5)' : 'rgba(178,38,32,0.42)';
      ctx.beginPath();
      ctx.moveTo(x, S / 2);
      ctx.lineTo(x + 12, S / 2);
      ctx.lineTo(x + 26, -S / 2);
      ctx.lineTo(x + 14, -S / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // cracks
    ctx.strokeStyle = 'rgba(10,12,10,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const rng = mulberry32(ob.seed);
    for (let i = 0; i < 4; i++) {
      const sx = randRange(rng, -L * 0.4, L * 0.4);
      ctx.moveTo(sx, -S / 2);
      ctx.lineTo(sx + randRange(rng, -8, 8), S / 2);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBarrel(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    const cx = ob.x + ob.w / 2;
    const cy = ob.y + ob.h / 2;
    const r = Math.min(ob.w, ob.h) / 2;
    const base = ob.variant % 2 === 0 ? '#5b3a24' : '#3e4b33';
    const rng = mulberry32(ob.seed);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(cx + 4, cy + 5, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r);
    grad.addColorStop(0, this.lighten(base, 20));
    grad.addColorStop(0.6, base);
    grad.addColorStop(1, this.darken(base, 30));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(cx - 1, cy - 1, r * 0.55, 0, Math.PI * 2);
    ctx.stroke();

    // hazard mark
    ctx.fillStyle = 'rgba(210,170,50,0.55)';
    ctx.beginPath();
    ctx.moveTo(cx - 3, cy - 6);
    ctx.lineTo(cx + 3, cy - 6);
    ctx.lineTo(cx, cy + 3);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = `rgba(90,54,30,${randRange(rng, 0.15, 0.35)})`;
      ctx.beginPath();
      ctx.arc(cx + randRange(rng, -r * 0.6, r * 0.6), cy + randRange(rng, -r * 0.6, r * 0.6), randRange(rng, 1, 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCrate(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-ob.w / 2 + 5, -ob.h / 2 + 6, ob.w, ob.h);

    const grad = ctx.createLinearGradient(0, -ob.h / 2, 0, ob.h / 2);
    grad.addColorStop(0, '#5e4a2f');
    grad.addColorStop(0.5, '#473824');
    grad.addColorStop(1, '#2f2619');
    ctx.fillStyle = grad;
    roundRectPath(ctx, -ob.w / 2, -ob.h / 2, ob.w, ob.h, 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    for (let y = -ob.h / 2 + 10; y < ob.h / 2; y += 11) {
      ctx.beginPath();
      ctx.moveTo(-ob.w / 2 + 2, y);
      ctx.lineTo(ob.w / 2 - 2, y);
      ctx.stroke();
    }
    // metal band
    ctx.fillStyle = 'rgba(28,32,29,0.85)';
    ctx.fillRect(-ob.w / 2 + 3, -ob.h * 0.14, ob.w - 6, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(-ob.w / 2 + 3, -ob.h * 0.14, ob.w - 6, 1);
    // corner brackets
    ctx.strokeStyle = 'rgba(30,34,30,0.9)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-ob.w / 2 + 2, -ob.h / 2 + 2, ob.w - 4, ob.h - 4);

    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#ddc27d';
    ctx.font = '700 9px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AMMO', 0, 2);
    ctx.restore();
    ctx.restore();
  }

  private drawSandbags(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    const horizontal = ob.w > ob.h;
    const L = Math.max(ob.w, ob.h);
    const S = Math.min(ob.w, ob.h);
    const rng = mulberry32(ob.seed);
    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    if (!horizontal) ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    roundRectPath(ctx, -L / 2 + 4, -S / 2 + 5, L, S, 8);
    ctx.fill();

    const rows = 2;
    const bagL = 34;
    for (let row = 0; row < rows; row++) {
      const y = -S / 2 + 4 + row * (S / rows);
      const offset = row % 2 === 0 ? 0 : bagL / 2;
      for (let x = -L / 2 + 3 + offset; x < L / 2 - 10; x += bagL) {
        const w = Math.min(bagL - 3, L / 2 - x - 2);
        ctx.fillStyle = `rgb(${Math.floor(randRange(rng, 72, 90))},${Math.floor(randRange(rng, 74, 90))},${Math.floor(randRange(rng, 56, 68))})`;
        roundRectPath(ctx, x, y, w, S / rows - 4, 6);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        roundRectPath(ctx, x + 2, y + 1, w - 4, 3, 1.5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(40,42,32,0.35)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y + 2);
        ctx.lineTo(x + w / 2, y + S / rows - 6);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawBus(ctx: CanvasRenderingContext2D, ob: Obstacle): void {
    const vertical = ob.h > ob.w;
    const L = Math.max(ob.w, ob.h);
    const S = Math.min(ob.w, ob.h);
    ctx.save();
    ctx.translate(ob.x + ob.w / 2, ob.y + ob.h / 2);
    if (vertical) ctx.rotate(Math.PI / 2);

    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    roundRectPath(ctx, -L / 2 + 7, -S / 2 + 8, L, S, 10);
    ctx.fill();

    const grad = ctx.createLinearGradient(0, -S / 2, 0, S / 2);
    grad.addColorStop(0, '#5f5a37');
    grad.addColorStop(0.4, '#4b472e');
    grad.addColorStop(1, '#29271b');
    ctx.fillStyle = grad;
    roundRectPath(ctx, -L / 2, -S / 2, L, S, 8);
    ctx.fill();

    // roof panels
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.2;
    for (let x = -L / 2 + 18; x < L / 2; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, -S / 2 + 6);
      ctx.lineTo(x, S / 2 - 6);
      ctx.stroke();
    }

    // side windows
    for (let i = 0; i < 7; i++) {
      const wx = -L / 2 + 18 + i * (L - 40) / 7;
      ctx.fillStyle = i === 3 ? 'rgba(6,8,8,0.95)' : 'rgba(16,24,25,0.85)';
      roundRectPath(ctx, wx, -S / 2 + 8, (L - 48) / 8, 9, 1.5);
      ctx.fill();
      roundRectPath(ctx, wx, S / 2 - 17, (L - 48) / 8, 9, 1.5);
      ctx.fill();
    }

    // roof hatch
    ctx.fillStyle = 'rgba(22,24,17,0.8)';
    roundRectPath(ctx, -L * 0.1, -S * 0.18, L * 0.2, S * 0.36, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(-L * 0.1, -S * 0.18, L * 0.2, S * 0.36);

    // damage / missing panel
    ctx.fillStyle = 'rgba(8,9,7,0.85)';
    ctx.beginPath();
    ctx.moveTo(L * 0.22, -S / 2 + 7);
    ctx.lineTo(L * 0.4, -S / 2 + 7);
    ctx.lineTo(L * 0.34, -S * 0.1);
    ctx.closePath();
    ctx.fill();

    // rust
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(${Math.floor(randRange(Math.random, 80, 120))},${Math.floor(randRange(Math.random, 46, 62))},${Math.floor(randRange(Math.random, 24, 34))},0.28)`;
      ctx.beginPath();
      ctx.arc(randRange(Math.random, -L / 2 + 10, L / 2 - 10), randRange(Math.random, -S / 2 + 8, S / 2 - 8), randRange(Math.random, 2, 8), 0, Math.PI * 2);
      ctx.fill();
    }

    // hazard rear stripe
    ctx.fillStyle = 'rgba(188,130,40,0.35)';
    ctx.fillRect(L / 2 - 14, -S / 2 + 5, 6, S - 10);

    ctx.restore();
  }

  private lighten(hex: string, amount: number): string {
    return this.shift(hex, amount);
  }

  private darken(hex: string, amount: number): string {
    return this.shift(hex, -amount);
  }

  private shift(hex: string, amount: number): string {
    const num = parseInt(hex.slice(1), 16);
    const r = clamp(((num >> 16) & 255) + amount, 0, 255);
    const g = clamp(((num >> 8) & 255) + amount, 0, 255);
    const b = clamp((num & 255) + amount, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  // ────────────────────────────────────────────────────────────── helpers

  anyObstacleOverlaps(rect: RectLike): boolean {
    for (const ob of this.obstacles) {
      if (rectsOverlap(rect, ob)) return true;
    }
    return false;
  }

  placePickup(type: PickupType, px: number, py: number): { x: number; y: number; type: PickupType } {
    const p = this.findNearbyFree(px, py, 26);
    return { x: p.x, y: p.y, type };
  }
}
