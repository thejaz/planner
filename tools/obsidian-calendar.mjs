import { assertTestVault } from './paths.mjs';
// Native check (0.3.37): Planner's own calendar in Gregorian and Jalali, typed Jalali dates, the
// Jalali setting, Left/Right between days, now and fill in Help, and removing 0m projects.
// Screenshots go to artifacts/ for review.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], pages = () => browser.contexts().flatMap(c => c.pages());
const page = pages().find(p => p.url().startsWith('app://obsidian.md/'));
const notes = ['2026-12-30.md', '2026-12-28.md'];
try {
  await assertTestVault(page); page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  await page.evaluate(async notes => {
    const c = app.plugins.plugins['thejaz-planner'].controller; window.plannerBefore = { settings: structuredClone(c.settings), body: document.body.className };
    for (const path of notes) if (!app.vault.getAbstractFileByPath(path)) await app.vault.create(path, `## plan for ${+path.slice(8, 10)} dec 26\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [x] 09:30 (30) : chp\n- [ ] 10:00 (30) : jib\n\n---\n\nMDR = 0\nCHP = 30\nJIB = 0\nSUM = 30\n`);
    c.settings.weekendDays = [5]; c.settings.timezone = 'Asia/Tehran'; c.settings.jalaliDates = false; await c.saveSettings();
  }, notes);
  await page.waitForFunction(notes => notes.every(path => app.plugins.plugins['thejaz-planner'].controller.days.has(path)), notes);
  const go = date => page.evaluate(async date => { const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate(date); }, date);
  const shown = date => page.waitForFunction(date => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; return v.date === date && !document.querySelector('.planner-calendar'); }, date);
  const calendar = page.locator('.planner-calendar'), open = page.locator('.planner-date-navigation .planner-date-open'), field = page.locator('.planner-date-navigation input');
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.date ?? document.activeElement?.className), cell = date => calendar.locator(`[data-date="${date}"]`);
  const title = () => calendar.locator('.planner-calendar-title strong').innerText(), press = key => page.keyboard.press(key);

  await go('2026-12-30'); await open.click(); await calendar.waitFor();
  assert.equal(await title(), 'December 2026'); assert.equal(await focused(), '2026-12-30');
  assert.deepEqual(await calendar.locator('[role=columnheader]').allTextContents(), ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']);
  assert(await cell('2026-12-28').evaluate(e => e.classList.contains('is-marked'))); assert(!await cell('2026-12-27').evaluate(e => e.classList.contains('is-marked')));
  const place = await page.evaluate(() => { const c = document.querySelector('.planner-calendar').getBoundingClientRect(), f = document.querySelector('.planner-date-field').getBoundingClientRect(); return { gap: c.top - f.bottom, left: c.left, right: innerWidth - c.right, bottom: innerHeight - c.bottom, overflow: [...document.querySelectorAll('.planner-calendar *')].some(e => e.scrollWidth > e.clientWidth + 1 && e.tagName === 'BUTTON') }; });
  assert(Math.abs(place.gap - 6) < 1 && place.left >= 8 && place.right >= 8 && place.bottom >= 8 && !place.overflow, JSON.stringify(place));
  await press('ArrowRight'); assert.equal(await focused(), '2026-12-31'); await press('ArrowRight'); assert.equal(await focused(), '2027-01-01'); assert.equal(await title(), 'January 2027');
  await press('ArrowUp'); assert.equal(await focused(), '2026-12-25'); await press('PageUp'); assert.equal(await focused(), '2026-11-25'); await press('Shift+PageDown'); assert.equal(await focused(), '2027-11-25');
  await press('Home'); assert.equal(await focused(), '2027-11-20'); await press('End'); assert.equal(await focused(), '2027-11-26');
  await press('Escape'); await calendar.waitFor({ state: 'detached' }); await shown('2026-12-30');
  assert(await page.evaluate(() => document.activeElement.classList.contains('planner-date-open')));
  checks.push('The calendar opens under the field on the shown day, marks days with plans, moves by keyboard, and Escape closes it without changing the day');
  await open.click(); await page.evaluate(() => app.plugins.plugins['thejaz-planner'].controller.emit()); await page.waitForTimeout(300); assert(await calendar.isVisible());
  await cell('2026-12-28').click(); await shown('2026-12-28');
  await open.click(); await calendar.locator('.planner-calendar-title').click(); assert.equal(await title(), '2026'); await calendar.getByRole('button', { name: 'October' }).click(); assert.equal(await title(), 'October 2026'); assert.equal(await focused(), '2026-10-28');
  await press('Enter'); await shown('2026-10-28');
  await field.focus(); await press('Space'); await calendar.waitFor(); await page.locator('.planner-day-title, .planner-main, main').first().click({ position: { x: 5, y: 300 }, force: true }); await calendar.waitFor({ state: 'detached' });
  checks.push('Background updates leave it open; clicking a day, or choosing a month then a day, applies at once; Space opens it from the field and a click elsewhere closes it');

  // 0.3.40: keys right after a choice or Escape, scrolling, Obsidian's shortcuts, and the first weekday.
  await go('2026-12-28'); await open.click(); await cell('2026-12-30').click(); await shown('2026-12-30'); await press('ArrowLeft'); await shown('2026-12-29');
  await open.click(); await press('Escape'); await press('ArrowRight'); await shown('2026-12-30');
  await open.click(); await page.evaluate(() => { const e = app.workspace.getLeavesOfType('thejaz-planner')[0].view.contentEl; e.style.paddingBottom = '2000px'; e.scrollTop = 120; }); await calendar.waitFor({ state: 'detached' });
  await page.evaluate(() => { const e = app.workspace.getLeavesOfType('thejaz-planner')[0].view.contentEl; e.scrollTop = 0; e.style.paddingBottom = ''; }); await page.waitForTimeout(150); await open.click(); await calendar.waitFor(); await page.waitForTimeout(150); assert(await calendar.isVisible());
  await press('Control+p'); await page.locator('.prompt').waitFor(); assert.equal(await calendar.count(), 0); await press('Escape'); await page.locator('.prompt').waitFor({ state: 'detached' });
  const firstDay = async (weekendDays, timezone) => {
    await page.evaluate(({ weekendDays, timezone }) => Object.assign(app.plugins.plugins['thejaz-planner'].controller.settings, { weekendDays, timezone }), { weekendDays, timezone }); await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.draw());
    await open.click(); const name = await calendar.locator('[role=columnheader]').first().innerText(); await press('Escape'); return name;
  };
  const zone = await page.evaluate(() => app.plugins.plugins['thejaz-planner'].controller.settings.timezone);
  assert.deepEqual([await firstDay([5], 'Asia/Tehran'), await firstDay([5], 'America/New_York'), await firstDay([6, 0], 'America/New_York')], ['Sa', 'Su', 'Mo']); await firstDay([5], zone);
  checks.push('Keys work right after a choice or Escape; the calendar closes when its field scrolls away or an Obsidian shortcut is used; the week starts where it should');

  // Left and Right change the day from a row and from the empty view, but not while typing.
  await go('2026-12-30'); await page.locator('.planner-row').first().focus(); await press('ArrowLeft'); await shown('2026-12-29'); await press('ArrowLeft'); await shown('2026-12-28'); await press('ArrowRight'); await shown('2026-12-29'); await press('ArrowRight'); await shown('2026-12-30');
  await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.focusEntry()); await page.keyboard.type('chp'); await press('ArrowLeft'); await page.waitForTimeout(150); await shown('2026-12-30');
  await page.locator('[data-planner-key="quick-entry"]').fill('');
  // The first Escape may only close the name suggestions.
  for (let i = 0; i < 3 && await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.captureOpen); i++) await press('Escape');
  assert(await page.evaluate(() => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; return !v.captureOpen && v.contentEl.contains(document.activeElement); }));
  await press('v'); await page.locator('.planner-review-controls').waitFor(); await press('ArrowRight'); await page.waitForTimeout(150); assert.equal(await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.date), '2026-12-30'); await press('v');
  // T and G, first with Gregorian dates; G gives the keyboard back, so the next key works at once.
  const today = await page.evaluate(() => app.plugins.plugins['thejaz-planner'].controller.now().date);
  await go('2026-10-05'); await page.locator('.planner').first().focus(); await press('t'); await shown(today);
  await press('g'); assert(await field.evaluate(e => e === document.activeElement)); await field.fill('2026-10-06'); await press('Enter'); await shown('2026-10-06'); await press('ArrowRight'); await shown('2026-10-07');
  await press('g'); await page.keyboard.type('1'); await press('Escape'); await shown('2026-10-07'); await press('ArrowLeft'); await shown('2026-10-06'); await go('2026-12-30');
  checks.push('T goes to today; G types a date, Enter goes there, Escape cancels, and the planner keys work right after');
  checks.push('Left and Right move one day at a time, again and again; they do nothing while typing or in Report');
  await page.locator('.planner-row').first().focus(); await press('?'); await page.locator('.planner-help').waitFor(); const help = await page.locator('.planner-help').innerText();
  for (const text of ['Previous or next day', 'now prj', 'End now', 'fill prj', 'Fill the gap', 'Go to today', 'Go to a date']) assert(help.includes(text), text); await press('Escape'); await page.locator('.modal').waitFor({ state: 'detached' });
  checks.push('Help lists the day keys, now, and fill');

  const read = () => page.evaluate(() => app.vault.read(app.vault.getAbstractFileByPath('2026-12-30.md'))), before = await read();
  const remove = page.getByRole('button', { name: 'Remove 0m projects' }); await page.locator('.planner-day-action-section').screenshot({ path: 'artifacts/calendar-actions.png' });
  await remove.click(); await remove.waitFor({ state: 'detached' }); assert.equal(await read(), before.replace('MDR = 0\n', '').replace('JIB = 0\n', ''));
  assert.deepEqual(await page.locator('.planner-project-totals .planner-project-chip strong').allTextContents(), ['CHP']);
  await page.evaluate(() => app.plugins.plugins['thejaz-planner'].controller.undo()); await remove.waitFor(); assert.equal(await read(), before);
  checks.push('Remove 0m projects takes out only the 0m lines, disappears when there are none, and one Undo brings them back');

  // The setting, from the settings page.
  await page.evaluate(() => { app.setting.open(); app.setting.openTabById('thejaz-planner'); });
  let settings; for (let i = 0; i < 40 && !settings; i++) { for (const p of pages()) if (await p.locator('.planner-settings-box').count()) settings = p; if (!settings) await page.waitForTimeout(100); }
  await settings.locator('.setting-item', { hasText: 'Jalali calendar' }).locator('.checkbox-container').click();
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner'].controller.settings.jalaliDates === true); await page.evaluate(() => app.setting.close());
  assert.equal((await page.evaluate(() => app.plugins.plugins['thejaz-planner'].loadData())).jalaliDates, true);
  await page.waitForFunction(() => document.querySelector('.planner-date-navigation input')?.value === '9 Dey 1405');
  const type = async text => { await field.click(); await page.keyboard.type(text, { delay: 10 }); };
  await type('12.5.05'); assert.equal(await field.inputValue(), '12.5.05'); await press('Enter'); await shown('2026-08-03'); assert.equal(await field.inputValue(), '12 Mordad 1405');
  // The field keeps focus after Enter, with the date selected: the next one replaces it without a click.
  await page.keyboard.type('13.5.05'); await press('Enter'); await shown('2026-08-04');
  await go('2026-12-30'); await page.locator('.planner').first().focus(); await press('g'); await page.keyboard.type('12.5.05'); await press('Enter'); await shown('2026-08-03'); await press('ArrowRight'); await shown('2026-08-04');
  await type('1405/10/9'); await page.locator('.planner-streak').click(); await shown('2026-12-30');
  await type('31.7.05'); await press('Enter'); await page.locator('.notice', { hasText: 'is not a Jalali date' }).waitFor(); await shown('2026-12-30'); await press('Escape'); assert.equal(await field.inputValue(), '9 Dey 1405');
  checks.push('With the setting on, the field shows 9 Dey 1405, 12.5.05 goes to 12 Mordad 1405, and a day that does not exist is explained');
  await open.click(); await calendar.waitFor(); assert.equal(await title(), 'Dey 1405'); assert.match(await calendar.locator('.planner-calendar-title').innerText(), /Dec 2026 - Jan 2027/); assert.equal(await focused(), '2026-12-30');
  assert.equal(await cell('2026-12-30').locator('span').first().innerText(), '9'); assert.equal(await calendar.locator('.planner-calendar-footer .planner-calendar-other').innerText(), '30 Dec 2026');
  await cell('2026-12-22').hover(); assert.equal(await calendar.locator('.planner-calendar-footer .planner-calendar-other').innerText(), '22 Dec 2026');
  await press('PageUp'); assert.equal(await title(), 'Azar 1405'); await press('PageDown'); await cell('2026-12-28').click(); await shown('2026-12-28'); assert.equal(await field.inputValue(), '7 Dey 1405');
  assert.equal(await page.evaluate(() => app.vault.read(app.vault.getAbstractFileByPath('2026-12-28.md'))), before.replace('30 dec', '28 dec')); assert.equal(await page.locator('.planner-day-title').innerText(), 'plan for 28 dec 26');
  checks.push('The Jalali calendar shows both calendars, picks the right Gregorian day, and leaves notes and titles alone');
  await page.evaluate(async () => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.preset = 'custom'; v.rangeStart = '2026-12-01'; v.rangeEnd = '2026-12-30'; v.rangeRestored = true; v.switchMode('review'); });
  const start = page.getByRole('textbox', { name: 'Review start date', exact: true }); assert.equal(await start.inputValue(), '10 Azar 1405');
  await start.click(); await page.keyboard.type('1.10.05'); await press('Enter'); await page.waitForFunction(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.rangeStart === '2026-12-22');
  await page.locator('.planner-review-controls .planner-date-open').nth(1).click(); await calendar.waitFor(); assert((await calendar.boundingBox()).x >= 8); await press('Escape');
  await page.locator('.planner').first().screenshot({ path: 'artifacts/calendar-report.png' });
  checks.push('Report dates use the same field and calendar');

  // The longest date fits whole, or with a short month; the year is never cut off (0.3.39).
  const long = '2026-05-09', fits = () => page.evaluate(() => [...document.querySelectorAll('.planner-date-field input')].map(e => ({ text: e.value, cut: e.scrollWidth > e.clientWidth })));
  const shell = width => page.evaluate(width => { const e = document.querySelector('.planner-shell').parentElement; e.style.maxWidth = width ? width + 'px' : ''; }, width);
  const fonts = async font => { await page.evaluate(font => document.body.style.setProperty('--font-text', font), font); await page.waitForTimeout(150); };
  await go(long);
  for (const font of ['Segoe UI', 'Georgia']) { await fonts(font); await page.evaluate(font => { document.querySelector('.planner-date-field input').style.fontFamily = font; }, font); await page.waitForTimeout(100); assert.deepEqual(await fits(), [{ text: '19 Ordibehesht 1405', cut: false }], font); }
  await page.screenshot({ path: 'artifacts/calendar-long-date.png' });
  await shell(330); await page.waitForTimeout(200); const narrow = await fits(); assert(!narrow[0].cut, JSON.stringify(narrow)); await shell(0); await page.waitForTimeout(200); assert.equal((await fits())[0].text, '19 Ordibehesht 1405');
  await page.evaluate(() => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.preset = 'custom'; v.rangeStart = '2026-04-30'; v.rangeEnd = '2026-05-09'; v.switchMode('review'); }); await page.waitForTimeout(250);
  const both = await fits(); assert.equal(both.length, 2); assert(both.every(f => !f.cut && f.text.endsWith(' 1405')), JSON.stringify(both));
  await shell(420); await page.waitForTimeout(200); const tight = await fits(); assert(tight.every(f => !f.cut && f.text.endsWith(' 1405')), JSON.stringify(tight)); console.log(JSON.stringify({ narrow, both, tight })); await shell(0); await fonts('');
  checks.push('The longest Jalali date is never cut off: whole in Activity, with a short month where there is no room');
  await go('2026-12-30');
  for (const theme of ['light', 'dark']) for (const jalali of [false, true]) {
    await page.evaluate(async ({ theme, jalali }) => { document.body.classList.toggle('theme-dark', theme === 'dark'); document.body.classList.toggle('theme-light', theme === 'light'); await app.plugins.plugins['thejaz-planner'].controller.updateSettings({ jalaliDates: jalali }); }, { theme, jalali });
    await page.waitForFunction(jalali => (document.querySelector('.planner-date-navigation input')?.type === 'text') === jalali, jalali); await page.waitForTimeout(150);
    await open.click(); await calendar.waitFor(); await page.screenshot({ path: `artifacts/calendar-${jalali ? 'jalali' : 'gregorian'}-${theme}.png` });
    if (jalali && theme === 'light') { await calendar.locator('.planner-calendar-title').click(); await calendar.screenshot({ path: 'artifacts/calendar-months.png' }); await press('Escape'); }
    await press('Escape'); await calendar.waitFor({ state: 'detached' });
  }
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-calendar.json', JSON.stringify({ version, checks, errors }, null, 2)); console.log(checks.join('\n'));
} finally {
  await page?.evaluate(async notes => {
    app.setting.close(); const c = app.plugins.plugins['thejaz-planner'].controller;
    for (const leaf of app.workspace.getLeavesOfType('thejaz-planner')) leaf.view.datePicker?.hide();
    for (const path of notes) { const file = app.vault.getAbstractFileByPath(path); if (file) await app.vault.delete(file); }
    if (window.plannerBefore) { document.body.className = window.plannerBefore.body; await c.updateSettings({ jalaliDates: window.plannerBefore.settings.jalaliDates }); Object.assign(c.settings, window.plannerBefore.settings); await c.saveSettings(); }
  }, notes).catch(() => {});
  await browser.close();
}
