import { expect, it } from 'vitest';
import { applyPatches, insertRows } from '../src/core/changes';
import { parseDay } from '../src/core/reader';
import { isPlannerDay } from '../src/core/syntax';
import { replacePlan } from '../src/core/plan-template';

it('distinguishes plain rules around plan text from properties containing plan-like comments', () => {
  expect(isPlannerDay('---\n## plan for 3 dec 26\nCall the dentist.\n---\nSUM = 0')).toBe(true);
  expect(isPlannerDay('---\n## recorded totals\nCHP = 30\nSUM = 30\n---')).toBe(true);
  expect(isPlannerDay('---\n## recorded totals\ntags: [daily]\n---\nSUM = 30')).toBe(false);
});

it('adds and replaces activities only at structural headings in the note body', () => {
  const prefix = '---\ntags: [daily]\n### morning\n---\n## plan for 3 dec 26\n~~~~md\n~~~\n### morning\n---\n~~~~\n';
  const raw = prefix + 'SUM = 0\n', day = parseDay(raw, '2026-12-03.md');
  const row = '- [ ] 11:00 (30) : chp';
  for (const change of [insertRows(day, [row], undefined), replacePlan(day, '### morning\n' + row).change]) {
    const saved = applyPatches(raw, change.patches);
    expect(saved.startsWith(prefix)).toBe(true);
    expect(parseDay(saved, day.path).entries.map(e => e.raw)).toEqual([row]);
  }
});

it.each(['\n', '\r\n'])('inserts multiple activities without replacing selected plans or completed rows (%j)', eol => {
  for (const checked of [' ', 'x']) {
    const original = [`### morning`, `- [${checked}] 09:00 (30) : prj`, 'Keep this annotation.',
      '- [ ] 10:00 (60) : later', '### afternoon', 'PRJ = 30', 'SUM = 30', ''].join(eol);
    const day = parseDay(original, '2026-10-26.md', ['PRJ']);
    const change = insertRows(day, ['- [ ] 09:15 (15) : first', '- [x] 09:30 (15) : second'], day.entries[0]);
    const after = applyPatches(original, change.patches), parsed = parseDay(after, day.path, ['PRJ']);
    expect(parsed.entries.map(entry => entry.label)).toEqual(['prj', 'first', 'second', 'later']);
    expect(parsed.entries[0]?.raw).toBe(day.entries[0]?.raw);
    expect(parsed.entries[3]?.raw).toBe(day.entries[1]?.raw);
    expect(after).toContain(`Keep this annotation.${eol}- [ ] 10:00 (60) : later`);
    expect(after).toContain(`PRJ = 30${eol}SUM = 30`);
  }
});

it.each(['\n', '\r\n'])('keeps YAML properties outside both the entries and the insertion search (%j)', eol => {
  const properties = ['\uFEFF---', '# comment', '"a property": example', 'برنامه: روز', '### morning',
    'description: |', '  - [x] 07:00 (90) : prj', '  SUM = 90', '---', ''].join(eol);
  const plan = ['## plan for 3 dec 26', '- [x] 09:00 (n/a) : awake', '---', 'SUM = 0', ''].join(eol);
  const day = parseDay(properties + plan, '2026-12-03.md', ['PRJ']);
  expect(day.entries.map(row => row.label)).toEqual(['awake']);
  expect(day.footers.map(footer => footer.value)).toEqual([0]);
  const row = '- [ ] 11:00 (30) : prj';
  const after = applyPatches(day.text, insertRows(day, [row], undefined, 'morning').patches);
  expect(after).toBe(properties + plan.replace('---', row + eol + '---'));
});

it('inserts the first row in an empty plan that begins with a horizontal rule', () => {
  const raw = '---\n## plan for 3 dec 26\n---\nSUM = 0\n';
  const day = parseDay(raw, '2026-12-03.md');
  const row = '- [ ] 11:00 (30) : prj';
  expect(applyPatches(raw, insertRows(day, [row], undefined).patches)).toBe(raw.replace('---\nSUM', row + '\n---\nSUM'));
});
