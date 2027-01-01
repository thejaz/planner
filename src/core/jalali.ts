import { validDate } from './model';

/**
 * Jalali (Solar Hijri) dates for showing, picking, and typing days (0.3.37). Notes, file names,
 * and everything stored stay Gregorian `YYYY-MM-DD`; these functions only translate.
 *
 * Leap years follow the 33-year cycle, which gives the official Iranian calendar for every year
 * from 1210 to 1501 (1831 to 2123); outside it, a date near New Year may be a day off the official one.
 */
export interface JalaliDate { year: number; month: number; day: number }
export const JALALI_MONTHS = ['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand'];
const LEAP = [1, 5, 9, 13, 17, 22, 26, 30];
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);
/** Days before 1 Farvardin of `year`, counted from 1 Farvardin 1. */
const daysBefore = (year: number) => 365 * (year - 1) + Math.floor((year - 1) / 33) * LEAP.length + LEAP.filter(leap => leap <= (year - 1) % 33).length;
/** 1 Farvardin 1400 was 21 March 2021. */
const EPOCH = dayNumber('2021-03-21') - daysBefore(1400);

export function jalaliMonthLength(year: number, month: number): number {
  return month <= 6 ? 31 : month < 12 || LEAP.includes(year % 33) ? 30 : 29;
}
/** The Jalali date of a Gregorian `YYYY-MM-DD`. */
export function toJalali(date: string): JalaliDate {
  const days = dayNumber(date) - EPOCH;
  let year = Math.floor(days / 365.2422) + 1;
  while (daysBefore(year) > days) year--;
  while (daysBefore(year + 1) <= days) year++;
  let day = days - daysBefore(year) + 1, month = 1;
  while (day > jalaliMonthLength(year, month)) day -= jalaliMonthLength(year, month++);
  return { year, month, day };
}
/** The Gregorian `YYYY-MM-DD` of a Jalali date, or null when there is no such day or no four-digit year. */
export function fromJalali(year: number, month: number, day: number): string | null {
  if (![year, month, day].every(Number.isInteger) || year < 1 || year > 9378 || month < 1 || month > 12 || day < 1 || day > jalaliMonthLength(year, month)) return null;
  let days = EPOCH + daysBefore(year) + day - 1;
  for (let m = 1; m < month; m++) days += jalaliMonthLength(year, m);
  const date = new Date(days * 86400000).toISOString().slice(0, 10);
  return validDate(date) && date >= '1000-01-01' ? date : null;
}
/** `9 Dey 1405`, which cannot be mistaken for a Gregorian date; `short` gives `19 Ord 1405`. */
export function jalaliText(date: string, short = false): string {
  const { year, month, day } = toJalali(date);
  return `${day} ${short ? JALALI_MONTHS[month - 1]!.slice(0, 3) : JALALI_MONTHS[month - 1]} ${year}`;
}
/**
 * A typed Jalali date as Gregorian, or null: `12.5.05`, `12/5/1405`, `1405-05-12`, `12 mordad 05`,
 * or `12.5` for this year. Separators are `.`, `/`, `-`, or a space; Persian digits work. A two-digit
 * year is the nearest one to today. A year from 1700 can only be Gregorian and is read as such.
 */
export function parseJalali(text: string, today: string): string | null {
  const input = text.trim().toLowerCase().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
  const now = toJalali(today).year;
  const fullYear = (part: string | undefined) => {
    if (part === undefined) return now;
    if (part.length > 2) return Number(part);
    const near = Math.floor(now / 100) * 100 + Number(part);
    return [near - 100, near, near + 100].reduce((best, year) => Math.abs(year - now) < Math.abs(best - now) ? year : best);
  };
  const resolve = (day: number, month: number, year: string | undefined) => {
    const full = fullYear(year);
    if (full < 1700) return fromJalali(full, month, day);
    const date = `${full}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return validDate(date) ? date : null;
  };
  const named = /^(\d{1,2})\s*([a-z]{3,})\.?(?:[\s,]*(\d{2,4}))?$/.exec(input);
  if (named) {
    const months = JALALI_MONTHS.flatMap((name, index) => name.toLowerCase().startsWith(named[2]!) ? [index + 1] : []);
    return months.length === 1 ? resolve(Number(named[1]), months[0]!, named[3]) : null;
  }
  const parts = /^(\d{1,4})\s*[./\-\s]\s*(\d{1,2})(?:\s*[./\-\s]\s*(\d{1,4}))?$/.exec(input);
  if (!parts) return null;
  const [, first, month, last] = parts;
  // A year of three or four digits may come first; then the last part is the day.
  if (first!.length > 2) return last !== undefined && last.length <= 2 ? resolve(Number(last), Number(month), first) : null;
  return resolve(Number(first), Number(month), last);
}
