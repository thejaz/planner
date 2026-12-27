import { assertTestVault } from './paths.mjs';
// Native check (0.3.34): the closed "Add an activity..." box shows only where a section has no
// activities, also when nothing is checked or the source was cleared and pasted again.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [], day = '2001-03-05', path = `${day}.md`;
const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
try {
  await assertTestVault(page);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  const note = (morning, heading = 'morning') => `## plan for 5 mar 01\n\n### ${heading}\n\n${morning}\n### evening\n\n- [ ] 19:15 (15) : dinner\n\n---\n\nSUM = 0\n`;
  const open = '- [ ] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : breakfast\n\n', done = open.replaceAll('[ ]', '[x]');
  const write = async text => {
    await page.evaluate(async ({ path, text }) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (file) await app.vault.modify(file, text); else await app.vault.create(path, text);
    }, { path, text });
    await page.waitForFunction(({ path, text }) => app.plugins.plugins['thejaz-planner'].controller.days.get(path)?.text === text, { path, text });
  };
  const show = () => page.evaluate(async day => { const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate(day); }, day);
  const rows = count => page.waitForFunction(count => app.workspace.getLeavesOfType('thejaz-planner')[0].view.day?.entries.length === count
    && document.querySelectorAll('.planner-row').length === count, count);
  const box = page.locator('.planner-capture').first(), selected = () => page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.selected);

  await write(note(open)); await show(); await rows(3);
  assert.equal(await selected(), -1); assert.equal(await box.isVisible(), false);
  assert.equal(await page.locator('.planner-section-add:visible').count(), 2);
  checks.push('A day with activities and nothing checked shows no box; each section keeps Add activity');

  await page.evaluate(() => { const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view; v.section = 'morning'; v.focusEntry(); });
  const input = page.locator('[data-planner-key="quick-entry"]').first();
  assert.equal(await input.isVisible(), true); await input.fill('10:00 30 break'); await page.keyboard.press('Escape');
  assert.equal(await box.isVisible(), true); assert.match(await box.innerText(), /continue your activity/i);
  await page.locator('.planner-capture-toggle').first().click(); await input.fill(''); await page.keyboard.press('Escape');
  assert.equal(await box.isVisible(), false);
  assert(await page.evaluate(() => document.activeElement.matches('.planner-section-add') && document.activeElement.closest('.planner-section').dataset.plannerSection === 'morning'));
  checks.push('The box opens by command, stays while it holds a draft, and once empty hands focus to the section\'s Add activity');

  await write(note(open, 'work')); await show(); await rows(3);
  assert.equal(await box.isVisible(), false);
  checks.push('A day without a morning section shows no box above its activities');

  await write(note(done)); await show(); await rows(3); assert.equal(await selected(), 1);
  await write('## plan for 5 mar 01\n\n### morning\n\n---\n\nSUM = 0\n'); await rows(0);
  assert.equal(await box.isVisible(), true);
  checks.push('An empty section still shows the box');
  await write(note(done)); await rows(3);
  await page.waitForFunction(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.selected === 1);
  assert.equal(await box.isVisible(), false);
  checks.push('Pasting activities into a source saved empty selects the last checked one again and shows no box');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-entry-box.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(checks.join('\n'));
} finally {
  await page?.evaluate(async path => { const file = app.vault.getAbstractFileByPath(path); if (file) await app.vault.delete(file); }, path).catch(() => {});
  await browser.close();
}
