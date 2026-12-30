import { assertTestVault } from './paths.mjs';
// Native check (0.3.35): in the Report, pointing at a group outlines its projects and clicking it
// grays out the others; clicking again, Escape, or leaving the Report clears it. Nothing is saved.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], path = '2001-03-08.md';
const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
let original;
try {
  await assertTestVault(page);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  original = await page.evaluate(async path => {
    const c = app.plugins.plugins['thejaz-planner'].controller;
    const before = structuredClone({ projectGroups: c.settings.projectGroups, reportRange: c.settings.reportRange, projectCodes: c.settings.projectCodes });
    window.plannerBodyBefore = document.body.className;
    c.settings.projectCodes = ['PR1', 'PR2', 'PR3', 'PR4']; await c.saveSettings();
    const text = '## plan for 8 mar 01\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [x] 10:00 (60) : pr1\n- [x] 10:50 (50) : pr2\n- [x] 11:30 (40) : pr3\n- [x] 12:00 (30) : pr4\n\n---\n\nPR1 = 60\nPR2 = 50\nPR3 = 40\nPR4 = 30\nSUM = 180\n';
    if (!app.vault.getAbstractFileByPath(path)) await app.vault.create(path, text);
    return before;
  }, path);
  await page.waitForFunction(path => app.plugins.plugins['thejaz-planner'].controller.days.has(path), path);
  await page.evaluate(async () => {
    const p = app.plugins.plugins['thejaz-planner'];
    await p.controller.setReviewPreferences({ projectGroups: [{ name: 'Study', projects: ['PR1', 'PR3'] }, { name: 'Work', projects: ['PR2'] }, { name: 'Empty', projects: [] }] });
    const v = await p.open(); v.preset = 'custom'; v.rangeStart = v.rangeEnd = '2001-03-08'; v.project = ''; v.rangeRestored = true; v.switchMode('review');
  });
  const group = name => page.locator('button.planner-group-total', { hasText: name });
  await group('Study').waitFor();
  const state = () => page.evaluate(() => {
    const read = cls => [...document.querySelectorAll('.planner-ranked-projects > .planner-project-chip')].filter(c => c.classList.contains(cls)).map(c => c.querySelector('strong').textContent);
    return { pointed: read('is-in-group'), gray: read('is-outside-group'), pressed: [...document.querySelectorAll('.planner-group-total[aria-pressed="true"] strong')].map(x => x.textContent) };
  });
  const chipText = () => page.locator('.planner-ranked-projects').innerText(), ranks = await chipText();
  const away = () => page.locator('.planner-review-total').hover();
  const none = { pointed: [], gray: [], pressed: [] };
  await away(); assert.deepEqual(await state(), none);
  assert.deepEqual(await page.locator('div.planner-group-total strong').allTextContents().then(x => x.sort()), ['Empty', 'Unassigned']);
  checks.push('Groups with listed projects are buttons; an empty group and Unassigned stay plain text');

  await group('Study').hover(); assert.deepEqual(await state(), { pointed: ['PR1', 'PR3'], gray: [], pressed: [] });
  const outline = await page.locator('.planner-project-chip.is-in-group').first().evaluate(e => getComputedStyle(e).outline); assert.match(outline, /solid 2px/);
  await away(); assert.deepEqual(await state(), none);
  await page.locator('.planner-ranked-projects > .planner-project-chip').first().hover(); assert.deepEqual(await state(), none);
  checks.push('Pointing at a group outlines its projects only; pointing at a project does nothing to its group');

  await group('Study').click(); assert.deepEqual((await state()).gray, ['PR2', 'PR4']); assert.deepEqual((await state()).pressed, ['Study']);
  await group('Work').hover(); assert.deepEqual((await state()).pointed, ['PR2']); assert.deepEqual((await state()).gray, ['PR2', 'PR4']);
  await group('Work').click(); assert.deepEqual((await state()).gray, ['PR1', 'PR3', 'PR4']); assert.deepEqual((await state()).pressed, ['Work']);
  assert.equal(await chipText(), ranks);
  await group('Work').click(); await away(); assert.deepEqual(await state(), none);
  checks.push('Clicking grays out projects outside the group, unassigned ones included; another group takes over; a second click clears; ranks and totals stay');

  await group('Study').focus(); assert.deepEqual((await state()).pointed, ['PR1', 'PR3']);
  await page.keyboard.press('Enter'); assert.deepEqual((await state()).gray, ['PR2', 'PR4']);
  await page.keyboard.press('Escape'); assert.deepEqual((await state()).gray, []);
  await page.keyboard.press('Enter');
  await page.locator('.planner-project-chip', { hasText: 'PR2' }).click(); await page.locator('.modal').waitFor(); await page.keyboard.press('Escape'); await page.locator('.modal').waitFor({ state: 'detached' });
  assert.deepEqual((await state()).gray, ['PR2', 'PR4']);
  checks.push('Works from the keyboard, Escape clears, and a grayed-out project still opens its management dialog');
  await page.evaluate(() => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.draw(); });
  assert.deepEqual((await state()).gray, ['PR2', 'PR4']);
  await page.evaluate(() => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.switchMode('day'); v.switchMode('review'); });
  await group('Study').waitFor(); assert.deepEqual((await state()).gray, []);
  assert(!JSON.stringify(await page.evaluate(() => app.plugins.plugins['thejaz-planner'].loadData())).includes('shownGroup'));
  checks.push('A redraw keeps the group; leaving the Report clears it; nothing is saved');

  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.body.classList.toggle('theme-dark', theme === 'dark'); document.body.classList.toggle('theme-light', theme === 'light'); }, theme);
    await group('Study').hover(); await page.waitForTimeout(250); await page.locator('.planner').first().screenshot({ path: `artifacts/report-groups-hover-${theme}.png` });
    await group('Study').click(); await away(); await page.waitForTimeout(250); await page.locator('.planner').first().screenshot({ path: `artifacts/report-groups-click-${theme}.png` });
    await group('Study').click();
  }
  assert(await page.locator('.planner-group-totals').evaluate(el => el.scrollWidth <= el.clientWidth + 8));
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-report-groups.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(checks.join('\n'));
} finally {
  await page?.evaluate(async ({ path, original }) => {
    if (window.plannerBodyBefore) document.body.className = window.plannerBodyBefore;
    const c = app.plugins.plugins['thejaz-planner'].controller, file = app.vault.getAbstractFileByPath(path);
    if (file) await app.vault.delete(file);
    if (original) { Object.assign(c.settings, original); await c.saveSettings(); }
  }, { path, original }).catch(() => {});
  await browser.close();
}
