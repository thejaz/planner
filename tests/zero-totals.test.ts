import { describe, expect, it } from 'vitest';
import { applyPatches, removeZeroTotals, zeroTotalCodes } from '../src/core/changes';
import { parseDay } from '../src/core/reader';

const codes = ['CHP', 'MDR', 'JIB'];
const day = (rows: string, totals: string) => parseDay(`## plan for 5 mar 01\n\n### morning\n\n${rows}\n\n---\n\n${totals}\n`, '2001-03-05.md', codes);
const awake = '- [x] 09:00 (n/a) : awake\n';
describe('removing 0m projects', () => {
  it('removes only the total lines that are 0, with nothing else changed', () => {
    const before = day(`${awake}- [x] 09:30 (30) : chp\n- [ ] 10:00 (30) : jib`, 'MDR = 0\n**CHP = 30**\nJIB = 0\nSUM = 30');
    expect(zeroTotalCodes(before)).toEqual(['MDR', 'JIB']);
    const after = applyPatches(before.text, removeZeroTotals(before).patches);
    expect(after).toBe(before.text.replace('MDR = 0\n', '').replace('JIB = 0\n', ''));
    expect(zeroTotalCodes(parseDay(after, '2001-03-05.md', codes))).toEqual([]);
  });
  it('keeps SUM = 0', () => {
    const empty = day('- [ ] 09:00 (n/a) : awake', 'CHP = 0\nSUM = 0');
    expect(applyPatches(empty.text, removeZeroTotals(empty).patches)).toBe(empty.text.replace('CHP = 0\n', ''));
  });
  it('keeps a 0 that earned credit, and offers nothing while credit is unknown or totals are only recorded', () => {
    expect(zeroTotalCodes(day(`${awake}- [x] 09:30 (30) : chp`, 'CHP = 0\nMDR = 0\nSUM = 30'))).toEqual(['MDR']);
    expect(zeroTotalCodes(day(`${awake}- [x] 09:30 (?) : chp`, 'CHP = 0\nMDR = 0\nSUM = 0'))).toEqual([]);
    expect(zeroTotalCodes(parseDay('## recorded totals\nCHP = 0\nSUM = 0\n', '2001-03-05.md', codes))).toEqual([]);
  });
});
