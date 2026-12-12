export class Bullet {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  dirX: number;
  dirY: number;
  speed = 1900;
  damage: number;
  color: string;
  life = 0.85;
  active = true;
  pierces = 0;
  readonly hitTargets = new Set<object>();

  constructor(x: number, y: number, angle: number, damage: number, color = '#ffb03a') {
    this.x = x;
    this.y = y;
    this.prevX = x;
    this.prevY = y;
    this.dirX = Math.cos(angle);
    this.dirY = Math.sin(angle);
    this.damage = damage;
    this.color = color;
  }

  update(dt: number): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.x += this.dirX * this.speed * dt;
    this.y += this.dirY * this.speed * dt;
    this.life -= dt;
    if (this.life <= 0) this.active = false;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tailX = this.x - this.dirX * 30;
    const tailY = this.y - this.dirY * 30;
    const grad = ctx.createLinearGradient(this.x, this.y, tailX, tailY);
    grad.addColorStop(0, this.color);
    grad.addColorStop(0.3, this.color === '#54cfff' ? 'rgba(84, 207, 255, 0.62)' : 'rgba(255, 176, 58, 0.6)');
    grad.addColorStop(1, this.color === '#54cfff' ? 'rgba(35, 115, 255, 0)' : 'rgba(255, 120, 20, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.x, this.y);
    ctx.lineTo(tailX, tailY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 248, 220, 0.95)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 180, 60, 0.18)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
