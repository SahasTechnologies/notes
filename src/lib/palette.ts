/** The colour palette used by subject cards, squares and page accents. */
export const SUBJECT_COLORS = {
  pink: { band: '#f7a3c8', soft: '#fdeef5', ink: '#8c2f5c' },
  orange: { band: '#f5a04a', soft: '#fdf2e4', ink: '#8a4b0a' },
  red: { band: '#f4645c', soft: '#fdeceb', ink: '#8f2b25' },
  purple: { band: '#b580f0', soft: '#f4ecfe', ink: '#5b2f8f' },
  teal: { band: '#6fc4b4', soft: '#e9f7f3', ink: '#1f6b5e' },
  blue: { band: '#7c86f5', soft: '#eef0fe', ink: '#313f99' },
  green: { band: '#7bc48a', soft: '#ecf7ee', ink: '#2c6b3a' },
  yellow: { band: '#f2c94c', soft: '#fdf6e0', ink: '#7a5c04' },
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
