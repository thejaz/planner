import { setIcon } from 'obsidian';
import { FIRST_DATE, LAST_DATE, addMonths, calendarMonth, clampDate, dateIn, monthNames, partsOf, weekdayNames, weekdayOf } from '../core/calendar-months';
import { jalaliText } from '../core/jalali';
import { dateAdd } from '../core/model';

export interface DatePickerOptions {
  date: string; today: string; jalali: boolean; weekStart: number; weekends: readonly number[];
  /** Days to mark with a dot, such as those with a plan. */
  marked: ReadonlySet<string>;
  choose: (date: string) => void;
  canRestoreFocus: () => boolean; onClose: () => void;
}
const long = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const short = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const at = (date: string) => new Date(`${date}T00:00:00Z`);

/**
 * A themed calendar below (or above) a date field, for Gregorian or Jalali dates (0.3.37).
 * Arrows move by day and week, Page Up/Down by month, with Shift by year; Home/End go to the ends
 * of the week. Enter chooses, Escape closes and returns focus. The title opens a list of months.
 */
export function openDatePicker(anchor: HTMLElement, button: HTMLButtonElement, options: DatePickerOptions): { hide: () => void } {
  const doc = anchor.ownerDocument, win = doc.defaultView!, { jalali, weekStart } = options;
  const popup = doc.body.createDiv({ cls: 'planner-calendar', attr: { role: 'dialog', 'aria-modal': 'false' } });
  popup.createSpan({ cls: 'planner-sr-only', text: jalali ? 'Choose a Jalali date' : 'Choose a date', attr: { id: 'planner-calendar-name' } });
  popup.setAttribute('aria-labelledby', 'planner-calendar-name');
  let open = true, cursor = clampDate(options.date), months = false;
  const inRange = (date: string) => /^\d{4}-/.test(date) && date >= FIRST_DATE && date <= LAST_DATE;
  const hide = (restore = true) => {
    if (!open) return;
    open = false;
    popup.remove(); doc.removeEventListener('keydown', keyboard, true); doc.removeEventListener('pointerdown', outside, true); win.removeEventListener('resize', moved); doc.removeEventListener('scroll', moved, true); doc.removeEventListener('focusin', left);
    button.setAttribute('aria-expanded', 'false');
    if (restore && options.canRestoreFocus() && button.isConnected) button.focus({ preventScroll: true });
    options.onClose();
  };
  const dismiss = () => hide(false);
  const place = anchor.getBoundingClientRect();
  // The calendar stays where it opened, so it closes once its field moves away from it (0.3.40).
  const moved = () => { const now = anchor.getBoundingClientRect(); if (Math.abs(now.top - place.top) > 2 || Math.abs(now.left - place.left) > 2) hide(); };
  const outside = (event: PointerEvent) => { if (!popup.contains(event.target as Node) && !button.contains(event.target as Node)) hide(false); };
  // Obsidian may take a shortcut before it gets here, as for the command palette; then focus has moved.
  const left = (event: FocusEvent) => { if (!popup.contains(event.target as Node) && !button.contains(event.target as Node)) hide(false); };
  const choose = (date: string) => { hide(false); options.choose(date); };
  const icon = (parent: HTMLElement, name: string, label: string, run: () => void) => {
    const element = parent.createEl('button', { cls: 'planner-calendar-step', attr: { type: 'button' } });
    setIcon(element.createSpan({ cls: 'planner-calendar-icon', attr: { 'aria-hidden': 'true' } }), name); element.createSpan({ cls: 'planner-sr-only', text: label });
    element.onclick = run;
  };
  const paint = (focus = true) => {
    const kept = doc.activeElement?.closest('.planner-calendar') ? (doc.activeElement as HTMLElement).dataset.part : undefined;
    for (const child of [...popup.children].slice(1)) child.remove();
    const { year, month } = partsOf(cursor, jalali), today = partsOf(options.today, jalali), chosen = partsOf(options.date, jalali);
    const step = months ? 12 : 1, unit = months ? 'year' : 'month', layout = calendarMonth(cursor, jalali, weekStart);
    const header = popup.createDiv({ cls: 'planner-calendar-header' });
    const move = (by: number) => { cursor = addMonths(cursor, by, jalali); paint(false); };
    icon(header, 'chevron-left', `Previous ${unit}`, () => move(-step));
    const title = header.createEl('button', { cls: 'planner-calendar-title', attr: { type: 'button', 'aria-expanded': String(months) } });
    title.dataset.part = 'title';
    title.createEl('strong', { text: months ? String(year) : layout.title, attr: { 'aria-live': 'polite' } });
    if (jalali && !months) {
      const inside = layout.days.filter(day => day.inMonth), from = monthYear.format(at(inside[0]!.date)), to = monthYear.format(at(inside.at(-1)!.date));
      title.createSpan({ cls: 'planner-calendar-other', text: from.slice(-4) === to.slice(-4) ? `${from.slice(0, -5)} - ${to}` : `${from} - ${to}` });
    }
    title.onclick = () => { months = !months; paint(); };
    icon(header, 'chevron-right', `Next ${unit}`, () => move(step));
    let target: HTMLElement | undefined;
    const footer = createFooter();
    if (months) {
      const grid = popup.createDiv({ cls: 'planner-calendar-months' });
      monthNames(jalali).forEach((name, index) => {
        const cell = grid.createEl('button', { text: jalali ? name : name.slice(0, 3), attr: { type: 'button' } });
        if (!jalali) { cell.empty(); cell.createSpan({ text: name.slice(0, 3), attr: { 'aria-hidden': 'true' } }); cell.createSpan({ cls: 'planner-sr-only', text: name }); }
        cell.toggleClass('is-chosen', index + 1 === chosen.month && year === chosen.year); cell.toggleClass('is-today', index + 1 === today.month && year === today.year);
        cell.tabIndex = index + 1 === month ? 0 : -1;
        if (index + 1 === month) target = cell;
        cell.onclick = () => { cursor = dateIn(year, index + 1, partsOf(cursor, jalali).day, jalali); months = false; paint(); };
      });
    } else {
      const grid = popup.createDiv({ cls: 'planner-calendar-days', attr: { role: 'grid', 'aria-labelledby': 'planner-calendar-name' } });
      const head = grid.createDiv({ cls: 'planner-calendar-week', attr: { role: 'row' } });
      weekdayNames(weekStart).forEach((name, index) => head.createSpan({ text: name, cls: options.weekends.includes((weekStart + index) % 7) ? 'is-weekend' : '', attr: { role: 'columnheader' } }));
      for (let week = 0; week < 6; week++) {
        const row = grid.createDiv({ cls: 'planner-calendar-week', attr: { role: 'row' } });
        for (const { date, day, inMonth } of layout.days.slice(week * 7, week * 7 + 7)) {
          const cell = row.createEl('button', { attr: { type: 'button', role: 'gridcell', 'aria-selected': String(date === options.date) } });
          if (!inRange(date)) { cell.disabled = true; cell.addClass('is-outside'); continue; }
          cell.dataset.date = date; cell.tabIndex = date === cursor ? 0 : -1;
          cell.createSpan({ text: String(day), attr: { 'aria-hidden': 'true' } });
          cell.createSpan({ cls: 'planner-sr-only', text: `${jalali ? `${jalaliText(date)}, ` : ''}${long.format(at(date))}${options.marked.has(date) ? ', has a plan' : ''}` });
          cell.toggleClass('is-outside', !inMonth); cell.toggleClass('is-weekend', options.weekends.includes(weekdayOf(date)));
          cell.toggleClass('is-chosen', date === options.date); cell.toggleClass('is-today', date === options.today); cell.toggleClass('is-marked', options.marked.has(date));
          if (date === options.today) cell.setAttribute('aria-current', 'date');
          if (date === cursor) target = cell;
          cell.onclick = () => choose(date);
          cell.addEventListener('pointerenter', () => footer.describe(date)); cell.addEventListener('focus', () => footer.describe(date));
        }
        row.addEventListener('pointerleave', () => footer.describe(cursor));
      }
    }
    popup.appendChild(footer.element); footer.describe(cursor);
    if (focus || !kept) target?.focus({ preventScroll: true });
    else popup.querySelector<HTMLElement>(`[data-part="${kept}"]`)?.focus({ preventScroll: true });
  };
  /** Today, and in a Jalali calendar the Gregorian date of the day pointed at. */
  const createFooter = () => {
    const element = popup.createDiv({ cls: 'planner-calendar-footer' });
    const todayButton = element.createEl('button', { text: 'Today', attr: { type: 'button' } });
    todayButton.dataset.part = 'today'; todayButton.onclick = () => choose(options.today);
    const other = jalali ? element.createSpan({ cls: 'planner-calendar-other' }) : undefined;
    return { element, describe: (date: string) => { other?.setText(short.format(at(date))); } };
  };
  const keyboard = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (months) { months = false; paint(); } else hide(); return; }
    const inside = popup.contains(event.target as Node);
    if (!inside) return;
    // Obsidian's own shortcuts, such as Ctrl + Tab, still work; the calendar makes way for them (0.3.40).
    if (event.ctrlKey || event.metaKey || event.altKey) { if (!['Control', 'Meta', 'Alt', 'AltGraph', 'Shift'].includes(event.key)) hide(); return; }
    event.stopImmediatePropagation();
    if (event.key === 'Tab') {
      // Focus stays in the open calendar and goes around it.
      const stops = [...popup.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(element => element.tabIndex >= 0);
      const index = stops.indexOf(doc.activeElement as HTMLButtonElement);
      event.preventDefault(); stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]!.focus(); return;
    }
    const onGrid = !!(event.target as HTMLElement).closest('.planner-calendar-days, .planner-calendar-months');
    const go = (date: string) => { event.preventDefault(); cursor = clampDate(date); paint(); };
    if (event.key === 'PageUp' || event.key === 'PageDown') { go(addMonths(cursor, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey || months ? 12 : 1), jalali)); return; }
    if (!onGrid) return;
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: months ? -3 : -7, ArrowDown: months ? 3 : 7 }[event.key];
    if (arrow !== undefined) go(months ? addMonths(cursor, arrow, jalali) : dateAdd(cursor, arrow));
    else if (!months && (event.key === 'Home' || event.key === 'End')) {
      const column = (weekdayOf(cursor) - weekStart + 7) % 7; go(dateAdd(cursor, event.key === 'Home' ? -column : 6 - column));
    }
  };
  doc.addEventListener('keydown', keyboard, true); doc.addEventListener('pointerdown', outside, true); win.addEventListener('resize', moved); doc.addEventListener('scroll', moved, true);
  button.setAttribute('aria-expanded', 'true');
  paint();
  doc.addEventListener('focusin', left);
  const gap = 6;
  popup.style.left = `${Math.max(8, Math.min(place.left, win.innerWidth - popup.offsetWidth - 8))}px`;
  popup.style.top = `${place.bottom + gap + popup.offsetHeight > win.innerHeight - 8 ? Math.max(8, place.top - popup.offsetHeight - gap) : place.bottom + gap}px`;
  return { hide: dismiss };
}
