import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = 'artifacts';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const log = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function hook(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push('console: ' + msg.text());
  });
  page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
  return errors;
}

// ────────────────────────────────────────────── desktop
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = await hook(page);
  await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/01-menu-desktop.png` });

  const state = await page.evaluate(() => {
    const dz = window.__deadZone;
    return {
      hasGame: !!dz?.game,
      phase: dz?.game?.phase,
      bodyClass: document.body.className,
      font: getComputedStyle(document.querySelector('.logo__text')).fontFamily,
    };
  });
  log('desktop boot', state.hasGame && state.phase === 'menu', JSON.stringify(state));

  await page.click('#btn-play');
  await page.waitForTimeout(900);
  const playState = await page.evaluate(() => {
    const dz = window.__deadZone;
    return {
      phase: dz.game.phase,
      body: document.body.className,
      hudVisible: document.querySelector('#hud').classList.contains('is-visible'),
      menuHidden: !document.querySelector('#screen-menu').classList.contains('is-active'),
      health: dz.game.player.health,
      ammo: dz.game.player.ammo,
      wave: dz.game.wave,
    };
  });
  log(
    'start run',
    playState.phase === 'playing' && playState.hudVisible && playState.menuHidden,
    JSON.stringify(playState),
  );
  await page.screenshot({ path: `${OUT}/02-gameplay-desktop.png` });

  // Movement
  const before = await page.evaluate(() => {
    const p = window.__deadZone.game.player;
    return { x: p.x, y: p.y };
  });
  await page.keyboard.down('d');
  await page.waitForTimeout(500);
  await page.keyboard.up('d');
  const after = await page.evaluate(() => {
    const p = window.__deadZone.game.player;
    return { x: p.x, y: p.y };
  });
  log('WASD movement', after.x - before.x > 20, `dx=${(after.x - before.x).toFixed(1)}`);

  // Shooting
  await page.mouse.move(900, 400);
  const ammoBefore = await page.evaluate(() => window.__deadZone.game.player.ammo);
  await page.mouse.down();
  await page.waitForTimeout(420);
  await page.mouse.up();
  await page.waitForTimeout(150);
  const shoot = await page.evaluate(() => {
    const g = window.__deadZone.game;
    return { ammo: g.player.ammo, fired: g.shotsFired, bullets: g.bullets.length };
  });
  log(
    'shooting consumes ammo',
    shoot.ammo < ammoBefore && shoot.fired > 0,
    JSON.stringify({ ammoBefore, ...shoot }),
  );
  await page.screenshot({ path: `${OUT}/03-gameplay-firing.png` });

  // Reload
  await page.keyboard.press('r');
  await page.waitForTimeout(120);
  const reloading = await page.evaluate(() => window.__deadZone.game.player.reloading);
  await page.waitForTimeout(1850);
  const reloaded = await page.evaluate(() => {
    const p = window.__deadZone.game.player;
    return { reloading: p.reloading, ammo: p.ammo, mag: p.magSize };
  });
  log('reload flow', reloading && !reloaded.reloading && reloaded.ammo === reloaded.mag, JSON.stringify(reloaded));

  // Pause via ESC
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const paused = await page.evaluate(() => {
    const dz = window.__deadZone;
    return {
      phase: dz.game.phase,
      pauseActive: document.querySelector('#screen-pause').classList.contains('is-active'),
      body: document.body.className,
    };
  });
  log('pause via ESC', paused.phase === 'paused' && paused.pauseActive, JSON.stringify(paused));
  await page.screenshot({ path: `${OUT}/04-pause-desktop.png` });

  await page.click('#btn-resume');
  await page.waitForTimeout(300);
  const resumed = await page.evaluate(() => window.__deadZone.game.phase);
  log('resume', resumed === 'playing', resumed);

  // Zombie damage + death
  const dmg = await page.evaluate(async () => {
    const g = window.__deadZone.game;
    // Skip the prep phase and spawn a target next to the player.
    g.wavePhase = 'active';
    g.spawned = g.quota;
    g.zombies.length = 0;
    g.spawnZombie();
    const z = g.zombies[0];
    z.x = g.player.x + 30;
    z.y = g.player.y;
    const before = g.player.health;
    await new Promise((r) => setTimeout(r, 1500));
    return { before, after: g.player.health, zombies: g.zombies.length };
  });
  log('zombie contact damages player', dmg.after < dmg.before, JSON.stringify(dmg));

  // Force a near-death state and wait for game over screen
  await page.evaluate(() => {
    const g = window.__deadZone.game;
    g.player.health = 1;
    g.player.invuln = 0;
    g.wavePhase = 'active';
    const z = g.zombies[0];
    if (z) {
      z.x = g.player.x + 26;
      z.y = g.player.y;
      z.attackTimer = 0;
    }
  });
  await page.waitForTimeout(3200);
  const over = await page.evaluate(() => {
    const dz = window.__deadZone;
    return {
      phase: dz.game.phase,
      screenActive: document.querySelector('#screen-gameover').classList.contains('is-active'),
      score: document.querySelector('#go-score').textContent,
      body: document.body.className,
    };
  });
  log('game over screen', over.phase === 'gameover' && over.screenActive, JSON.stringify(over));
  await page.screenshot({ path: `${OUT}/05-gameover-desktop.png` });

  await page.click('#btn-retry');
  await page.waitForTimeout(700);
  const retry = await page.evaluate(() => {
    const g = window.__deadZone.game;
    return { phase: g.phase, health: g.player.health, wave: g.wave, score: g.score };
  });
  log('retry restarts cleanly', retry.phase === 'playing' && retry.health === 100 && retry.score === 0, JSON.stringify(retry));

  // Settings modal
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.click('#btn-pause-settings');
  await page.waitForTimeout(350);
  const settingsOpen = await page.evaluate(() => ({
    open: document.querySelector('#modal-settings').classList.contains('is-open'),
    sliders: document.querySelectorAll('#modal-settings input[type=range]').length,
  }));
  log('settings modal opens', settingsOpen.open && settingsOpen.sliders === 2, JSON.stringify(settingsOpen));
  await page.screenshot({ path: `${OUT}/06-settings-desktop.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  log(
    'ESC closes settings without resuming',
    await page.evaluate(() => {
      const dz = window.__deadZone;
      return dz.game.phase === 'paused' && !document.querySelector('#modal-settings').classList.contains('is-open');
    }),
  );

  // Menu
  await page.click('#btn-pause-menu');
  await page.waitForTimeout(500);
  const menuAgain = await page.evaluate(() => ({
    phase: window.__deadZone.game.phase,
    menuActive: document.querySelector('#screen-menu').classList.contains('is-active'),
    hudHidden: !document.querySelector('#hud').classList.contains('is-visible'),
  }));
  log('return to main menu', menuAgain.phase === 'menu' && menuAgain.menuActive && menuAgain.hudHidden, JSON.stringify(menuAgain));

  // How to play modal
  await page.click('#btn-howto');
  await page.waitForTimeout(350);
  const howto = await page.evaluate(() => document.querySelector('#modal-howto').classList.contains('is-open'));
  log('how-to modal opens', howto);
  await page.screenshot({ path: `${OUT}/07-howto-desktop.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // Canvas pixel check (not a black screen)
  const pixels = await page.evaluate(() => {
    const c = document.querySelector('#game-canvas');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, Math.min(400, c.width), Math.min(400, c.height)).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4);
  });
  log('canvas renders content', pixels > 4, `avg=${pixels.toFixed(1)}`);

  log('desktop console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await context.close();
}

// ────────────────────────────────────────────── mobile portrait
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  const errors = await hook(page);
  await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/08-menu-mobile.png` });

  const layout = await page.evaluate(() => ({
    scrollW: document.scrollingElement.scrollWidth,
    innerW: innerWidth,
    touchDetect: document.body.classList.contains('is-touch'),
  }));
  log('mobile no horizontal overflow', layout.scrollW <= layout.innerW + 1, JSON.stringify(layout));

  await page.tap('#btn-play');
  await page.waitForTimeout(900);
  const mobileState = await page.evaluate(() => {
    const g = window.__deadZone.game;
    return {
      isTouch: document.body.classList.contains('is-touch'),
      touchActive: document.querySelector('#touch').classList.contains('is-active'),
      phase: g.phase,
    };
  });
  log(
    'mobile touch controls active',
    mobileState.isTouch && mobileState.touchActive && mobileState.phase === 'playing',
    JSON.stringify(mobileState),
  );
  await page.screenshot({ path: `${OUT}/09-gameplay-mobile.png` });
  const portraitHud = await page.evaluate(() => {
    const box = (selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const wave = box('.hud-wave');
    const vitals = box('.hud-vitals');
    const ammo = box('.hud-ammo');
    const reload = box('#btn-touch-reload');
    return {
      waveHealthGap: Math.round(vitals.top - wave.bottom),
      ammoReloadGap: Math.round(reload.top - ammo.bottom),
    };
  });
  log(
    'portrait HUD panels do not overlap touch controls',
    portraitHud.waveHealthGap >= 0 && portraitHud.ammoReloadGap >= 0,
    JSON.stringify(portraitHud),
  );

  // Joystick drag via mouse pointer
  const box = await page.locator('#joystick').boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const posBefore = await page.evaluate(() => {
    const p = window.__deadZone.game.player;
    return { x: p.x, y: p.y };
  });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 45, start.y, { steps: 5 });
  await page.waitForTimeout(550);
  await page.mouse.up();
  const posAfter = await page.evaluate(() => {
    const p = window.__deadZone.game.player;
    return { x: p.x, y: p.y };
  });
  log(
    'virtual joystick moves player',
    Math.hypot(posAfter.x - posBefore.x, posAfter.y - posBefore.y) > 15,
    `d=${Math.hypot(posAfter.x - posBefore.x, posAfter.y - posBefore.y).toFixed(1)}`,
  );

  // Fire button hold — auto aim
  await page.evaluate(() => {
    const g = window.__deadZone.game;
    g.wavePhase = 'active';
    g.spawned = g.quota;
    g.zombies.length = 0;
    g.spawnZombie();
    const z = g.zombies[0];
    z.x = g.player.x + 130;
    z.y = g.player.y;
  });
  const fireBox = await page.locator('#btn-touch-fire').boundingBox();
  await page.mouse.move(fireBox.x + fireBox.width / 2, fireBox.y + fireBox.height / 2);
  await page.evaluate(() => { window.__deadZone.game.player.aim = 0; });
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  const fireState = await page.evaluate(() => {
    const g = window.__deadZone.game;
    return { fired: g.shotsFired, hits: g.shotsHit, ammo: g.player.ammo };
  });
  log('hold-to-fire follows the current manual aim and hits', fireState.fired > 0 && fireState.hits > 0, JSON.stringify(fireState));
  await page.screenshot({ path: `${OUT}/10-mobile-firing.png` });

  // The right stick changes aim without implicitly firing.
  const zone = await page.locator('#aim-zone').boundingBox();
  const zx = zone.x + zone.width * 0.6;
  const zy = zone.y + zone.height * 0.5;
  const shotsBeforeAim = await page.evaluate(() => window.__deadZone.game.shotsFired);
  await page.mouse.move(zx, zy);
  await page.mouse.down();
  await page.mouse.move(zx + 42, zy, { steps: 4 });
  await page.waitForTimeout(320);
  const manualAim = await page.evaluate(() => ({
    active: window.__deadZone.game.touch.aimActive,
    angle: window.__deadZone.game.touch.aimAngle,
    playerAim: window.__deadZone.game.player.aim,
    shots: window.__deadZone.game.shotsFired,
    stickCenter: (() => { const r = document.querySelector('#aim-stick').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })(),
  }));
  await page.mouse.up();
  log('right-stick aims independently without firing', manualAim.active && Math.abs(manualAim.angle) < 0.1 && Math.abs(manualAim.playerAim) < 0.25 && manualAim.shots === shotsBeforeAim && Math.abs(manualAim.stickCenter.x - zx) < 2 && Math.abs(manualAim.stickCenter.y - zy) < 2, JSON.stringify(manualAim));

  // Three simultaneous touch points: movement, aim, and held fire.
  const moveStart = { x: 52, y: 610 };
  const aimStart = { x: 0.69 * 390, y: 0.55 * 844 };
  const fireRect = await page.locator('#btn-touch-fire').boundingBox();
  const firePoint = { x: fireRect.x + fireRect.width / 2, y: fireRect.y + fireRect.height / 2 };
  const cdp = await context.newCDPSession(page);
  const simultaneousBefore = await page.evaluate(() => ({ x: window.__deadZone.game.player.x, y: window.__deadZone.game.player.y, shots: window.__deadZone.game.shotsFired }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...moveStart, id: 1 }, { ...aimStart, id: 2 }, { ...firePoint, id: 3 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: moveStart.x + 40, y: moveStart.y, id: 1 }, { x: aimStart.x + 36, y: aimStart.y, id: 2 }, { ...firePoint, id: 3 }] });
  await page.waitForTimeout(500);
  const simultaneousAfter = await page.evaluate(() => ({
    x: window.__deadZone.game.player.x, y: window.__deadZone.game.player.y,
    shots: window.__deadZone.game.shotsFired, aiming: window.__deadZone.game.touch.aimActive,
    firing: window.__deadZone.game.touch.fireButton,
  }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  log('multitouch move + aim + continuous fire', simultaneousAfter.aiming && simultaneousAfter.firing && simultaneousAfter.shots > simultaneousBefore.shots && Math.hypot(simultaneousAfter.x - simultaneousBefore.x, simultaneousAfter.y - simultaneousBefore.y) > 10, JSON.stringify({ simultaneousBefore, simultaneousAfter }));

  // Pause tap
  await page.tap('#btn-pause');
  await page.waitForTimeout(400);
  const mobilePause = await page.evaluate(() => ({
    phase: window.__deadZone.game.phase,
    pauseActive: document.querySelector('#screen-pause').classList.contains('is-active'),
    touchActive: document.querySelector('#touch').classList.contains('is-active'),
  }));
  log(
    'mobile pause hides touch controls',
    mobilePause.phase === 'paused' && mobilePause.pauseActive && !mobilePause.touchActive,
    JSON.stringify(mobilePause),
  );
  await page.screenshot({ path: `${OUT}/11-pause-mobile.png` });

  log('mobile console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await context.close();
}

// ────────────────────────────────────────────── mobile landscape
{
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    screen: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = await hook(page);
  await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/12-menu-landscape.png` });
  await page.tap('#btn-play');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/13-gameplay-landscape.png` });
  const fit = await page.evaluate(() => ({
    scrollW: document.scrollingElement.scrollWidth,
    scrollH: document.scrollingElement.scrollHeight,
    innerW: innerWidth,
    innerH: innerHeight,
    hud: document.querySelector('#hud').classList.contains('is-visible'),
  }));
  log(
    'landscape fits viewport',
    fit.scrollW <= fit.innerW + 1 && fit.scrollH <= fit.innerH + 1 && fit.hud,
    JSON.stringify(fit),
  );
  log('landscape console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await context.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
