/**
 * The Planner Markdown grammar (0.2.61): one canonical form per idea, written by
 * every writer and expected by every reader. Retired forms are still recognized so
 * readers can report them precisely and the migration can convert them.
 *
 * Daily notes:   heading `## plan for 5 oct 26` (or `## recorded totals`)
 *                `- [x] 09:30 (20-10) : prj & std`   footer `PRJ = 20` … `SUM = 30`
 *                gap `- [ ] ...`, timed gap `19:00 (n/a) : ...`, anchor `12:55 (n/a) : >`
 * Summaries:     row `2026-05-24 = 300 ☁️🔥`, project `🦉 PRJ = 300`,
 *                period `Days (2026-05-24 - 2027-05-23)`
 */

import { load, FAILSAFE_SCHEMA } from 'js-yaml';
import { activityGroup, linesOf } from './model';
import type { Line } from './model';

/** `LABEL = number`, the one form for every total. */
export function totalLine(code: string, value: number): string { return `${code} = ${value}`; }
/** A summary Days row; markers follow the minutes. */
export function summaryRow(date: string, value: number | string, markers = ''): string {
  return `${date} = ${value}${markers ? ' ' + markers : ''}`;
}
/** The restart anchor stored as typed in quick entry. */
export const ANCHOR = '>';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The day named in a plan heading: `5 oct 26` for 2026-10-05. */
export function planDate(date: string): string { return `${+date.slice(8, 10)} ${MONTHS[+date.slice(5, 7) - 1]} ${date.slice(2, 4)}`; }
/** `## plan for 5 oct 26`, the heading of every daily plan. */
export function planHeading(date: string): string { return `## plan for ${planDate(date)}`; }
/** Current heading: groups 1-3 = day, month, two-digit year; `?? ??? 26` in templates. */
export const PLAN_HEADING = /^##\s+plan for\s+(\d{1,2}|\?\?)\s+([a-z]{3}|\?\?\?)\s+(\d{2})\s*$/i;
/** Retired heading `## plan for 05.10.26` (or `??.??.26` in templates): groups 1-3 = day, month, year. */
export const RETIRED_PLAN_HEADING = /^(##\s+plan for\s+)(\d{2}|\?\?)\.(\d{2}|\?\?)\.(\d{2})(\s*)$/i;
/** The date a heading names, as YYYY-MM-DD, assuming the 2000s; null for templates or unreadable text. */
export function headingDate(raw: string): string | null {
  const current = PLAN_HEADING.exec(raw.trim()), retired = current ? null : RETIRED_PLAN_HEADING.exec(raw.trim());
  const day = current?.[1] ?? retired?.[2], month = current ? MONTHS.indexOf(current[2]!.toLowerCase()) + 1 : Number(retired?.[3]), year = current?.[3] ?? retired?.[4];
  if (!day || !year || !month || !/^\d+$/.test(day)) return null;
  return `20${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
}
const DAY_HEADING = /^##[ \t]+(?:plan for\b.*|recorded totals(?:[ \t]+##)?[ \t]*)$/i;
/** Keep structural Markdown lines, with offsets into the original note. */
function outsideFences(lines: Line[]): Line[] {
  let fence = '';
  return lines.filter(line => {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line.raw);
    if (!fence && marker) { fence = marker[1]!; return false; }
    if (!fence) return true;
    if (marker && marker[1]!.startsWith(fence) && !marker[2]!.trim()) fence = '';
    return false;
  });
}
export function dayBodyLines(lines: Line[]): Line[] {
  if (!lines.length || !/^\uFEFF?---[ \t]*$/.test(lines[0]!.raw)) return outsideFences(lines);
  const close = lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line.raw));
  if (close < 0) return outsideFences(lines.slice(1));
  const body = outsideFences(lines.slice(close + 1));
  if (body.some(line => DAY_HEADING.test(line.raw.trim()))) return body;
  // Older plans and routines enclose their heading, sections or activities between horizontal
  // rules. A properties mapping is metadata even with a plan-like comment; anything else that
  // holds plan content is Markdown, so its rows are read (0.3.26).
  const before = outsideFences(lines.slice(1, close));
  try {
    const properties = load(lines.slice(1, close).map(line => line.raw).join('\n'), { schema: FAILSAFE_SCHEMA });
    if (properties && typeof properties === 'object' && !Array.isArray(properties)) return body;
    // Nothing but comments is metadata, unless one of them is the plan heading.
    if ((properties === null || properties === undefined) && !before.some(line => DAY_HEADING.test(line.raw))) return body;
  } catch { /* Markdown between horizontal rules need not be valid YAML. */ }
  // Section headings and activity rows; a single # is a YAML comment. Indented ones count only
  // when no line looks like a property ("key:"), whose list values may hold checkboxes (0.3.31).
  const indent = before.some(line => /^[^\s#:-][^:]*:(?:\s|$)/.test(line.raw)) ? '' : '[ \\t]*';
  const heading = new RegExp(`^${indent}#{2,6}\\s`), row = new RegExp(`^${indent}-\\s+\\[[ xX]\\]\\s`);
  const planContent = (line: Line) => DAY_HEADING.test(line.raw) || heading.test(line.raw) || row.test(line.raw);
  return before.some(planContent) ? outsideFences(lines.slice(1)) : body;
}
/**
 * A YYYY-MM-DD note is a planner day when it says so: a `## plan for …` or
 * `## recorded totals` heading and a `SUM = n` total, outside code fences. Any
 * other note with a date name (a journal, meeting notes) is not the planner's.
 */
export function isPlannerDay(text: string): boolean {
  let heading = false, sum = false;
  for (const { raw } of dayBodyLines(linesOf(text))) {
    heading ||= DAY_HEADING.test(raw.replace(/^\uFEFF/, '').trim());
    sum ||= /^SUM\s*=\s*\d+$/.test(raw.replace(/\*\*/g, '').replace(/\[\^[^\]]+\]/g, '').trim());
  }
  return heading && sum;
}

/** Daily footer total (on a line cleaned of ** and footnote markers). Codes are uppercase. */
export const TOTAL = /^([A-Z][A-Z0-9]*)\s*=\s*(\d+)$/;
/** A daily line that looks like a total but whose value is not a whole number. */
export const MALFORMED_TOTAL = /^([A-Z][A-Z0-9]*)\s*=\s*(.*)$/;
/** Retired daily total `030 : CHP` (optionally with the old template marker `add`). */
export const RETIRED_TOTAL = /^(\d+)\s*:\s*([A-Z][A-Z0-9]*)(?:\s+add)?$/i;

const WRAP = String.raw`\s*(?:(?:==|\*\*|\*|~~)\s*)*`;
// Every digit is read first, and h or m is a unit only when it ends its word: `= 100 hiking`
// and `= 100min reading` are 100 minutes and a note; `= 2h30` is 150 (0.3.22).
// Unit words count too: h, hr, hrs, hour, hours; m, min, mins, minute, minutes (0.3.25).
const HOURS = '(?:hours?|hrs?|h)', MINUTES = '(?:minutes?|mins?|m)';
const ROW_AMOUNT = String.raw`\d+(?!\d)\s*${HOURS}(?![a-z])(?:\s*\d+(?!\d)(?:\s*${MINUTES}(?![a-z]))?)?|\d+(?!\d)(?:\s*${MINUTES}(?![a-z]))?`;
/** A summary amount in minutes, with unit words read as h and m. */
export function rowAmountMinutes(amount: string): string {
  return amount.replace(/\s*(?:hours?|hrs?)(?![a-z])/gi, 'h').replace(/\s*(?:minutes?|mins?)(?![a-z])/gi, 'm');
}
/** Summary row: groups 1 = leading formatting, 2 = date, 3 = amount or ?, 4 = rest. */
export const SUMMARY_ROW = new RegExp(String.raw`^(${WRAP})(\d{4}-\d{2}-\d{2})\s*=\s*(${ROW_AMOUNT}|\?)(.*)$`, 'i');
/** Retired summary row `05-24 : 300 🔥`: groups 1 = formatting, 2 = MM-DD, 3 = amount or ?, 4 = rest. */
export const RETIRED_SUMMARY_ROW = new RegExp(String.raw`^(${WRAP})(\d{2}-\d{2})\s*:\s*(${ROW_AMOUNT}|\?)(.*)$`, 'i');
/** Either row form, for marker reading and formatting helpers. */
export const ANY_SUMMARY_ROW_PREFIX = new RegExp(String.raw`^(${WRAP})(?:\d{4}-\d{2}-\d{2}\s*=|\d{2}-\d{2}\s*:)`);
/** Summary reporting period. */
export const PERIOD = /Days\s*\((\d{4}-\d{2}-\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})\)/i;
/** Retired period `Days (24.05.26 - 23.05.27)`. */
export const RETIRED_PERIOD = /Days\s*\((\d{2}\.\d{2}\.\d{2,4})\s*[-–]+\s*(\d{2}\.\d{2}\.\d{2,4})\)/i;

/** `+`, `|` or `/` joining activity names; `&` is the only joiner. */
export function nameSeparatorIssue(label: string): string | null {
  // `n/a` is a placeholder, not two names.
  if (/^n\/a$/i.test(label.trim())) return null;
  const joiner = activityGroup(label).units.map(unit => /[+|/]/.exec(unit.joiner)?.[0]).find(Boolean);
  if (!joiner) return null;
  return joiner === '/' ? 'Activity names cannot contain /. Join activities with &, such as prj & lunch, with one amount each (30-0).'
    : 'Use & between activities, such as prj & std.';
}
/** Retired daily-row forms, with the message naming the current form. */
export function retiredRowIssue(duration: string, label: string, timed: boolean): string | null {
  if (label.trim() === '→') return 'Write the restart anchor as > (12:55 (n/a) : >).';
  if (timed && label.trim() === '...' && duration.trim() === '?') return 'Write a timed gap with n/a: 19:00 (n/a) : ...';
  if (/\d\s*[+|]\s*\d/.test(duration)) return 'Use - between amounts, such as 20-10.';
  return nameSeparatorIssue(label);
}
