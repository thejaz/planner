import { assertTestVault } from './paths.mjs';
// Native check (0.3.18): moving to another day or view saves Obsidian's layout, so the planner
// reopens on the day and view last shown, not on whatever day the layout last happened to save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [];
try {
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await assertTestVault(page);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  const saved = () => page.evaluate(async () => {
    const layout = JSON.parse(await app.vault.adapter.read(`${app.vault.configDir}/workspace.json`));
    const found = [];
    const walk = node => { if (!node || typeof node !== 'object') return; if (node.state?.type === 'thejaz-planner') found.push(node.state.state); for (const value of Object.values(node)) walk(value); };
    walk(layout); return found[0] ?? null;
  });
  const waitSaved = async (check, label) => {
    for (let i = 0; i < 60; i++) { const state = await saved(); if (state && check(state)) return state; await new Promise(r => setTimeout(r, 250)); }
    throw new Error(`${label}: ${JSON.stringify(await saved())}`);
  };
  await page.evaluate(async () => { const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2026-10-15'); });
  await waitSaved(state => state.date === '2026-10-15' && state.mode === 'day', 'day not saved');
  await page.evaluate(async () => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; await v.navigate('2026-10-17'); });
  await waitSaved(state => state.date === '2026-10-17', 'second day not saved');
  checks.push('Moving to another day saves the layout, so the planner reopens on that day');
  await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.switchMode('review'));
  await waitSaved(state => state.mode === 'review' && state.date === '2026-10-17', 'view not saved');
  await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.switchMode('day'));
  await waitSaved(state => state.mode === 'day', 'day view not saved');
  checks.push('Switching between Activity and Report is saved the same way');
  // 0.3.19: the Report range last chosen is remembered across restarts, presets and custom dates alike.
  const restart = () => page.evaluate(async () => {
    await app.plugins.disablePlugin('thejaz-planner'); await app.plugins.enablePlugin('thejaz-planner');
  }).then(() => page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller?.indexed));
  const reportRange = () => page.evaluate(async () => {
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('review');
    let select = null; for (let i = 0; i < 40 && !select; i++) { await new Promise(r => setTimeout(r, 100)); select = v.contentEl.querySelector('.planner-review-controls select'); }
    return { preset: select.value, saved: app.plugins.plugins['thejaz-planner'].controller.settings.reportRange };
  });
  await page.evaluate(async () => {
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('review');
    let select = null; for (let i = 0; i < 40 && !select; i++) { await new Promise(r => setTimeout(r, 100)); select = v.contentEl.querySelector('.planner-review-controls select'); }
    select.value = '7days'; select.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner'].controller.settings.reportRange.preset === '7days');
  await restart();
  assert.deepEqual(await reportRange(), { preset: '7days', saved: { preset: '7days' } });
  await page.evaluate(async () => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.preset = 'custom'; v.rangeStart = '2026-10-15'; v.rangeEnd = '2026-10-17'; v.rememberRange(); });
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner'].controller.settings.reportRange.preset === 'custom');
  await restart();
  const custom = await reportRange();
  assert.deepEqual(custom, { preset: 'custom', saved: { preset: 'custom', start: '2026-10-15', end: '2026-10-17' } });
  await page.evaluate(async () => { await app.plugins.plugins['thejaz-planner'].controller.setReviewPreferences({ reportRange: { preset: 'period' } }); });
  checks.push('The Report range last chosen (Past 7 days, then custom 2026-10-15 to 2026-10-17) is what the Report shows after a restart');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-start-where-left.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(JSON.stringify({ version, checks, errors }, null, 2));
} finally {
  // Leave the default range for later checks, even after a failure.
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await page?.evaluate(async () => { await app.plugins.plugins['thejaz-planner']?.controller.setReviewPreferences({ reportRange: { preset: 'period' } }); for (const leaf of app.workspace.getLeavesOfType('thejaz-planner')) { leaf.view.preset = 'period'; leaf.view.draw(); } }).catch(() => {});
  await browser.close();
}
