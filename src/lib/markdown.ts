export type WikiPageInput = {
  title: string;
  description?: string;
  tags?: string[];
  subject?: string;
  page?: string;
  icon?: string;
  body: string;
  updated?: string;
  order?: number;
};

/** Turn a title into a URL-safe slug. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Turn a path-like slug such as "biology/cells" into safe segments. */
export function slugifyPath(input: string): string {
  return input
    .split('/')
    .map((segment) => slugify(segment))
    .filter(Boolean)
    .join('/');
}

/** Today's date on the local calendar, as YYYY-MM-DD. */
export function todayISO(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Strip a leading YAML frontmatter block, leaving the Markdown body. */
export function splitFrontmatter(source: string): { body: string } {
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/.exec(source);
  return { body: match ? source.slice(match[0].length) : source };
}

const yamlString = (value: string) => JSON.stringify(String(value ?? ''));

/** Build a complete Markdown file (frontmatter + body) from editor fields. */
export function buildMarkdown(input: WikiPageInput): string {
  const tags = (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean);
  const lines: string[] = ['---', `title: ${yamlString(input.title)}`];

  if (input.description?.trim()) {
    lines.push(`description: ${yamlString(input.description.trim())}`);
  }

  if (tags.length > 0) {
    lines.push('tags:');
    for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  } else {
    lines.push('tags: []');
  }

  if (input.subject) lines.push(`subject: ${yamlString(input.subject)}`);
  if (input.page) lines.push(`page: ${yamlString(input.page)}`);
  if (input.icon) lines.push(`icon: ${yamlString(input.icon)}`);
  lines.push(`updated: ${input.updated ?? todayISO()}`);
  if (input.order !== undefined) lines.push(`order: ${input.order}`);
  lines.push('---', '', input.body.trim(), '');

  return lines.join('\n');
}
