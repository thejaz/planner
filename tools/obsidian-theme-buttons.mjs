import { assertTestVault } from './paths.mjs';
// Native check (0.3.34): Planner's buttons and labels take their colors from the theme and stay
// readable, and Replace plan visibly changes once the preview makes it available, also in a theme
// whose error background is a pale tint. Screenshots go to artifacts/ for review.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], measured = {}, day = '2001-03-06', path = `${day}.md`;
const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
const PALE = { '--background-modifier-error': '#dfc9c4', '--background-primary': '#f6f5ef', '--text-error': '#a4453b', '--text-normal': '#4a4638' };
try {
  await assertTestVault(page);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  await page.evaluate(async path => {
    window.plannerThemeBefore = document.body.className;
    if (!app.vault.getAbstractFileByPath(path)) await app.vault.create(path, '## plan for 6 mar 01\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [x] 09:30 (30) : break\n- [x] 10:00 (?) : chp\n\n---\n\nSUM = 0\n');
  }, path);
  await page.waitForFunction(path => app.plugins.plugins['thejaz-planner'].controller.days.has(path), path);
  // Text contrast against the color really painted behind it, resolved by a canvas.
  const read = selector => page.evaluate(selector => {
    const element = document.querySelector(selector); if (!element) return null;
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const layers = []; for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    const paint = colors => { context.clearRect(0, 0, 1, 1); for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); } return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const background = paint(layers), text = paint([...layers, getComputedStyle(element).color]);
    const light = rgb => { const [r, g, b] = rgb.map(c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const [a, b] = [light(background), light(text)].sort((x, y) => y - x);
    return { background, text, contrast: Math.round((a + .05) / (b + .05) * 100) / 100, disabled: element.disabled ?? null, opacity: getComputedStyle(element).opacity };
  }, selector);
  const distance = (a, b) => Math.hypot(...a.map((c, i) => c - b[i]));
  for (const [name, theme, variables] of [['light', 'light', {}], ['dark', 'dark', {}], ['pale', 'light', PALE]]) {
    await page.evaluate(async ({ theme, variables, day }) => {
      document.body.classList.toggle('theme-dark', theme === 'dark'); document.body.classList.toggle('theme-light', theme === 'light');
      for (const [key, value] of Object.entries(variables)) document.body.style.setProperty(key, value);
      const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate(day);
    }, { theme, variables, day });
    await page.locator('.planner-row.is-current .planner-row-actions button').first().waitFor(); await page.waitForTimeout(400);
    const seen = measured[name] = { row: await read('.planner-row.is-current .planner-row-actions button:not(:disabled)'), minutes: await read('.planner-duration'),
      status: await read('.planner-status'), project: await read('.planner button.planner-project-add') };
    for (const [part, value] of Object.entries(seen)) { assert(value, `${name}: no ${part}`); assert(value.contrast >= (part === 'project' ? 3 : 4.5), `${name} ${part}: ${JSON.stringify(value)}`); }
    if (theme === 'dark') assert(Math.max(...seen.row.background) < 128 && Math.max(...seen.minutes.background) < 128, `dark buttons are light: ${JSON.stringify(seen)}`);
    await page.locator('.planner').first().screenshot({ path: `artifacts/theme-buttons-day-${name}.png` });
    await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.replacePlan());
    const warning = '.modal .mod-warning'; await page.locator(warning).waitFor(); await page.waitForTimeout(300);
    seen.unavailable = await read(warning); assert.equal(seen.unavailable.disabled, true);
    await page.locator('.modal .planner-dialog-buttons').screenshot({ path: `artifacts/theme-buttons-before-${name}.png` });
    await page.locator('.modal button', { hasText: /preview replacement/i }).click();
    await page.waitForFunction(selector => !document.querySelector(selector).disabled, warning); await page.waitForTimeout(300);
    seen.available = await read(warning);
    await page.locator('.modal .planner-dialog-buttons').screenshot({ path: `artifacts/theme-buttons-after-${name}.png` });
    assert(seen.available.contrast >= 3, `${name}: ${JSON.stringify(seen.available)}`);
    assert(distance(seen.available.background, seen.unavailable.background) > 80, `${name}: the button barely changes: ${JSON.stringify(seen)}`);
    await page.locator('.modal button', { hasText: /^cancel$/i }).click(); await page.locator('.modal').waitFor({ state: 'detached' });
    await page.evaluate(names => names.forEach(n => document.body.style.removeProperty(n)), Object.keys(variables));
    checks.push(`${name} theme: row buttons, minutes, status, and Add project are readable; Replace plan clearly changes after the preview`);
  }
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-theme-buttons.json', JSON.stringify({ version, checks, errors, measured }, null, 2));
  console.log(checks.join('\n'));
} finally {
  await page?.evaluate(async ({ path, names }) => {
    for (const name of names) document.body.style.removeProperty(name);
    if (window.plannerThemeBefore) document.body.className = window.plannerThemeBefore;
    const file = app.vault.getAbstractFileByPath(path); if (file) await app.vault.delete(file);
  }, { path, names: Object.keys(PALE) }).catch(() => {});
  await browser.close();
}
