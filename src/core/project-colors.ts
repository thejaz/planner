/**
 * Project colors (0.3.16). A project's color is one hue; the stylesheet supplies a fixed
 * saturation and lightness per theme, so every offered hue stays readable on light and dark
 * backgrounds and matches the chip style. A chosen hue lives in plugin settings, never in notes.
 */
export const PROJECT_HUES: readonly { hue: number; name: string }[] = [
  { hue: 260, name: 'violet' }, { hue: 285, name: 'purple' }, { hue: 320, name: 'pink' }, { hue: 350, name: 'rose' },
  { hue: 15, name: 'coral' }, { hue: 32, name: 'amber' }, { hue: 48, name: 'gold' }, { hue: 85, name: 'olive' },
  { hue: 140, name: 'green' }, { hue: 165, name: 'mint' }, { hue: 185, name: 'teal' }, { hue: 210, name: 'blue' }
];
/** The hues projects get without a choice, in registration order (unchanged since before 0.3.16). */
const AUTOMATIC = [260, 210, 160, 325, 30, 185, 285, 140, 15];
export type ProjectColors = Record<string, number>;

/** Saved colors as written by any version: upper-case codes with a whole hue from 0 to 359. */
export function normalizedColors(value: unknown): ProjectColors {
  const colors: ProjectColors = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return colors;
  for (const [code, hue] of Object.entries(value as Record<string, unknown>)) {
    const key = code.trim().toUpperCase();
    if (key && typeof hue === 'number' && Number.isInteger(hue) && hue >= 0 && hue < 360) colors[key] = hue;
  }
  return colors;
}

/** The hue a project would get without a chosen color. */
export function automaticHue(code: string, codes: readonly string[]): number {
  const known = codes.indexOf(code.toUpperCase());
  const index = known < 0 ? [...code].reduce((sum, c) => sum + c.charCodeAt(0), 0) : known;
  return AUTOMATIC[index % AUTOMATIC.length]!;
}

/** The hue a project is shown in: its chosen color, or the automatic one. */
export function projectHue(code: string, codes: readonly string[], colors: ProjectColors): number {
  return colors[code.toUpperCase()] ?? automaticHue(code, codes);
}

/** The offered color a hue belongs to, if any. */
export function hueName(hue: number): string | undefined { return PROJECT_HUES.find(entry => entry.hue === hue)?.name; }

/**
 * Colors after renaming or merging `source` into `target`: the target keeps its own color, or
 * takes the source's. The source entry is kept, so undoing a rename brings its color back.
 */
export function carriedColors(colors: ProjectColors, source: string, target: string): ProjectColors {
  const from = source.toUpperCase(), to = target.toUpperCase();
  if (colors[to] !== undefined || colors[from] === undefined) return colors;
  return { ...colors, [to]: colors[from] };
}
