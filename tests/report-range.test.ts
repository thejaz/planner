import { describe, expect, it } from 'vitest';
import { normalizedRange } from '../src/core/report-range';

describe('the remembered Report range (0.3.19)', () => {
  it('keeps a known preset and drops anything extra', () => {
    expect(normalizedRange({ preset: '7days', start: '2026-01-01', end: '2026-01-02' })).toEqual({ preset: '7days' });
    expect(normalizedRange({ preset: 'all' })).toEqual({ preset: 'all' });
  });
  it('keeps real custom dates in order', () => {
    expect(normalizedRange({ preset: 'custom', start: '2026-10-15', end: '2026-10-17' })).toEqual({ preset: 'custom', start: '2026-10-15', end: '2026-10-17' });
    expect(normalizedRange({ preset: 'custom', start: '2026-10-15', end: '2026-10-15' })).toEqual({ preset: 'custom', start: '2026-10-15', end: '2026-10-15' });
  });
  it('falls back to this summary period for anything damaged', () => {
    for (const value of [undefined, null, 'custom', [], {}, { preset: 'yesterday' }, { preset: 7 },
      { preset: 'custom', start: '2026-13-45', end: '2026-12-01' }, { preset: 'custom', start: '2026-02-30', end: '2026-03-01' },
      { preset: 'custom', start: '2026-12-02', end: '2026-12-01' }, { preset: 'custom', start: '2026-12-01' }])
      expect(normalizedRange(value), JSON.stringify(value)).toEqual({ preset: 'period' });
  });
});
