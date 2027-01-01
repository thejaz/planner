import { dateAdd } from './model';
import { JALALI_MONTHS, fromJalali, jalaliMonthLength, toJalali } from './jalali';

/** The month layout behind the date picker, the same for Gregorian and Jalali dates (0.3.37). */
export interface CalendarDay { date: string; day: number; inMonth: boolean }
export interface CalendarMonth { year: number; month: number; title: string; days: CalendarDay[] }
export const GREGORIAN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const FIRST_DATE = '1000-01-01', LAST_DATE = '9999-12-31';
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export const monthNames = (jalali: boolean): readonly string[] => jalali ? JALALI_MONTHS : GREGORIAN_MONTHS;
export function partsOf(date: string, jalali: boolean): { year: number; month: number; day: number } {
  if (jalali) return toJalali(date);
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}
function monthLength(year: number, month: number, jalali: boolean): number {
  return jalali ? jalaliMonthLength(year, month) : new Date(Date.UTC(2000 + year % 400, month, 0)).getUTCDate();
}
/** Keeps a date within the four-digit years notes are named with. */
export function clampDate(date: string): string { return date < FIRST_DATE || !/^\d{4}-/.test(date) ? FIRST_DATE : date > LAST_DATE ? LAST_DATE : date; }
/** A date in this month, on `day` or the month's last day; limited to the years notes can have. */
export function dateIn(year: number, month: number, day: number, jalali: boolean): string {
  const index = year * 12 + month - 1, y = Math.floor(index / 12), m = index - y * 12 + 1, d = Math.min(day, monthLength(y, m, jalali));
  if (jalali) return fromJalali(y, m, d) ?? (y < 1000 ? FIRST_DATE : LAST_DATE);
  return y < 1000 ? FIRST_DATE : y > 9999 ? LAST_DATE : `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** The same day some months away, or the last day of a shorter month. */
export function addMonths(date: string, months: number, jalali: boolean): string {
  const { year, month, day } = partsOf(date, jalali);
  return dateIn(year, month + months, day, jalali);
}
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/**
 * The first weekday, 0 for Sunday: a Jalali week starts on Saturday; otherwise the week starts after
 * the weekend chosen in settings, or on Monday when that does not say. Friday alone is the default
 * weekend, so it says nothing about the reader: `local`, their own first weekday, decides (0.3.40).
 */
export function weekStart(weekends: readonly number[], jalali: boolean, local?: number): number {
  if (jalali) return 6;
  if (local !== undefined && weekends.length === 1 && weekends[0] === 5) return local;
  const starts = weekends.map(day => (day + 1) % 7).filter(day => !weekends.includes(day));
  return starts.length === 1 ? starts[0]! : 1;
}
export function weekdayNames(start: number): string[] { return WEEKDAYS.map((_, index) => WEEKDAYS[(start + index) % 7]!); }
export function weekdayOf(date: string): number { return weekday(date); }
/** Six full weeks holding the month of `date`, so the picker keeps its height. */
export function calendarMonth(date: string, jalali: boolean, start: number): CalendarMonth {
  const { year, month } = partsOf(date, jalali), first = dateAdd(date, 1 - partsOf(date, jalali).day);
  const lead = (weekday(first) - start + 7) % 7;
  const days = Array.from({ length: 42 }, (_, index) => {
    const at = dateAdd(first, index - lead), parts = partsOf(at, jalali);
    return { date: at, day: parts.day, inMonth: parts.month === month && parts.year === year };
  });
  return { year, month, title: `${monthNames(jalali)[month - 1]} ${year}`, days };
}
