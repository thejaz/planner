import { validDate } from './model';

/** The Report range last chosen (0.3.19): a preset, or custom dates. */
export interface ReportRange { preset: string; start?: string; end?: string }
export const REPORT_PRESETS = ['7days', '30days', '6months', '12months', 'period', 'all'];

/**
 * A saved Report range as written by any version. Custom dates must be real dates in order;
 * anything else is This summary period, so a damaged value never leaves the Report on an error.
 */
export function normalizedRange(value: unknown): ReportRange {
  const range = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Partial<ReportRange>;
  const { preset, start, end } = range;
  if (preset === 'custom' && typeof start === 'string' && typeof end === 'string' && validDate(start) && validDate(end) && start <= end)
    return { preset: 'custom', start, end };
  return { preset: typeof preset === 'string' && REPORT_PRESETS.includes(preset) ? preset : 'period' };
}
