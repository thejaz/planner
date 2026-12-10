import { assertTestVault } from './paths.mjs';
// Native check (0.3.33): the entry and editing panels take their tint from the theme's accent
// color in light and dark themes, never a fixed violet. Screenshots go to artifacts/ for review.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const checks = [], errors = [];
const day = '2001-03-04', path = `${day}.md`;
try {
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await assertTestVault(page);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller.indexed);
  await page.evaluate(async ({ path }) => {
    if (!app.vault.getAbstractFileByPath(path)) await app.vault.create(path, '## plan for 4 mar 01\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : break\n\n---\n\nSUM = 0\n');
  }, { path });
  await page.waitForFunction(path => app.plugins.plugins['thejaz-planner'].controller.days.has(path), path);
  await page.evaluate(() => { window.plannerThemeBefore = document.body.classList.contains('theme-dark') ? 'dark' : 'light'; });
  // A distinctive accent: every tint must be derived from it.
  const accent = [200, 120, 0];
  const tints = theme => page.evaluate(async ({ theme, accent, day }) => {
    document.body.classList.toggle('theme-dark', theme === 'dark');
    document.body.classList.toggle('theme-light', theme === 'light');
    document.body.style.setProperty('--interactive-accent', `rgb(${accent.join(', ')})`);
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate(day);
    let row = null; for (let i = 0; i < 40 && !row; i++) { await new Promise(r => setTimeout(r, 100)); row = v.contentEl.querySelector('.planner-row[data-index="1"]'); }
    await v.startActivityEdit(1);
    let editor = null; for (let i = 0; i < 40 && !editor; i++) { await new Promise(r => setTimeout(r, 100)); editor = v.contentEl.querySelector('.planner-activity-editor'); }
    // Wait out the panel's color transition, which would otherwise be read halfway.
    await new Promise(r => setTimeout(r, 400));
    const style = element => getComputedStyle(element);
    return { panel: style(editor).backgroundColor, border: style(editor).borderTopColor, field: style(editor.querySelector('textarea')).backgroundColor };
  }, { theme, accent, day });
  const derived = (value, alpha) => {
    // color-mix with transparent keeps the accent's own channels, at the given opacity.
    const channels = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+) \/ ([\d.]+)\)/.exec(value) ?? /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(value);
    assert(channels, `unexpected color ${value}`);
    const scale = value.startsWith('color(') ? 255 : 1;
    const rgb = channels.slice(1, 4).map(c => Math.round(Number(c) * scale));
    assert.deepEqual(rgb, accent, `${value} is not the accent`);
    assert(Math.abs(Number(channels[4]) - alpha) < 0.005, `${value} opacity is not ${alpha}`);
  };
  const shot = async name => {
    const editor = page.locator('.planner-activity-editor').first();
    await editor.screenshot({ path: `artifacts/theme-colors-${name}.png` });
  };
  const light = await tints('light');
  derived(light.panel, 0.055); derived(light.border, 0.30); derived(light.field, 0.10);
  await shot('light');
  checks.push('Light theme: the editing panel, its focused border, and its text field are tinted from the accent color');
  await page.evaluate(() => app.workspace.getLeavesOfType('thejaz-planner')[0].view.leaveActivityEditor(() => undefined));
  const dark = await tints('dark');
  derived(dark.panel, 0.075); derived(dark.border, 0.30); derived(dark.field, 0.12);
  await shot('dark');
  checks.push('Dark theme: the same parts use the accent color at the dark-theme strengths');
  await page.evaluate(async ({ path }) => {
    const v = app.workspace.getLeavesOfType('thejaz-planner')[0].view;
    await v.leaveActivityEditor(() => undefined);
    document.body.style.removeProperty('--interactive-accent');
    const before = window.plannerThemeBefore;
    document.body.classList.toggle('theme-dark', before === 'dark'); document.body.classList.toggle('theme-light', before !== 'dark');
    const file = app.vault.getAbstractFileByPath(path); if (file) await app.vault.delete(file);
  }, { path });
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-theme-colors.json', JSON.stringify({ version, checks, errors, light, dark }, null, 2));
  console.log(JSON.stringify({ checks, light, dark }, null, 2));
} finally { await browser.close(); }
