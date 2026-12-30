import { assertTestVault } from './paths.mjs';
// Native check (0.3.35): each settings section is one box with the space, colors, and dividers of
// Obsidian's own setting groups, in light and dark themes, narrow windows, and Obsidian versions
// without the --setting-items variables. Screenshots go to artifacts/ for review.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], measured = {};
const app = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
let settings;
const styles = selector => settings.evaluate(selector => {
  const element = document.querySelector(selector), s = getComputedStyle(element), d = getComputedStyle(element, '::before');
  return { background: s.backgroundColor, radius: s.borderTopLeftRadius, padding: s.padding, border: s.borderTopWidth, divider: d.content === 'none' ? null : `${d.borderTopWidth} ${d.borderTopColor} ${d.left}` };
}, selector);
try {
  await assertTestVault(app);
  await app.waitForFunction(() => window.app.plugins.plugins['thejaz-planner']?.controller.indexed);
  await app.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById('about'); });
  // Settings may be a window of its own (Obsidian 1.16) or a dialog in the main one.
  for (let i = 0; i < 40 && !settings; i++) {
    for (const page of browser.contexts().flatMap(c => c.pages())) if (await page.locator('.vertical-tab-content .setting-item').count()) settings = page;
    if (!settings) await app.waitForTimeout(100);
  }
  assert(settings, 'no settings window'); settings.on('pageerror', e => errors.push(e.message));
  const native = measured.native = { box: await styles('.vertical-tab-content .setting-items'), item: await styles('.vertical-tab-content .setting-items > .setting-item:nth-child(2)') };
  await app.evaluate(() => window.app.setting.openTabById('thejaz-planner'));
  await settings.locator('.planner-settings-box').first().waitFor();
  const own = measured.planner = { box: await styles('.planner-settings-box'), item: await styles('.planner-settings-box > .setting-item:nth-child(2)') };
  assert.deepEqual(own, native);
  checks.push('A Planner section has the same box, spacing, and dividers as Obsidian\'s General page');

  // Text and controls keep clear of the box edges, whatever they are; no box sits inside another.
  const layout = () => settings.evaluate(() => [...document.querySelectorAll('.planner-settings-box')].map(box => {
    const b = box.getBoundingClientRect(), inner = [...box.querySelectorAll('.setting-item-info, .setting-item-control > *, input, button, select, .planner-project-setting-row')].map(e => e.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1);
    return { left: Math.round(Math.min(...inner.map(r => r.left)) - b.left), right: Math.round(b.right - Math.max(...inner.map(r => r.right))), overflow: box.scrollWidth - box.clientWidth,
      nested: [...box.querySelectorAll('.setting-item')].filter(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').length };
  }));
  assert.equal(await settings.locator('.planner-weekend-option > input:checked').first().evaluate(e => getComputedStyle(e, '::after').content), 'none');
  const viewport = await settings.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  for (const width of [1100, 640]) {
    await settings.setViewportSize({ width, height: 900 }); await settings.waitForTimeout(150);
    const boxes = measured[`width-${width}`] = await layout(); assert.equal(boxes.length, 5);
    for (const box of boxes) assert(box.left >= 12 && box.right >= 12 && box.overflow <= 1 && box.nested === 0, JSON.stringify({ width, box }));
  }
  checks.push('In all five sections, at 1100px and 640px, text and controls keep clear of the edges and no box is nested');

  await settings.setViewportSize({ width: 900, height: 2600 });
  const shot = async name => { await settings.waitForTimeout(200); await settings.locator('.planner-settings').screenshot({ path: `artifacts/settings-boxes-${name}.png` }); };
  await settings.evaluate(() => { window.plannerBodyBefore = document.body.className; document.body.style.setProperty('--setting-items-background', '#fdfdf9'); document.body.style.setProperty('--background-primary', '#f3f1e9'); });
  await shot('contrast');
  await settings.evaluate(() => { document.body.removeAttribute('style'); document.body.classList.replace('theme-light', 'theme-dark'); }); await shot('dark');
  await settings.evaluate(() => {
    document.body.className = window.plannerBodyBefore;
    for (const name of ['background', 'radius', 'padding-x', 'padding-y', 'border-width', 'border-color', 'divider-width', 'divider-color']) document.body.style.setProperty(`--setting-items-${name}`, 'initial');
  });
  const old = measured.older = await styles('.planner-settings-box'); assert.equal(old.border, '1px'); assert.equal(old.radius, '8px');
  for (const box of await layout()) assert(box.left >= 12 && box.right >= 12, JSON.stringify(box));
  await shot('older'); await settings.evaluate(() => document.body.removeAttribute('style'));
  await settings.setViewportSize(viewport);
  checks.push('Without Obsidian\'s newer style variables, each section is one outlined box with the same clear edges');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-settings-boxes.json', JSON.stringify({ version, checks, errors, measured }, null, 2));
  console.log(checks.join('\n'));
} finally {
  await settings?.evaluate(() => { if (window.plannerBodyBefore) document.body.className = window.plannerBodyBefore; }).catch(() => {});
  await app?.evaluate(() => window.app.setting.close()).catch(() => {});
  await browser.close();
}
