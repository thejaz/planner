import { describe, expect, it } from 'vitest';
import { applyPatches, compactEdit, insertRows, makeDay, quickEntry, shiftEntries, toggleEntry } from '../src/core/changes';
import { marker, parseSummary, replaceSummaryMarkers, summaryPatches } from '../src/core/history';
import { correctPlans } from '../src/core/plan-correction';
import { contextPatch } from '../src/core/context';
import { CANONICAL_LEGEND, parseMarkerCriteria, rowMarkers } from '../src/core/marker-rules';
import { parseDay } from '../src/core/reader';
import { Journal } from '../src/storage/journal';
import type { FilePort, JournalData } from '../src/storage/journal';

// 0.3.21: fixes from the review of saving, summaries and day edits.
describe('summary rows', () => {
  it('reads an h or m that starts a note as part of the note, not as a unit', () => {
    const rows = parseSummary('### Days\n2026-12-04 = 100 hiking\n2026-12-05 = 90 min reading\n2026-12-06 = 2h30\nDays (2026-12-04 - 2026-12-06)\n', 's.md').rows;
    expect(rows.map(row => row.value)).toEqual([100, 90, 150]);
    expect(replaceSummaryMarkers('2026-12-04 = 10 hand note', 100, '🦥')).toBe('2026-12-04 = 100 🦥 hand note');
  });
  it('replaces markers written after a closing wrapper instead of repeating them', () => {
    expect(replaceSummaryMarkers('*2026-12-04 = 300* 🔥 x', 100, '🦥')).toBe('*2026-12-04 = 100 🦥* x');
    expect(replaceSummaryMarkers('*2026-12-04 = 300* 🔥', 100, '🦥')).toBe('*2026-12-04 = 100 🦥*');
  });
  it('removes a later day\'s record mark that an earlier edit made untrue, and adds none', () => {
    const text = '### Days\n2026-12-01 = 100\n2026-12-02 = 200 ==new record==\n2026-12-03 = 50\n### Projects\nPRJ = 350\nDays (2026-12-01 - 2026-12-03)\n';
    const day = (date: string, minutes: number) => parseDay(`## plan for x\n- [x] 08:00 (n/a) : awake\n- [x] 12:00 (${minutes}) : prj\nPRJ = ${minutes}\nSUM = ${minutes}\n`, `${date}.md`, ['PRJ']);
    const days = [day('2026-12-01', 300), day('2026-12-02', 200), day('2026-12-03', 50)];
    const after = applyPatches(text, summaryPatches(parseSummary(text, 's.md'), days, '2026-12-03', new Set(['2026-12-01'])).patches);
    expect(after).toContain('2026-12-02 = 200\n');
    expect(after).not.toContain('2026-12-02 = 200 ==new record==');
  });
});

describe('day edits', () => {
  it('writes 24:00 as typed, so the day reads forward', () => {
    const start = parseDay('- [x] 12:00 (n/a) : awake\n', 'x.md').entries[0];
    const row = quickEntry('24:00 600 prj', 'log', start, '12:00', ['PRJ']).rows[0]!;
    expect(row).toBe('- [x] 24:00 (600) : prj');
    expect(parseDay(`- [x] 12:00 (n/a) : awake\n${row}\n`, 'x.md', ['PRJ']).diagnostics.map(d => d.code)).not.toContain('backward-time');
  });
  it('keeps the indentation of an edited or toggled nested row', () => {
    const text = '## plan for 4 dec 26\n- [x] 08:00 (n/a) : awake\n  - [ ] 09:30 (90) : prj\nSUM = 0\n';
    const day = parseDay(text, '2026-12-04.md', ['PRJ']), row = day.entries[1]!;
    expect(applyPatches(text, toggleEntry(day, row).patches)).toContain('\n  - [x] 09:30 (90) : prj\n');
    expect(applyPatches(text, compactEdit(day, row, '09:45 90 prj', '12:00', ['PRJ']).change.patches)).toContain('\n  - [ ] 09:45 (90) : prj\n');
  });
  it('adds rows above the footer rule, never above the frontmatter', () => {
    const text = '---\ntags: plan\n---\n## plan for 4 dec 26\n- [x] 08:00 (n/a) : awake\n\n---\n\nSUM = 0\n';
    const after = applyPatches(text, insertRows(parseDay(text, '2026-12-04.md'), ['- [ ] 09:00 (30) : prj'], undefined, 'morning').patches);
    expect(after.startsWith('---\ntags: plan\n---\n')).toBe(true);
    expect(after).toContain('- [x] 08:00 (n/a) : awake\n\n- [ ] 09:00 (30) : prj\n---');
  });
  it('matches durations without changing a written credit', () => {
    const text = '- [x] 08:15 (n/a) : awake\n- [ ] 09:00 (30/60) : prj\n';
    const day = parseDay(text, 'x.md', ['PRJ']);
    expect(applyPatches(text, correctPlans(day, [day.entries[1]!], 'durations').change.patches)).toContain('(30/45) : prj');
  });
  it('shifts a duration written with spaces inside its parentheses', () => {
    const text = '- [x] 08:00 (n/a) : awake\n- [ ] 09:00 ( 60 ) : prj\n- [ ] 10:00 (60) : std\n';
    const day = parseDay(text, 'x.md');
    const after = applyPatches(text, shiftEntries(day, [day.entries[1]!], 15, 'match').patches);
    expect(after).toContain('- [ ] 09:15 ( 75 ) : prj');
  });
});

describe('recovery history', () => {
  it('counts stored entries it cannot use, instead of dropping them unnoticed', async () => {
    const port: FilePort = { read: async () => null, replace: async () => undefined, removeCreated: async () => undefined };
    const journal = new Journal(port, async () => undefined);
    const good = { id: 'a', time: Date.now(), label: 'Edit', writes: [], state: 'done', summaryPending: false };
    await journal.load({ version: 1, operations: [good, { id: 'b', time: Date.now(), label: 'Edit', writes: [{ path: 'x.md' }], state: 'interrupted', summaryPending: false }] } as unknown as JournalData);
    expect([journal.data.operations.length, journal.discarded]).toEqual([1, 1]);
    await journal.load({ version: 2, operations: [] });
    expect(journal.discarded).toBe(Infinity);
    await journal.load(null);
    expect(journal.discarded).toBe(0);
  });
});

// 0.3.22: fixes for issues found in the 0.3.21 changes.
describe('second review', () => {
  const rows = (row: string) => parseSummary(`### Days\n${row}\nDays (2026-12-04 - 2026-12-04)\n`, 's.md').rows.map(r => r.value);
  it('reads every digit before a unit or a note', () => {
    expect([rows('2026-12-04 = 100min reading'), rows('2026-12-04 = 2h30'), rows('2026-12-04 = 2h 30m'), rows('2026-12-04 = 90m'), rows('2026-12-04 = 100 hiking')])
      .toEqual([[100], [150], [150], [90], [100]]);
    // min is a unit, so a rewritten row gives plain minutes, as 2h30 does (0.3.25).
    expect(replaceSummaryMarkers('2026-12-04 = 100min reading', 120, '🦥')).toBe('2026-12-04 = 120 🦥 reading');
  });
  it('keeps a context marker written after the closing wrapper', () => {
    const raw = '*2026-12-04 = 20* ☁️ note';
    const symbols = marker(20, '2026-12-04', raw, { low: 30, cool: 150, hot: 300 }, [5]);
    expect(symbols).toBe('☁️');
    expect(replaceSummaryMarkers(raw, 20, symbols)).toBe('*2026-12-04 = 20 ☁️* note');
  });
  it('keeps a closing *** together and the spacing before a note', () => {
    expect(replaceSummaryMarkers('***2026-12-04 = 300 🔥*** note', 100, '🦥')).toBe('***2026-12-04 = 100 🦥*** note');
    expect(replaceSummaryMarkers('***2026-12-04 = 300***   note', 100, '🦥')).toBe('***2026-12-04 = 100 🦥***   note');
  });
  it('keeps a later record mark when the summary row disagrees with that day\'s note', () => {
    const text = '### Days\n2026-12-01 = 100\n2026-12-02 = 250 ==new record==\n### Projects\nPRJ = 350\nDays (2026-12-01 - 2026-12-02)\n';
    const day = (date: string, minutes: number) => parseDay(`## plan for x\n- [x] 08:00 (n/a) : awake\n- [x] 15:00 (${minutes}) : prj\nPRJ = ${minutes}\nSUM = ${minutes}\n`, `${date}.md`, ['PRJ']);
    const after = applyPatches(text, summaryPatches(parseSummary(text, 's.md'), [day('2026-12-01', 300), day('2026-12-02', 390)], '2026-12-02', new Set(['2026-12-01'])).patches);
    expect(after).toContain('2026-12-02 = 250 ==new record==');
  });
  it('does not trust a stored write that does not say whether it was saved', async () => {
    const port: FilePort = { read: async () => 'old', replace: async () => undefined, removeCreated: async () => undefined };
    const journal = new Journal(port, async () => undefined);
    const op = { id: 'c', time: Date.now(), label: 'Edit', writes: [{ path: '2026-12-04.md', before: 'old', after: 'new' }], state: 'interrupted', summaryPending: false };
    await journal.load({ version: 1, operations: [op] } as unknown as JournalData);
    expect([journal.data.operations.length, journal.discarded]).toEqual([0, 1]);
  });
});

// 0.3.23: the third review.
describe('third review', () => {
  it('replaces a context written after the closing wrapper when another is chosen', () => {
    const criteria = parseMarkerCriteria(CANONICAL_LEGEND, 'legend');
    const text = `${CANONICAL_LEGEND}### Days\n*2026-12-04 = 20* ☁️ note\nDays (2026-12-04 - 2026-12-04)\n`;
    const summary = parseSummary(text, 's.md');
    const row = (context: string) => applyPatches(text, [contextPatch(summary, '2026-12-04', context, criteria)]).split('### Days\n')[1]!.split('\n')[0];
    expect(row('ordinary')).not.toContain('☁');
    expect(row('at-ease')).toBe('*2026-12-04 = 20 🕶️* note');
  });
  it('leaves an emoji inside a bold note alone', () => {
    const raw = '2026-12-04 = 100 **☁️ weather**';
    expect(rowMarkers(raw)).toBe('');
    expect(replaceSummaryMarkers(raw, 100, '🦥')).toBe('2026-12-04 = 100 🦥 **☁️ weather**');
  });
  it('keeps the spacing before a note when moving a marker inside the emphasis', () => {
    expect(replaceSummaryMarkers('*2026-12-04 = 20* ☁️   note', 20, '☁️')).toBe('*2026-12-04 = 20 ☁️*   note');
  });
});

// 0.3.24: the review of 0.3.21 to the commits after 0.3.23.
describe('fourth review', () => {
  it('adds rows above the footer rule when a leading --- is a plain rule, not frontmatter', () => {
    const text = '---\n## plan for 4 dec 26\n- [x] 08:00 (n/a) : awake\n---\nSUM = 0\n';
    const after = applyPatches(text, insertRows(parseDay(text, '2026-12-04.md'), ['- [ ] 09:00 (30) : prj'], undefined, 'morning').patches);
    expect(after).toBe('---\n## plan for 4 dec 26\n- [x] 08:00 (n/a) : awake\n- [ ] 09:00 (30) : prj\n---\nSUM = 0\n');
  });
  it('keeps the wrappers around the date in order when markers change', () => {
    expect(replaceSummaryMarkers('**2026-12-04 = 300 🔥** note', 100, '🦥')).toBe('**2026-12-04 = 100 🦥** note');
    expect(replaceSummaryMarkers('==**2026-10-23 = 0h 00m 😎**== ==keep note==', 0, '😎')).toBe('==**2026-10-23 = 0 😎**== ==keep note==');
    expect(replaceSummaryMarkers('2026-12-04 = 100 🔥  \\', 300, '🔥')).toBe('2026-12-04 = 300 🔥  \\');
  });
  it('reports a saved write whose acknowledgment could not be stored as saved', async () => {
    const files = new Map([['day.md', 'before']]);
    let saves = 0;
    const port: FilePort = { read: async path => files.get(path) ?? null, replace: async (path, _expected, text) => { files.set(path, text); }, removeCreated: async () => undefined };
    // The intent is stored first; storing the acknowledgment after the write fails.
    // Recording fails after the write and again on the second try.
    const journal = new Journal(port, async () => { if (++saves === 2 || saves === 3 || saves === 4) throw new Error('storage full'); });
    let told = '';
    journal.onUnacknowledged = (_operation, error) => { told = (error as Error).message; };
    // The change is made, so it does not throw; it stays stopped for Finish to confirm (0.3.25).
    const op = await journal.perform([{ path: 'day.md', base: 'before', label: 'Edit', patches: [{ start: 0, end: 6, before: 'before', after: 'after' }] }], 'Edit');
    expect([files.get('day.md'), op?.state, told]).toEqual(['after', 'interrupted', 'storage full']);
    await journal.retry(op!);
    expect(op?.state).toBe('done');
  });
});

// 0.3.25: the fifth review.
describe('fifth review', () => {
  it('shifts a row to exactly midnight as 24:00', () => {
    const text = '- [x] 22:00 (n/a) : start\n- [ ] 23:30 (90) : prj\n- [ ] 24:00 (30) : b\n';
    const day = parseDay(text, 'x.md');
    expect(applyPatches(text, shiftEntries(day, [day.entries[1]!], 30).patches)).toContain('- [ ] 24:00 (90) : prj');
  });
  it('leaves a correct 24:00 row alone when rebuilding end times', () => {
    const text = '- [x] 14:00 (n/a) : start\n- [ ] 24:00 (600) : prj\n';
    const day = parseDay(text, 'x.md');
    expect(correctPlans(day, [day.entries[1]!], 'times').change.patches).toEqual([]);
  });
  it('puts one blank line after a plan heading added above a routine preamble', () => {
    const text = makeDay('2026-10-05', '---\r\ntitle: a\r\n---\r\n\r\nintro\r\n### morning\r\nPRJ = 30\r\nSUM = 30');
    expect(text).toContain('## plan for 5 oct 26\r\n\r\nintro');
    expect(text).not.toContain('\r\n\r\n\r\n');
  });
});

// 0.3.26: the sixth review.
describe('sixth review', () => {
  it('keeps a routine\'s rows when it opens with a plain --- rule', () => {
    const text = makeDay('2026-12-04', '---\n### morning\n- [x] 09:00 (30) : prj\n---\nSUM = 5\n');
    const day = parseDay(text, '2026-12-04.md', ['PRJ']);
    expect(day.entries.map(entry => entry.label)).toEqual(['prj']);
    expect(day.entries[0]!.checked).toBe(false);
  });
  it('still treats real properties as metadata', () => {
    const text = makeDay('2026-12-04', '---\ntags: plan\n---\n### morning\n- [ ] 09:00 (30) : prj\nSUM = 0\n');
    expect(text.startsWith('---\ntags: plan\n---\n')).toBe(true);
    expect(parseDay(text, '2026-12-04.md', ['PRJ']).entries).toHaveLength(1);
  });
  it('reads unit words in old-style summary rows', () => {
    const rows = parseSummary('## Days (2026-12-01 - 2027-11-30)\n12-04 : 2 hours 🔥\n12-05 : 90 mins\n', 's.md').rows;
    expect(rows.map(row => row.value)).toEqual([120, 90]);
  });
});

// 0.3.27: the seventh review.
describe('seventh review', () => {
  it('keeps properties with comments or indented checkbox values as metadata', () => {
    for (const head of ['---\n# generated\n---\n', '---\ntags:\n  - [ ] x\n---\n', '---\naliases: [a\n# c\n---\n']) {
      const day = parseDay(head + '## plan for 4 dec 26\n\n- [ ] 09:00 (30) : prj\n\n---\n\nSUM = 0\n', '2026-12-04.md', ['PRJ']);
      expect(day.entries.map(entry => entry.label)).toEqual(['prj']);
    }
  });
});

// 0.3.29: the ninth review.
describe('ninth review', () => {
  it('treats an appended write whose record could not be stored as made', async () => {
    const files = new Map([['day.md', 'before'], ['summary.md', 's0']]);
    let failing = false;
    const port: FilePort = { read: async path => files.get(path) ?? null, replace: async (path, _expected, text) => { files.set(path, text); }, removeCreated: async () => undefined };
    const journal = new Journal(port, async () => { if (failing && files.get('summary.md') === 's1') throw new Error('storage full'); });
    let told = '';
    journal.onUnacknowledged = (_operation, error) => { told = (error as Error).message; };
    const op = await journal.perform([{ path: 'day.md', base: 'before', label: 'Edit', patches: [{ start: 0, end: 6, before: 'before', after: 'after' }] }], 'Edit');
    failing = true;
    // Does not throw: the summary was written; only its record failed.
    await journal.append(op!, { path: 'summary.md', base: 's0', label: 'Update summary', patches: [{ start: 0, end: 2, before: 's0', after: 's1' }] });
    expect([files.get('summary.md'), op?.state, told]).toEqual(['s1', 'interrupted', 'storage full']);
    failing = false;
    await journal.retry(op!);
    expect(op?.state).toBe('done');
  });
});

// 0.3.30: the tenth review.
describe('tenth review', () => {
  it('keeps memory and the stored record in step when finishing a summary fails', async () => {
    const files = new Map([['day.md', 'before']]);
    let fail = false;
    const port: FilePort = { read: async path => files.get(path) ?? null, replace: async (path, _expected, text) => { files.set(path, text); }, removeCreated: async () => undefined };
    const journal = new Journal(port, async () => { if (fail) throw new Error('storage full'); });
    const op = await journal.perform([{ path: 'day.md', base: 'before', label: 'Edit', patches: [{ start: 0, end: 6, before: 'before', after: 'after' }] }], 'Edit');
    op!.summaryPending = true; fail = true;
    await expect(journal.finishSummary(op!)).rejects.toThrow('storage full');
    expect(op!.summaryPending).toBe(true);
  });
});

// 0.3.31: the eleventh review.
describe('eleventh review', () => {
  it('reads an indented plan between leading rules, but not checkbox values of properties', () => {
    expect(parseDay('---\n  ### morning\n  - [ ] 09:00 (30) : prj\n---\n\nSUM = 0\n', '2026-12-04.md', ['PRJ']).entries).toHaveLength(1);
    expect(parseDay('---\ntags:\n  - [ ] 09:00 (30) : prj\n---\n## plan for 4 dec 26\n\nSUM = 0\n', '2026-12-04.md', ['PRJ']).entries).toHaveLength(0);
  });
  it('stores the days a summary write is for', async () => {
    const files = new Map([['summary.md', 's0']]);
    let stored: any;
    const port: FilePort = { read: async path => files.get(path) ?? null, replace: async (path, _expected, text) => { files.set(path, text); }, removeCreated: async () => undefined };
    const journal = new Journal(port, async data => { stored = JSON.parse(JSON.stringify(data)); });
    await journal.perform([{ path: 'summary.md', base: 's0', label: 'Update summary', dates: ['2026-12-04'], patches: [{ start: 0, end: 2, before: 's0', after: 's1' }] }], 'Update summary');
    expect(stored.operations.at(-1).writes[0].dates).toEqual(['2026-12-04']);
  });
});
