export interface TouchCallbacks {
  onReload: () => void;
  onDodge: () => void;
  onSwitchWeapon: () => void;
}

/** Multi-touch controls: left stick, right drag-to-aim, fire / reload / dodge. */
export class TouchControls {
  moveX = 0;
  moveY = 0;
  aimActive = false;
  aimX = 0;
  aimY = 0;
  fireButton = false;

  private readonly root: HTMLElement;
  private readonly joystick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly aimZone: HTMLElement;
  private readonly fireBtn: HTMLElement;
  private readonly reloadBtn: HTMLElement;
  private readonly dodgeBtn: HTMLElement;
  private readonly switchBtn: HTMLElement;
  private readonly callbacks: TouchCallbacks;

  private movePointer: number | null = null;
  private aimPointer: number | null = null;
  private firePointer: number | null = null;
  private joyCenter = { x: 0, y: 0 };
  private joyRadius = 46;
  private disposers: Array<() => void> = [];

  constructor(root: HTMLElement, callbacks: TouchCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.joystick = root.querySelector('#joystick') as HTMLElement;
    this.knob = root.querySelector('#joystick-knob') as HTMLElement;
    this.aimZone = root.querySelector('#aim-zone') as HTMLElement;
    this.fireBtn = root.querySelector('#btn-touch-fire') as HTMLElement;
    this.reloadBtn = root.querySelector('#btn-touch-reload') as HTMLElement;
    this.dodgeBtn = root.querySelector('#btn-touch-dodge') as HTMLElement;
    this.switchBtn = root.querySelector('#btn-touch-switch') as HTMLElement;

    this.bindJoystick();
    this.bindAimZone();
    this.bindButtons();

    const preventScroll = (e: TouchEvent): void => {
      if (this.root.classList.contains('is-active')) e.preventDefault();
    };
    document.addEventListener('touchmove', preventScroll, { passive: false });
    this.disposers.push(() => document.removeEventListener('touchmove', preventScroll));
  }

  private bindJoystick(): void {
    const down = (e: PointerEvent): void => {
      if (this.movePointer !== null) return;
      e.preventDefault();
      this.movePointer = e.pointerId;
      const rect = this.joystick.getBoundingClientRect();
      this.joyCenter.x = rect.left + rect.width / 2;
      this.joyCenter.y = rect.top + rect.height / 2;
      this.joyRadius = rect.width * 0.34;
      this.joystick.classList.add('is-active');
      this.joystick.setPointerCapture(e.pointerId);
      this.updateJoystick(e.clientX, e.clientY);
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== this.movePointer) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== this.movePointer) return;
      this.movePointer = null;
      this.joystick.classList.remove('is-active');
      this.moveX = 0;
      this.moveY = 0;
      this.knob.style.transform = 'translate3d(0,0,0)';
      try {
        this.joystick.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    this.joystick.addEventListener('pointerdown', down, { passive: false });
    this.joystick.addEventListener('pointermove', move, { passive: false });
    this.joystick.addEventListener('pointerup', up);
    this.joystick.addEventListener('pointercancel', up);
    this.joystick.addEventListener('lostpointercapture', up);
    this.disposers.push(
      () => this.joystick.removeEventListener('pointerdown', down),
      () => this.joystick.removeEventListener('pointermove', move),
      () => this.joystick.removeEventListener('pointerup', up),
      () => this.joystick.removeEventListener('pointercancel', up),
      () => this.joystick.removeEventListener('lostpointercapture', up),
    );
  }

  private updateJoystick(clientX: number, clientY: number): void {
    let dx = clientX - this.joyCenter.x;
    let dy = clientY - this.joyCenter.y;
    const len = Math.hypot(dx, dy);
    const max = this.joyRadius;
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    this.knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const dead = 3;
    const magnitude = Math.hypot(dx, dy);
    if (magnitude <= dead) {
      this.moveX = 0;
      this.moveY = 0;
    } else {
      const nx = dx / max;
      const ny = dy / max;
      const nlen = Math.hypot(nx, ny);
      // Smooth analog response with a small deadzone.
      const curve = Math.min(1, Math.pow((nlen - dead / max) / (1 - dead / max), 0.85));
      this.moveX = (nx / (nlen || 1)) * curve;
      this.moveY = (ny / (nlen || 1)) * curve;
    }
  }

  private bindAimZone(): void {
    const down = (e: PointerEvent): void => {
      if (this.aimPointer !== null) return;
      e.preventDefault();
      this.aimPointer = e.pointerId;
      this.aimActive = true;
      this.aimX = e.clientX;
      this.aimY = e.clientY;
      this.aimZone.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== this.aimPointer) return;
      e.preventDefault();
      this.aimX = e.clientX;
      this.aimY = e.clientY;
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== this.aimPointer) return;
      this.aimPointer = null;
      this.aimActive = false;
      try {
        this.aimZone.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    this.aimZone.addEventListener('pointerdown', down, { passive: false });
    this.aimZone.addEventListener('pointermove', move, { passive: false });
    this.aimZone.addEventListener('pointerup', up);
    this.aimZone.addEventListener('pointercancel', up);
    this.aimZone.addEventListener('lostpointercapture', up);
    this.disposers.push(
      () => this.aimZone.removeEventListener('pointerdown', down),
      () => this.aimZone.removeEventListener('pointermove', move),
      () => this.aimZone.removeEventListener('pointerup', up),
      () => this.aimZone.removeEventListener('pointercancel', up),
      () => this.aimZone.removeEventListener('lostpointercapture', up),
    );
  }

  private bindButtons(): void {
    const fireDown = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (this.firePointer !== null) return;
      this.firePointer = e.pointerId;
      this.fireButton = true;
      this.fireBtn.classList.add('is-down');
      this.fireBtn.setPointerCapture(e.pointerId);
    };
    const fireUp = (e: PointerEvent): void => {
      if (e.pointerId !== this.firePointer) return;
      this.firePointer = null;
      this.fireButton = false;
      this.fireBtn.classList.remove('is-down');
      try {
        this.fireBtn.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };

    const tap = (el: HTMLElement, fn: () => void): void => {
      const handler = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
      el.addEventListener('pointerdown', handler, { passive: false });
      this.disposers.push(() => el.removeEventListener('pointerdown', handler));
    };

    this.fireBtn.addEventListener('pointerdown', fireDown, { passive: false });
    this.fireBtn.addEventListener('pointerup', fireUp);
    this.fireBtn.addEventListener('pointercancel', fireUp);
    this.fireBtn.addEventListener('lostpointercapture', fireUp);
    this.disposers.push(
      () => this.fireBtn.removeEventListener('pointerdown', fireDown),
      () => this.fireBtn.removeEventListener('pointerup', fireUp),
      () => this.fireBtn.removeEventListener('pointercancel', fireUp),
      () => this.fireBtn.removeEventListener('lostpointercapture', fireUp),
    );

    tap(this.reloadBtn, () => this.callbacks.onReload());
    tap(this.dodgeBtn, () => this.callbacks.onDodge());
    tap(this.switchBtn, () => this.callbacks.onSwitchWeapon());
  }

  reset(): void {
    this.moveX = 0;
    this.moveY = 0;
    this.aimActive = false;
    this.fireButton = false;
    this.movePointer = null;
    this.aimPointer = null;
    this.firePointer = null;
    this.joystick.classList.remove('is-active');
    this.fireBtn.classList.remove('is-down');
    this.knob.style.transform = 'translate3d(0,0,0)';
  }

  dispose(): void {
    this.reset();
    this.disposers.forEach((fn) => fn());
    this.disposers = [];
  }
}
