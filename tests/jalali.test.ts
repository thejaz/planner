import { describe, expect, it } from 'vitest';
import { addMonths, calendarMonth, dateIn, weekStart, weekdayNames } from '../src/core/calendar-months';
import { fromJalali, jalaliMonthLength, jalaliText, parseJalali, toJalali } from '../src/core/jalali';
import { dateAdd } from '../src/core/model';

describe('Jalali dates', () => {
  it.each([['2026-12-30', 1405, 10, 9], ['2026-08-03', 1405, 5, 12], ['2021-03-21', 1400, 1, 1], ['2025-03-20', 1403, 12, 30],
    ['2025-03-21', 1404, 1, 1], ['2024-03-20', 1403, 1, 1], ['1979-02-11', 1357, 11, 22]])('%s is %i/%i/%i', (date, year, month, day) => {
    expect(toJalali(date)).toEqual({ year, month, day }); expect(fromJalali(year, month, day)).toBe(date);
  });
  it('agrees with the platform calendar on every day from 1925 to 2088, both ways', () => {
    const format = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    const wrong: string[] = [];
    for (let date = '1925-03-22'; date < '2088-01-01'; date = dateAdd(date, 1)) {
      const parts = Object.fromEntries(format.formatToParts(new Date(`${date}T00:00:00Z`)).map(part => [part.type, parseInt(part.value)]));
      const { year, month, day } = toJalali(date);
      if (parts.year !== year || parts.month !== month || parts.day !== day || fromJalali(year, month, day) !== date) wrong.push(date);
    }
    expect(wrong).toEqual([]);
  });
  it('has the official leap years and month lengths', () => {
    expect(Array.from({ length: 45 }, (_, i) => 1375 + i).filter(year => jalaliMonthLength(year, 12) === 30)).toEqual([1375, 1379, 1383, 1387, 1391, 1395, 1399, 1403, 1408, 1412, 1416]);
    expect([1, 6, 7, 11].map(month => jalaliMonthLength(1405, month))).toEqual([31, 31, 30, 30]);
  });
  it('refuses days that do not exist', () => {
    for (const [y, m, d] of [[1405, 12, 30], [1405, 7, 31], [1405, 13, 1], [1405, 0, 1], [1405, 1, 0], [100, 1, 1], [1405, 1.5, 1]] as const) expect(fromJalali(y, m, d)).toBeNull();
  });
  it('reads the ways a date is typed', () => {
    const today = '2026-12-31', expected = '2026-08-03';
    for (const text of ['12.5.05', '12.05.05', '12/5/1405', '12-5-05', '12 5 05', '1405/05/12', '1405-5-12', '12.5', ' 12 . 5 . 05 ', '12 mordad 1405', '12 Mor 05', '12 mordad', '۱۲.۵.۰۵', '١٢/٥/١٤٠٥', '3.8.2026', '2026-08-03'])
      expect(parseJalali(text, today), text).toBe(expected);
    expect(jalaliText(expected)).toBe('12 Mordad 1405'); expect(parseJalali(jalaliText(expected), today)).toBe(expected);
    expect(toJalali(parseJalali('1.1.99', today)!).year).toBe(1399); expect(toJalali(parseJalali('1.1.10', today)!).year).toBe(1410);
  });
  it('has a short form for every month that reads back as the same day', () => {
    for (let month = 1; month <= 12; month++) { const date = fromJalali(1405, month, 19)!; expect(parseJalali(jalaliText(date, true), '2026-12-31')).toBe(date); }
    expect(jalaliText(fromJalali(1405, 2, 19)!, true)).toBe('19 Ord 1405');
  });
  it('refuses what is not a date', () => {
    for (const text of ['', '12', '31.7.05', '30.12.05', '12.13.05', '0.5.05', '12 smarch 05', '5 a 05', '12 mo 05', '1405.5', '1405.5.1405', '12.5.05 x', '1.5.100']) expect(parseJalali(text, '2026-12-31'), text).toBeNull();
  });
});
describe('the date picker\'s month', () => {
  it('lays out six weeks in either calendar', () => {
    const jalali = calendarMonth('2026-12-30', true, 6);
    expect(jalali.title).toBe('Dey 1405'); expect(jalali.days).toHaveLength(42);
    expect(jalali.days.filter(day => day.inMonth)).toHaveLength(30);
    expect(jalali.days.find(day => day.inMonth)).toEqual({ date: '2026-12-22', day: 1, inMonth: true });
    // 1 Dey 1405 is a Tuesday, the fourth day of a week that starts on Saturday.
    expect(jalali.days.findIndex(day => day.inMonth)).toBe(3);
    const gregorian = calendarMonth('2026-12-30', false, 6);
    expect(gregorian.title).toBe('December 2026'); expect(gregorian.days[0]!.date).toBe('2026-11-28'); expect(gregorian.days.filter(day => day.inMonth)).toHaveLength(31);
  });
  it('moves by months, ending on the last day of a shorter one', () => {
    expect(addMonths('2026-12-31', 2, false)).toBe('2027-02-28'); expect(addMonths('2024-01-31', 1, false)).toBe('2024-02-29'); expect(addMonths('2026-01-15', -1, false)).toBe('2025-12-15');
    expect(jalaliText(addMonths(fromJalali(1405, 6, 31)!, 1, true))).toBe('30 Mehr 1405'); expect(jalaliText(addMonths(fromJalali(1403, 12, 30)!, 12, true))).toBe('29 Esfand 1404');
    expect(addMonths('9999-12-31', 1, false)).toBe('9999-12-31'); expect(addMonths('1000-01-01', -1, false)).toBe('1000-01-01');
    expect(addMonths('9999-12-31', 12, true)).toBe('9999-12-31'); expect(addMonths('1000-01-01', -12, true)).toBe('1000-01-01');
    expect(dateIn(1900, 2, 30, false)).toBe('1900-02-28');
  });
  it('starts the week after the weekend, and a Jalali week on Saturday', () => {
    expect([weekStart([5], false), weekStart([6, 0], false), weekStart([5, 6], false), weekStart([], false), weekStart([1, 4], false), weekStart([6, 0], true)]).toEqual([6, 1, 0, 1, 1, 6]);
    // The default weekend leaves it to the reader's own first weekday; a chosen one does not.
    expect([weekStart([5], false, 0), weekStart([5], false, 1), weekStart([6, 0], false, 0), weekStart([5], true, 0)]).toEqual([0, 1, 1, 6]);
    expect(weekdayNames(6)).toEqual(['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']);
  });
});
