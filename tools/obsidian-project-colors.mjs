import { assertTestVault } from './paths.mjs';
// Native check (0.3.16): Settings > Projects & groups offers a color per project. The swatch
// opens twelve hues and Automatic; a choice is saved in settings only, shows at once on the
// planner's project chips, and Automatic returns the project to its old color. Screenshots of
// the open swatches in the light and dark themes go to artifacts.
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
  const code = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller;
    await c.setReviewPreferences({ projectColors: {} });
    return c.projectCodes()[0];
  });
  assert(code, 'the test vault has a project');
  const before = await page.evaluate(code => app.plugins.plugins['thejaz-planner'].controller.projectHue(code), code);
  const readNotes = () => page.evaluate(() => Promise.all(app.vault.getMarkdownFiles().map(f => app.vault.read(f))).then(t => t.join('\n')));
  const notes = await readNotes();

  // Open Settings at Projects & groups; Obsidian may show Settings in its own window.
  const openSettings = async () => {
    await page.evaluate(() => { app.setting.open(); app.setting.openTabById('thejaz-planner'); });
    for (let i = 0; i < 50; i++) {
      for (const candidate of browser.contexts().flatMap(c => c.pages())) if (await candidate.locator('.planner-settings').count()) return candidate;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Planner settings did not open');
  };
  const controls = settingsPage => ({
    button: settingsPage.getByRole('button', { name: `Color for ${code}`, exact: true }),
    palette: settingsPage.getByRole('group', { name: `Colors for ${code}`, exact: true })
  });
  let settings = await openSettings();
  if (settings !== page) settings.on('pageerror', e => errors.push(e.message));
  let { button, palette } = controls(settings);
  await button.waitFor();
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await palette.waitFor();
  assert.equal(await palette.locator('.planner-color-swatch').count(), 12);
  assert.equal(await palette.getByRole('button', { name: 'Automatic', exact: true }).getAttribute('aria-pressed'), 'true');
  checks.push('The color swatch beside a project opens twelve hues and Automatic, with Automatic marked while no color is chosen');

  for (const theme of ['light', 'dark']) {
    await settings.evaluate(theme => { document.body.classList.remove('theme-light', 'theme-dark'); document.body.classList.add(`theme-${theme}`); }, theme);
    await settings.locator('.planner-project-setting-row', { has: palette }).screenshot({ path: `artifacts/project-colors-${theme}.png` });
  }
  await settings.evaluate(() => { document.body.classList.remove('theme-dark'); document.body.classList.add('theme-light'); });

  // Choose green: saved in settings only, swatches close, every view shows it.
  // By keyboard, as a check that focus returns to the project's color button afterward.
  await palette.getByRole('button', { name: 'green', exact: true }).focus();
  await settings.keyboard.press('Enter');
  await page.waitForFunction(code => app.plugins.plugins['thejaz-planner'].controller.settings.projectColors[code] === 140, code);
  await palette.waitFor({ state: 'detached' });
  const saved = await page.evaluate(async () => (await app.plugins.plugins['thejaz-planner'].loadData()).projectColors);
  assert.deepEqual(saved, { [code]: 140 });
  assert.equal(await button.evaluate(el => el.style.getPropertyValue('--planner-project-hue')), '140');
  assert.equal(await settings.evaluate(() => document.activeElement?.dataset.plannerAccessibleName ?? null), `Color for ${code}`);
  await page.evaluate(() => app.setting.close());
  const chipHue = await page.evaluate(async code => {
    // A synthetic fixture day that logs the project.
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2026-10-15'); await new Promise(resolve => setTimeout(resolve, 400));
    const chip = [...v.contentEl.querySelectorAll('.planner-project-chip, .planner-project-name')].find(el => el.textContent.toUpperCase().includes(code));
    return chip?.style.getPropertyValue('--planner-project-hue') ?? null;
  }, code);
  assert.equal(chipHue, '140');
  assert.equal(await readNotes(), notes, 'no note changes');
  checks.push('Choosing green by keyboard saves it in plugin settings only, closes the swatches, returns focus to the color button and colors the project in the planner; no note changes');

  // Automatic returns the old color.
  settings = await openSettings();
  ({ button, palette } = controls(settings));
  await button.waitFor(); await button.scrollIntoViewIfNeeded(); await button.click();
  await palette.getByRole('button', { name: 'Automatic', exact: true }).click();
  await page.waitForFunction(code => !(code in app.plugins.plugins['thejaz-planner'].controller.settings.projectColors), code);
  assert.equal(await page.evaluate(code => app.plugins.plugins['thejaz-planner'].controller.projectHue(code), code), before);
  await page.evaluate(() => app.setting.close());
  checks.push('Automatic removes the choice and the project returns to its earlier color');

  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-project-colors.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(JSON.stringify({ version, checks, errors }, null, 2));
} finally { await browser.close(); }
