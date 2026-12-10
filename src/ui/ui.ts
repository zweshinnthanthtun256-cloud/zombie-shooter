import type { AudioManager } from '../core/audio';
import { Settings, loadStats, type MetaStats } from '../core/settings';
import { formatScore, formatTime } from '../core/utils';
import type { HudState, RunStats } from '../game/types';

export interface UIActions {
  play: () => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  menu: () => void;
}

const noop = (): void => undefined;

export class UI {
  actions: UIActions = {
    play: noop,
    pause: noop,
    resume: noop,
    restart: noop,
    menu: noop,
  };

  readonly settings: Settings;
  private readonly audio: AudioManager;
  private readonly hud: HTMLElement;
  private readonly menuScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly gameoverScreen: HTMLElement;
  private readonly settingsModal: HTMLElement;
  private readonly howtoModal: HTMLElement;
  private readonly touch: HTMLElement;
  private readonly damageFx: HTMLElement;
  private readonly flashFx: HTMLElement;

  private touchDevice = false;
  private touchEnabled = false;
  private playingState = false;
  private meta: MetaStats = loadStats();
  private lastHud: HudState | null = null;
  private scoreBumpTimer = 0;
  private ammoBumpTimer = 0;
  private bannerTimer = 0;
  private toastTimer = 0;
  private damageTimer = 0;

  // cached HUD values
  private c = {
    health: -1,
    stamina: -1,
    ammo: -1,
    reserve: -1,
    reloading: false,
    reloadProgress: -1,
    wave: -1,
    kills: -1,
    score: -1,
    multiplier: -1,
    hostiles: -1,
    waveProgress: -1,
    countdown: '',
    countdownVisible: false,
    magSize: -1,
  };

  constructor(settings: Settings, audio: AudioManager) {
    this.settings = settings;
    this.audio = audio;

    this.hud = this.q('#hud');
    this.menuScreen = this.q('#screen-menu');
    this.pauseScreen = this.q('#screen-pause');
    this.gameoverScreen = this.q('#screen-gameover');
    this.settingsModal = this.q('#modal-settings');
    this.howtoModal = this.q('#modal-howto');
    this.touch = this.q('#touch');
    this.damageFx = this.q('#fx-damage');
    this.flashFx = this.q('#fx-flash');

    this.detectTouch();
    this.bindActions();
    this.bindSettings();
    this.syncSettings();
    this.syncStats();
    this.makeGrain();
    this.updateSoundUI();
    this.audio.syncMusic();

    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('button');
      if (!el) return;
      if (el.classList.contains('touch-btn--fire')) return;
      this.audio.click();
    });
  }

  private q<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`UI element missing: ${selector}`);
    return el as T;
  }

  private detectTouch(): void {
    this.touchDevice =
      (('ontouchstart' in window) || navigator.maxTouchPoints > 0) &&
      window.matchMedia('(pointer: coarse)').matches;
    this.refreshTouchMode();
  }

  refreshTouchMode(): void {
    const mode = this.settings.data.touch;
    this.touchEnabled =
      mode === 'on' || (mode === 'auto' && this.touchDevice);
    document.body.classList.toggle('is-touch', this.touchEnabled);
    this.updateTouchActive();
  }

  private updateTouchActive(): void {
    this.touch.classList.toggle('is-active', this.touchEnabled && this.playingState);
    this.touch.setAttribute('aria-hidden', String(!(this.touchEnabled && this.playingState)));
  }

  private makeGrain(): void {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = Math.random() * 90;
    }
    ctx.putImageData(img, 0, 0);
    const grain = document.querySelector('#fx-grain') as HTMLElement;
    grain.style.backgroundImage = `url(${c.toDataURL()})`;
  }

  // ────────────────────────────────────────────────────────────── binding

  private bindActions(): void {
    this.q('#btn-play').addEventListener('click', () => this.actions.play());
    this.q('#btn-howto').addEventListener('click', () => this.openHowTo());
    this.q('#btn-settings').addEventListener('click', () => this.openSettings());
    this.q('#btn-pause').addEventListener('click', () => this.actions.pause());
    this.q('#btn-resume').addEventListener('click', () => this.actions.resume());
    this.q('#btn-pause-restart').addEventListener('click', () => this.actions.restart());
    this.q('#btn-pause-menu').addEventListener('click', () => this.actions.menu());
    this.q('#btn-pause-settings').addEventListener('click', () => this.openSettings());
    this.q('#btn-retry').addEventListener('click', () => this.actions.restart());
    this.q('#btn-go-menu').addEventListener('click', () => this.actions.menu());

    this.q('#btn-menu-sound').addEventListener('click', () => this.toggleSound());
    this.q('#btn-sound-hud').addEventListener('click', () => this.toggleSound());
    this.q('#btn-fullscreen').addEventListener('click', () => this.toggleFullscreen());

    document.querySelectorAll<HTMLElement>('[data-close]').forEach((el) => {
      el.addEventListener('click', () => {
        const which = el.dataset.close;
        if (which === 'settings') this.closeSettings();
        if (which === 'howto') this.closeHowTo();
      });
    });

    document.addEventListener('fullscreenchange', () => {
      const label = this.q('#btn-fullscreen').querySelector('.utility-btn__label');
      if (label) label.textContent = document.fullscreenElement ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
    });
  }

  private bindSettings(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle as 'sound' | 'music' | 'shake';
        this.settings.toggle(key);
        this.syncSettings();
      });
    });

    const sensitivity = this.q<HTMLInputElement>('#setting-sensitivity');
    sensitivity.addEventListener('input', () => {
      this.settings.set('sensitivity', Number(sensitivity.value));
      this.syncSettings();
    });

    const assist = this.q<HTMLInputElement>('#setting-assist');
    assist.addEventListener('input', () => {
      this.settings.set('aimAssist', Number(assist.value));
      this.syncSettings();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.set('quality', btn.dataset.quality as 'low' | 'medium' | 'high');
        this.syncSettings();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.set('touch', btn.dataset.touch as 'auto' | 'on' | 'off');
        this.syncSettings();
        this.refreshTouchMode();
      });
    });

    this.settings.onChange(() => {
      this.syncSettings();
      this.refreshTouchMode();
    });
  }

  private toggleSound(): void {
    this.settings.toggle('sound');
    this.audio.syncMusic();
    this.syncSettings();
    this.updateSoundUI();
    if (this.settings.data.sound) this.audio.click();
  }

  private toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }

  syncSettings(): void {
    const data = this.settings.data;
    document.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
      const key = btn.dataset.toggle as 'sound' | 'music' | 'shake';
      const on = data[key];
      btn.setAttribute('aria-checked', String(on));
      const stateEl = btn.querySelector('.switch__state');
      if (stateEl) stateEl.textContent = on ? 'ON' : 'OFF';
    });

    const sensitivity = this.q<HTMLInputElement>('#setting-sensitivity');
    if (document.activeElement !== sensitivity) sensitivity.value = String(data.sensitivity);
    this.q('#setting-sensitivity-value').textContent = String(data.sensitivity).padStart(2, '0');

    const assist = this.q<HTMLInputElement>('#setting-assist');
    if (document.activeElement !== assist) assist.value = String(data.aimAssist);
    this.q('#setting-assist-value').textContent = `${data.aimAssist}%`;

    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.quality === data.quality);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.touch === data.touch);
    });

    this.updateSoundUI();
  }

  private updateSoundUI(): void {
    const on = this.settings.data.sound;
    document.body.classList.toggle('is-muted', !on);
    const label = this.q('#btn-menu-sound').querySelector('.utility-btn__label');
    if (label) label.textContent = on ? 'SOUND ON' : 'SOUND OFF';
    const soundBtn = this.q('#btn-sound-hud');
    soundBtn.setAttribute('aria-label', on ? 'Mute sound' : 'Unmute sound');
    const menuBtn = this.q('#btn-menu-sound');
    menuBtn.setAttribute('aria-label', on ? 'Mute sound' : 'Unmute sound');
  }

  // ────────────────────────────────────────────────────────────── stats

  syncStats(): void {
    this.meta = loadStats();
    this.q('#menu-best').textContent = formatScore(this.meta.bestScore);
    this.q('#menu-wave').textContent = String(Math.max(1, this.meta.bestWave)).padStart(2, '0');
    this.q('#menu-kills').textContent = this.meta.totalKills.toLocaleString('en-US');
  }

  setMeta(meta: MetaStats): void {
    this.meta = meta;
    this.syncStats();
  }

  // ────────────────────────────────────────────────────────────── screens

  private setBodyState(state: 'menu' | 'playing' | 'paused' | 'gameover' | 'dying'): void {
    document.body.classList.remove('state-menu', 'state-playing', 'state-paused', 'state-gameover', 'state-dying');
    document.body.classList.add(`state-${state}`);
  }

  private hideScreens(): void {
    [this.menuScreen, this.pauseScreen, this.gameoverScreen].forEach((el) => {
      el.classList.remove('is-active');
      el.setAttribute('aria-hidden', 'true');
    });
  }

  showMenu(): void {
    this.playingState = false;
    this.hideScreens();
    this.menuScreen.classList.add('is-active');
    this.menuScreen.setAttribute('aria-hidden', 'false');
    this.hud.classList.remove('is-visible');
    this.hud.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('low-health');
    this.setStateMachine('menu');
    this.syncStats();
    this.updateTouchActive();
    this.closeAllModals();
  }

  showGame(): void {
    this.playingState = true;
    this.hideScreens();
    this.hud.classList.add('is-visible');
    this.hud.setAttribute('aria-hidden', 'false');
    this.setStateMachine('playing');
    this.resetHudCache();
    this.updateTouchActive();
    this.closeAllModals();
  }

  showPause(): void {
    this.playingState = false;
    this.pauseScreen.classList.add('is-active');
    this.pauseScreen.setAttribute('aria-hidden', 'false');
    this.hud.classList.add('is-visible');
    this.setStateMachine('paused');
    this.updateTouchActive();
    const h = this.lastHud;
    if (h) {
      this.q('#pause-wave').textContent = String(h.wave).padStart(2, '0');
      this.q('#pause-score').textContent = h.score.toLocaleString('en-US');
      this.q('#pause-kills').textContent = String(h.kills);
    }
  }

  hidePause(): void {
    this.playingState = true;
    this.pauseScreen.classList.remove('is-active');
    this.pauseScreen.setAttribute('aria-hidden', 'true');
    this.hud.classList.add('is-visible');
    this.setStateMachine('playing');
    this.updateTouchActive();
    this.closeAllModals();
  }

  showGameOver(stats: RunStats): void {
    this.playingState = false;
    this.hideScreens();
    this.hud.classList.remove('is-visible');
    this.hud.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('low-health');
    this.setStateMachine('gameover');
    this.updateTouchActive();

    this.q('#go-score').textContent = stats.score.toLocaleString('en-US');
    this.q('#go-wave').textContent = String(stats.wave);
    this.q('#go-kills').textContent = String(stats.kills);
    this.q('#go-accuracy').textContent = `${Math.round(stats.accuracy)}%`;
    this.q('#go-time').textContent = formatTime(stats.time);
    this.q('#go-best').textContent = stats.bestScore.toLocaleString('en-US');
    const badge = this.q('#record-badge');
    badge.hidden = !stats.newBest;
    if (stats.newBest) {
      this.q('#gameover-tag').textContent = 'NEW RECORD LOGGED';
    } else {
      this.q('#gameover-tag').textContent = 'RUN TERMINATED';
    }

    this.gameoverScreen.classList.add('is-active');
    this.gameoverScreen.setAttribute('aria-hidden', 'false');
    this.syncStats();
  }

  setStateMachine(state: 'menu' | 'playing' | 'paused' | 'gameover' | 'dying'): void {
    this.setBodyState(state);
    if (state === 'dying') {
      this.playingState = false;
      this.updateTouchActive();
      this.hud.classList.remove('is-visible');
    }
  }

  openHowTo(): void {
    this.howtoModal.classList.add('is-open');
    this.howtoModal.setAttribute('aria-hidden', 'false');
    this.audio.unlock();
    const btn = this.howtoModal.querySelector<HTMLButtonElement>('.modal__close');
    btn?.focus({ preventScroll: true });
  }

  closeHowTo(): void {
    this.howtoModal.classList.remove('is-open');
    this.howtoModal.setAttribute('aria-hidden', 'true');
  }

  openSettings(): void {
    this.syncSettings();
    this.settingsModal.classList.add('is-open');
    this.settingsModal.setAttribute('aria-hidden', 'false');
    this.audio.unlock();
    const btn = this.settingsModal.querySelector<HTMLButtonElement>('.modal__close');
    btn?.focus({ preventScroll: true });
  }

  closeSettings(): void {
    this.settingsModal.classList.remove('is-open');
    this.settingsModal.setAttribute('aria-hidden', 'true');
  }

  closeAllModals(): void {
    this.closeSettings();
    this.closeHowTo();
  }

  closeTopOverlay(): boolean {
    if (this.settingsModal.classList.contains('is-open')) {
      this.closeSettings();
      return true;
    }
    if (this.howtoModal.classList.contains('is-open')) {
      this.closeHowTo();
      return true;
    }
    return false;
  }

  get hasOverlayOpen(): boolean {
    return (
      this.settingsModal.classList.contains('is-open') ||
      this.howtoModal.classList.contains('is-open')
    );
  }

  // ────────────────────────────────────────────────────────────── hud

  private resetHudCache(): void {
    this.c = {
      health: -1,
      stamina: -1,
      ammo: -1,
      reserve: -1,
      reloading: false,
      reloadProgress: -1,
      wave: -1,
      kills: -1,
      score: -1,
      multiplier: -1,
      hostiles: -1,
      waveProgress: -1,
      countdown: '',
      countdownVisible: false,
      magSize: -1,
    };
  }

  updateHud(h: HudState): void {
    this.lastHud = h;
    const c = this.c;

    if (h.health !== c.health) {
      c.health = h.health;
      const pct = Math.max(0, Math.min(100, (h.health / h.maxHealth) * 100));
      this.q('#hud-health').textContent = String(Math.ceil(h.health));
      const bar = this.q('#hud-health-bar');
      bar.style.width = `${pct}%`;
      const wrap = bar.parentElement as HTMLElement;
      wrap.classList.toggle('is-low', pct <= 30);
      this.q('#hud-health').classList.toggle('is-low', pct <= 30);
      document.body.classList.toggle('low-health', pct <= 30 && this.playingState);
    }

    if (h.stamina !== c.stamina) {
      c.stamina = h.stamina;
      this.q('#hud-stamina-bar').style.width = `${Math.max(0, Math.min(100, h.stamina))}%`;
      (this.q('#hud-stamina-bar').closest('.hud-stamina') as HTMLElement)?.classList.toggle(
        'is-empty',
        h.stamina < 30,
      );
    }

    if (h.ammo !== c.ammo || h.reserve !== c.reserve || h.magSize !== c.magSize) {
      const ammoChanged = h.ammo !== c.ammo;
      c.ammo = h.ammo;
      c.reserve = h.reserve;
      c.magSize = h.magSize;
      this.q('#hud-ammo').textContent = String(h.ammo);
      this.q('#hud-reserve').textContent = String(h.reserve);
      const panel = this.q('#hud-ammo-panel');
      panel.classList.toggle('is-empty', h.ammo === 0);
      this.q('#hud-ammo').classList.toggle('is-low', h.ammo <= Math.max(2, Math.floor(h.magSize * 0.25)));
      this.renderPips(h.ammo, h.magSize);
      if (ammoChanged) {
        const el = this.q('#hud-ammo');
        el.classList.add('is-bumped');
        window.setTimeout(() => el.classList.remove('is-bumped'), 110);
      }
    }

    if (h.reloading !== c.reloading) {
      c.reloading = h.reloading;
      this.q('#hud-ammo-panel').classList.toggle('is-reloading', h.reloading);
      this.q('#hud-reload-label').textContent = h.reloading ? 'RELOADING' : 'RELOAD';
    }
    const progress = Math.round(h.reloadProgress * 100);
    if (progress !== c.reloadProgress) {
      c.reloadProgress = progress;
      this.q('#hud-reload-bar').style.width = `${progress}%`;
    }

    if (h.wave !== c.wave) {
      c.wave = h.wave;
      this.q('#hud-wave').textContent = String(h.wave).padStart(2, '0');
    }

    if (h.kills !== c.kills) {
      c.kills = h.kills;
      this.q('#hud-kills').textContent = String(h.kills);
    }

    if (h.score !== c.score) {
      c.score = h.score;
      const el = this.q('#hud-score');
      el.textContent = formatScore(h.score);
      el.classList.add('is-bumped');
      window.clearTimeout(this.scoreBumpTimer);
      this.scoreBumpTimer = window.setTimeout(() => el.classList.remove('is-bumped'), 120);
    }

    if (h.multiplier !== c.multiplier) {
      c.multiplier = h.multiplier;
      const combo = this.q('#hud-combo');
      if (h.multiplier > 1) {
        combo.textContent = `×${h.multiplier.toFixed(1)}`;
        combo.classList.add('is-on');
      } else {
        combo.classList.remove('is-on');
      }
    }

    if (h.hostilesRemaining !== c.hostiles) {
      c.hostiles = h.hostilesRemaining;
      this.q('#hud-enemies').textContent = String(h.hostilesRemaining);
    }

    if (Math.abs(h.waveProgress - c.waveProgress) > 0.005) {
      c.waveProgress = h.waveProgress;
      this.q('#hud-wave-progress').style.width = `${Math.max(0, Math.min(1, h.waveProgress)) * 100}%`;
    }

    if (h.countdown !== c.countdown || h.countdownVisible !== c.countdownVisible) {
      c.countdown = h.countdown;
      c.countdownVisible = h.countdownVisible;
      const el = this.q('#hud-countdown');
      el.textContent = h.countdown;
      el.classList.toggle('is-on', h.countdownVisible);
    }
  }

  private renderPips(ammo: number, magSize: number): void {
    const container = this.q('#hud-ammo-pips');
    if (container.children.length !== magSize) {
      container.innerHTML = '';
      for (let i = 0; i < magSize; i++) container.appendChild(document.createElement('i'));
    }
    Array.from(container.children).forEach((el, i) => {
      el.classList.toggle('is-spent', i >= ammo);
    });
  }

  showBanner(kicker: string, title: string, sub: string): void {
    const banner = this.q('#wave-banner');
    this.q('#banner-kicker').textContent = kicker;
    this.q('#banner-title').textContent = title;
    this.q('#banner-sub').textContent = sub;
    banner.classList.remove('is-on');
    void banner.offsetWidth;
    banner.classList.add('is-on');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => banner.classList.remove('is-on'), 3000);
  }

  showToast(text: string, duration = 1400): void {
    const el = this.q('#hud-toast');
    el.textContent = text;
    el.classList.add('is-on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('is-on'), duration);
  }

  flashDamage(): void {
    const el = this.damageFx;
    el.classList.remove('is-hit');
    void el.offsetWidth;
    el.classList.add('is-hit');
    window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => el.classList.remove('is-hit'), 600);
  }

  flashScreen(color = '#fff', alpha = 0.12): void {
    const el = this.flashFx;
    el.style.background = color;
    el.style.opacity = String(alpha);
    el.classList.add('is-on');
    window.setTimeout(() => {
      el.classList.remove('is-on');
      el.style.opacity = '';
    }, 70);
  }
}
