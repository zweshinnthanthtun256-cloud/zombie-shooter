export type WeaponId = 'pistol' | 'rifle' | 'shotgun' | 'smg' | 'sniper' | 'carbine';
export type UpgradeCategory = 'damage' | 'fireRate' | 'magazine' | 'reload' | 'accuracy';

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  role: string;
  price: number;
  damage: number;
  interval: number;
  magazine: number;
  reload: number;
  spread: number;
  pellets: number;
  projectileSpeed: number;
  caliber: string;
  accent: string;
}

export interface WeaponUpgrades {
  damage: number;
  fireRate: number;
  magazine: number;
  reload: number;
  accuracy: number;
}

export interface AmmoLoadout {
  loaded: number;
  reserve: number;
}

export interface ArsenalSave {
  coins: number;
  owned: WeaponId[];
  selected: WeaponId;
  upgrades: Record<WeaponId, WeaponUpgrades>;
  ammo: Record<WeaponId, AmmoLoadout>;
}

export interface WeaponStats {
  damage: number;
  interval: number;
  magazine: number;
  reload: number;
  spread: number;
  pellets: number;
  projectileSpeed: number;
}

export const WEAPONS: WeaponDefinition[] = [
  { id: 'pistol', name: 'Pistol', role: 'SIDEARM · BALANCED', price: 0, damage: 40, interval: 0.34, magazine: 12, reload: 1.25, spread: 0.018, pellets: 1, projectileSpeed: 1750, caliber: '9MM', accent: '#ffb03a' },
  { id: 'rifle', name: 'Assault Rifle', role: 'ASSAULT · CONTROLLED BURST', price: 500, damage: 29, interval: 0.115, magazine: 30, reload: 1.7, spread: 0.034, pellets: 1, projectileSpeed: 1950, caliber: '5.56', accent: '#a7b67a' },
  { id: 'shotgun', name: 'Shotgun', role: 'BREACH · CLOSE QUARTERS', price: 800, damage: 18, interval: 0.72, magazine: 6, reload: 2.05, spread: 0.205, pellets: 7, projectileSpeed: 1480, caliber: '12 GA', accent: '#ff7845' },
  { id: 'smg', name: 'SMG', role: 'COMPACT · HIGH CYCLIC RATE', price: 1000, damage: 17, interval: 0.075, magazine: 32, reload: 1.45, spread: 0.064, pellets: 1, projectileSpeed: 1820, caliber: '9MM', accent: '#ffcf7a' },
  { id: 'sniper', name: 'Sniper Rifle', role: 'PRECISION · LONG RANGE', price: 1500, damage: 115, interval: 0.92, magazine: 5, reload: 2.3, spread: 0.004, pellets: 1, projectileSpeed: 2600, caliber: '.308', accent: '#d8e2d0' },
  { id: 'carbine', name: 'MK18 Carbine', role: 'MODERN · RAIL PLATFORM', price: 1800, damage: 34, interval: 0.102, magazine: 30, reload: 1.48, spread: 0.018, pellets: 1, projectileSpeed: 2250, caliber: '5.56', accent: '#78d6c6' },
];

export const UPGRADE_INFO: Record<UpgradeCategory, { label: string; detail: string }> = {
  damage: { label: 'Damage', detail: 'Increase damage per projectile.' },
  fireRate: { label: 'Fire Rate', detail: 'Reduce the delay between shots.' },
  magazine: { label: 'Magazine Capacity', detail: 'Carry more rounds before reloading.' },
  reload: { label: 'Reload Speed', detail: 'Spend less time changing magazines.' },
  accuracy: { label: 'Accuracy', detail: 'Reduce spread while firing.' },
};

const STORE_KEY = 'deadzone.arsenal.v1';
const CATEGORIES: UpgradeCategory[] = ['damage', 'fireRate', 'magazine', 'reload', 'accuracy'];
const freshUpgrades = (): Record<WeaponId, WeaponUpgrades> => ({
  pistol: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
  rifle: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
  shotgun: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
  smg: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
  sniper: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
  carbine: { damage: 0, fireRate: 0, magazine: 0, reload: 0, accuracy: 0 },
});
const freshAmmo = (): Record<WeaponId, AmmoLoadout> => Object.fromEntries(
  WEAPONS.map((weapon) => [weapon.id, weapon.id === 'pistol'
    ? { loaded: weapon.magazine, reserve: weapon.magazine * 4 }
    : { loaded: 0, reserve: 0 }]),
) as Record<WeaponId, AmmoLoadout>;

export const AMMO_RESERVE_CAP = 240;

export class Arsenal {
  data: ArsenalSave;

  constructor() {
    this.data = this.load();
  }

  private load(): ArsenalSave {
    const base: ArsenalSave = { coins: 0, owned: ['pistol'], selected: 'pistol', upgrades: freshUpgrades(), ammo: freshAmmo() };
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<ArsenalSave>;
      const validIds = WEAPONS.map((weapon) => weapon.id);
      const owned: WeaponId[] = Array.isArray(parsed.owned) ? parsed.owned.filter((id): id is WeaponId => validIds.includes(id as WeaponId)) : ['pistol'];
      if (!owned.includes('pistol')) owned.unshift('pistol');
      const upgrades = freshUpgrades();
      for (const id of validIds) {
        const source = parsed.upgrades?.[id];
        if (!source) continue;
        for (const category of CATEGORIES) upgrades[id][category] = Math.max(0, Math.min(5, Math.floor(Number(source[category]) || 0)));
      }
      const selected = validIds.includes(parsed.selected as WeaponId) && owned.includes(parsed.selected as WeaponId)
        ? parsed.selected as WeaponId : 'pistol';
      const ammo = freshAmmo();
      for (const id of validIds) {
        const saved = parsed.ammo?.[id];
        const baseMagazine = this.weapon(id).magazine;
        const magazine = baseMagazine + upgrades[id].magazine * (baseMagazine < 10 ? 1 : 3);
        if (!saved) {
          if (owned.includes(id) && id !== 'pistol') ammo[id] = { loaded: magazine, reserve: magazine * 4 };
          continue;
        }
        ammo[id] = {
          loaded: Math.max(0, Math.min(magazine, Math.floor(Number(saved.loaded) || 0))),
          reserve: Math.max(0, Math.min(AMMO_RESERVE_CAP, Math.floor(Number(saved.reserve) || 0))),
        };
      }
      return { coins: Math.max(0, Math.floor(Number(parsed.coins) || 0)), owned, selected, upgrades, ammo };
    } catch {
      return base;
    }
  }

  save(): void {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); } catch { /* storage unavailable */ }
  }

  get selectedWeapon(): WeaponDefinition {
    return WEAPONS.find((weapon) => weapon.id === this.data.selected) ?? WEAPONS[0];
  }

  isOwned(id: WeaponId): boolean { return this.data.owned.includes(id); }
  level(id: WeaponId, category: UpgradeCategory): number { return this.data.upgrades[id][category]; }
  weapon(id: WeaponId): WeaponDefinition { return WEAPONS.find((weapon) => weapon.id === id) ?? WEAPONS[0]; }
  ammoLoadout(id: WeaponId): AmmoLoadout { return this.data.ammo[id]; }

  setAmmoLoadout(id: WeaponId, loaded: number, reserve: number): void {
    this.data.ammo[id] = {
      loaded: Math.max(0, Math.min(this.stats(id).magazine, Math.floor(loaded))),
      reserve: Math.max(0, Math.min(AMMO_RESERVE_CAP, Math.floor(reserve))),
    };
    this.save();
  }

  ammoCost(id: WeaponId): number { return Math.max(40, Math.ceil(this.stats(id).magazine * 1.5)); }

  buyAmmo(id: WeaponId): boolean {
    const cost = this.ammoCost(id);
    const loadout = this.data.ammo[id];
    if (!this.isOwned(id) || this.data.coins < cost || loadout.reserve >= AMMO_RESERVE_CAP) return false;
    const supply = Math.min(this.stats(id).magazine * 3, AMMO_RESERVE_CAP - loadout.reserve);
    this.data.coins -= cost;
    loadout.reserve += supply;
    this.save();
    return true;
  }

  stats(id: WeaponId): WeaponStats {
    const base = this.weapon(id);
    const levels = this.data.upgrades[id];
    return {
      damage: Math.round(base.damage * (1 + levels.damage * 0.12)),
      interval: base.interval * Math.pow(0.92, levels.fireRate),
      magazine: base.magazine + levels.magazine * (base.magazine < 10 ? 1 : 3),
      reload: base.reload * Math.pow(0.91, levels.reload),
      spread: base.spread * Math.pow(0.88, levels.accuracy),
      pellets: base.pellets,
      projectileSpeed: base.projectileSpeed,
    };
  }

  upgradeCost(id: WeaponId, category: UpgradeCategory): number {
    const level = this.level(id, category);
    return level >= 5 ? 0 : 100 + (level + 1) * 100 + Math.round(this.weapon(id).price * 0.04);
  }

  buy(id: WeaponId): boolean {
    const weapon = this.weapon(id);
    if (this.isOwned(id) || this.data.coins < weapon.price) return false;
    this.data.coins -= weapon.price;
    this.data.owned.push(id);
    this.data.selected = id;
    const magazine = this.stats(id).magazine;
    this.data.ammo[id] = { loaded: magazine, reserve: magazine * 4 };
    this.save();
    return true;
  }

  select(id: WeaponId): boolean {
    if (!this.isOwned(id)) return false;
    this.data.selected = id;
    this.save();
    return true;
  }

  upgrade(id: WeaponId, category: UpgradeCategory): boolean {
    const cost = this.upgradeCost(id, category);
    if (!this.isOwned(id) || cost <= 0 || this.data.coins < cost) return false;
    this.data.coins -= cost;
    this.data.upgrades[id][category]++;
    this.save();
    return true;
  }

  earn(amount: number): void {
    this.data.coins += Math.max(0, Math.floor(amount));
    this.save();
  }
}
