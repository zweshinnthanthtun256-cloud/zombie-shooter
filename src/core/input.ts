/** Keyboard + mouse input. Touch is handled separately by TouchControls. */
export class Input {
  readonly keys = new Set<string>();
  readonly pressed = new Set<string>();
  readonly mouse = { x: 0, y: 0 };
  mouseDown = false;
  mouseJustDown = false;
  mouseMoved = false;
  usingTouch = false;
  private readonly canvas: HTMLCanvasElement;
  private disposers: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      this.keys.delete(e.code);
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      this.mouseMoved = true;
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') {
        this.usingTouch = true;
        return;
      }
      if (e.button !== 0) return;
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      this.mouseMoved = true;
      this.mouseDown = true;
      this.mouseJustDown = true;
      e.preventDefault();
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouseDown = false;
    };

    const onBlur = (): void => {
      this.keys.clear();
      this.mouseDown = false;
    };

    const onContextMenu = (e: Event): void => e.preventDefault();

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    this.canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onBlur);
    this.canvas.addEventListener('contextmenu', onContextMenu);

    this.disposers.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => this.canvas.removeEventListener('pointerdown', onPointerDown),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('pointercancel', onPointerUp),
      () => window.removeEventListener('blur', onBlur),
      () => this.canvas.removeEventListener('contextmenu', onContextMenu),
    );
  }

  isDown(...codes: string[]): boolean {
    for (const code of codes) if (this.keys.has(code)) return true;
    return false;
  }

  wasPressed(...codes: string[]): boolean {
    for (const code of codes) if (this.pressed.has(code)) return true;
    return false;
  }

  /** Direction vector from WASD / arrow keys, normalized. */
  getMoveVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyW', 'ArrowUp')) y -= 1;
    if (this.isDown('KeyS', 'ArrowDown')) y += 1;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  endFrame(): void {
    this.pressed.clear();
    this.mouseJustDown = false;
  }

  flush(): void {
    this.pressed.clear();
    this.mouseJustDown = false;
    this.mouseDown = false;
  }

  dispose(): void {
    this.disposers.forEach((fn) => fn());
    this.disposers = [];
  }
}
