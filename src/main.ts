import './style.css';
import { AudioManager } from './core/audio';
import { Input } from './core/input';
import { Settings, loadStats } from './core/settings';
import { TouchControls } from './core/touch';
import { Game } from './game/game';
import { Arsenal } from './game/arsenal';
import { UI } from './ui/ui';

const syncVisualViewport = (): void => {
  const viewport = window.visualViewport;
  const width = Math.round(viewport?.width || document.documentElement.clientWidth || window.innerWidth);
  const height = Math.round(viewport?.height || document.documentElement.clientHeight || window.innerHeight);
  document.documentElement.style.setProperty('--app-width', `${width}px`);
  document.documentElement.style.setProperty('--app-height', `${height}px`);
};
syncVisualViewport();
window.addEventListener('resize', syncVisualViewport, { passive: true });
window.addEventListener('orientationchange', syncVisualViewport, { passive: true });
window.visualViewport?.addEventListener('resize', syncVisualViewport, { passive: true });
window.visualViewport?.addEventListener('scroll', syncVisualViewport, { passive: true });

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
const touchRoot = document.querySelector<HTMLElement>('#touch');

if (!canvas || !touchRoot) {
  throw new Error('DEAD ZONE: required DOM nodes are missing');
}

const settings = new Settings();
const audio = new AudioManager(settings);
const arsenal = new Arsenal();
const ui = new UI(settings, audio, arsenal);
const input = new Input(canvas);

// Start the mouse marker slightly above the operative so the first aim is natural.
input.mouse.x = (canvas.clientWidth || window.innerWidth) / 2;
input.mouse.y = (canvas.clientHeight || window.innerHeight) * 0.34;

let game: Game | null = null;
const touch = new TouchControls(touchRoot, {
  onReload: () => game?.reload(),
  onDodge: () => game?.dodge(),
  onSwitchWeapon: () => game?.cycleWeapon(),
});

game = new Game(canvas, ui, settings, audio, input, touch, arsenal);

const activeGame = game;
ui.actions = {
  play: () => activeGame.startRun(),
  pause: () => activeGame.pause(),
  resume: () => activeGame.resume(),
  restart: () => activeGame.startRun(),
  menu: () => activeGame.goToMenu(),
  selectWeapon: (id) => activeGame.selectWeapon(id),
  weaponUpgraded: (id) => activeGame.weaponUpgraded(id),
  buyAmmo: (id) => activeGame.buyAmmo(id),
  continueMap: () => activeGame.continueMap(),
};

// Seed the menu with persisted records and make sure body classes are in sync.
ui.syncStats();
ui.showMenu();

// Audio contexts must be started from a user gesture.
const unlockAudio = (): void => {
  void audio.unlock();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
};
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio);

// Global shortcuts: ESC closes modals first, then toggles pause.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Escape') return;
  if (ui.closeTopOverlay()) {
    event.preventDefault();
    return;
  }
  if (activeGame.phase === 'playing') {
    event.preventDefault();
    activeGame.pause();
  } else if (activeGame.phase === 'paused') {
    event.preventDefault();
    activeGame.resume();
  }
});

// Refresh the cached max-wave display when returning to the tab.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) ui.syncStats();
});

// Persisted stats bootstrapping for the menu header.
const meta = loadStats();
if (meta.bestScore > 0) ui.setMeta(meta);

// Expose a tiny debug handle for smoke tests (harmless in production).
Object.defineProperty(window, '__deadZone', {
  value: { game: activeGame, ui, settings, audio },
  configurable: true,
});
