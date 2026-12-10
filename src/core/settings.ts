export type Quality = 'low' | 'medium' | 'high';
export type TouchSetting = 'auto' | 'on' | 'off';

export interface SettingsData {
  sound: boolean;
  music: boolean;
  shake: boolean;
  sensitivity: number;
  aimAssist: number;
  quality: Quality;
  touch: TouchSetting;
}

const STORAGE_KEY = 'deadzone.settings.v1';

const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' &&
  (('ontouchstart' in window) || navigator.maxTouchPoints > 0) &&
  window.matchMedia('(pointer: coarse)').matches;

function defaults(): SettingsData {
  return {
    sound: true,
    music: true,
    shake: true,
    sensitivity: 6,
    aimAssist: 60,
    quality: isTouchDevice() ? 'medium' : 'high',
    touch: 'auto',
  };
}

export class Settings {
  data: SettingsData;
  private listeners = new Set<() => void>();

  constructor() {
    this.data = this.load();
  }

  private load(): SettingsData {
    const base = defaults();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SettingsData>;
      const merged: SettingsData = { ...base, ...parsed };
      // validate
      merged.sensitivity = Math.min(10, Math.max(1, Number(merged.sensitivity) || 6));
      merged.aimAssist = Math.min(100, Math.max(0, Number(merged.aimAssist) || 0));
      if (!['low', 'medium', 'high'].includes(merged.quality)) merged.quality = base.quality;
      if (!['auto', 'on', 'off'].includes(merged.touch)) merged.touch = 'auto';
      merged.sound = Boolean(merged.sound);
      merged.music = Boolean(merged.music);
      merged.shake = Boolean(merged.shake);
      return merged;
    } catch {
      return base;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable */
    }
  }

  set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
    if (this.data[key] === value) return;
    this.data[key] = value;
    this.save();
    this.listeners.forEach((fn) => fn());
  }

  toggle(key: 'sound' | 'music' | 'shake'): void {
    this.set(key, !this.data[key]);
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export interface MetaStats {
  bestScore: number;
  bestWave: number;
  totalKills: number;
  bestTime: number;
}

const STATS_KEY = 'deadzone.stats.v1';

export function loadStats(): MetaStats {
  const base: MetaStats = { bestScore: 0, bestWave: 0, totalKills: 0, bestTime: 0 };
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<MetaStats>;
    return {
      bestScore: Math.max(0, Number(parsed.bestScore) || 0),
      bestWave: Math.max(0, Number(parsed.bestWave) || 0),
      totalKills: Math.max(0, Number(parsed.totalKills) || 0),
      bestTime: Math.max(0, Number(parsed.bestTime) || 0),
    };
  } catch {
    return base;
  }
}

export function saveStats(stats: MetaStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* ignore */
  }
}
