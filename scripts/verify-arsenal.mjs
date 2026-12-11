import { chromium } from 'playwright-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const failures = [];
const check = (name, condition, detail = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!condition) failures.push(name);
};

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
  await page.click('#btn-shop');
  check('arsenal lists six weapons', await page.locator('.shop-card').count() === 6);
  await page.click('[data-weapon="rifle"]');
  check('insufficient funds prevents purchase', await page.locator('[data-shop-action="buy"]').isDisabled());
  await page.click('[data-weapon="pistol"]');
  check('insufficient funds prevents ammo restock', await page.locator('[data-shop-action="ammo"]').isDisabled());

  await page.evaluate(() => {
    const dz = window.__deadZone;
    dz.game.arsenal.earn(90000);
    dz.ui.refreshArsenal();
  });
  const prices = { rifle: 500, shotgun: 800, smg: 1000, sniper: 1500, carbine: 1800 };
  for (const [id, price] of Object.entries(prices)) {
    await page.click(`[data-weapon="${id}"]`);
    await page.click('[data-shop-action="buy"]');
    const result = await page.evaluate((weaponId) => ({
      owned: window.__deadZone.game.arsenal.isOwned(weaponId),
      selected: window.__deadZone.game.arsenal.data.selected === weaponId,
    }), id);
    check(`purchase/equip ${id} for ${price}`, result.owned && result.selected);
  }
  await page.click('[data-weapon="pistol"]');
  const pistolAmmoBefore = await page.evaluate(() => ({
    coins: window.__deadZone.game.arsenal.data.coins,
    reserve: window.__deadZone.game.arsenal.ammoLoadout('pistol').reserve,
  }));
  await page.click('[data-shop-action="ammo"]');
  const pistolAmmoAfter = await page.evaluate(() => ({
    coins: window.__deadZone.game.arsenal.data.coins,
    reserve: window.__deadZone.game.arsenal.ammoLoadout('pistol').reserve,
  }));
  check('ammo crate deducts coins and stores reserve ammo', pistolAmmoAfter.coins < pistolAmmoBefore.coins && pistolAmmoAfter.reserve === pistolAmmoBefore.reserve + 36);
  await page.click('[data-shop-action="select"]');
  check('purchased reserve ammo is applied when weapon is equipped', await page.evaluate(() => window.__deadZone.game.player.reserve === window.__deadZone.game.arsenal.ammoLoadout('pistol').reserve));

  const categories = ['damage', 'fireRate', 'magazine', 'reload', 'accuracy'];
  const upgradeResults = [];
  for (const id of ['pistol', 'rifle', 'shotgun', 'smg', 'sniper', 'carbine']) {
    await page.click(`[data-weapon="${id}"]`);
    const selected = await page.evaluate((weaponId) => window.__deadZone.game.arsenal.data.selected === weaponId, id);
    if (!selected) await page.click('[data-shop-action="select"]');
    const before = await page.evaluate((weaponId) => window.__deadZone.game.arsenal.stats(weaponId), id);
    for (const category of categories) {
      for (let level = 1; level <= 5; level++) {
        const upgradeButton = page.locator(`[data-shop-action="upgrade"][data-category="${category}"]`);
        if (await upgradeButton.isDisabled()) throw new Error(`Disabled ${id}/${category} at level ${level}`);
        await upgradeButton.click();
      }
    }
    const result = await page.evaluate((weaponId) => ({
      levels: window.__deadZone.game.arsenal.data.upgrades[weaponId],
      stats: window.__deadZone.game.arsenal.stats(weaponId),
      selected: window.__deadZone.game.arsenal.data.selected === weaponId,
      playerMag: window.__deadZone.game.player.magSize,
      playerReload: window.__deadZone.game.player.reloadDuration,
      maxed: [...document.querySelectorAll('.upgrade-btn')].every((button) => button.disabled && button.textContent.includes('MAXED')),
    }), id);
    upgradeResults.push({ id, before, ...result });
  }
  check('all upgrade categories reach level 5 on all six weapons', upgradeResults.length === 6 && upgradeResults.every((weapon) => Object.values(weapon.levels).every((level) => level === 5)));
  check('each weapon upgrade tree changes live stats', upgradeResults.every(({ before, stats, selected, playerMag, playerReload }) => selected && stats.damage > before.damage && stats.interval < before.interval && stats.magazine > before.magazine && stats.reload < before.reload && stats.spread < before.spread && playerMag === stats.magazine && playerReload === stats.reload));
  check('max-level upgrades are disabled', upgradeResults.every((weapon) => weapon.maxed));

  await page.evaluate(() => {
    const g = window.__deadZone.game;
    g.startRun();
    const before = g.arsenal.data.coins;
    g.spawnZombie();
    g.killZombie(g.zombies[g.zombies.length - 1]);
    const afterKill = g.arsenal.data.coins;
    g.clearWave();
    return { before, afterKill, afterWave: g.arsenal.data.coins };
  });
  const rewards = await page.evaluate(() => ({
    coins: window.__deadZone.game.arsenal.data.coins,
    float: window.__deadZone.game.floats.some((entry) => entry.text.includes('COINS')),
    hud: document.querySelector('[data-coins]').textContent,
  }));
  check('kill and wave rewards persist and update HUD', rewards.float && Number(rewards.hud.replaceAll(',', '')) === rewards.coins);

  const bossAndCycle = await page.evaluate(() => {
    const g = window.__deadZone.game;
    g.wave = 5;
    g.prepareWave(5);
    const bossIncludedInQuota = g.quota === 8 + (5 - 1) * 3 + Math.floor(5 * 5 * 0.12) + 1;
    g.spawned = g.quota - 1;
    g.spawnZombie();
    const boss = g.zombies[g.zombies.length - 1];
    const coins = g.arsenal.data.coins;
    if (boss) g.killZombie(boss);
    const bossReward = g.arsenal.data.coins - coins;
    g.runTime = 0;
    const night = { phase: g.dayPhase, light: g.daylight };
    g.runTime = 90;
    g.updateHud();
    const day = { phase: g.dayPhase, light: g.daylight, hud: document.querySelector('#hud-day-phase').textContent };
    g.runTime = 180;
    const nightAgain = { phase: g.dayPhase, light: g.daylight };
    return { bossType: boss?.type, bossHp: boss?.maxHp, bossIncludedInQuota, bossReward, night, day, nightAgain };
  });
  check('every fifth wave adds a high-health boss with bounty', bossAndCycle.bossType === 'boss' && bossAndCycle.bossHp >= 1250 && bossAndCycle.bossIncludedInQuota && bossAndCycle.bossReward === 250, JSON.stringify(bossAndCycle));
  check('day/night rotates through dawn/day and back to night', bossAndCycle.night.phase === 'NIGHT' && bossAndCycle.night.light < 0.05 && bossAndCycle.day.phase === 'DAY' && bossAndCycle.day.light > 0.95 && bossAndCycle.day.hud === 'DAY' && bossAndCycle.nightAgain.phase === 'NIGHT');
  await page.evaluate(() => window.__deadZone.game.startRun());
  await page.click('#btn-map');
  await page.waitForTimeout(140);
  const mapState = await page.evaluate(() => {
    const canvas = document.querySelector('#map-canvas');
    const ctx = canvas.getContext('2d');
    return {
      open: document.querySelector('#hud-map').classList.contains('is-open'),
      visible: getComputedStyle(document.querySelector('#hud-map')).visibility === 'visible' && getComputedStyle(document.querySelector('#hud-map')).opacity === '1',
      expanded: document.querySelector('#btn-map').getAttribute('aria-expanded') === 'true',
      rendered: ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 !== 3 && value > 0),
    };
  });
  check('tactical map toggle shows rendered level overview', mapState.open && mapState.visible && mapState.expanded && mapState.rendered, JSON.stringify(mapState));
  await page.click('#btn-pause');
  await page.click('#btn-pause-shop');
  const pauseShop = await page.evaluate(() => document.querySelector('#screen-shop').classList.contains('is-active'));
  await page.click('#btn-shop-close');
  const restoredPause = await page.evaluate(() => document.querySelector('#screen-pause').classList.contains('is-active'));
  await page.click('#btn-resume');
  check('arsenal opens from pause and returns to pause', pauseShop && restoredPause);

  const weaponRuntime = await page.evaluate(() => {
    const g = window.__deadZone.game;
    const rows = [];
    for (const id of g.arsenal.data.owned) {
      g.selectWeapon(id);
      g.bullets.length = 0;
      g.player.fireTimer = 0;
      g.player.reloading = false;
      const mag = g.player.magSize;
      g.shoot();
      rows.push({ id, bullets: g.bullets.length, damage: g.bullets[0]?.damage, interval: g.player.fireTimer, mag, reload: g.player.reloadDuration });
    }
    return rows;
  });
  check('weapons have distinct projectile/damage/fire/mag/reload behavior', weaponRuntime.length === 6 && weaponRuntime.find((row) => row.id === 'shotgun')?.bullets === 7 && weaponRuntime.find((row) => row.id === 'sniper')?.damage > weaponRuntime.find((row) => row.id === 'pistol')?.damage && new Set(weaponRuntime.map((row) => row.interval.toFixed(3))).size >= 4 && new Set(weaponRuntime.map((row) => row.mag)).size >= 4, JSON.stringify(weaponRuntime));

  await page.evaluate(() => {
    const g = window.__deadZone.game;
    g.score = 98765;
    g.finishRun();
  });
  await page.reload({ waitUntil: 'networkidle' });
  const persisted = await page.evaluate(() => {
    const arsenal = JSON.parse(localStorage.getItem('deadzone.arsenal.v1'));
    const stats = JSON.parse(localStorage.getItem('deadzone.stats.v1'));
    return { owned: arsenal.owned.length, selected: arsenal.selected, upgrades: arsenal.upgrades, pistolReserve: arsenal.ammo.pistol.reserve, bestScore: stats.bestScore, coins: arsenal.coins };
  });
  const allUpgradesPersisted = Object.values(persisted.upgrades).every((weapon) => Object.values(weapon).every((level) => level === 5));
  check('weapons, all upgrades, coins, selected gun and best score persist', persisted.owned === 6 && persisted.selected === 'carbine' && allUpgradesPersisted && persisted.pistolReserve === pistolAmmoAfter.reserve && persisted.bestScore === 98765 && persisted.coins > 0, JSON.stringify({ owned: persisted.owned, selected: persisted.selected, allUpgradesPersisted, bestScore: persisted.bestScore, coins: persisted.coins }));
  check('desktop shop has no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mobilePage = await mobile.newPage();
  mobilePage.on('pageerror', (error) => errors.push(error.message));
  for (const width of [320, 360, 375, 390, 414, 430]) {
    await mobilePage.setViewportSize({ width, height: 844 });
    await mobilePage.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
    const menu = await mobilePage.evaluate(() => ({ page: document.documentElement.scrollWidth <= innerWidth + 1, menu: document.querySelector('#screen-menu').scrollWidth <= document.querySelector('#screen-menu').clientWidth + 1 }));
    await mobilePage.tap('#btn-shop');
    const shop = await mobilePage.evaluate(() => {
      const el = document.querySelector('#screen-shop');
      const list = document.querySelector('#shop-list');
      const detail = document.querySelector('#shop-detail');
      return { page: document.documentElement.scrollWidth <= innerWidth + 1, shop: el.scrollWidth <= el.clientWidth + 1, list: list.scrollWidth <= list.clientWidth + 1, detail: detail.scrollWidth <= detail.clientWidth + 1 };
    });
    await mobilePage.tap('#btn-shop-close');
    await mobilePage.tap('#btn-play');
    const hud = await mobilePage.evaluate(() => {
      const box = (selector) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const controls = ['#joystick', '#btn-touch-fire', '#btn-touch-reload', '#btn-touch-switch', '#btn-touch-dodge'].map(box);
      const names = ['joystick', 'fire', 'reload', 'switch', 'dodge'];
      const collisions = [];
      controls.forEach((a, i) => controls.slice(i + 1).forEach((b, j) => { if (overlap(a, b)) collisions.push(`${names[i]}/${names[i + j + 1]}`); }));
      const controlOverlap = collisions.length > 0;
      return {
        active: document.querySelector('#touch').classList.contains('is-active'),
        page: document.documentElement.scrollWidth <= innerWidth + 1,
        noControlOverlap: !controlOverlap,
        collisions,
        controls,
        waveHealthGap: box('.hud-vitals').top - box('.hud-wave').bottom,
        ammoReloadGap: box('#btn-touch-reload').top - box('.hud-ammo').bottom,
        allControlsInBounds: controls.every((r) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight),
      };
    });
    check(`mobile menu/shop/game HUD fit at ${width}px`, menu.page && menu.menu && shop.page && shop.shop && shop.list && shop.detail && hud.active && hud.page && hud.noControlOverlap && hud.waveHealthGap >= 0 && hud.ammoReloadGap >= 0 && hud.allControlsInBounds, JSON.stringify({ menu, shop, hud }));
  }
  await mobilePage.evaluate(() => {
    const dz = window.__deadZone;
    const a = dz.game.arsenal;
    a.earn(5000);
    a.buy('rifle');
    a.select('pistol');
    dz.game.applySelectedWeapon(true);
    dz.ui.refreshArsenal();
  });
  await mobilePage.tap('#btn-touch-switch');
  check('mobile weapon swap button changes loadout', await mobilePage.evaluate(() => window.__deadZone.game.arsenal.data.selected === 'rifle' && window.__deadZone.game.player.magSize === 30));
  await mobilePage.evaluate(() => {
    const p = window.__deadZone.game.player;
    p.reloading = false;
    p.ammo = p.magSize;
    p.fireTimer = 0;
  });
  const ammoBeforeTap = await mobilePage.evaluate(() => window.__deadZone.game.player.ammo);
  const fireBox = await mobilePage.locator('#btn-touch-fire').boundingBox();
  await mobilePage.mouse.move(fireBox.x + fireBox.width / 2, fireBox.y + fireBox.height / 2);
  await mobilePage.mouse.down();
  await mobilePage.waitForTimeout(180);
  await mobilePage.mouse.up();
  check('mobile fire button shoots', await mobilePage.evaluate((before) => window.__deadZone.game.player.ammo < before, ammoBeforeTap));
  await mobilePage.evaluate(() => {
    const p = window.__deadZone.game.player;
    p.ammo = 1;
    p.reserve = 8;
    p.reloading = false;
  });
  await mobilePage.tap('#btn-touch-reload');
  check('mobile reload button starts reload', await mobilePage.evaluate(() => window.__deadZone.game.player.reloading));
  await mobilePage.setViewportSize({ width: 720, height: 320 });
  const shortLandscape = await mobilePage.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const visible = (el) => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
    const selectors = ['#joystick', '#btn-touch-fire', '#btn-touch-reload', '#btn-touch-switch', '#btn-touch-dodge'];
    const boxes = selectors.map((selector) => rect(selector));
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const collisions = boxes.some((a, i) => boxes.slice(i + 1).some((b) => overlaps(a, b)));
    return {
      appHeight: document.querySelector('#app').getBoundingClientRect().height,
      viewportHeight: visualViewport?.height || innerHeight,
      healthVisible: visible(document.querySelector('.hud-vitals')),
      noPageOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      controlsInside: boxes.every((r) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight),
      controlsSeparated: !collisions,
    };
  });
  check('short mobile landscape fits browser-visible area', Math.abs(shortLandscape.appHeight - shortLandscape.viewportHeight) <= 2 && shortLandscape.healthVisible && shortLandscape.noPageOverflow && shortLandscape.controlsInside && shortLandscape.controlsSeparated, JSON.stringify(shortLandscape));
  await mobile.close();
  check('mobile shop has no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
}

console.log(`\n${failures.length ? `${failures.length} failure(s)` : 'All arsenal/mobile checks passed.'}`);
process.exit(failures.length ? 1 : 0);
