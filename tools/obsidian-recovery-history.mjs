import { assertTestVault } from './paths.mjs';
// Native check (0.3.13): recovery files that exist but cannot be read are reported, copied aside
// and replaced by fresh history, so the next start is quiet; Dismiss hides the message. A summary
// paused by the overwrite guard keeps its pause when the note is renamed.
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
  const restart = () => page.evaluate(async () => {
    await app.plugins.disablePlugin('thejaz-planner'); await app.plugins.enablePlugin('thejaz-planner');
  }).then(() => page.waitForFunction(() => app.plugins.plugins['thejaz-planner']?.controller?.initialized));

  // Damage both snapshots, then start the plugin again.
  await page.evaluate(async () => {
    const dir = `${app.vault.configDir}/plugins/thejaz-planner`;
    for (const name of await app.vault.adapter.list(dir).then(l => l.files)) if (name.includes('recovery-unreadable-')) await app.vault.adapter.remove(name);
    await app.vault.adapter.write(`${dir}/recovery-0.json`, 'damaged 0');
    await app.vault.adapter.write(`${dir}/recovery-1.json`, 'damaged 1');
  });
  await restart();
  const after = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, dir = `${app.vault.configDir}/plugins/thejaz-planner`;
    const files = (await app.vault.adapter.list(dir)).files.map(f => f.split('/').pop());
    const copies = files.filter(f => f.startsWith('recovery-unreadable-')).sort();
    const contents = await Promise.all(copies.map(f => app.vault.adapter.read(`${dir}/${f}`)));
    const fresh = await Promise.all(['recovery-0.json', 'recovery-1.json'].map(f => app.vault.adapter.read(`${dir}/${f}`).then(t => { try { JSON.parse(t); return true; } catch { return false; } })));
    return { message: c.issues.get('recovery-history'), copies, contents, fresh };
  });
  assert(after.message?.includes('could not be read') && after.message.includes('Your notes are unchanged') && after.message.includes('Choose Dismiss'), JSON.stringify(after));
  assert.equal(after.copies.length, 2, JSON.stringify(after));
  assert.deepEqual(after.contents.sort(), ['damaged 0', 'damaged 1']);
  assert(after.fresh.some(Boolean), JSON.stringify(after));
  checks.push('Two unreadable recovery files are reported (notes unchanged), copied aside unchanged as recovery-unreadable files, and fresh history is written');

  // Dismiss from the attention panel.
  await page.evaluate(async () => { const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); });
  const panel = page.locator('.planner-notices');
  await panel.locator('summary').click();
  await panel.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await page.waitForFunction(() => !app.plugins.plugins['thejaz-planner'].controller.issues.has('recovery-history'));
  checks.push('Dismiss in the attention panel hides the message');

  // The next start reads the fresh history and says nothing.
  await restart();
  assert.equal(await page.evaluate(() => app.plugins.plugins['thejaz-planner'].controller.issues.has('recovery-history')), false);
  checks.push('The next start reads the fresh history without a message');

  // A paused summary keeps its pause when renamed.
  const paused = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller;
    for (const path of ['pause-check.md', 'pause-check-renamed.md']) { const f = app.vault.getAbstractFileByPath(path); if (f) await app.vault.delete(f); }
    const file = await app.vault.create('pause-check.md', '### Days (2004-01-01 - 2004-01-31)\n### Projects\nCHP = 5\n');
    c.pausedSummaries.add('pause-check.md');
    await app.fileManager.renameFile(file, 'pause-check-renamed.md');
    await new Promise(resolve => setTimeout(resolve, 300));
    const result = { old: c.pausedSummaries.has('pause-check.md'), renamed: c.pausedSummaries.has('pause-check-renamed.md') };
    c.pausedSummaries.delete('pause-check-renamed.md');
    await app.vault.delete(app.vault.getAbstractFileByPath('pause-check-renamed.md'));
    return result;
  });
  assert.deepEqual(paused, { old: false, renamed: true });
  checks.push('A paused summary stays paused under its new name after a rename');

  // 0.3.17: a toggle whose summary write failed, on a day edited afterward, finishes by
  // recalculating the summary instead of refusing for good.
  const stuck = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, day = '2002-03-01.md', summary = 'stuck-check-summary.md';
    const store = async (path, text) => { const f = app.vault.getAbstractFileByPath(path); if (f) await app.vault.modify(f, text); else await app.vault.create(path, text); };
    const previous = { summaryPath: c.settings.summaryPath, autoUpdate: c.settings.autoUpdate };
    c.settings.summaryPath = summary; c.settings.autoUpdate = true; await c.saveSettings();
    await store(day, '## plan for 1 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : chp\n\n---\n\nSUM = 0\n');
    await store(summary, '### Days\n2002-03-01 = 0\n2002-03-02 = 0\n\n### Projects\n🦉 CHP = 0\n\n### Results\nDays (2002-03-01 - 2002-03-02): 2d\n');
    await c.index(); await c.whenIdle();
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2002-03-01');
    for (let i = 0; i < 40 && v.day?.path !== day; i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-01'); }
    await c.whenIdle();
    // The summary write fails once, as when Obsidian is busy or closes while saving.
    const replace = c.port.replace.bind(c.port);
    c.port.replace = async (path, expected, text) => { if (path === summary) throw new Error('synthetic disk failure'); return replace(path, expected, text); };
    v.selected = 1; let failed = '';
    try { await v.toggle(); } catch (e) { failed = e.message; }
    await c.whenIdle(); c.port.replace = replace;
    const interrupted = c.journal.data.operations.filter(o => o.state === 'interrupted').length;
    // The day moves on before the stopped edit is finished.
    const raw = await c.port.read(day); await store(day, raw.replace('- [ ] 09:30 (30) : chp', '- [ ] 09:30 (30) : chp\n- [ ] 10:00 (30) : tea'));
    await c.index(); await c.whenIdle();
    let refused = '';
    try { await c.recover(); } catch (e) { refused = e.message; }
    await c.whenIdle();
    const result = { failed, interrupted, refused, left: c.journal.data.operations.filter(o => o.state === 'interrupted' || o.state === 'pending').length,
      summary: await c.port.read(summary), issue: c.issues.get('recovery') ?? '' };
    c.settings.summaryPath = previous.summaryPath; c.settings.autoUpdate = previous.autoUpdate; await c.saveSettings();
    for (const path of [day, summary]) { const f = app.vault.getAbstractFileByPath(path); if (f) await app.vault.delete(f); }
    return result;
  });
  assert(stuck.interrupted >= 1, JSON.stringify(stuck));
  assert.equal(stuck.refused, '', JSON.stringify(stuck));
  assert.equal(stuck.left, 0, JSON.stringify(stuck));
  // The same summary a toggle that never failed writes.
  assert(stuck.summary.includes('2002-03-01 = 30 🦥'), JSON.stringify(stuck));
  checks.push('A completion whose summary write failed, on a day edited afterward, finishes: the stale summary write is dropped and the summary is recalculated as an unfailed toggle would (30m)');

  // 0.3.22: once a change is saved, a failing summary step is reported, not thrown, so the
  // entry form clears and the change is not entered twice.
  const reported = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, day = '2002-03-02.md';
    const f = app.vault.getAbstractFileByPath(day); if (f) await app.vault.delete(f);
    await app.vault.create(day, '## plan for 2 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : chp\n\n---\n\nSUM = 0\n');
    await c.index(); await c.whenIdle();
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2002-03-02');
    for (let i = 0; i < 40 && v.day?.path !== day; i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-02'); }
    await c.whenIdle();
    const check = c.checkSummaryStatus.bind(c);
    c.checkSummaryStatus = async () => { c.checkSummaryStatus = check; throw new Error('synthetic summary failure'); };
    v.selected = 1; let thrown = '';
    try { await v.toggle(); } catch (e) { thrown = e.message; }
    await c.whenIdle();
    const result = { thrown, saved: (await c.port.read(day)).includes('- [x] 09:30 (30) : chp'), issue: c.issues.get('summary') ?? '' };
    c.checkSummaryStatus = check; c.issues.delete('summary');
    await app.vault.delete(app.vault.getAbstractFileByPath(day));
    return result;
  });
  // 0.3.23: a daily total that fails to save after the activity is saved is reported too, and
  // with automatic totals off a failed check never offers Retry summary update.
  const more = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, day = '2002-03-03.md';
    const make = async () => { const f = app.vault.getAbstractFileByPath(day); if (f) await app.vault.delete(f);
      await app.vault.create(day, '## plan for 3 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : chp\n- [ ] 10:00 (30) : chp\n\n---\n\nSUM = 0\n');
      await c.index(); await c.whenIdle();
      const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2002-03-03');
      for (let i = 0; i < 40 && v.day?.path !== day; i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-03'); }
      await c.whenIdle(); return v; };
    let v = await make();
    const append = c.journal.append.bind(c.journal);
    c.journal.append = async () => { c.journal.append = append; throw new Error('synthetic total failure'); };
    v.selected = 1; let thrownTotal = '';
    try { await v.toggle(); } catch (e) { thrownTotal = e.message; }
    await c.whenIdle(); c.journal.append = append;
    const total = { thrown: thrownTotal, saved: (await c.port.read(day)).includes('- [x] 09:30 (30) : chp'), issue: c.issues.get(day) ?? '' };
    c.issues.delete(day); c.journal.data.operations = c.journal.data.operations.filter(o => o.state !== 'interrupted'); await c.journal.save();
    const auto = c.settings.autoUpdate; c.settings.autoUpdate = false;
    v = await make();
    const check = c.checkSummaryStatus.bind(c);
    c.checkSummaryStatus = async () => { c.checkSummaryStatus = check; throw new Error('synthetic check failure'); };
    v.selected = 2; let thrownCheck = '';
    try { await v.toggle(); } catch (e) { thrownCheck = e.message; }
    await c.whenIdle(); c.checkSummaryStatus = check;
    const manual = { thrown: thrownCheck, issue: c.issues.get('summary') ?? '' };
    c.settings.autoUpdate = auto; c.issues.delete('summary');
    await app.vault.delete(app.vault.getAbstractFileByPath(day));
    return { total, manual };
  });
  assert(more.total.thrown === '' && more.total.saved && more.total.issue.startsWith('Activity saved. The daily total still needs updating'), JSON.stringify(more));
  assert(more.manual.thrown === '' && more.manual.issue.includes('checking the summary failed') && !more.manual.issue.includes('Retry'), JSON.stringify(more));
  checks.push('A daily total that fails to save after the activity is saved is reported, not thrown; with automatic totals off, a failed check does not offer Retry summary update');
  // An acknowledgment failure still leaves the activity saved. For conflicting totals,
  // an unknown end time with recorded minutes and an unknown project duration differ.
  const ack = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, day = '2002-03-04.md';
    const unknownEnd = '2002-03-05.md', unknownMinutes = '2002-03-06.md';
    for (const path of [day, unknownEnd, unknownMinutes]) { const f = app.vault.getAbstractFileByPath(path); if (f) await app.vault.delete(f); }
    await app.vault.create(day, '## plan for 4 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : chp\n\n---\n\nSUM = 0\n');
    const knownCredit = '## plan for 5 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [x] ? (30) : chp\n\n---\n\nCHP = 90\nSUM = 90\n';
    const unknownCredit = knownCredit.replace('5 mar', '6 mar').replace('? (30)', '09:30 (?)');
    await app.vault.create(unknownEnd, knownCredit);
    await app.vault.create(unknownMinutes, unknownCredit);
    await c.index(); await c.whenIdle();
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2002-03-04');
    // On a fresh vault the day may reach the index a moment later; wait until the view shows it.
    for (let i = 0; i < 40 && v.day?.path !== day; i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-04'); }
    await c.whenIdle();
    const save = c.journal.save.bind(c.journal); let saves = 0;
    c.journal.save = async () => { if (++saves === 2) { c.journal.save = save; throw new Error('synthetic storage failure'); } return save(); };
    v.selected = 1; let thrown = '';
    try { await v.toggle(); } catch (e) { thrown = e.message; }
    await c.whenIdle(); c.journal.save = save;
    const saved = (await c.port.read(day)).includes('- [x] 09:30 (30) : chp');
    let finished = '';
    try { await c.recover(); } catch (e) { finished = e.message; }
    const left = c.journal.data.operations.filter(o => o.state === 'interrupted' || o.state === 'pending').length;
    const compareKnown = c.canCompareTotals(c.days.get(unknownEnd));
    const compareUnknown = c.canCompareTotals(c.days.get(unknownMinutes));
    await v.navigate('2002-03-06');
    const unknownButton = [...v.contentEl.querySelectorAll('.planner-diagnostics button')].some(b => b.textContent === 'Compare totals');
    await v.navigate('2002-03-05');
    for (let i = 0; i < 30 && (v.day?.path !== '2002-03-05.md' || !v.contentEl.querySelector('.planner-diagnostics')); i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-05'); }
    const knownButton = [...v.contentEl.querySelectorAll('.planner-diagnostics button')].some(b => b.textContent === 'Compare totals');
    const preserved = await c.port.read(unknownMinutes) === unknownCredit;
    for (const path of [day, unknownEnd, unknownMinutes]) { c.issues.delete(path); await app.vault.delete(app.vault.getAbstractFileByPath(path)); }
    return { thrown, saved, finished, left, compareKnown, compareUnknown, preserved, unknownButton, knownButton };
  });
  assert(ack.thrown === '' && ack.saved && ack.finished === '' && ack.left === 0, JSON.stringify(ack));
  assert.equal(ack.compareKnown, true, JSON.stringify(ack));
  assert.equal(ack.compareUnknown, false, JSON.stringify(ack));
  assert.equal(ack.unknownButton, false, JSON.stringify(ack));
  assert.equal(ack.knownButton, true, JSON.stringify(ack));
  assert.equal(ack.preserved, true, JSON.stringify(ack));
  checks.push('Finish completes recovery of a saved activity after an acknowledgment failure');
  checks.push('Compare totals accepts an unknown end time with known project minutes and is unavailable for unknown checked project minutes; the latter note is preserved');
  // 0.3.25: an Undo whose recovery record cannot be stored still counts as done (a repeated Undo
  // would undo a second change), and a stopped change made only of a summary write finishes.
  const undoAck = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, day = '2002-03-06.md';
    const f = app.vault.getAbstractFileByPath(day); if (f) await app.vault.delete(f);
    await app.vault.create(day, '## plan for 6 mar 02\n\n### morning\n\n- [x] 09:00 (n/a) : awake\n- [ ] 09:30 (30) : chp\n- [ ] 10:00 (30) : chp\n\n---\n\nSUM = 0\n');
    await c.index(); await c.whenIdle();
    const v = await app.plugins.plugins['thejaz-planner'].open(); v.switchMode('day'); await v.navigate('2002-03-06');
    for (let i = 0; i < 40 && v.day?.path !== day; i++) { await new Promise(r => setTimeout(r, 100)); await v.navigate('2002-03-06'); }
    v.selected = 1; await v.toggle(); await c.whenIdle();
    // The first check-off also rewrote the footer; read the day again before the second.
    await new Promise(r => setTimeout(r, 700)); await c.whenIdle(); await v.navigate('2002-03-06');
    v.selected = 2; await v.toggle(); await c.whenIdle();
    const save = c.journal.save.bind(c.journal);
    // Fail only once the Undo's writes have all landed: recording that is what fails.
    c.journal.save = async () => { const op = c.journal.data.operations.at(-1); if (op?.undoOf && op.writes.length && op.writes.every(w => w.state === 'saved')) { c.journal.save = save; throw new Error('synthetic storage failure'); } return save(); };
    let thrown = '';
    try { await c.undo(); } catch (e) { thrown = e.message; }
    c.journal.save = save; await c.whenIdle();
    const text = await c.port.read(day);
    const once = { thrown, first: text.includes('- [x] 09:30 (30) : chp'), second: text.includes('- [ ] 10:00 (30) : chp'), recovery: c.issues.has('recovery') };
    let finished = ''; try { await c.recover(); } catch (e) { finished = e.message; }
    // A stopped summary-only change whose summary moved on since.
    const summary = c.settings.summaryPath, raw = await c.port.read(summary);
    c.journal.data.operations.push({ id: 'synthetic-summary-only', time: Date.now(), label: 'Register projects', state: 'interrupted', summaryPending: false,
      writes: [{ path: summary, before: (raw ?? '') + '\nsomething else', after: (raw ?? '') + '\nnot written', state: 'prepared' }] });
    c.journal.data.operations.push({ id: 'synthetic-summary-update', time: Date.now(), label: 'Update summary', state: 'interrupted', summaryPending: false,
      writes: [{ path: summary, before: (raw ?? '') + '\nsomething else', after: (raw ?? '') + '\nnot written', state: 'prepared' }] });
    await c.journal.save();
    let stuck = ''; try { await c.recover(); } catch (e) { stuck = e.message; }
    const left = c.journal.data.operations.filter(o => o.state === 'interrupted' || o.state === 'pending').length;
    await app.vault.delete(app.vault.getAbstractFileByPath(day));
    return { once, finished, stuck, left, summaryKept: await c.port.read(summary) === raw };
  });
  assert(undoAck.once.thrown === '' && undoAck.once.first && undoAck.once.second && undoAck.finished === '', JSON.stringify(undoAck));
  assert(undoAck.stuck === '' && undoAck.left === 0 && undoAck.summaryKept, JSON.stringify(undoAck));
  // 0.3.31: Finish recalculates the day a stopped automatic summary update was for.
  const forDay = await page.evaluate(async () => {
    const c = app.plugins.plugins['thejaz-planner'].controller, path = c.settings.summaryPath;
    if (app.vault.getAbstractFileByPath(path)) return { skipped: 'a summary note already exists' };
    await app.vault.create(path, '### Days (2002-04-01 - 2002-04-30)\n2002-04-02 = 0\n### Projects\nCHP = 0\n');
    await c.index(); await c.whenIdle();
    const date = '2002-04-02', day = `${date}.md`, [y, m, d] = date.split('-');
    const automatic = c.settings.autoUpdate; c.settings.autoUpdate = false;
    const old = app.vault.getAbstractFileByPath(day), oldText = old ? await app.vault.read(old) : null;
    if (old) await app.vault.delete(old);
    try {
      const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
      await app.vault.create(day, `## plan for ${+d} ${months[+m - 1]} ${y.slice(2)}\n\n- [x] 09:00 (n/a) : awake\n- [x] 09:47 (47) : chp\n\n---\n\nCHP = 47\nSUM = 47\n`);
      await c.index(); await c.whenIdle();
      const raw = await c.port.read(path);
      c.journal.data.operations.push({ id: 'synthetic-dated-update', time: Date.now(), label: 'Update summary', state: 'interrupted', summaryPending: false,
        writes: [{ path, before: raw + '\nsomething else', after: raw + '\nnot written', state: 'prepared', dates: [date] }] });
      await c.journal.save(); c.settings.autoUpdate = automatic;
      let error = ''; try { await c.recover(); } catch (e) { error = e.message; }
      const row = (await c.port.read(path)).split(/\r?\n/).find(line => line.includes(date)) ?? '';
      return { error, row };
    } finally {
      c.settings.autoUpdate = automatic;
      const f = app.vault.getAbstractFileByPath(day); if (f) await app.vault.delete(f);
      if (oldText !== null) await app.vault.create(day, oldText);
      const made = app.vault.getAbstractFileByPath(path); if (made) await app.vault.delete(made);
    }
  });
  assert(forDay.skipped || (forDay.error === '' && /= 47\b/.test(forDay.row)), JSON.stringify(forDay));
  checks.push(forDay.skipped ? `Dated recalculation skipped: ${forDay.skipped}` : 'Finish recalculates the day a stopped automatic summary update was for');
  checks.push('An Undo whose recovery record cannot be stored counts as done and Finish confirms it; a stopped summary-only change finishes without writing a stale summary');
  assert.equal(reported.thrown, '', JSON.stringify(reported));
  assert(reported.saved && reported.issue.includes('Your change was saved'), JSON.stringify(reported));
  checks.push('A summary step failing after a check-off is saved is reported in the attention panel, not thrown back to the entry form');

  // Leave no copies behind for later helpers.
  await page.evaluate(async () => {
    const dir = `${app.vault.configDir}/plugins/thejaz-planner`;
    for (const name of (await app.vault.adapter.list(dir)).files) if (name.includes('recovery-unreadable-')) await app.vault.adapter.remove(name);
  });
  assert.deepEqual(errors, []);
  await writeFile('artifacts/obsidian-recovery-history.json', JSON.stringify({ version, checks, errors }, null, 2));
  console.log(JSON.stringify({ version, checks, errors }, null, 2));
} finally { await browser.close(); }
