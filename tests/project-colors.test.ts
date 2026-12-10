import { describe, expect, it } from 'vitest';
import { automaticHue, carriedColors, hueName, normalizedColors, PROJECT_HUES, projectHue } from '../src/core/project-colors';

describe('project colors (0.3.16)', () => {
  it('keeps the automatic colors projects had before', () => {
    // Registered projects take the old palette in order; others hash their letters.
    expect(['A', 'B', 'C', 'D'].map(code => automaticHue(code, ['A', 'B', 'C', 'D']))).toEqual([260, 210, 160, 325]);
    expect(automaticHue('ZZ', [])).toBe([260, 210, 160, 325, 30, 185, 285, 140, 15][(90 + 90) % 9]);
  });
  it('shows a chosen color, whatever the letter case of the code', () => {
    expect(projectHue('prj', ['PRJ'], { PRJ: 140 })).toBe(140);
    expect(projectHue('PRJ', ['PRJ'], {})).toBe(260);
  });
  it('reads saved colors safely', () => {
    expect(normalizedColors({ prj: 140, BAD: 400, NEG: -1, HALF: 1.5, TXT: '20', ' std ': 0 })).toEqual({ PRJ: 140, STD: 0 });
    expect(normalizedColors(null)).toEqual({});
    expect(normalizedColors([140])).toEqual({});
  });
  it('offers twelve distinct named hues', () => {
    expect(new Set(PROJECT_HUES.map(entry => entry.hue)).size).toBe(12);
    expect(hueName(140)).toBe('green');
    expect(hueName(141)).toBeUndefined();
  });
  it('carries a color through a rename or merge without losing the old entry', () => {
    expect(carriedColors({ OLD: 140 }, 'old', 'new')).toEqual({ OLD: 140, NEW: 140 });
    expect(carriedColors({ OLD: 140, NEW: 210 }, 'OLD', 'NEW')).toEqual({ OLD: 140, NEW: 210 });
    const none = {};
    expect(carriedColors(none, 'OLD', 'NEW')).toBe(none);
  });
});
