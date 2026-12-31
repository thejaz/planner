import { assertTestVault } from './paths.mjs';
// Native check (0.3.36): the settings form refuses a code that is already a project, changing
// nothing, and names the project it adds. A summary line that went missing is put back, and a
// removed code can be added again.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], path = 'duplicate-project-summary.md', pages = () => browser.contexts().flatMap(c => c.pages());
const main = pages().find(p => p.url().startsWith('app://obsidian.md/'));
let settings;
try {
  await assertTestVault(main); main.on('pageerror', e => errors.push(e.message));
  await main.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  await main.evaluate(async path => {
    const c = app.plugins.plugins['thejaz-planner'].controller;
    window.plannerSettingsBefore = structuredClone(c.settings); c.settings.autoUpdate = false; c.settings.summaryPath = path; await c.saveSettings();
    await app.vault.create(path, '### Days (2016-01-01 - 2016-01-01)\n\n### Projects\n🦉 ZZA = 0\n'); await c.index(); await c.whenIdle();
    app.setting.open(); app.setting.openTabById('thejaz-planner');
  }, path);
  for (let i = 0; i < 40 && !settings; i++) { for (const page of pages()) if (await page.locator('.planner-project-tools').count()) settings = page; if (!settings) await main.waitForTimeout(100); }
  assert(settings, 'no settings window'); if (settings !== main) settings.on('pageerror', e => errors.push(e.message));
  const code = settings.getByRole('textbox', { name: 'New project code' }), emoji = settings.getByRole('textbox', { name: 'New project emoji' });
  const add = async (value, symbol) => { await code.fill(value); await emoji.fill(symbol); await code.press('Enter'); };
  const status = settings.locator('.planner-project-settings > .planner-settings-status'), error = settings.locator('.planner-project-settings > .planner-error');
  const state = () => main.evaluate(async path => { const c = app.plugins.plugins['thejaz-planner'].controller; await c.whenIdle(); return { codes: c.projectCodes(), emoji: c.settings.projectEmojis.ZZP, summary: await app.vault.read(app.vault.getAbstractFileByPath(path)), operations: c.journal.data.operations.length }; }, path);

  await add('zzp', '🍎'); await status.filter({ hasText: 'ZZP added.' }).waitFor();
  const created = await state(); assert(created.codes.includes('ZZP')); assert.equal(created.emoji, '🍎'); assert(created.summary.includes('🍎 ZZP = 0'));
  assert.equal(await code.inputValue(), '');
  checks.push('A new project is added and named in the message');
  for (const [value, symbol] of [['ZZP', ''], [' zzp ', '🍌']]) {
    await add(value, symbol); await error.filter({ hasText: 'ZZP is already a project.' }).waitFor();
    assert.equal(await status.innerText(), ''); assert.equal(await code.inputValue(), value); assert.deepEqual(await state(), created);
  }
  checks.push('The same code in any case, with or without an emoji, is refused; the emoji, summary, and Undo history stay, and so does what was typed');

  await main.evaluate(async path => { const c = app.plugins.plugins['thejaz-planner'].controller, file = app.vault.getAbstractFileByPath(path); await app.vault.modify(file, (await app.vault.read(file)).replace('🍎 ZZP = 0\n', '')); await c.index(); await c.whenIdle(); }, path);
  assert(!(await state()).summary.includes('ZZP'));
  await add('zzp', '🍌'); await status.filter({ hasText: 'ZZP was already a project. Its missing summary line was put back.' }).waitFor();
  const restored = await state(); assert.equal(restored.emoji, '🍎'); assert.equal(restored.summary, created.summary); assert.deepEqual(restored.codes, created.codes);
  checks.push('When the summary has lost the project\'s line, adding the code puts it back with the project\'s own emoji');
  await main.evaluate(async () => { const c = app.plugins.plugins['thejaz-planner'].controller; await c.applyProjectRemoval(await c.previewProjectRemoval('ZZP', 'unlink')); });
  assert(!(await state()).codes.includes('ZZP'));
  await add('ZZP', '🍌'); await status.filter({ hasText: 'ZZP added.' }).waitFor(); assert.equal((await state()).emoji, '🍌');
  checks.push('A removed code can be added again');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-duplicate-project.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(checks.join('\n'));
} finally {
  await main?.evaluate(async path => {
    app.setting.close(); const c = app.plugins.plugins['thejaz-planner'].controller, file = app.vault.getAbstractFileByPath(path);
    if (file) await app.vault.delete(file);
    if (window.plannerSettingsBefore) { Object.assign(c.settings, window.plannerSettingsBefore); await c.saveSettings(); }
  }, path).catch(() => {});
  await browser.close();
}
