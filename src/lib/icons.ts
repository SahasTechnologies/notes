import { icons, type IconNode } from 'lucide';

/** Icon names offered in the picker before anyone types their own. */
export const PRESET_ICONS = [
  'BookOpen',
  'NotebookPen',
  'GraduationCap',
  'FileText',
  'Folder',
  'Library',
  'Sigma',
  'Calculator',
  'Atom',
  'FlaskConical',
  'Leaf',
  'Dna',
  'Globe',
  'Landmark',
  'Languages',
  'PenTool',
  'Palette',
  'Music',
  'Laptop',
  'Code',
  'Brain',
  'Lightbulb',
  'Ruler',
  'Microscope',
  'ChartLine',
  'ClipboardList',
  'Sparkles',
  'Star',
] as const;

const LOOKUP = new Map(Object.keys(icons).map((name) => [name.toLowerCase(), name]));

/**
 * A forgiving icon lookup: "book open", "book-open" and "BookOpen" all mean
 * the same Lucide icon. Unknown names resolve to null.
 */
export function resolveIconName(value: string | undefined): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (icons[raw]) return raw;

  const pascal = raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

  if (icons[pascal]) return pascal;
  return LOOKUP.get(pascal.toLowerCase()) ?? LOOKUP.get(raw.toLowerCase()) ?? null;
}

/** Normalise any spelling of a Lucide name, falling back to FileText. */
export function normalizeIconName(value: string | undefined): string {
  return resolveIconName(value) ?? 'FileText';
}

export function hasIcon(value: string | undefined): boolean {
  return resolveIconName(value) !== null;
}

const escapeAttr = (value: string | number) =>
  String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Render a Lucide icon to an SVG string, for server-rendered Astro markup. */
export function iconSvg(name: string | undefined, size = 18, strokeWidth = 1.8, className = ''): string {
  const node: IconNode = icons[normalizeIconName(name)] ?? icons.FileText;
  const children = node
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs ?? {})
        .map(([key, value]) => ` ${key}="${escapeAttr(value)}"`)
        .join('');
      return `<${tag}${attributes}/>`;
    })
    .join('');

  const classes = className ? ` class="${escapeAttr(className)}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${classes} aria-hidden="true">${children}</svg>`;
}
