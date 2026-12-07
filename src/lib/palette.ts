/** The colour palette used by subject cards, squares and page accents. */
export const SUBJECT_COLORS = {
  pink: { band: '#f7a3c8', soft: '#fdeef5', ink: '#8c2f5c' },
  rose: { band: '#f28ba8', soft: '#fdeef3', ink: '#8a2c4a' },
  red: { band: '#f4645c', soft: '#fdeceb', ink: '#8f2b25' },
  coral: { band: '#f48a6f', soft: '#fdeee9', ink: '#8a3a24' },
  orange: { band: '#f5a04a', soft: '#fdf2e4', ink: '#8a4b0a' },
  amber: { band: '#f0b455', soft: '#fdf4e3', ink: '#7c5309' },
  yellow: { band: '#f2c94c', soft: '#fdf6e0', ink: '#7a5c04' },
  lime: { band: '#a8cf5a', soft: '#f2f9e4', ink: '#4d6a12' },
  green: { band: '#7bc48a', soft: '#ecf7ee', ink: '#2c6b3a' },
  mint: { band: '#6fc9a4', soft: '#eaf8f1', ink: '#1f6b50' },
  teal: { band: '#6fc4b4', soft: '#e9f7f3', ink: '#1f6b5e' },
  cyan: { band: '#63c5da', soft: '#e8f7fa', ink: '#1d6475' },
  sky: { band: '#7fb8f5', soft: '#ecf5fe', ink: '#1f568f' },
  blue: { band: '#7c86f5', soft: '#eef0fe', ink: '#313f99' },
  indigo: { band: '#8b8ff0', soft: '#eef0fe', ink: '#3b3f9e' },
  purple: { band: '#b580f0', soft: '#f4ecfe', ink: '#5b2f8f' },
  slate: { band: '#9aa4b2', soft: '#f1f3f6', ink: '#3f4a59' },
  brown: { band: '#c19a7a', soft: '#f8f1ea', ink: '#6b4a2f' },
} as const;

export type SubjectColor = keyof typeof SUBJECT_COLORS;

export const COLOR_KEYS = Object.keys(SUBJECT_COLORS) as SubjectColor[];

export function colorFor(name: string | undefined) {
  return SUBJECT_COLORS[(name ?? 'blue') as SubjectColor] ?? SUBJECT_COLORS.blue;
}

/** Inline custom properties for a coloured subject element. */
export function colorStyle(name: string | undefined): string {
  const color = colorFor(name);
  return `--band:${color.band};--soft:${color.soft};--ink:${color.ink}`;
}
