import { assertTestVault, TEST_VAULT } from './paths.mjs';
// Native check (0.3.41): a damaged settings file is kept and reported, never replaced unnoticed;
// settings changed on disk from outside, as a sync tool does, are used and survive the next save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const { version } = JSON.parse(readFileSync('manifest.json', 'utf8')), ID = 'thejaz-planner';
const folder = path.join(TEST_VAULT, '.obsidian', 'plugins', ID), file = path.join(folder, 'data.json');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
const read = () => JSON.parse(readFileSync(file, 'utf8')), copies = () => readdirSync(folder).filter(name => name.startsWith('settings-unreadable-'));
const stop = () => page.evaluate(id => app.plugins.disablePlugin(id), ID);
const start = async (ready = true) => { await page.evaluate(id => app.plugins.enablePlugin(id), ID); if (ready) await page.waitForFunction(id => app.plugins.plugins[id]?.controller.indexed, ID); await page.evaluate(id => app.plugins.plugins[id].controller.whenIdle(), ID); };
const state = () => page.evaluate(id => { const c = app.plugins.plugins[id].controller; return { groups: c.settings.projectGroups.map(g => g.name), colors: c.settings.projectColors, issue: c.issues.get('settings-file') ?? null, ready: c.initialized }; }, ID);
let original;
try {
  await assertTestVault(page); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(id => app.plugins.plugins[id]?.controller.indexed, ID); await page.evaluate(id => app.plugins.plugins[id].controller.saveSettings(), ID);
  original = readFileSync(file, 'utf8'); for (const name of copies()) unlinkSync(path.join(folder, name));

  const mine = { ...read(), projectGroups: [{ name: 'Mine', projects: ['CHP'] }] }, damaged = JSON.stringify(mine, null, 2).slice(0, -40);
  await stop(); writeFileSync(file, damaged); await start();
  assert.equal(copies().length, 1); assert.equal(readFileSync(path.join(folder, copies()[0]), 'utf8'), damaged);
  const after = await state(); assert(after.issue.includes(copies()[0]) && after.issue.includes('Your notes are unchanged')); assert.deepEqual(after.groups, []); assert(Array.isArray(read().projectGroups));
  await page.evaluate(async id => { const v = await app.plugins.plugins[id].open(); v.switchMode('day'); await v.refresh(); }, ID);
  const panel = page.locator('.planner-notices'); if (!await panel.evaluate(e => e.open)) await panel.locator('summary').first().click();
  await panel.locator('.planner-attention-item', { hasText: 'settings file could not be read' }).getByRole('button', { name: 'Dismiss' }).click();
  await page.waitForFunction(id => !app.plugins.plugins[id].controller.issues.has('settings-file'), ID);
  await stop(); await start(); assert.equal((await state()).issue, null); assert.equal(copies().length, 1);
  checks.push('A damaged settings file is copied aside unchanged, reported with Dismiss, and the next start is quiet');

  await stop(); writeFileSync(file, damaged);
  await page.evaluate(() => { const a = app.vault.adapter; window.plannerCopy = a.copy; a.copy = async (from, to) => { if (to.includes('settings-unreadable-')) throw Error('disk full'); return window.plannerCopy.call(a, from, to); }; });
  await start(false); await page.waitForFunction(id => app.plugins.plugins[id].controller.notices || true, ID); await page.waitForTimeout(600);
  await page.evaluate(id => app.plugins.plugins[id].controller.updateSettings({ jalaliDates: true }).catch(() => undefined), ID);
  assert.equal((await state()).ready, false); assert.equal(readFileSync(file, 'utf8'), damaged); assert(await page.locator('.notice', { hasText: 'could not be read or copied (disk full)' }).count());
  await stop(); await page.evaluate(() => { app.vault.adapter.copy = window.plannerCopy; delete window.plannerCopy; });
  checks.push('If the copy fails, Planner does not start, says why, and leaves the file as it was');

  writeFileSync(file, original); await start(); assert.equal((await state()).issue, null);
  writeFileSync(file, JSON.stringify({ ...read(), projectGroups: [{ name: 'Elsewhere', projects: ['CHP'] }], projectColors: { CHP: 140 }, routinesFolder: 'Other' }, null, 2));
  await page.waitForFunction(id => app.plugins.plugins[id].controller.settings.projectGroups[0]?.name === 'Elsewhere', ID);
  await page.evaluate(id => app.plugins.plugins[id].controller.updateSettings({ jalaliDates: true }), ID);
  const saved = read(); assert.deepEqual([saved.projectGroups[0].name, saved.projectColors.CHP, saved.routinesFolder, saved.jalaliDates], ['Elsewhere', 140, 'Other', true]);
  checks.push('Settings changed on disk by another program are used at once and survive the next save here');
  writeFileSync(file, '{ "projectGroups": [ {'); await page.waitForTimeout(1500); assert.deepEqual((await state()).groups, ['Elsewhere']);
  await page.evaluate(id => app.plugins.plugins[id].controller.updateSettings({ jalaliDates: false }), ID); assert.equal(read().projectGroups[0].name, 'Elsewhere');
  checks.push('A file that arrives half-written changes nothing, and the next save repairs it');
  // Planner's own saves are not mistaken for outside changes.
  const reloads = await page.evaluate(async id => { const c = app.plugins.plugins[id].controller, real = c.reloadSettings; let n = 0; c.reloadSettings = (...a) => { n++; return real.apply(c, a); }; for (let i = 0; i < 4; i++) { await c.updateSettings({ jalaliDates: i % 2 === 0 }); await new Promise(r => setTimeout(r, 300)); } await new Promise(r => setTimeout(r, 800)); delete c.reloadSettings; return n; }, ID);
  assert.equal(reloads, 0); checks.push('Saving here does not trigger a reload');
  assert.deepEqual(errors, []);
  writeFileSync('artifacts/obsidian-settings-file.json', JSON.stringify({ version, checks, errors }, null, 2)); console.log(checks.join('\n'));
} finally {
  await page?.evaluate(() => { if (window.plannerCopy) { app.vault.adapter.copy = window.plannerCopy; delete window.plannerCopy; } }).catch(() => {});
  if (original) { await stop().catch(() => {}); writeFileSync(file, original); for (const name of copies()) unlinkSync(path.join(folder, name)); await start().catch(() => {}); }
  await browser.close();
}
