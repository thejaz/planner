import { describe, expect, it } from 'vitest';
import { contextPatch, readContext } from '../src/core/context';
import { parseSummary, replaceSummaryMarkers } from '../src/core/history';
import { CANONICAL_LEGEND, parseMarkerCriteria } from '../src/core/marker-rules';

const date = '2026-12-03';
const criteria = parseMarkerCriteria(CANONICAL_LEGEND, 'criteria.md');
const setContext = (raw: string, value: string) => contextPatch(parseSummary(raw, 'summary.md'), date, value, criteria).after;

describe('markers around summary row formatting', () => {
  it.each([
    ['*', '**☁️ weather***'], ['**', '*☁️ weather***'], ['*', '*☁️ weather**'],
    ['~~', '**☁️ weather**~~']
  ])('keeps the annotation inside %s emphasis', (open, annotation) => {
    const raw = open + date + ' = 100 ' + annotation;
    expect(readContext(raw, criteria)).toBe('ordinary');
    expect(setContext(raw, 'at-ease')).toBe(open + date + ' = 100 🕶️🦥 ' + annotation);
    expect(replaceSummaryMarkers(raw, 90, '🦥')).toBe(open + date + ' = 90 🦥 ' + annotation);
  });

  it('keeps the annotation separator and a trailing hard break when highlighting', () => {
    const raw = date + ' = 10 🕶️   **☁️ weather**';
    expect(setContext(raw, 'ordinary')).toBe('==' + date + ' = 10 😣==   **☁️ weather**');
    expect(setContext(date + ' = 10 🕶️  ', 'ordinary')).toBe('==' + date + ' = 10 😣==  ');
  });

  it.each(['*', '**', '***', '~~'])('removes only the low-day highlight on a %s row', wrap => {
    const text = wrap + date + ' = 20' + wrap + ' ☁️\t==keep note==  ';
    const ordinary = setContext(text, 'ordinary');
    expect(ordinary).toBe('==' + wrap + date + ' = 20 😣' + wrap + '==\t==keep note==  ');
    expect(setContext(ordinary, 'buffer')).toBe(wrap + date + ' = 20 ☁️' + wrap + '\t==keep note==  ');
  });

  it('nests the highlight inside emphasis that continues through an annotation', () => {
    const suffix = '  **☁️ weather***  ';
    const buffer = '*' + date + ' = 20 ☁️' + suffix;
    const ordinary = '*==' + date + ' = 20 😣==' + suffix;
    expect(setContext(buffer, 'ordinary')).toBe(ordinary);
    expect(setContext(ordinary, 'buffer')).toBe(buffer);
    expect(setContext('==*' + date + ' = 20 😣==' + suffix, 'buffer')).toBe(buffer);
    expect(setContext('==*' + date + ' = 20 ☁️ ==' + suffix, 'at-ease')).toBe('*' + date + ' = 20 🕶️' + suffix);
  });

  it.each(['  ', ', note', '   note', '\tother', ''])('keeps the exact suffix %j after external markers', suffix => {
    const raw = '==***' + date + ' = 100***== 🦥☁️' + suffix;
    expect(readContext(raw, criteria)).toBe('buffer');
    expect(replaceSummaryMarkers(raw, 90, '🦥')).toBe('==***' + date + ' = 90 🦥***==' + suffix);
    const plain = '*' + date + ' = 100* ☁️' + suffix;
    expect(setContext(plain, 'ordinary')).toBe('*' + date + ' = 100 🦥*' + suffix);
  });
});
