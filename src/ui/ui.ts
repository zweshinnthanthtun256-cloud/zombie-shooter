import type { AudioManager } from '../core/audio';
import { Settings, loadStats, type MetaStats } from '../core/settings';
import { formatScore, formatTime } from '../core/utils';
import type { HudState, RunStats } from '../game/types';
import { AMMO_RESERVE_CAP, Arsenal, UPGRADE_INFO, WEAPONS, type UpgradeCategory, type WeaponDefinition, type WeaponId } from '../game/arsenal';

export interface UIActions {
  play: () => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  menu: () => void;
  selectWeapon: (id: WeaponId, refill?: boolean) => void;
  weaponUpgraded: (id: WeaponId) => void;
  buyAmmo: (id: WeaponId) => void;
  continueMap: () => void;
}

const noop = (): void => undefined;

export class UI {
  actions: UIActions = {
    play: noop,
    pause: noop,
    resume: noop,
    restart: noop,
    menu: noop,
    selectWeapon: () => undefined,
    weaponUpgraded: () => undefined,
    buyAmmo: () => undefined,
    continueMap: noop,
  };

  readonly settings: Settings;
  private readonly audio: AudioManager;
  private readonly arsenal: Arsenal;
  private readonly hud: HTMLElement;
  private readonly menuScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly gameoverScreen: HTMLElement;
  private readonly shopScreen: HTMLElement;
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
  private shopSelection: WeaponId = 'pistol';
  private shopReturn: 'menu' | 'paused' = 'menu';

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
    coins: -1,
    weaponName: '',
    weaponId: '',
    ammoWeaponId: '',
    dayPhase: '',
    hostiles: -1,
    waveProgress: -1,
    countdown: '',
    countdownVisible: false,
    magSize: -1,
  };

  constructor(settings: Settings, audio: AudioManager, arsenal: Arsenal) {
    this.settings = settings;
    this.audio = audio;
    this.arsenal = arsenal;

    this.hud = this.q('#hud');
    this.menuScreen = this.q('#screen-menu');
    this.pauseScreen = this.q('#screen-pause');
    this.gameoverScreen = this.q('#screen-gameover');
    this.shopScreen = this.q('#screen-shop');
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
    this.q('#btn-shop').addEventListener('click', () => this.openShop());
    this.q('#btn-pause-shop').addEventListener('click', () => this.openShop());
    this.q('#btn-shop-close').addEventListener('click', () => this.closeShop());
    this.q('#btn-map').addEventListener('click', () => this.toggleMap());
    this.q('#btn-map-continue').addEventListener('click', () => this.actions.continueMap());
    this.q('#btn-pause').addEventListener('click', () => this.actions.pause());
    this.q('#btn-resume').addEventListener('click', () => this.actions.resume());
    this.q('#btn-pause-restart').addEventListener('click', () => this.actions.restart());
    this.q('#btn-pause-menu').addEventListener('click', () => this.actions.menu());
    this.q('#btn-pause-settings').addEventListener('click', () => this.openSettings());
    this.q('#btn-retry').addEventListener('click', () => this.actions.restart());
    this.q('#btn-go-menu').addEventListener('click', () => this.actions.menu());
    this.q('#shop-list').addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-weapon]');
      if (!target) return;
      this.shopSelection = target.dataset.weapon as WeaponId;
      this.renderShop();
    });
    this.q('#shop-detail').addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-shop-action]');
      if (!target || target.disabled) return;
      const id = this.shopSelection;
      const action = target.dataset.shopAction;
      if (action === 'buy' && this.arsenal.buy(id)) {
        this.actions.selectWeapon(id);
        this.showToast(`${this.arsenal.weapon(id).name.toUpperCase()} ACQUIRED`);
      } else if (action === 'select') {
        this.actions.selectWeapon(id);
      } else if (action === 'upgrade') {
        const category = target.dataset.category as UpgradeCategory;
        if (this.arsenal.upgrade(id, category)) {
          this.actions.weaponUpgraded(id);
          this.showToast(`${UPGRADE_INFO[category].label.toUpperCase()} UPGRADED`);
        } else this.showToast('INSUFFICIENT COINS');
      } else if (action === 'ammo') {
        this.actions.buyAmmo(id);
      }
      this.refreshArsenal();
    });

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

  // ────────────────────────────────────────────────────────────── weapon arsenal

  toggleMap(): void {
    const map = this.q('#hud-map');
    const open = !map.classList.contains('is-open');
    map.classList.toggle('is-open', open);
    map.style.transition = 'none';
    map.style.opacity = open ? '1' : '0';
    map.style.visibility = open ? 'visible' : 'hidden';
    map.style.transform = open ? 'none' : 'translateY(-8px) scale(.98)';
    map.setAttribute('aria-hidden', String(!open));
    this.q('#btn-map').setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('is-map-open', open);
  }

  private hideMap(): void {
    const map = this.q('#hud-map');
    map.classList.remove('is-open');
    map.style.opacity = '0';
    map.style.visibility = 'hidden';
    map.style.transform = 'translateY(-8px) scale(.98)';
    map.setAttribute('aria-hidden', 'true');
    this.q('#btn-map').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('is-map-open');
  }

  openShop(): void {
    this.shopReturn = this.pauseScreen.classList.contains('is-active') ? 'paused' : 'menu';
    this.closeSettings();
    this.closeHowTo();
    this.hideScreens();
    this.shopSelection = this.arsenal.data.selected;
    this.shopScreen.classList.add('is-active');
    this.shopScreen.setAttribute('aria-hidden', 'false');
    this.playingState = false;
    this.setBodyState(this.shopReturn === 'paused' ? 'paused' : 'menu');
    this.updateTouchActive();
    this.refreshArsenal();
    this.q<HTMLButtonElement>('#btn-shop-close').focus({ preventScroll: true });
  }

  closeShop(restore = true): void {
    if (!this.shopScreen.classList.contains('is-active')) return;
    this.shopScreen.classList.remove('is-active');
    this.shopScreen.setAttribute('aria-hidden', 'true');
    if (!restore) return;
    const screen = this.shopReturn === 'paused' ? this.pauseScreen : this.menuScreen;
    screen.classList.add('is-active');
    screen.setAttribute('aria-hidden', 'false');
    if (this.shopReturn === 'paused') this.hud.classList.add('is-visible');
    this.setBodyState(this.shopReturn);
    this.updateTouchActive();
  }

  refreshArsenal(): void {
    document.querySelectorAll<HTMLElement>('[data-coins]').forEach((el) => {
      el.textContent = this.arsenal.data.coins.toLocaleString('en-US');
    });
    const weaponLabel = document.querySelector<HTMLElement>('#hud-weapon-name');
    if (weaponLabel) weaponLabel.textContent = this.arsenal.selectedWeapon.name.toUpperCase();
    const caliber = document.querySelector<HTMLElement>('#hud-ammo-caliber');
    if (caliber) caliber.textContent = this.arsenal.selectedWeapon.caliber;
    if (this.shopScreen.classList.contains('is-active')) this.renderShop();
  }

  private weaponIllustration(weapon: WeaponDefinition): string {
    const accent = weapon.accent;
    const barrel = weapon.id === 'pistol' ? '126' : weapon.id === 'shotgun' ? '176' : weapon.id === 'sniper' ? '190' : weapon.id === 'carbine' ? '174' : '164';
    const stock = weapon.id === 'pistol' ? '' : '<path d="M37 39H14L5 33v18l10-6h22" fill="#252a28" stroke="#66705d" stroke-width="2"/>';
    const specialDetail = weapon.id === 'laser'
      ? '<path d="M54 30h32v3H54zM132 35h33" stroke="#54cfff" stroke-width="2"/><circle cx="145" cy="39" r="5" fill="#54cfff" opacity=".8"/>'
      : weapon.id === 'flame'
        ? '<path d="M53 28h25v4H53zM62 50h20v7H62z" fill="#60341d" stroke="#ff8b38" stroke-width="1.5"/><path d="M166 39h18" stroke="#ff8b38" stroke-width="3"/>'
        : '';
    const magazine = weapon.id === 'pistol'
      ? '<path d="M67 52h15l-2 17H68z" fill="#171b1b" stroke="#596154" stroke-width="2"/>'
      : weapon.id === 'shotgun'
        ? '<path d="M86 50h14v22H88z" fill="#171b1b" stroke="#596154" stroke-width="2"/>'
        : '<path d="M78 49h17l-3 24H81z" fill="#171b1b" stroke="#596154" stroke-width="2"/>';
    return `<svg class="weapon-art" viewBox="0 0 220 86" role="img" aria-label="${weapon.name} weapon illustration"><path d="M15 67h190" stroke="rgba(255,255,255,.1)"/><path d="M${weapon.id === 'pistol' ? 45 : 28} 35h${barrel}v8H${weapon.id === 'pistol' ? 45 : 28}z" fill="#333a37" stroke="#87907c" stroke-width="2"/><path d="M${barrel} 37h${weapon.id === 'pistol' ? 35 : 25}v4h-${weapon.id === 'pistol' ? 35 : 25}z" fill="#111515"/><path d="M43 32h57v20H43z" rx="3" fill="#282f2c" stroke="#66705d" stroke-width="2"/>${stock}${magazine}<path d="M49 35h26v4H49z" fill="${accent}" opacity=".8"/><path d="M105 34h18v5h-18" fill="#151918"/><circle cx="58" cy="42" r="2" fill="${accent}"/><path d="M120 32h19v4h-19z" fill="#151918" opacity=".8"/>${specialDetail}</svg>`;
  }

  private formatWeaponStat(category: UpgradeCategory, value: number): string {
    if (category === 'damage') return `${Math.round(value)} DMG`;
    if (category === 'fireRate') return `${(60 / value).toFixed(0)} RPM`;
    if (category === 'magazine') return `${Math.round(value)} ROUNDS`;
    if (category === 'reload' || category === 'recharge') return `${value.toFixed(2)} SEC`;
    if (category === 'capacity') return `${Math.round(value)} UNITS`;
    if (category === 'penetration') return `${Math.round(value)} TARGETS`;
    if (category === 'range') return `${Math.round(value)} M`;
    if (category === 'burnDuration') return `${value.toFixed(1)} SEC`;
    if (category === 'efficiency') return `${Math.round((1 - value) * 100)}% LESS FUEL`;
    return `${(value * 57.3 * 2).toFixed(1)}° SPREAD`;
  }

  private renderShop(): void {
    const list = this.q('#shop-list');
    const detail = this.q('#shop-detail');
    list.innerHTML = WEAPONS.map((weapon) => {
      const owned = this.arsenal.isOwned(weapon.id);
      const selected = this.shopSelection === weapon.id;
      const state = owned ? (this.arsenal.data.selected === weapon.id ? 'EQUIPPED' : 'OWNED') : `${weapon.price.toLocaleString('en-US')} ¢`;
      return `<button class="shop-card${selected ? ' is-selected' : ''}" type="button" data-weapon="${weapon.id}" aria-pressed="${selected}">
        <span class="shop-card__art">${this.weaponIllustration(weapon)}</span><span class="shop-card__copy"><small>${weapon.role}</small><b>${weapon.name}</b></span><span class="shop-card__state${owned ? ' is-owned' : ''}">${state}</span>
      </button>`;
    }).join('');

    const weapon = this.arsenal.weapon(this.shopSelection);
    const owned = this.arsenal.isOwned(weapon.id);
    const stats = this.arsenal.stats(weapon.id);
    const ammo = this.arsenal.ammoLoadout(weapon.id);
    const ammoCost = this.arsenal.ammoCost(weapon.id);
    const ammoCrate = Math.min(stats.magazine * 3, AMMO_RESERVE_CAP - ammo.reserve);
    const ammoButtonText = !owned ? 'WEAPON REQUIRED' : ammoCrate <= 0 ? 'RESERVE FULL' : this.arsenal.data.coins < ammoCost ? 'INSUFFICIENT COINS' : `RESTOCK · ${ammoCost} ¢`;
    const action = !owned
      ? `<button class="arsenal-action" type="button" data-shop-action="buy" ${this.arsenal.data.coins < weapon.price ? 'disabled' : ''}>${this.arsenal.data.coins < weapon.price ? 'NOT ENOUGH COINS' : `BUY · ${weapon.price.toLocaleString('en-US')} ¢`}</button>`
      : this.arsenal.data.selected === weapon.id
        ? '<button class="arsenal-action is-equipped" type="button" disabled>✓ CURRENTLY EQUIPPED</button>'
        : '<button class="arsenal-action" type="button" data-shop-action="select">EQUIP WEAPON</button>';
    const currentStats: Array<[string, string]> = weapon.id === 'laser'
      ? [['DAMAGE', `${stats.damage} / BOLT`], ['RATE OF FIRE', `${(60 / stats.interval).toFixed(0)} RPM`], ['CAPACITY', `${stats.magazine} ENERGY`], ['PENETRATION', `${stats.penetration} TARGETS`], ['RECHARGE', `${stats.recharge.toFixed(2)} SEC FULL`]]
      : weapon.id === 'flame'
        ? [['DAMAGE', `${stats.damage} / TICK`], ['RATE OF FIRE', `${(60 / stats.interval).toFixed(0)} TICKS / MIN`], ['FUEL', `${stats.magazine} / ${ammo.reserve}`], ['RANGE', `${stats.range} UNITS`], ['BURN', `${stats.burnDuration.toFixed(1)} SEC`]]
        : [['DAMAGE', `${stats.damage}${stats.pellets > 1 ? ` × ${stats.pellets} PELLETS` : ''}`], ['RATE OF FIRE', `${(60 / stats.interval).toFixed(0)} RPM`], ['MAGAZINE', `${stats.magazine} ROUNDS`], ['RELOAD', `${stats.reload.toFixed(2)} SEC`], ['SPREAD', `${(stats.spread * 57.3 * 2).toFixed(1)}°`]];
    const upgradeRows = this.arsenal.upgradeCategories(weapon.id).map((category) => {
      const level = this.arsenal.level(weapon.id, category);
      const cost = this.arsenal.upgradeCost(weapon.id, category);
      const next = this.arsenal.stats(weapon.id);
      let preview = next;
      if (owned && level < 5) {
        const saved = this.arsenal.data.upgrades[weapon.id][category];
        this.arsenal.data.upgrades[weapon.id][category] = saved + 1;
        preview = this.arsenal.stats(weapon.id);
        this.arsenal.data.upgrades[weapon.id][category] = saved;
      }
      const statKey = category === 'fireRate' ? 'interval' : category === 'magazine' || category === 'capacity' ? 'magazine' : category === 'reload' ? 'reload' : category === 'recharge' ? 'recharge' : category === 'accuracy' ? 'spread' : category === 'penetration' ? 'penetration' : category === 'range' ? 'range' : category === 'burnDuration' ? 'burnDuration' : category === 'efficiency' ? 'efficiency' : 'damage';
      const before = Number(next[statKey]);
      const after = Number(preview[statKey]);
      const previewText = level >= 5 ? 'MAX LEVEL' : `${this.formatWeaponStat(category, before)}  →  ${this.formatWeaponStat(category, after)}`;
      const disabled = !owned || level >= 5 || this.arsenal.data.coins < cost;
      return `<article class="upgrade-row"><div class="upgrade-row__copy"><div><b>${UPGRADE_INFO[category].label}</b><span>LV ${level} <i>→</i> ${Math.min(5, level + 1)}</span></div><small>${UPGRADE_INFO[category].detail}</small><em>${previewText}</em></div><button class="upgrade-btn" type="button" data-shop-action="upgrade" data-category="${category}" ${disabled ? 'disabled' : ''}>${level >= 5 ? 'MAXED' : `UPGRADE<br><b>${cost} ¢</b>`}</button></article>`;
    }).join('');
    const ammoMarket = weapon.id === 'laser'
      ? `<div class="ammo-market ammo-market--energy"><div><span class="eyebrow">// ENERGY SYSTEM</span><b>${Math.round((ammo.loaded / Math.max(1, stats.magazine)) * 100)}% CHARGED</b><small>AUTO-RECHARGES · ${stats.recharge.toFixed(2)} SEC / UNIT</small></div><span class="ammo-market__badge">∞</span></div>`
      : `<div class="ammo-market"><div><span class="eyebrow">// ${weapon.id === 'flame' ? 'FUEL SUPPLY' : 'FIELD AMMUNITION'}</span><b>${ammo.loaded} ${weapon.id === 'flame' ? 'FUEL' : 'LOADED'} <i>·</i> ${ammo.reserve} ${weapon.id === 'flame' ? 'RESERVE' : 'RESERVE'}</b><small>CRATE ADDS UP TO ${stats.magazine * 3} ${weapon.id === 'flame' ? 'FUEL' : 'ROUNDS'}</small></div><button class="ammo-buy" type="button" data-shop-action="ammo" ${!owned || ammoCrate <= 0 || this.arsenal.data.coins < ammoCost ? 'disabled' : ''}>${ammoButtonText}</button></div>`;
    detail.innerHTML = `<div class="weapon-detail__hero" style="--weapon-accent:${weapon.accent}"><div class="weapon-detail__art">${this.weaponIllustration(weapon)}</div><div class="weapon-detail__title"><span class="eyebrow">${weapon.role}</span><h3>${weapon.name}</h3><span>${weapon.caliber} · ${weapon.pellets > 1 ? `${weapon.pellets} PELLET LOAD` : weapon.special === 'laser' ? 'PIERCING ENERGY BOLT' : weapon.special === 'flame' ? 'CONTINUOUS AREA STREAM' : 'SINGLE PROJECTILE'}</span><p>${weapon.description ?? 'Field proven weapon platform for surviving hostile encounters.'}</p></div></div>
      <div class="weapon-stat-grid">${currentStats.map(([label, value]) => `<div><small>${label}</small><b>${value}</b></div>`).join('')}</div>
      <div class="weapon-detail__action">${action}</div>
      ${ammoMarket}
      <div class="upgrade-heading"><div><span class="eyebrow">// WEAPON MODIFICATIONS</span><h4>UPGRADE TREE</h4></div><small>5 LEVELS EACH</small></div>
      <div class="upgrade-list">${upgradeRows}</div>`;
  }

  // ────────────────────────────────────────────────────────────── stats

  syncStats(): void {
    this.meta = loadStats();
    this.q('#menu-best').textContent = formatScore(this.meta.bestScore);
    this.q('#menu-wave').textContent = String(Math.max(1, this.meta.bestWave)).padStart(2, '0');
    this.q('#menu-kills').textContent = this.meta.totalKills.toLocaleString('en-US');
    this.refreshArsenal();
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
    [this.menuScreen, this.pauseScreen, this.gameoverScreen, this.shopScreen, this.q('#screen-map-complete')].forEach((el) => {
      el.classList.remove('is-active');
      el.setAttribute('aria-hidden', 'true');
    });
  }

  showMenu(): void {
    this.playingState = false;
    this.hideScreens();
    this.hideMap();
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
    this.hideMap();
    this.hud.classList.add('is-visible');
    this.hud.setAttribute('aria-hidden', 'false');
    this.setStateMachine('playing');
    this.resetHudCache();
    this.updateTouchActive();
    this.closeAllModals();
  }

  showMapCompleted(score: number, earnedCoins: number, nextMap: string, difficulty: string): void {
    this.playingState = false;
    this.updateTouchActive();
    this.q('#map-complete-score').textContent = score.toLocaleString('en-US');
    this.q('#map-complete-coins').textContent = `+${earnedCoins.toLocaleString('en-US')} ¢`;
    this.q('#map-complete-name').textContent = nextMap;
    this.q('#map-complete-difficulty').textContent = difficulty;
    const screen = this.q('#screen-map-complete');
    screen.classList.add('is-active');
    screen.setAttribute('aria-hidden', 'false');
    this.setBodyState('paused');
  }

  closeMapCompleted(): void {
    const screen = this.q('#screen-map-complete');
    screen.classList.remove('is-active');
    screen.setAttribute('aria-hidden', 'true');
    this.playingState = true;
    this.setBodyState('playing');
    this.updateTouchActive();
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
    this.closeShop(false);
  }

  closeTopOverlay(): boolean {
    if (this.q('#screen-map-complete').classList.contains('is-active')) return true;
    if (this.shopScreen.classList.contains('is-active')) {
      this.closeShop();
      return true;
    }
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
      this.howtoModal.classList.contains('is-open') ||
      this.shopScreen.classList.contains('is-active') ||
      this.q('#screen-map-complete').classList.contains('is-active')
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
      coins: -1,
      weaponName: '',
      weaponId: '',
      ammoWeaponId: '',
      dayPhase: '',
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

    if (h.coins !== c.coins) {
      c.coins = h.coins;
      document.querySelectorAll<HTMLElement>('[data-coins]').forEach((el) => {
        el.textContent = h.coins.toLocaleString('en-US');
      });
      if (this.shopScreen.classList.contains('is-active')) this.renderShop();
    }
    if (h.weaponName !== c.weaponName || h.weaponId !== c.weaponId) {
      c.weaponName = h.weaponName;
      c.weaponId = h.weaponId;
      this.q('#hud-weapon-name').textContent = h.weaponName.toUpperCase();
      const weapon = this.arsenal.weapon(h.weaponId as WeaponId);
      this.q('#hud-ammo-caliber').textContent = weapon.caliber;
      this.q('#hud-weapon-mark').textContent = ({ pistol: 'P', rifle: 'AR', shotgun: 'SG', smg: 'SM', sniper: 'S', carbine: 'MK', laser: '⚡', flame: 'FL' } as Record<string, string>)[h.weaponId] ?? 'P';
      this.q('#hud-ammo-panel').dataset.weaponId = h.weaponId;
      this.q('#hud-reload-label').textContent = h.reloading
        ? h.weaponId === 'laser' ? 'RECHARGING' : h.weaponId === 'flame' ? 'REFUELING' : 'RELOADING'
        : h.weaponId === 'laser' ? 'RECHARGE' : h.weaponId === 'flame' ? 'REFUEL' : 'RELOAD';
    }
    if (h.dayPhase !== c.dayPhase) {
      c.dayPhase = h.dayPhase;
      this.q('#hud-day-phase').textContent = h.dayPhase;
      this.q('#hud-cycle').dataset.phase = h.dayPhase.toLowerCase();
    }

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

    if (h.ammo !== c.ammo || h.reserve !== c.reserve || h.magSize !== c.magSize || h.weaponId !== c.ammoWeaponId) {
      const ammoChanged = h.ammo !== c.ammo;
      c.ammo = h.ammo;
      c.reserve = h.reserve;
      c.magSize = h.magSize;
      c.ammoWeaponId = h.weaponId;
      const panel = this.q('#hud-ammo-panel');
      const laser = h.weaponId === 'laser';
      const ammoValue = laser ? `${Math.round((h.ammo / Math.max(1, h.magSize)) * 100)}%` : String(h.ammo);
      this.q('#hud-ammo').textContent = ammoValue;
      this.q('#hud-reserve').textContent = laser ? 'ENERGY' : String(h.reserve);
      panel.classList.toggle('is-energy', laser);
      panel.classList.toggle('is-fuel', h.weaponId === 'flame');
      panel.classList.toggle('is-empty', h.ammo === 0);
      this.q('#hud-ammo').classList.toggle('is-low', h.ammo <= Math.max(2, Math.floor(h.magSize * 0.25)));
      this.renderPips(h.ammo, h.magSize, h.weaponId);
      if (ammoChanged) {
        const el = this.q('#hud-ammo');
        el.classList.add('is-bumped');
        window.setTimeout(() => el.classList.remove('is-bumped'), 110);
      }
    }

    if (h.reloading !== c.reloading) {
      c.reloading = h.reloading;
      this.q('#hud-ammo-panel').classList.toggle('is-reloading', h.reloading);
      this.q('#hud-reload-label').textContent = h.reloading
        ? h.weaponId === 'laser' ? 'RECHARGING' : h.weaponId === 'flame' ? 'REFUELING' : 'RELOADING'
        : h.weaponId === 'laser' ? 'RECHARGE' : h.weaponId === 'flame' ? 'REFUEL' : 'RELOAD';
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

  private renderPips(ammo: number, magSize: number, weaponId: string): void {
    const container = this.q('#hud-ammo-pips');
    container.hidden = weaponId === 'laser' || weaponId === 'flame';
    const displaySize = Math.min(32, magSize);
    if (weaponId === 'laser' || weaponId === 'flame') return;
    if (container.children.length !== displaySize) {
      container.innerHTML = '';
      for (let i = 0; i < displaySize; i++) container.appendChild(document.createElement('i'));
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
