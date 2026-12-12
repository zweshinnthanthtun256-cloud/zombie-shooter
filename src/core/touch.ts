export interface TouchCallbacks {
  onReload: () => void;
  onDodge: () => void;
  onSwitchWeapon: () => void;
}

/** Independent pointer-captured move/aim sticks and fire controls. */
export class TouchControls {
  moveX = 0;
  moveY = 0;
  aimActive = false;
  aimAngle = 0;
  aimX = 0;
  aimY = 0;
  fireButton = false;

  private readonly root: HTMLElement;
  private readonly moveZone: HTMLElement;
  private readonly joystick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly aimZone: HTMLElement;
  private readonly aimStick: HTMLElement;
  private readonly aimKnob: HTMLElement;
  private readonly fireBtn: HTMLElement;
  private readonly reloadBtn: HTMLElement;
  private readonly dodgeBtn: HTMLElement;
  private readonly switchBtn: HTMLElement;
  private readonly callbacks: TouchCallbacks;

  private movePointer: number | null = null;
  private aimPointer: number | null = null;
  private firePointer: number | null = null;
  private joyCenter = { x: 0, y: 0 };
  private aimCenter = { x: 0, y: 0 };
  private joyRadius = 46;
  private aimRadius = 42;
  private disposers: Array<() => void> = [];

  constructor(root: HTMLElement, callbacks: TouchCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.moveZone = root.querySelector('#move-zone') as HTMLElement;
    this.joystick = root.querySelector('#joystick') as HTMLElement;
    this.knob = root.querySelector('#joystick-knob') as HTMLElement;
    this.aimZone = root.querySelector('#aim-zone') as HTMLElement;
    this.aimStick = root.querySelector('#aim-stick') as HTMLElement;
    this.aimKnob = root.querySelector('#aim-stick-knob') as HTMLElement;
    this.fireBtn = root.querySelector('#btn-touch-fire') as HTMLElement;
    this.reloadBtn = root.querySelector('#btn-touch-reload') as HTMLElement;
    this.dodgeBtn = root.querySelector('#btn-touch-dodge') as HTMLElement;
    this.switchBtn = root.querySelector('#btn-touch-switch') as HTMLElement;

    this.bindJoystick();
    this.bindAimStick();
    this.bindButtons();

    const preventScroll = (e: TouchEvent): void => {
      if (this.root.classList.contains('is-active')) e.preventDefault();
    };
    document.addEventListener('touchmove', preventScroll, { passive: false });
    this.disposers.push(() => document.removeEventListener('touchmove', preventScroll));
  }

  private bindJoystick(): void {
    const down = (e: PointerEvent): void => {
      if (this.movePointer !== null || e.clientX >= window.innerWidth * 0.5) return;
      e.preventDefault();
      this.movePointer = e.pointerId;
      const rect = this.joystick.getBoundingClientRect();
      this.joyCenter = { x: e.clientX, y: e.clientY };
      this.joyRadius = Math.max(30, rect.width * 0.39);
      this.joystick.style.left = `${e.clientX - rect.width / 2}px`;
      this.joystick.style.top = `${e.clientY - rect.height / 2}px`;
      this.joystick.style.bottom = 'auto';
      this.joystick.classList.add('is-active');
      this.moveZone.setPointerCapture(e.pointerId);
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
      this.moveX = 0;
      this.moveY = 0;
      this.joystick.classList.remove('is-active');
      this.joystick.style.left = '';
      this.joystick.style.top = '';
      this.joystick.style.bottom = '';
      this.knob.style.transform = 'translate3d(0,0,0)';
      try { this.moveZone.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    this.moveZone.addEventListener('pointerdown', down, { passive: false });
    this.moveZone.addEventListener('pointermove', move, { passive: false });
    this.moveZone.addEventListener('pointerup', up);
    this.moveZone.addEventListener('pointercancel', up);
    this.moveZone.addEventListener('lostpointercapture', up);
    this.disposers.push(
      () => this.moveZone.removeEventListener('pointerdown', down),
      () => this.moveZone.removeEventListener('pointermove', move),
      () => this.moveZone.removeEventListener('pointerup', up),
      () => this.moveZone.removeEventListener('pointercancel', up),
      () => this.moveZone.removeEventListener('lostpointercapture', up),
    );
  }

  private updateJoystick(clientX: number, clientY: number): void {
    let dx = clientX - this.joyCenter.x;
    let dy = clientY - this.joyCenter.y;
    const len = Math.hypot(dx, dy);
    if (len > this.joyRadius) {
      dx = (dx / len) * this.joyRadius;
      dy = (dy / len) * this.joyRadius;
    }
    this.knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const magnitude = Math.hypot(dx, dy);
    const dead = 3;
    if (magnitude <= dead) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }
    const normalized = magnitude / this.joyRadius;
    const curve = Math.min(1, Math.pow((normalized - dead / this.joyRadius) / (1 - dead / this.joyRadius), 0.85));
    this.moveX = (dx / magnitude) * curve;
    this.moveY = (dy / magnitude) * curve;
  }

  private bindAimStick(): void {
    const down = (e: PointerEvent): void => {
      if (this.aimPointer !== null || e.clientX < window.innerWidth * 0.5) return;
      e.preventDefault();
      this.aimPointer = e.pointerId;
      this.aimActive = true;
      const size = this.aimStick.offsetWidth;
      this.aimCenter = { x: e.clientX, y: e.clientY };
      this.aimRadius = Math.max(28, size * 0.34);
      this.aimStick.style.left = `${e.clientX - size / 2}px`;
      this.aimStick.style.right = 'auto';
      this.aimStick.style.top = `${e.clientY - size / 2}px`;
      this.aimStick.style.bottom = 'auto';
      this.aimStick.classList.add('is-active');
      this.aimZone.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== this.aimPointer) return;
      e.preventDefault();
      let dx = e.clientX - this.aimCenter.x;
      let dy = e.clientY - this.aimCenter.y;
      const length = Math.hypot(dx, dy);
      if (length > this.aimRadius) {
        dx = (dx / length) * this.aimRadius;
        dy = (dy / length) * this.aimRadius;
      }
      this.aimKnob.style.transform = `translate3d(${dx}px,${dy}px,0)`;
      if (Math.hypot(dx, dy) > 5) {
        this.aimAngle = Math.atan2(dy, dx);
        this.aimX = e.clientX;
        this.aimY = e.clientY;
      }
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== this.aimPointer) return;
      this.aimPointer = null;
      this.aimActive = false;
      this.aimStick.classList.remove('is-active');
      this.aimStick.style.left = '';
      this.aimStick.style.right = '';
      this.aimStick.style.top = '';
      this.aimStick.style.bottom = '';
      this.aimKnob.style.transform = 'translate3d(0,0,0)';
      try { this.aimZone.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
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
      try { this.fireBtn.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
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
    this.aimStick.classList.remove('is-active');
    this.fireBtn.classList.remove('is-down');
    this.joystick.style.left = this.joystick.style.top = this.joystick.style.bottom = '';
    this.aimStick.style.left = this.aimStick.style.right = this.aimStick.style.top = this.aimStick.style.bottom = '';
    this.knob.style.transform = this.aimKnob.style.transform = 'translate3d(0,0,0)';
  }

  dispose(): void {
    this.reset();
    this.disposers.forEach((fn) => fn());
    this.disposers = [];
  }
}
