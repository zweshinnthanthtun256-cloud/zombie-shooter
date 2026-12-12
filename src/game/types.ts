export type GamePhase = 'menu' | 'playing' | 'paused' | 'dying' | 'gameover';
export type WavePhase = 'prep' | 'spawning' | 'active' | 'intermission';
export type EnemyType = 'walker' | 'runner' | 'brute' | 'boss';
export type PickupType = 'ammo' | 'medkit';
export type ObstacleKind =
  | 'car'
  | 'wreck'
  | 'container'
  | 'barrier'
  | 'barrel'
  | 'crate'
  | 'sandbag'
  | 'bus';

export interface RunStats {
  score: number;
  kills: number;
  wave: number;
  accuracy: number;
  time: number;
  bestScore: number;
  newBest: boolean;
}

export interface HudState {
  health: number;
  maxHealth: number;
  stamina: number;
  ammo: number;
  magSize: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  wave: number;
  kills: number;
  score: number;
  multiplier: number;
  hostilesRemaining: number;
  waveProgress: number;
  countdown: string;
  countdownVisible: boolean;
  phase: WavePhase;
  coins: number;
  weaponName: string;
  weaponId: string;
  dayPhase: string;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface FireLight {
  x: number;
  y: number;
  radius: number;
  seed: number;
}

export interface LampLight {
  x: number;
  y: number;
  radius: number;
  warm: boolean;
}
