import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { assertTestVault } from './paths.mjs';

// Exercise the real Add form at each persistence boundary in the isolated native vault.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
try {
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await assertTestVault(page);
  for (const [mode, date] of [
    ['initial intent', '2002-03-18'], ['row acknowledgment', '2002-03-19'],
    ['footer intent', '2002-03-20'], ['manual project sync', '2002-03-21'], ['footer write', '2002-03-22']
  ]) {
    const path = date + '.md';
    const result = await page.evaluate(async ({ date, path, mode }) => {
      const plugin = app.plugins.plugins['thejaz-planner'], c = plugin.controller, v = await plugin.open();
      if (app.vault.getAbstractFileByPath(path)) throw Error('Expected an unused synthetic day.');
      const note = '## plan for ' + Number(date.slice(8)) + ' mar 02\n\n### morning\n- [x] 09:00 (n/a) : awake\n\n---\n\nSUM = 0\n';
      await app.vault.create(path, note);
      await c.index(); await c.whenIdle();
      v.switchMode('day'); await v.navigate(date);
      const automatic = c.settings.autoUpdate, persist = c.journal.persist, sync = c.synchronizeProjects, replace = c.port.replace;
      let injected = false, error = '';
      try {
        c.settings.autoUpdate = mode !== 'manual project sync';
        if (mode === 'manual project sync') {
          c.synchronizeProjects = async () => { injected = true; throw Error(mode); };
        } else if (mode === 'footer write') {
          c.port.replace = function (key, before, after) {
            if (key === path && after.includes('SUM = 30')) { injected = true; throw Error(mode); }
            return replace.call(this, key, before, after);
          };
        } else {
          c.journal.persist = function (data) {
            const op = data.operations.at(-1), writes = op?.writes;
            if (op?.state === 'pending' && writes[0]?.path === path) {
              const stage = writes.length > 1 ? 'footer intent' : writes[0].state === 'saved' ? 'row acknowledgment' : 'initial intent';
              if (!injected && stage === mode) { injected = true; throw Error(mode); }
            }
            return persist.call(this, data);
          };
        }
        v.selected = 0; v.entryMode = 'log'; v.captureOpen = true; v.draft = '09:30 30 chp';
        try { await v.submit(); } catch (e) { error = e.message; }
        const text = await c.port.read(path);
        const op = c.journal.data.operations.filter(o => o.writes.some(w => w.path === path)).at(-1);
        return { injected, error, draft: v.draft, rows: text.split('09:30 (30) : chp').length - 1,
          state: op?.state, pending: op?.summaryPending, issue: c.issues.get(path) ?? '', recovery: c.issues.get('recovery') ?? '' };
      } finally {
        c.journal.persist = persist; c.synchronizeProjects = sync; c.port.replace = replace; c.settings.autoUpdate = automatic;
      }
    }, { date, path, mode });
    assert.equal(result.injected, true, mode);
    if (mode === 'initial intent') {
      assert.equal(result.rows, 0); assert.equal(result.draft, '09:30 30 chp'); assert.equal(result.error, mode);
    } else {
      assert.equal(result.rows, 1); assert.equal(result.draft, ''); assert.equal(result.error, '');
      if (mode === 'manual project sync') assert.equal(result.pending, false);
      // 0.3.25: when only recording the row fails, the change carries on: its footer write completes
      // the same operation, so nothing is left to finish and the day needs no entry.
      if (mode === 'row acknowledgment') {
        assert.equal(result.state, 'done'); assert.doesNotMatch(result.recovery, /Finish interrupted edits/); assert.equal(result.issue, '');
      }
      if (mode === 'footer write') {
        assert.equal(result.state, 'interrupted'); assert.match(result.recovery, /Finish interrupted edits/);
        const remaining = await page.evaluate(async path => {
          const c = app.plugins.plugins['thejaz-planner'].controller;
          await c.recover();
          return { day: c.issues.get(path) ?? '', recovery: c.issues.get('recovery') ?? '' };
        }, path);
        assert.doesNotMatch(remaining.recovery, /Finish interrupted edits/);
        assert.equal(remaining.day, '');
      }
      if (mode === 'footer intent') assert.equal(result.state, 'done');
      if (mode === 'footer intent') {
        assert.match(result.issue, /Compare totals/);
        const panel = page.locator('.planner-notices');
        await panel.locator('button').filter({ hasText: 'Compare totals | ' + date }).evaluate(button => {
          button.closest('details').open = true;
          button.click();
        });
        await page.getByRole('button', { name: 'Use calculated totals', exact: true }).click();
      }
      if (mode === 'row acknowledgment' || mode === 'footer intent' || mode === 'footer write') {
        await page.waitForFunction(async path => {
          const note = await app.plugins.plugins['thejaz-planner'].controller.port.read(path);
          return note?.includes('SUM = 30') && note.split('09:30 (30) : chp').length === 2;
        }, path);
      }
    }
    console.log('Passed:', mode);
  }
} finally { await browser.close(); }
